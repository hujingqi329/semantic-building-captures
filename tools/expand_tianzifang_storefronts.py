#!/usr/bin/env python3
"""Reassign Tianzifang shopfront surfaces to the Commerce layer.

This is a targeted second pass: it keeps the original photograph untouched,
adds coarse storefront regions to Commerce, and removes those same pixels from
Architecture and Life Traces so the three labels remain legible.
"""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image
from torchvision.ops import nms
from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor, SamModel, SamProcessor


ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "captures" / "selected" / "tianzifang"
LAYER_DIR = SOURCE_DIR / "layers"
DETECTOR_ID = "IDEA-Research/grounding-dino-tiny"
SAM_ID = "facebook/sam-vit-base"
PROMPT = (
    "storefront. retail shopfront. shop entrance. store facade. shop display. "
    "display window. commercial doorway. merchandise wall. souvenir shop. "
    "product display. market stall. shop sign. awning."
)


def move(inputs: dict, device: torch.device, float32: bool = False) -> dict:
    out = {}
    for key, value in inputs.items():
        if hasattr(value, "to"):
            if float32 and value.is_floating_point():
                value = value.float()
            value = value.to(device)
        out[key] = value
    return out


def detect(processor, model, image: Image.Image, device: torch.device) -> list[list[float]]:
    inputs = move(processor(images=image, text=PROMPT, return_tensors="pt"), device)
    with torch.inference_mode():
        outputs = model(**inputs)
    found = processor.post_process_grounded_object_detection(
        outputs,
        inputs["input_ids"],
        threshold=0.15,
        text_threshold=0.13,
        target_sizes=[image.size[::-1]],
    )[0]
    boxes = found["boxes"].cpu()
    scores = found["scores"].cpu()
    valid = []
    for index, box in enumerate(boxes):
        area = float((box[2] - box[0]) * (box[3] - box[1]) / (image.width * image.height))
        if area < 0.70:
            valid.append(index)
    if not valid:
        return []
    boxes = boxes[valid]
    scores = scores[valid]
    keep = nms(boxes, scores, 0.75)[:18]
    return boxes[keep].tolist()


def coarse(mask: np.ndarray, width: int, height: int) -> np.ndarray:
    small = cv2.resize(mask.astype(np.uint8) * 255, (256, 144), cv2.INTER_AREA)
    restored = cv2.resize((small > 28).astype(np.uint8), (width, height), cv2.INTER_NEAREST)
    return cv2.morphologyEx(
        restored,
        cv2.MORPH_CLOSE,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)),
    ).astype(bool)


def read_alpha(path: Path, size: tuple[int, int]) -> np.ndarray:
    if not path.exists():
        return np.zeros((size[1], size[0]), dtype=np.uint8)
    return np.asarray(Image.open(path).convert("RGBA"))[:, :, 3].copy()


def main() -> None:
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    print(f"Loading storefront models on {device} ...", flush=True)
    detector_processor = AutoProcessor.from_pretrained(DETECTOR_ID)
    detector = AutoModelForZeroShotObjectDetection.from_pretrained(DETECTOR_ID).to(device).eval()
    sam_processor = SamProcessor.from_pretrained(SAM_ID)
    sam = SamModel.from_pretrained(SAM_ID).to(device).eval()

    sources = sorted(SOURCE_DIR.glob("*.jpg"))
    for number, source in enumerate(sources, 1):
        image = Image.open(source).convert("RGB")
        rgb = np.asarray(image)
        boxes = detect(detector_processor, detector, image, device)
        storefront = np.zeros((image.height, image.width), dtype=bool)
        if boxes:
            inputs = move(sam_processor(image, input_boxes=[boxes], return_tensors="pt"), device, True)
            with torch.inference_mode():
                outputs = sam(**inputs, multimask_output=True)
            masks = sam_processor.image_processor.post_process_masks(
                outputs.pred_masks.cpu(),
                inputs["original_sizes"].cpu(),
                inputs["reshaped_input_sizes"].cpu(),
            )[0]
            scores = outputs.iou_scores.cpu()[0]
            for index in range(len(boxes)):
                storefront |= masks[index, int(scores[index].argmax())].numpy().astype(bool)
            storefront = coarse(storefront, image.width, image.height)

        paths = {name: LAYER_DIR / name / f"{source.stem}.png" for name in (
            "architecture", "commerce", "life_traces"
        )}
        architecture = read_alpha(paths["architecture"], image.size)
        commerce = read_alpha(paths["commerce"], image.size)
        life = read_alpha(paths["life_traces"], image.size)

        # SAM follows shop surfaces and generally leaves foreground people out,
        # so people remain Life Traces while continuous retail surfaces turn blue.
        commerce[storefront] = 255
        architecture[storefront] = 0
        life[storefront] = 0

        for name, alpha in (("architecture", architecture), ("commerce", commerce), ("life_traces", life)):
            Image.fromarray(np.dstack((rgb, alpha)), "RGBA").save(paths[name], optimize=True)

        print(
            f"[{number}/{len(sources)}] {source.name}: "
            f"storefront {storefront.mean() * 100:.1f}% · commerce {(commerce > 0).mean() * 100:.1f}%",
            flush=True,
        )


if __name__ == "__main__":
    main()
