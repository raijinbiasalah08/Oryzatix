#!/usr/bin/env python3
"""Run the Oryzatix quality gate, rice-leaf validator, and disease model for one image."""

from __future__ import annotations

import contextlib
import json
import hashlib
import os
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from release import ordered_labels, resolve_release
try:
    from ai_edge_litert.interpreter import Interpreter
except ImportError:  # Local training environments may have TensorFlow but not LiteRT.
    import tensorflow as tf

    Interpreter = tf.lite.Interpreter


IMAGE_SIZE = 224
ENSEMBLE = Path(__file__).absolute().parent / 'models'


def load_rgb(image_path: Path) -> Image.Image:
    with Image.open(image_path) as source:
        return ImageOps.exif_transpose(source).convert("RGB")


def laplacian_variance(image: Image.Image) -> float:
    gray = np.asarray(
        image.convert("L").resize((IMAGE_SIZE, IMAGE_SIZE), Image.Resampling.BILINEAR),
        dtype=np.float32,
    )
    center = gray[1:-1, 1:-1]
    laplacian = (
        gray[:-2, 1:-1] + gray[2:, 1:-1] + gray[1:-1, :-2]
        + gray[1:-1, 2:] - 4.0 * center
    )
    return float(np.var(laplacian))


def correct_exposure(image: Image.Image) -> Image.Image:
    """Brighten underexposed photos so darkness is not mistaken for blur; leave others untouched."""
    small = np.asarray(image.resize((IMAGE_SIZE, IMAGE_SIZE), Image.Resampling.BILINEAR), dtype=np.float32)
    highlight = float(np.percentile(small @ np.array([.299, .587, .114], dtype=np.float32), 99))
    if highlight >= 160:
        return image
    gain = min(3.0, 220 / max(highlight, 1.0))
    return image.point([min(255, int(value * gain)) for value in range(256)] * 3)


def load_ensemble(directory: Path, primary: bytes, labels: list) -> dict:
    """Load the extra disease models, which also know conditions outside the product catalog."""
    config = json.loads((directory / 'ensemble.json').read_text(encoding='utf-8'))
    if hashlib.sha256(primary).hexdigest() != config['primary_sha256']:
        raise ValueError('Ensemble was selected for a different primary disease model.')
    all_labels = ordered_labels(json.loads((directory / 'class_labels.json').read_text(encoding='utf-8')))
    if ([row['key'] for row in all_labels[:len(labels)]] != [row['key'] for row in labels]
            or labels[-1]['key'] != 'not_rice_leaf'):
        raise ValueError('Ensemble label order differs from the primary model.')
    models = []
    for entry in config['models']:
        data = (directory / entry['file']).read_bytes()
        if hashlib.sha256(data).hexdigest() != entry['sha256']:
            raise ValueError(f"Ensemble checksum mismatch for {entry['file']}.")
        models.append(data)
    return {**config, 'labels': all_labels, 'classify_views': lambda pixels, rotations: np.mean(
        [disease_views(load_model(data), pixels, len(all_labels), rotations).mean(axis=0) for data in models], axis=0)}


def load_model(model_path):
    if isinstance(model_path, bytes):
        interpreter = Interpreter(model_content=model_path, num_threads=2)
    else:
        interpreter = Interpreter(model_path=str(model_path), num_threads=2)
    interpreter.allocate_tensors()
    inputs = interpreter.get_input_details()
    outputs = interpreter.get_output_details()
    if len(inputs) != 1 or len(outputs) != 1:
        raise ValueError("Unexpected scanner tensor count.")
    input_detail = inputs[0]
    output_detail = outputs[0]
    if tuple(input_detail["shape"]) != (1, IMAGE_SIZE, IMAGE_SIZE, 3):
        raise ValueError("Unexpected scanner input shape.")
    if input_detail["dtype"] != np.float32 or output_detail["dtype"] != np.float32:
        raise ValueError("Unexpected scanner tensor dtype.")
    return interpreter, input_detail, output_detail


