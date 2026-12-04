# Train and run the Oryzatix scan models

## Three-model server scanner, December 3, 2026

The server averages the MobileNetV2 classifier with the MobileNetV3Large and EfficientNetB2 benchmark models in `inference/models`. The two extra models also know leaf scald, narrow brown spot, neck blast and rice hispa. A photo is withheld when they give at least 0.5 probability to anything outside the six supported results, or when the averaged winner is below 0.55. Underexposed photos are brightened first, because the blur score drops with brightness. `ensemble.json` pins every model by SHA-256. Re-select the policy after replacing any model.

The policy was chosen on 397 validation photos with no known link to the MobileNetV2 training data, then run once on the matching test photos:

| Test photos | Before | After |
|---|---|---|
| 113 supported: correct / wrong | 98 / 1 | 100 / 4 |
| 113 supported, darkened to 55%: correct / wrong | 46 / 2 | 99 / 3 |
| 83 unsupported conditions: wrongly diagnosed | 52 | 1 |
| 21 other scenes and plants: wrongly diagnosed | 0 | 0 |

Darkening was synthetic, and no new field photos were collected. The Flutter on-device scanner and `offline-scanner.js` still use MobileNetV2 alone.

## Automatic severity preparation

The current disease classifier does not predict affected leaf area. The separate
[severity training setup](severity/README.md) includes a local mask annotation tool,
reviewed-data validation, and a MobileNetV2 segmentation trainer with TFLite export
and held-out evaluation. No trained severity model is available yet; reviewed leaf
and affected-region masks are required before training and deployment.

## Scanner orientation upgrade — October 31, 2026

The server now averages the disease model's probabilities over the original image and its 90°, 180°, and 270° rotations. Each view contains the entire leaf image. The interpreter is reused across views. The rice/non-rice and focus gates still run before disease classification. This costs four disease-model invocations per scan instead of one.

The four-view policy was selected on the existing validation split, with class thresholds calibrated there to at least 95% empirical precision and at least 20 accepted examples. The existing frozen test split was then evaluated once. On its 1,074 images, classification accuracy rose from 94.79% to 96.09%; on the 599 rice images alone, it rose from 90.65% to 92.99%. Leaf Blast recall rose from 75.64% to 84.62% (78 images), and Brown Spot recall rose from 89.02% to 90.24% (164 images).

Thresholded disease acceptance increased from 486 to 533 test images, with 472 versus 514 correct accepted results. Precision among accepted results decreased from 97.12% to 96.44%. These are classifier measurements before the rice/focus gates and reference-match fallback, not end-to-end field accuracy. Existing limitations around limited scene negatives, synthetic blur, and dataset representativeness still apply. Scores are model probabilities, not calibrated guarantees of correctness.

The reproducible report is in `training/reports/scanner-orientations-2026-10-31/evaluation.json`. Model and manifest SHA-256 identifiers record the exact inputs. Reproduce calibration with:

```powershell
.\.venv-training\Scripts\python.exe training/calibrate_scan_orientations.py --manifest outputs/brown-spot-retraining-2026-10-23/candidate-01/training_manifest.csv --output outputs/scanner-orientation-candidate
```

For the November 4 classifier, a diagnosis requires three of four full-image rotations to vote for the mean-probability winner as well as meeting that class’s calibrated confidence threshold. A split vote returns an uncertain prediction. The calibration script compares this majority rule on validation and reports its coverage and accepted precision on the held-out split. Files that omit `minimum_orientation_votes` retain their prior confidence-only decision.

On the frozen 4,263-image test split for model `d15fbacd`, the class thresholds alone accepted 3,711 predictions, including 105 errors. Adding the vote requirement accepted 3,646, including 75 errors. Correctness among accepted predictions rose from 97.17% to 97.94%. The scanner withheld 35 additional correct predictions along with 30 incorrect ones. These figures evaluate the disease classifier on the existing dataset. Field performance and severity accuracy need separate evaluation.

The command writes candidate thresholds without deploying them. Only use four-view thresholds with the same disease model; server inference rejects a mismatched model hash. After retraining, recalibrate before replacing model assets. Legacy threshold files without `orientation_views` retain single-view behavior.

Oryzatix uses two separate MobileNetV2 models during server-side scans: a binary rice-leaf versus non-rice-image validator, followed by the existing disease classifier. The disease classifier is not treated as a non-rice rejection model. The scan pipeline also applies an image-focus check and rejects malformed probabilities or predictions below validation-derived class thresholds.

The disease training workflow trains a seven-class rice-leaf classifier, evaluates it on a held-out test split, and exports Keras and TensorFlow Lite models. It uses exact SHA-256 deduplication, excludes identical images assigned to different labels, and writes a deterministic 70/15/15 class-stratified manifest. Offline images inside an `Augmented` subfolder are excluded before splitting to prevent near-duplicate leakage; online augmentation is applied to training batches instead. Files under the Brown Spot folder whose filename or subfolder explicitly identifies Leaf Blast are excluded from Brown Spot and listed with excluded augmented images in `dataset_exclusions.csv`; Leaf Blast images belong in the dedicated `leaf_blast` folder. It does not move or rewrite source images.

The rice-leaf folders are Bacterial Leaf Blight, Brown Spot, Healthy Rice Leaf, Sheath Blight, Tungro, and `leaf_blast`. `Not Rice Leaf` is the negative class and may contain any number of nested folders, such as `people`, `objects`, and `other_plants`.

