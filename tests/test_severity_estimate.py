"""The historical segmentation prototype cannot issue a new severity estimate."""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).absolute().parents[1]
sys.path.insert(0, str(ROOT / 'inference'))
from severity import estimate


class SeverityEstimateTests(unittest.TestCase):
    def test_all_diagnoses_stay_unassessed_even_when_legacy_weights_exist(self):
        assets = ROOT / 'oryzatix_app/assets/models'
        for disease in ('blb', 'blast', 'brown_spot', 'sheath_blight', 'tungro', 'healthy', 'unknown'):
            with self.subTest(disease=disease):
                self.assertIsNone(estimate(assets, None, disease, self.fail))


if __name__ == '__main__':
    unittest.main()