def invoke_model(model, pixels: np.ndarray, expected_shape: tuple[int, ...]) -> np.ndarray:
    interpreter, input_detail, output_detail = model
    interpreter.set_tensor(input_detail["index"], np.ascontiguousarray(pixels, dtype=np.float32))
    interpreter.invoke()
    result = np.asarray(interpreter.get_tensor(output_detail["index"]), dtype=np.float32)
    if result.shape != expected_shape or not np.isfinite(result).all():
        raise ValueError("Model returned invalid output shape or values.")
    return result


def run_model(model_path: Path, pixels: np.ndarray, expected_shape: tuple[int, ...]) -> np.ndarray:
    return invoke_model(load_model(model_path), pixels, expected_shape)


def disease_views(model, pixels: np.ndarray, class_count: int, rotations: int = 1) -> np.ndarray:
    """Average identical full-image views; never crop away disease symptoms."""
    if rotations not in (1, 4):
        raise ValueError("Supported orientation counts are 1 and 4.")
    views = [invoke_model(model, np.rot90(pixels, k, axes=(1, 2)), (1, class_count))[0]
             for k in range(rotations)]
    views = np.asarray(views)
    if (not np.isfinite(views).all() or np.any(views < 0) or np.any(views > 1)
            or not np.allclose(views.sum(axis=1), 1.0, rtol=0.0, atol=0.02)):
        raise ValueError("Disease model returned invalid probabilities for an orientation.")
    return views


def make_result(
    status: str,
    reason: str,
    rice_probability: float | None,
    rice_threshold: float,
    focus_score: float,
    blur_threshold: float,
    diagnosis: dict[str, object] | None = None,
) -> dict[str, object]:
    return {
        "schema_version": 1,
        "status": status,
        "reason": reason,
        "rice_leaf_validated": status in {"diagnosed", "uncertain_prediction"},
        "validation": {
            "classifier": "rice_leaf_validator_v1",
            "rice_leaf": status in {"diagnosed", "uncertain_prediction"},
            "rice_leaf_probability": rice_probability,
            "rice_leaf_threshold": rice_threshold,
        },
        "quality": {
            "status": "passed" if focus_score >= blur_threshold else "blurry",
            "laplacian_variance": focus_score,
            "minimum_laplacian_variance": blur_threshold,
        },
        "diagnosis": diagnosis,
    }


