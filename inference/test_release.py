import json
import tempfile
import unittest
from pathlib import Path

from release import digest, ordered_labels, read_candidate, resolve_release


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.directory = self.root / "test_v1"
        self.directory.mkdir()
        catalog = [{"index": 0, "key": "healthy"}, {"index": 1, "key": "not_rice_leaf"}]
        (self.root / "class_labels.json").write_text(json.dumps(catalog))
        (self.root / "rice_leaf_validator.tflite").write_bytes(b"gate")
        (self.root / "scan_validation_thresholds.json").write_text('{"blur": {}, "rice_leaf": {}}')
        (self.directory / "disease.tflite").write_bytes(b"model")
        self.labels = catalog + [{"index": 2, "key": "extra"}]
        self.policy = dict(temperature_embedded=True, orientation_views=1, minimum_orientation_votes=0,
                           model_sha256=digest(b"model"), thresholds=dict(healthy=0.95, not_rice_leaf=None, extra=0.9))
        self.write_bundle()

    def write_bundle(self):
        labels = json.dumps(self.labels).encode()
        policy = json.dumps(self.policy).encode()
        (self.directory / "class_labels.json").write_bytes(labels)
        (self.directory / "calibration.json").write_bytes(policy)
        metadata = dict(schema_version=1, version="test_v1", architecture="fixture", input_size=224,
                        model_sha256=digest(b"model"), labels_sha256=digest(labels), calibration_sha256=digest(policy))
        (self.directory / "metadata.json").write_text(json.dumps(metadata))

    def test_staged_extra_classes_abstain_and_catalog_keeps_indices(self):
        pin = read_candidate(self.directory, self.root)[-1]
        model, _, labels, policy, _ = resolve_release("test_v1@" + pin, self.root, self.root)
        self.assertEqual(model, b"model")
        self.assertEqual(len(labels), 3)
        self.assertEqual(policy["disease"]["thresholds"], dict(healthy=.95, not_rice_leaf=None, extra=None))
        (self.root / "rice_leaf_validator.tflite").write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "pin"):
            resolve_release("test_v1@" + pin, self.root, self.root)

    def test_corrupt_assets_and_reordered_labels_are_refused(self):
        (self.directory / "calibration.json").write_text("{}")
        with self.assertRaisesRegex(ValueError, "checksum"):
            read_candidate(self.directory, self.root)
        self.labels[0]["key"], self.labels[1]["key"] = self.labels[1]["key"], self.labels[0]["key"]
        self.write_bundle()
        with self.assertRaisesRegex(ValueError, "reordered"):
            read_candidate(self.directory, self.root)

    def test_invalid_identifiers_and_duplicate_keys(self):
        with self.assertRaisesRegex(ValueError, "identifier"):
            resolve_release("../foreign@" + "0" * 64, self.root, self.root)
        with self.assertRaisesRegex(ValueError, "label map"):
            ordered_labels([dict(index=0, key="same"), dict(index=1, key="same")])
