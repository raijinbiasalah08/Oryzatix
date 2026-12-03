"""Check a locally staged, immutable classifier release before loading it."""
import argparse
import hashlib
import json
import re
import stat
from pathlib import Path


ROOT = Path(__file__).absolute().parents[1]
ASSETS = ROOT / "oryzatix_app/assets/models"
RELEASES = ROOT / "storage/app/scanner-releases"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def ordered_labels(labels):
    labels = sorted(labels, key=lambda row: row["index"])
    if (not labels or any(type(row["index"]) is not int or row["index"] != i
                          or not isinstance(row.get("key"), str) or not row["key"]
                          for i, row in enumerate(labels))
            or len({row["key"] for row in labels}) != len(labels)):
        raise ValueError("Invalid classifier label map.")
    return labels


def read_candidate(directory, assets, expected_pin=None):
    """Bind the classifier, mapping, calibration and existing two gates to a deployment pin."""
    metadata_bytes = (directory / "metadata.json").read_bytes()
    metadata = json.loads(metadata_bytes)
    gate = (assets / "rice_leaf_validator.tflite").read_bytes()
    policy = (assets / "scan_validation_thresholds.json").read_bytes()
    catalog = (assets / "class_labels.json").read_bytes()
    pin = digest("".join(digest(b) for b in (metadata_bytes, gate, policy, catalog)).encode("ascii"))
    if expected_pin is not None and expected_pin != pin:
        raise ValueError("Scanner release or its gate assets differ from the deployment pin.")
    if metadata["schema_version"] != 1 or metadata["input_size"] != 224:
        raise ValueError("Unsupported classifier release contract.")

    def verified(filename, field):
        data = (directory / filename).read_bytes()
        if digest(data) != metadata[field]:
            raise ValueError(f"Release checksum mismatch for {filename}.")
        return data

    model = verified("disease.tflite", "model_sha256")
    labels = ordered_labels(json.loads(verified("class_labels.json", "labels_sha256")))
    calibration = json.loads(verified("calibration.json", "calibration_sha256"))
    product_labels = ordered_labels(json.loads(catalog))
    keys = [row["key"] for row in labels]
    catalog_keys = [row["key"] for row in product_labels]
    if keys[:len(catalog_keys)] != catalog_keys:
        raise ValueError("Candidate reordered or omitted a deployed label.")
    if (calibration.get("model_sha256") != metadata["model_sha256"]
            or calibration.get("temperature_embedded") is not True
            or calibration.get("orientation_views") != 1
            or calibration.get("minimum_orientation_votes") != 0
            or set(calibration["thresholds"]) != set(keys)):
        raise ValueError("Candidate calibration does not match the single-view export.")
    thresholds = json.loads(policy)
    thresholds["disease"] = dict(calibration)
    thresholds["disease"]["thresholds"] = {
        key: cutoff if key in catalog_keys else None
        for key, cutoff in calibration["thresholds"].items()
    }
    return model, gate, labels, thresholds, metadata, pin


def resolve_release(selector, assets=ASSETS, release_root=RELEASES):
    match = re.fullmatch(r"([A-Za-z0-9][A-Za-z0-9_-]{0,95})@([a-f0-9]{64})", selector)
    if not match:
        raise ValueError("Invalid configured scanner release identifier or SHA-256 pin.")
    version, pin = match.groups()
    directory = release_root / version
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError("Release must be an ordinary directory inside the server release store.")
    model, gate, labels, thresholds, metadata, _ = read_candidate(directory, assets, pin)
    if metadata["version"] != version:
        raise ValueError("Release version does not match its directory.")
    return model, gate, labels, thresholds, metadata


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    model, gate, labels, policy, meta, pin = read_candidate(args.directory, ASSETS)
    from predict_scan import load_model, invoke_model
    import numpy as np
    pixels = np.zeros((1, 224, 224, 3), dtype=np.float32)
    invoke_model(load_model(gate), pixels, (1, 1))
    from predict_scan import disease_views
    disease_views(load_model(model), pixels, len(labels))
    print(f"{meta['version']}@{pin}")