def classify(image, labels, thresholds, validate_rice, classify_views, ensemble=None):
    """Run the scanner gates in production order; callbacks can reuse interpreters in batch evaluation."""
    rice_gate = thresholds["rice_leaf"]
    blur_gate = thresholds["blur"]
    disease_gate = thresholds["disease"]["thresholds"]
    rice_threshold = float(rice_gate["threshold"])
    blur_threshold = float(blur_gate["threshold"])
    if not rice_gate.get("operating_point_available"):
        raise ValueError("Rice-leaf validator has no accepting operating point from validation data.")
    if not (0.0 <= rice_threshold <= 1.0) or not np.isfinite(blur_threshold) or blur_threshold < 0:
        raise ValueError("Calibrated validation thresholds are invalid.")
    for value in disease_gate.values():
        if value is not None and not 0.0 <= float(value) <= 1.0:
            raise ValueError("Calibrated disease threshold is invalid.")

    if ensemble:
        image = correct_exposure(image)
    focus_score = laplacian_variance(image)
    if not np.isfinite(focus_score):
        raise ValueError("Image quality metric is not finite.")
    if focus_score < blur_threshold:
        return make_result(
            "blurry_image", "image_quality_below_validation_threshold", None,
            rice_threshold, focus_score, blur_threshold,
        )

    resized = image.resize((IMAGE_SIZE, IMAGE_SIZE), Image.Resampling.BILINEAR)
    pixels = np.asarray(resized, dtype=np.float32)[None, ...]
    validator_probability = float(validate_rice(pixels)[0, 0])
    if not 0.0 <= validator_probability <= 1.0:
        raise ValueError("Rice-leaf validator returned a probability outside [0, 1].")
    if validator_probability < rice_threshold:
        return make_result(
            "not_rice_leaf", "rice_leaf_probability_below_validation_threshold",
            validator_probability, rice_threshold, focus_score, blur_threshold,
        )

    # A "replaces_primary" ensemble knows every label itself, so the primary model is not run.
    replace = bool(ensemble and ensemble.get('replaces_primary'))
    if replace:
        rotations, minimum_votes = ensemble.get('orientation_views', 1), 0
    else:
        rotations = thresholds["disease"].get("orientation_views", 1)
        minimum_votes = thresholds["disease"].get("minimum_orientation_votes", 0)
    if type(minimum_votes) is not int or not 0 <= minimum_votes <= rotations:
        raise ValueError("Invalid orientation vote requirement.")
    views = ensemble['classify_views'](pixels, rotations)[None] if replace else classify_views(pixels, rotations)
    probabilities = np.mean(views, axis=0)
    if np.any(probabilities < 0.0) or np.any(probabilities > 1.0):
        raise ValueError("Disease model probabilities fall outside [0, 1].")
    probability_sum = float(np.sum(probabilities))
    if not np.isclose(probability_sum, 1.0, rtol=0.0, atol=0.02):
        raise ValueError("Disease model probabilities do not sum to one.")

    outside = None
    if replace:
        labels = ensemble['labels']  # conditions outside the catalog have no threshold, so they abstain
        disease_gate = {key: ensemble['minimum_confidence'] for key, threshold in disease_gate.items()
                        if threshold is not None}
    elif ensemble:
        extra = ensemble['classify_views'](pixels, rotations)
        catalog = len(labels) - 1  # the last primary label is not_rice_leaf
        outside = float(extra[catalog:].sum())
        outside_key = ensemble['labels'][catalog + int(np.argmax(extra[catalog:]))]['key']
        probabilities = (probabilities[:catalog] + extra[:catalog]) / 2
        minimum_votes = 0  # averaging three models replaces the single-model vote
        disease_gate = {key: ensemble['minimum_confidence'] for key, threshold in disease_gate.items()
                        if threshold is not None}

    best_index = int(np.argmax(probabilities))
    label = labels[best_index]
    votes = int(np.count_nonzero(views.argmax(axis=1) == best_index))
    disease_key = label.get("key")
    confidence = float(probabilities[best_index])
    thresholds_by_class = disease_gate
    disease_threshold = thresholds_by_class.get(disease_key)

    if outside is not None and outside >= ensemble['maximum_outside_probability']:
        result = make_result(
            "uncertain_prediction",
            "classifiers_disagree" if outside_key == "not_rice_leaf" else "outside_supported_diseases",
            validator_probability, rice_threshold, focus_score, blur_threshold,
            {"disease_key": outside_key, "confidence": min(outside, 1.0), "minimum_confidence": None},
        )
    elif disease_key == "not_rice_leaf":
        result = make_result(
            "uncertain_prediction", "classifiers_disagree", validator_probability,
            rice_threshold, focus_score, blur_threshold,
            {"disease_key": disease_key, "confidence": confidence, "minimum_confidence": None},
        )
    elif disease_key not in thresholds_by_class or disease_threshold is None:
        result = make_result(
            "uncertain_prediction",
            "outside_supported_diseases" if replace else "no_validated_threshold_for_predicted_class",
            validator_probability,
            rice_threshold, focus_score, blur_threshold,
            {"disease_key": disease_key, "confidence": confidence, "minimum_confidence": None},
        )
    elif votes < minimum_votes:
        result = make_result(
            "uncertain_prediction", "orientation_disagreement", validator_probability,
            rice_threshold, focus_score, blur_threshold,
            {"disease_key": disease_key, "confidence": confidence, "minimum_confidence": float(disease_threshold)},
        )
    elif confidence < float(disease_threshold):
        result = make_result(
            "uncertain_prediction", "disease_confidence_below_validation_threshold", validator_probability,
            rice_threshold, focus_score, blur_threshold,
            {"disease_key": disease_key, "confidence": confidence, "minimum_confidence": float(disease_threshold)},
        )
    else:
        result = make_result(
            "diagnosed", "validated_prediction", validator_probability,
            rice_threshold, focus_score, blur_threshold,
            {"disease_key": disease_key, "name": label.get("name"), "confidence": confidence, "minimum_confidence": float(disease_threshold)},
        )
    result['diagnosis']['orientation_views'] = rotations
    result['diagnosis']['orientation_agreement'] = votes / rotations
    result['diagnosis']['score_description'] = 'Mean model probability across full-image orientations'
    result['severity'] = None
    return result


