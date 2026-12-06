#!/usr/bin/env python3
"""Estimate severity for photos of scans saved before the percentage existed.

Reads a JSON list of {"id", "path", "disease_key"} on stdin and prints a JSON list of
{"id", "level", "percentage"} for the photos the experimental model could score.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from predict_scan import IMAGE_SIZE, load_rgb, one_scan_at_a_time, run_model
from severity import estimate

MODELS = Path(__file__).absolute().parents[1] / 'oryzatix_app/assets/models'


def main() -> int:
    results = []
    for item in json.load(sys.stdin):
        try:
            # Same input as a live scan: the photo as loaded, stretched to the model size.
            image = load_rgb(Path(item['path'])).resize((IMAGE_SIZE, IMAGE_SIZE), Image.Resampling.BILINEAR)
            with one_scan_at_a_time():
                result = estimate(MODELS, np.asarray(image, dtype=np.float32)[None, ...], item['disease_key'], run_model)
        except Exception as error:  # one unreadable photo must not stop the others
            print(f"Scan {item.get('id')}: {error}", file=sys.stderr)
            continue
        if result:
            results.append({'id': item['id'], 'level': result['level'], 'percentage': result['percentage']})
    print(json.dumps(results))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
