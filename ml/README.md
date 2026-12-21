# ML & Coordinate Precision Research (Pilot)

## Notebook
- [`ml/artifact_classifier_pilot.ipynb`](./artifact_classifier_pilot.ipynb)

## Scope & Limitations
- **Pilot dataset:** 32 historical NASA photographs (`public/images`) + 29 3D GLB models (`public/models/artifacts`) across 6 target classes (`lander`, `rover`, `instrument`, `module`, `other`, `unknown`). Because per-class counts are below 100, results are framed as a pilot study.
- **UI integration:** The `/submit` route includes a **"Classify photo"** button with an explicit human-confirmation checkbox; predictions are stored in `submissions.ml_prediction` without personal data.
- **Reproducibility:** Fixed `SEED=42`, stratified 70/15/15 split, `mobilenetv3_small_100`, `AdamW` + cosine schedule, early stopping (`patience=4`).