@contextlib.contextmanager
def one_scan_at_a_time():
    """Queue concurrent scans: each loads every disease model, and the server has little memory."""
    try:
        import fcntl
    except ImportError:  # Windows development machines
        yield
        return
    path = Path(tempfile.gettempdir()) / 'oryzatix-scan.lock'
    try:
        # Readable and writable by every account (the web server and start-up jobs differ).
        descriptor = os.open(path, os.O_RDWR | os.O_CREAT, 0o666)
    except OSError:
        descriptor = None  # the lock only saves memory; a scan must never fail because of it
    if descriptor is None:
        yield
        return
    try:
        try:
            os.fchmod(descriptor, 0o666)
        except OSError:
            pass  # another account created it; it already has the permissions it needs or we lock anyway
        fcntl.flock(descriptor, fcntl.LOCK_EX)
        yield
    finally:
        os.close(descriptor)


def main() -> int:
    if len(sys.argv) not in (6, 7):
        raise ValueError("Expected validator, disease model, labels, thresholds, image and optional release pin.")
    validator, disease, labels_path, thresholds_path, image_path = map(Path, sys.argv[1:6])
    metadata = ensemble = None
    if len(sys.argv) == 7:
        disease, validator, labels, thresholds, metadata = resolve_release(sys.argv[6], validator.parent)
    else:
        labels = ordered_labels(json.loads(labels_path.read_text(encoding="utf-8")))
        thresholds = json.loads(thresholds_path.read_text(encoding="utf-8"))
        expected = thresholds["disease"].get("model_sha256")
        if expected:
            disease = disease.read_bytes()
            if (ENSEMBLE / "ensemble.json").is_file():
                ensemble = load_ensemble(ENSEMBLE, disease, labels)
            if hashlib.sha256(disease).hexdigest() != expected:
                raise ValueError("Disease thresholds belong to a different model; recalibration is required.")
    image = load_rgb(image_path)
    with one_scan_at_a_time():
        result = classify(image, labels, thresholds,
                          lambda pixels: run_model(validator, pixels, (1, 1)),
                          lambda pixels, rotations: disease_views(load_model(disease), pixels, len(labels), rotations),
                          ensemble)
        if result["status"] == "diagnosed":
            try:
                from severity import estimate
                resized = image.resize((IMAGE_SIZE, IMAGE_SIZE), Image.Resampling.BILINEAR)
                result["severity"] = estimate(labels_path.parent, np.asarray(resized, dtype=np.float32)[None, ...],
                                              result["diagnosis"]["disease_key"], run_model)
            except Exception as error:
                print(f"Experimental severity unavailable: {error}", file=sys.stderr)
    if ensemble:
        result["model_version"] = ensemble["version"]
    if metadata:
        result["model_version"] = metadata["version"]
        result["architecture"] = metadata["architecture"]
        if result.get("diagnosis"):
            result["diagnosis"]["score_description"] = "Temperature-scaled class probability"
    print(json.dumps(result, allow_nan=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"Scan inference error: {error}", file=sys.stderr)
        raise SystemExit(1)
