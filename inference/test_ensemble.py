"""Checks for exposure correction and the three-model decision."""
import unittest

import numpy as np
from PIL import Image
from predict_scan import classify, correct_exposure, laplacian_variance

LABELS = [{'index': 0, 'key': 'healthy', 'name': 'Healthy'}, {'index': 1, 'key': 'blast', 'name': 'Leaf Blast'},
          {'index': 2, 'key': 'not_rice_leaf', 'name': 'Not a Rice Leaf'}]
POLICY = {'rice_leaf': {'threshold': .5, 'operating_point_available': True}, 'blur': {'threshold': 0},
          'disease': {'thresholds': {'healthy': .4, 'blast': .4}}}
PHOTO = Image.fromarray(np.random.default_rng(1).integers(0, 256, (224, 224, 3), dtype=np.uint8))


def decide(primary, extra, policy=POLICY):
    ensemble = {'labels': LABELS + [{'index': 3, 'key': 'leaf_scald'}], 'minimum_confidence': .55,
                'maximum_outside_probability': .5, 'classify_views': lambda pixels, turns: np.array(extra)}
    return classify(PHOTO, LABELS, policy, lambda pixels: np.ones((1, 1)),
                    lambda pixels, turns: np.array([primary]), ensemble)


class EnsembleTests(unittest.TestCase):
    def test_only_dark_photos_are_brightened(self):
        self.assertIs(correct_exposure(PHOTO), PHOTO)
        dark = PHOTO.point(lambda value: value * .35)
        self.assertGreater(laplacian_variance(correct_exposure(dark)), 4 * laplacian_variance(dark))

    def test_unsupported_condition_is_not_given_a_supported_diagnosis(self):
        result = decide([0, 1, 0], [0, .1, 0, .9])
        self.assertEqual((result['status'], result['reason']), ('uncertain_prediction', 'outside_supported_diseases'))

    def test_disabled_class_is_never_diagnosed(self):
        disabled = {**POLICY, 'disease': {'thresholds': {'healthy': .4, 'blast': None}}}
        result = decide([0, 1, 0], [0, 1, 0, 0], disabled)
        self.assertEqual(result['status'], 'uncertain_prediction')

    def test_agreement_diagnoses_and_conflict_abstains(self):
        self.assertEqual(decide([.1, .9, 0], [.1, .9, 0, 0])['diagnosis']['disease_key'], 'blast')
        self.assertEqual(decide([0, 1, 0], [1, 0, 0, 0])['status'], 'uncertain_prediction')


if __name__ == '__main__':
    unittest.main()
