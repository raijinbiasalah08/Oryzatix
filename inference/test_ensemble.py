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


def decide(primary, extra):
    ensemble = {'labels': LABELS + [{'index': 3, 'key': 'leaf_scald'}], 'minimum_confidence': .55,
                'maximum_outside_probability': .5, 'classify_views': lambda pixels, turns: np.array(extra)}
    return classify(PHOTO, LABELS, POLICY, lambda pixels: np.ones((1, 1)),
                    lambda pixels, turns: np.array([primary]), ensemble)


class EnsembleTests(unittest.TestCase):
    def test_only_dark_photos_are_brightened(self):
        self.assertIs(correct_exposure(PHOTO), PHOTO)
        dark = PHOTO.point(lambda value: value * .35)
        self.assertGreater(laplacian_variance(correct_exposure(dark)), 4 * laplacian_variance(dark))

    def test_unsupported_condition_is_not_given_a_supported_diagnosis(self):
        result = decide([0, 1, 0], [0, .1, 0, .9])
        self.assertEqual((result['status'], result['reason']), ('uncertain_prediction', 'outside_supported_diseases'))

    def test_agreement_diagnoses_and_conflict_abstains(self):
        self.assertEqual(decide([.1, .9, 0], [.1, .9, 0, 0])['diagnosis']['disease_key'], 'blast')
        self.assertEqual(decide([0, 1, 0], [1, 0, 0, 0])['status'], 'uncertain_prediction')

    def test_replacing_ensemble_answers_alone(self):
        def primary(pixels, turns):
            raise AssertionError('primary model must not run')
        ensemble = {'labels': LABELS + [{'index': 3, 'key': 'leaf_scald'}], 'minimum_confidence': .55,
                    'replaces_primary': True, 'orientation_views': 1}
        def run(extra, policy=POLICY):
            return classify(PHOTO, LABELS, policy, lambda pixels: np.ones((1, 1)), primary,
                            {**ensemble, 'classify_views': lambda pixels, turns: np.array(extra)})
        disabled = {**POLICY, 'disease': {'thresholds': {'healthy': .4, 'blast': None}}}
        self.assertEqual(run([0, 1, 0, 0], disabled)['reason'], 'outside_supported_diseases')
        self.assertEqual(run([.1, .8, .05, .05])['diagnosis']['disease_key'], 'blast')
        self.assertEqual(run([.3, .5, .1, .1])['reason'], 'disease_confidence_below_validation_threshold')
        self.assertEqual((run([0, .1, 0, .9])['reason'], run([0, .1, 0, .9])['diagnosis']['disease_key']),
                         ('outside_supported_diseases', 'leaf_scald'))
        self.assertEqual(run([0, .1, .9, 0])['reason'], 'classifiers_disagree')


if __name__ == '__main__':
    unittest.main()
