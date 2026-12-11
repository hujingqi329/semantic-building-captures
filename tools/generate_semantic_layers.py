#!/usr/bin/env python3
"""Generate transparent Architecture, Commerce and Life Traces cutouts.

The source JPGs are never renamed or modified. Each output PNG keeps the
source stem and is written below the corresponding place/layers directory.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModelForSemanticSegmentation


MODEL_ID = "nvidia/segformer-b0-finetuned-ade-512-512"
PROJECT_ROOT = Path(__file__).resolve().parents[1]
CAPTURE_ROOT = PROJECT_ROOT / "captures" / "selected"

# ADE20K labels are regrouped into the three curatorial layers used by the site.
CATEGORY_LABELS = {
    "architecture": {
        "building", "house", "wall", "door", "windowpane", "column",
        "stairs", "stairway", "step", "railing", "bannister", "fence",
        "arch", "pier", "screen door", "shutter",
    },
    "commerce": {
        "signboard", "trade name", "poster", "bulletin board", "booth",
        "bar", "counter", "awning", "shop", "showcase", "display window",
    },
    "life_traces": {
        "person", "bicycle", "bench", "chair", "seat", "table", "stool",
        "bag", "bottle", "apparel", "towel", "blanket", "basket", "box",
        "cart", "ashcan", "pot", "plant", "flower", "food", "vase",
        "streetlight", "flag", "canopy", "sconce",
    },
}


def choose_device() -> torch.device:
    if torch.backends.mps.is_available():
        return torch.device("mps")
    if torch.cuda.is_available():
        return torch.device("cuda")
    return torch.device("cpu")


def clean_mask(mask: np.ndarray, category: str) -> np.ndarray:
    """Remove pixel noise while retaining small signs and human details."""
    binary = (mask.astype(np.uint8) * 255)
    close_size = 7 if category == "architecture" else 5
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (close_size, close_size))
    binary = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, kernel)

    count, labels, stats, _ = cv2.connectedComponentsWithStats(binary, 8)
    area = binary.shape[0] * binary.shape[1]
    minimum = {
        "architecture": max(80, int(area * 0.00018)),
        "commerce": max(22, int(area * 0.000035)),
        "life_traces": max(30, int(area * 0.00005)),
    }[category]
    kept = np.zeros_like(binary)
    for component in range(1, count):
        if stats[component, cv2.CC_STAT_AREA] >= minimum:
            kept[labels == component] = 255

    # A very small feather avoids jagged 512px model boundaries without
    # turning signs or people into rectangular blocks.
    alpha = cv2.GaussianBlur(kept, (0, 0), sigmaX=0.7, sigmaY=0.7)
    alpha[alpha < 8] = 0
    alpha[alpha > 247] = 255
    return alpha


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default=MODEL_ID)
    parser.add_argument("--place", choices=["xintiandi", "tianzifang", "bugaoli"])
    parser.add_argument("--file", help="Only process one source filename")
    parser.add_argument("--force", action="store_true", help="Replace existing layer PNGs")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    places = [args.place] if args.place else ["xintiandi", "tianzifang", "bugaoli"]
    sources: list[tuple[str, Path]] = []
    for place in places:
        place_dir = CAPTURE_ROOT / place
        candidates = sorted(place_dir.glob("*.jpg"))
        if args.file:
            candidates = [path for path in candidates if path.name == args.file]
        sources.extend((place, path) for path in candidates)
    if not sources:
        raise SystemExit("No matching source JPGs found")

    device = choose_device()
    print(f"Loading {args.model} on {device} ...", flush=True)
    processor = AutoImageProcessor.from_pretrained(args.model)
    model = AutoModelForSemanticSegmentation.from_pretrained(args.model).to(device).eval()
    id2label = {int(key): value.strip().lower() for key, value in model.config.id2label.items()}
    category_ids = {
        category: [class_id for class_id, label in id2label.items() if label in wanted]
        for category, wanted in CATEGORY_LABELS.items()
    }
    for category, ids in category_ids.items():
        names = [id2label[class_id] for class_id in ids]
        print(f"{category}: {names}", flush=True)

    manifest: dict[str, dict[str, dict[str, object]]] = {}
    for item_index, (place, source) in enumerate(sources, 1):
        outputs = {
            category: source.parent / "layers" / category / f"{source.stem}.png"
            for category in CATEGORY_LABELS
        }
        if not args.force and all(path.exists() for path in outputs.values()):
            print(f"[{item_index}/{len(sources)}] skip {place}/{source.name}", flush=True)
            continue

        image = Image.open(source).convert("RGB")
        inputs = processor(images=image, return_tensors="pt")
        inputs = {key: value.to(device) for key, value in inputs.items()}
        with torch.inference_mode():
            result = model(**inputs)
        segmentation = processor.post_process_semantic_segmentation(
            result, target_sizes=[(image.height, image.width)]
        )[0].cpu().numpy()
        rgb = np.asarray(image)
        capture_entry: dict[str, dict[str, object]] = {}

        for category, ids in category_ids.items():
            raw_mask = np.isin(segmentation, ids)
            alpha = clean_mask(raw_mask, category)
            rgba = np.dstack((rgb, alpha))
            output = outputs[category]
            output.parent.mkdir(parents=True, exist_ok=True)
            Image.fromarray(rgba, "RGBA").save(output, optimize=True)
            capture_entry[category] = {
                "path": output.relative_to(PROJECT_ROOT).as_posix(),
                "coverage": round(float((alpha > 0).mean() * 100), 2),
            }

        manifest[f"{place}/{source.name}"] = capture_entry
        coverages = ", ".join(
            f"{name}={entry['coverage']}%" for name, entry in capture_entry.items()
        )
        print(f"[{item_index}/{len(sources)}] {place}/{source.name}: {coverages}", flush=True)

    manifest_path = CAPTURE_ROOT / "semantic_layers_manifest.json"
    previous = {}
    if manifest_path.exists():
        previous = json.loads(manifest_path.read_text(encoding="utf-8"))
    previous.update(manifest)
    manifest_path.write_text(
        json.dumps(previous, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Manifest: {manifest_path}", flush=True)


if __name__ == "__main__":
    main()
