#!/usr/bin/env python3
"""Broaden Tianzifang Commerce and upper-floor Life Traces masks.

The original RGB pixels are preserved. Open-vocabulary detections are converted
to deliberately coarse semantic regions and merged with the existing SegFormer
masks, rather than producing object-perfect cutouts.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image
from torchvision.ops import nms
from transformers import (
    AutoModelForZeroShotObjectDetection,
    AutoProcessor,
    SamModel,
    SamProcessor,
)


ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "captures" / "selected" / "tianzifang"
LAYER_DIR = SOURCE_DIR / "layers"
DETECTOR_ID = "IDEA-Research/grounding-dino-tiny"
SAM_ID = "facebook/sam-vit-base"

COMMERCE_PROMPT = (
    "storefront. shop entrance. retail facade. display window. shop sign. "
    "awning. merchandise. souvenir display. product rack. hanging products. "
    "market stall. poster. commercial doorway."
)

LIFE_PROMPT = (
    "upper floor residential balcony. lived-in window. laundry. hanging clothes. "
    "air conditioner. household items. residential awning. potted plant. "
    "domestic terrace. everyday occupation."
)


def move(inputs: dict, device: torch.device, float32: bool = False) -> dict:
    result = {}
    for key, value in inputs.items():
        if not hasattr(value, "to"):
            result[key] = value
            continue
        if float32 and value.is_floating_point():
            value = value.float()
        result[key] = value.to(device)
    return result


def detect(
    processor,
    model,
    image,
    prompt,
    device,
    max_boxes=26,
    max_area=0.45,
    max_center_y=1.0,
):
    inputs = processor(images=image, text=prompt, return_tensors="pt")
    inputs = move(inputs, device)
    with torch.inference_mode():
        outputs = model(**inputs)
    found = processor.post_process_grounded_object_detection(
        outputs,
        inputs["input_ids"],
        threshold=0.18,
        text_threshold=0.15,
        target_sizes=[image.size[::-1]],
    )[0]
    boxes = found["boxes"].cpu()
    scores = found["scores"].cpu()
    valid = []
    for index, box in enumerate(boxes):
        area = float(
            (box[2] - box[0]) * (box[3] - box[1]) /
            (image.width * image.height)
        )
        center_y = float((box[1] + box[3]) * 0.5 / image.height)
        if area < max_area and center_y < max_center_y:
            valid.append(index)
    if not valid:
        return []
    boxes = boxes[valid]
    scores = scores[valid]
    keep = nms(boxes, scores, 0.72)[:max_boxes]
    return boxes[keep].tolist()


def coarse(mask: np.ndarray, width: int, height: int) -> np.ndarray:
    """Return a visibly semantic, not object-perfect, region mask."""
    small = cv2.resize(mask.astype(np.uint8) * 255, (256, 144), cv2.INTER_AREA)
    restored = cv2.resize(
        (small > 28).astype(np.uint8) * 255,
        (width, height),
        cv2.INTER_NEAREST,
    )
    return cv2.morphologyEx(
        restored,
        cv2.MORPH_CLOSE,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)),
    ) > 0


def read_alpha(path: Path, size: tuple[int, int]) -> np.ndarray:
    if not path.exists():
        return np.zeros((size[1], size[0]), dtype=np.uint8)
    return np.asarray(Image.open(path).convert("RGBA"))[:, :, 3]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--start-index", type=int, default=1)
    args = parser.parse_args()
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    print(f"Loading refinement models on {device} ...", flush=True)
    detector_processor = AutoProcessor.from_pretrained(DETECTOR_ID)
    detector = AutoModelForZeroShotObjectDetection.from_pretrained(
        DETECTOR_ID
    ).to(device).eval()
    sam_processor = SamProcessor.from_pretrained(SAM_ID)
    sam = SamModel.from_pretrained(SAM_ID).to(device).eval()

    all_sources = sorted(SOURCE_DIR.glob("*.jpg"))
    sources = all_sources[max(0, args.start_index - 1):]
    for number, source in enumerate(sources, args.start_index):
        image = Image.open(source).convert("RGB")
        rgb = np.asarray(image)
        commerce_boxes = detect(
            detector_processor,
            detector,
            image,
            COMMERCE_PROMPT,
            device,
            max_boxes=14,
            max_area=0.45,
        )
        life_boxes = detect(
            detector_processor,
            detector,
            image,
            LIFE_PROMPT,
            device,
            max_boxes=10,
            max_area=0.28,
            max_center_y=0.58,
        )
        boxes = commerce_boxes + life_boxes

        commerce_extra = np.zeros((image.height, image.width), dtype=bool)
        life_extra = np.zeros_like(commerce_extra)
        if boxes:
            sam_inputs = sam_processor(
                image, input_boxes=[boxes], return_tensors="pt"
            )
            sam_inputs = move(sam_inputs, device, float32=True)
            with torch.inference_mode():
                sam_outputs = sam(**sam_inputs, multimask_output=True)
            masks = sam_processor.image_processor.post_process_masks(
                sam_outputs.pred_masks.cpu(),
                sam_inputs["original_sizes"].cpu(),
                sam_inputs["reshaped_input_sizes"].cpu(),
            )[0]
            scores = sam_outputs.iou_scores.cpu()[0]
            for index in range(len(boxes)):
                best = int(scores[index].argmax())
                region = masks[index, best].numpy().astype(bool)
                if index < len(commerce_boxes):
                    commerce_extra |= region
                else:
                    life_extra |= region

        commerce_extra = coarse(
            commerce_extra, image.width, image.height
        ) if commerce_extra.any() else commerce_extra
        life_extra = coarse(
            life_extra, image.width, image.height
        ) if life_extra.any() else life_extra

        rows = np.arange(image.height)[:, None]
        life_extra[int(image.height * 0.58):, :] = False

        # Where broad detections overlap, upper-floor regions are read as lived
        # occupation while ground-floor regions remain commercial interventions.
        overlap = commerce_extra & life_extra
        commerce_extra[overlap & (rows < image.height * 0.50)] = False
        life_extra[overlap & (rows >= image.height * 0.50)] = False

        paths = {
            category: LAYER_DIR / category / f"{source.stem}.png"
            for category in ("architecture", "commerce", "life_traces")
        }
        architecture = read_alpha(paths["architecture"], image.size)
        commerce = read_alpha(paths["commerce"], image.size)
        life = read_alpha(paths["life_traces"], image.size)

        new_commerce = np.maximum(commerce, commerce_extra.astype(np.uint8) * 255)
        new_life = np.maximum(life, life_extra.astype(np.uint8) * 255)
        reassigned = (commerce_extra | life_extra)
        new_architecture = architecture.copy()
        new_architecture[reassigned] = 0

        for category, alpha in (
            ("architecture", new_architecture),
            ("commerce", new_commerce),
            ("life_traces", new_life),
        ):
            path = paths[category]
            path.parent.mkdir(parents=True, exist_ok=True)
            Image.fromarray(np.dstack((rgb, alpha)), "RGBA").save(
                path, optimize=True
            )

        print(
            f"[{number}/{len(all_sources)}] {source.name}: "
            f"commerce {float((new_commerce > 0).mean() * 100):.1f}% · "
            f"life {float((new_life > 0).mean() * 100):.1f}%",
            flush=True,
        )


if __name__ == "__main__":
    main()
