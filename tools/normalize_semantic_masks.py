#!/usr/bin/env python3
"""Make the three curated semantic layers visually exclusive.

Life Traces has priority over Commerce where the two overlap, and both object
layers take priority over Architecture. Source RGB pixels and image dimensions
are preserved; only PNG alpha masks are adjusted.
"""

from pathlib import Path

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[1] / "captures" / "selected"


for place in ("xintiandi", "tianzifang", "bugaoli"):
    place_dir = ROOT / place
    for source in sorted(place_dir.glob("*.jpg")):
        paths = {
            category: place_dir / "layers" / category / f"{source.stem}.png"
            for category in ("architecture", "commerce", "life_traces")
        }
        if not all(path.exists() for path in paths.values()):
            continue

        rgb = np.asarray(Image.open(source).convert("RGB"))
        alpha = {
            category: np.asarray(Image.open(path).convert("RGBA"))[:, :, 3].copy()
            for category, path in paths.items()
        }

        life = alpha["life_traces"] > 0
        commerce = (alpha["commerce"] > 0) & ~life
        architecture = (alpha["architecture"] > 0) & ~life & ~commerce

        for category, mask in (
            ("architecture", architecture),
            ("commerce", commerce),
            ("life_traces", life),
        ):
            result = np.dstack((rgb, mask.astype(np.uint8) * 255))
            Image.fromarray(result, "RGBA").save(paths[category], optimize=True)
