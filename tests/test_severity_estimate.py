"""Category and fail-closed checks; these do not measure agronomic accuracy."""
import os
import sys
import unittest
from pathlib import Path
import numpy as np

sys.path.insert(0, os.path.abspath('inference'))
from severity import category, estimate, measure


def pixels(affected, leaf=1000):
    mask = np.zeros(224 * 224, dtype=np.uint8)
    mask[:leaf] = 1
    mask[:affected] = 2
    return np.eye(3, dtype=np.float32)[mask].reshape(1, 224, 224, 3)


class SeverityEstimateTests(unittest.TestCase):
    def test_category_boundaries(self):
        for affected, expected in ((250, 'mild'), (251, 'moderate'), (600, 'moderate'), (601, 'severe')):
            self.assertEqual(category(pixels(affected)), expected)

    def test_malformed_masks_are_rejected(self):
        for data in (None, np.zeros((1, 3)), pixels(250) * np.nan, pixels(250) * 2):
            self.assertIsNone(category(data))

    def test_every_valid_mask_gets_a_level(self):
        # No visible lesions, or almost no leaf, still gives a result instead of "Not assessed".
        for data, expected in ((pixels(0), ('mild', 0.0)), (pixels(1, 10), ('mild', 10.0)),
                               (pixels(0, 0), ('mild', 0.0))):
            self.assertEqual(measure(data), expected)

    def test_unclear_pixels_no_longer_block_a_boundary_level(self):
        for affected, expected in ((100, 'mild'), (250, 'mild'), (600, 'moderate'), (800, 'severe')):
            with self.subTest(affected=affected):
                mask = pixels(affected)
                mask.reshape(-1, 3)[1000:1100] = [0.25, 0.25, 0.5]
                self.assertEqual(category(mask), expected)

    def test_healthy_never_invokes_severity(self):
        self.assertIsNone(estimate(Path('.'), pixels(0), 'healthy', lambda *args: self.fail('Must not run')))

    def test_result_contains_category_percentage_and_provenance(self):
        result = estimate(Path('oryzatix_app/assets/models'), pixels(120), 'blast', lambda *args: pixels(120))
        self.assertEqual(result, {'level': 'mild', 'percentage': 12.0, 'source': 'model_estimated',
                                  'version': 'severity_experimental_v1'})

    def test_percentage_always_falls_inside_its_level(self):
        for affected, expected in ((1, 0.1), (250, 25.0), (251, 25.1), (600, 60.0), (601, 60.1), (1000, 100.0)):
            level, percent = measure(pixels(affected))
            self.assertEqual(percent, expected)
            self.assertEqual(level, 'mild' if percent <= 25 else 'moderate' if percent <= 60 else 'severe')


if __name__ == '__main__':
    unittest.main()
