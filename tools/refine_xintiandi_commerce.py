#!/usr/bin/env python3
"""Refine Xintiandi Commerce cutouts with open-vocabulary detection + SAM.

SegFormer is strong on built fabric but conservative about storefronts. This
second pass locates commercial interventions in Xintiandi and converts each
detection into an object-shaped mask, then unions it with the original
SegFormer Commerce layer.
"""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image
from transformers import (
    AutoModelForZeroShotObjectDetection,
    AutoProcessor,
    SamModel,
    SamProcessor,
)


PROJECT_ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = PROJECT_ROOT / "captures" / "selected" / "xintiandi"
OUTPUT_DIR = SOURCE_DIR / "layers" / "commerce"
DETECTOR_ID = "IDEA-Research/grounding-dino-tiny"
SAM_ID = "facebook/sam-vit-base"
PROMPT = (
    "storefront. shop sign. awning. display window. shop entrance. "
    "advertisement. poster."
)


def to_device(inputs: dict, device: torch.device, float32: bool = False) -> dict:
    converted = {}
    for key, value in inputs.items():
        if not hasattr(value, "to"):
            converted[key] = value
            continue
        if float32 and value.is_floating_point():
            value = value.float()
        converted[key] = value.to(device)
    return converted


def main() -> None:
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    print(f"Loading Commerce refinement models on {device} ...", flush=True)
    detector_processor = AutoProcessor.from_pretrained(DETECTOR_ID)
    detector = AutoModelForZeroShotObjectDetection.from_pretrained(
        DETECTOR_ID
    ).to(device).eval()
    sam_processor = SamProcessor.from_pretrained(SAM_ID)
    sam = SamModel.from_pretrained(SAM_ID).to(device).eval()

    sources = sorted(SOURCE_DIR.glob("*.jpg"))
    for index, source in enumerate(sources, 1):
        image = Image.open(source).convert("RGB")
        detector_inputs = detector_processor(
            images=image, text=PROMPT, return_tensors="pt"
        )
        detector_inputs = to_device(detector_inputs, device)
        with torch.inference_mode():
            detector_outputs = detector(**detector_inputs)
        detections = detector_processor.post_process_grounded_object_detection(
            detector_outputs,
            detector_inputs["input_ids"],
            threshold=0.22,
            text_threshold=0.18,
            target_sizes=[image.size[::-1]],
        )[0]

        boxes = []
        for box in detections["boxes"].cpu().tolist():
            box_area = (box[2] - box[0]) * (box[3] - box[1])
            relative_area = box_area / (image.width * image.height)
            # Retain full storefronts, but reject near-full-frame guesses.
            if relative_area < 0.55:
                boxes.append(box)

        output = OUTPUT_DIR / f"{source.stem}.png"
        rgba = np.asarray(image)
        existing_alpha = np.zeros((image.height, image.width), dtype=np.uint8)
        if output.exists():
            existing_alpha = np.asarray(Image.open(output).convert("RGBA"))[:, :, 3]

        if boxes:
            sam_inputs = sam_processor(
                image, input_boxes=[boxes], return_tensors="pt"
            )
            sam_inputs = to_device(sam_inputs, device, float32=True)
            with torch.inference_mode():
                sam_outputs = sam(**sam_inputs, multimask_output=True)
            masks = sam_processor.image_processor.post_process_masks(
                sam_outputs.pred_masks.cpu(),
                sam_inputs["original_sizes"].cpu(),
                sam_inputs["reshaped_input_sizes"].cpu(),
            )[0]
            scores = sam_outputs.iou_scores.cpu()[0]
            refined = np.zeros((image.height, image.width), dtype=bool)
            for box_index in range(len(boxes)):
                best = int(scores[box_index].argmax())
                refined |= masks[box_index, best].numpy().astype(bool)
            alpha = np.maximum(existing_alpha, refined.astype(np.uint8) * 255)
        else:
            alpha = existing_alpha

        alpha = cv2.GaussianBlur(alpha, (0, 0), sigmaX=0.55, sigmaY=0.55)
        alpha[alpha < 8] = 0
        alpha[alpha > 247] = 255
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.dstack((rgba, alpha)), "RGBA").save(output, optimize=True)
        coverage = float((alpha > 0).mean() * 100)
        print(
            f"[{index}/{len(sources)}] {source.name}: "
            f"{len(boxes)} objects, {coverage:.2f}% coverage",
            flush=True,
        )


if __name__ == "__main__":
    main()