Negative images must clearly show something other than a rice leaf. The local `Not Rice Leaf/other_plants` folder can contain the PlantVillage apple-leaf subset; it is licensed CC BY 4.0 and should be attributed to Derya Birant. The subset was collected under controlled conditions, so add field photos of non-rice plants before relying on this class for field use. Keep people, objects, and plant examples varied, and avoid placing rice leaves in the negative folder.

## Windows setup

### Combined local and Kaggle retraining

The optional `--kaggle-root` reads the downloaded dataset in place, alongside
the seven existing project class folders. Point it to the directory containing
`train` and `test`, not the download's top-level directory:

```powershell
.\.venv-training\Scripts\python.exe training/train_mobilenet.py train --kaggle-root datasets/kaggle/rice-leaf-diseases-detection/Rice_Leaf_Diease/Rice_Leaf_Diease --output-dir outputs/kaggle-retraining-candidate
```

Only bacterial leaf blight, brown spot, healthy, leaf blast, sheath blight, and
tungro are imported from Kaggle. Not Rice Leaf comes from the existing local
folder. Leaf Scald, Neck Blast, Rice Hispa, and Narrow Brown Leaf Spot are not
imported. The separate `Rice_Leaf_AUG` tree is not read; training augmentation
is applied online instead.

Kaggle test images are reserved for evaluation, including any byte-identical
copies in the local or Kaggle training folders. Remaining unique images are
split 70/15/15; the test report covers that local holdout plus the reserved
Kaggle test images. Exact duplicates are deduplicated globally and conflicting
labels are excluded. This does not detect visually similar or recompressed
copies, so test results do not establish independent field accuracy.

Use a candidate output directory as above to retain the deployed model. Review
evaluation and recalibrate scanner thresholds before deploying a new model.

Use 64-bit Python 3.9 or newer. TensorFlow 2.20 supports the system Python 3.9 currently available on this machine; TensorFlow 2.21 no longer supports Python 3.9. The package installs CPU support on native Windows. Create and activate a project-local virtual environment, then install the optional training dependencies:

```powershell
py -3.9 -m venv .venv-training
.\.venv-training\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements-training.txt
```

Train the disease classifier and export its evaluation report and TFLite model:

```powershell
python training\train_mobilenet.py train
```

Classify an image with the resulting TFLite model:

```powershell
python training\train_mobilenet.py predict "D:\path\to\rice-leaf.jpg"
```

The model expects a 224×224 RGB image with pixel values in the 0–255 range; the model itself performs MobileNetV2 preprocessing. The `confidence` field is the winning class probability, not an estimate of lesion severity. Predictions below 0.55 are marked `needs_review`. A confident `not_rice_leaf` prediction is returned as an unsupported-image result and is not saved as a disease scan.

Train the separate rice-leaf validator after adding or changing either the rice or negative-image folders:

```powershell
python training\train_rice_leaf_validator.py
```

The validator trainer includes one person photo and the available bookstore scene as negative training examples; it reserves the second person photo for validation. It calibrates its rice/non-rice threshold, blur cutoff, and disease-class confidence cutoffs from validation data and actual exported TFLite outputs. `--calibrate-only` recalculates those reports from the current model artifacts without retraining. A class with no validated threshold is not auto-diagnosed.

Training writes models, labels, split manifests, and reports under `storage/app/models`. The binary validator and calibration JSON are copied into `oryzatix_app/assets/models`, which is also used by the server pipeline. Review `scan_validation_thresholds.json` and the test report after each training run.

Update 2026-12-04: a phone scan of a banana/taro garden was accepted as rice (validator score 0.99998) and diagnosed as Sheath Blight. The negatives were almost all PlantVillage apple leaves on plain backgrounds, so outdoor vegetation looked like rice. The validator was retrained with 4,050 outdoor field photos added to `Not Rice Leaf/other_plants/deepweeds` (450 per DeepWeeds class, seed 29). DeepWeeds images are licensed CC BY 4.0: A. Olsen et al., "DeepWeeds: A Multiclass Weed Species Image Dataset for Deep Learning", Scientific Reports 9, 2058 (2019), https://doi.org/10.1038/s41598-018-38343-3. On the held-out test split the previous validator accepted 482 of 1,082 non-rice plant photos; the new one accepts none and still accepts all 710 rice photos. The garden photo now scores 0.248. The cutoff is fixed at 0.9 (validation: non-rice at most 0.0013, rice at least 0.982) to leave margin for scenes unlike DeepWeeds. Disease and blur thresholds were not recalibrated. DeepWeeds is from Australian rangeland, so field photos of local non-rice crops (banana, taro, corn, grasses) are still the best next addition.

Current workspace limitation: the training split contains 1 person image and 1 bookstore scene; validation contains a second person image and a keyboard photo cropped from an actual scanner false positive. The keyboard example is held out from training and used to calibrate the rice/non-rice cutoff. This provides one object challenge case, not evidence that all objects will be rejected. The non-rice-leaf test split contains PlantVillage apple leaves captured under controlled conditions. The blur check has been calibrated with synthetic blur, because there is no independently labeled real blurry-photo set. These results do not establish reliable rejection of every possible plant, object, person, or photo condition. Add varied, labeled field negatives and real blurry examples, retrain, and evaluate them on a separately held-out scene test set before relying on broad field rejection. The source folders are imbalanced, and this workflow does not create a separate lesion-area severity model.
