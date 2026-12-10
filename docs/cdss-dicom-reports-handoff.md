# NeuroGuard — CDSS (A & B), DICOM Integration & Radiology Reports (HL7 `ORU^R01`)

This document summarizes the implementation of **CDSS-A**, **CDSS-B**, their integration with **DICOM**, the **Radiology Reports** module with **HL7 `ORU^R01`** EMR sync, and how to run and test the full system.

---

## 1. CDSS-A (MRI Protocol Verification) + DICOM Integration

CDSS-A checks whether the MRI sequences acquired for a study satisfy the clinical protocol for the order's indication.

### How it connects to DICOM
- **Sequence Classification ([DicomSequenceClassifier.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/imaging/service/DicomSequenceClassifier.java)):**
  During DICOM ingestion, each series is classified into `T1`, `T1(3D)`, `T1+C`, `T2`, `FLAIR`, `DWI`, `T2*/SWI`, `MRA`, or `OTHER` from DICOM header tags (`SeriesDescription`, `SequenceName`, `ScanningSequence`, `ScanOptions`, `ContrastBolusAgent`, `RepetitionTime`, `EchoTime`).
- **Protocol Execution ([MriProtocolService.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/cdss/service/MriProtocolService.java)):**
  - `POST /api/mri-orders/{orderId}/cdss/run-from-dicom` (`runFromDicom`) looks up the verified (`MATCHED` or `RECONCILED`) `DicomStudy` linked to the order, extracts the detected sequences from its `DicomSeries`, and evaluates them against the order's indication (`BRAIN_TUMOUR_MASS`, `ACUTE_STROKE_TIA`, `MULTIPLE_SCLEROSIS`, `EPILEPSY_SEIZURE`, `HEADACHE_ROUTINE`).
  - Saves a `CdssResult` (`CdssType.PROTOCOL_CHECK`) with `protocolVerified`, `missingSequences`, `missingRecommendedSequences`, and records `AuditAction.CDSS_EXECUTED`.
- **Clinician Review:**
  - `POST /api/cdss/results/{resultId}/review` allows **Neurologists** and **Radiologists** to submit `ACCEPT`, `MODIFY`, or `REJECT` with notes (`AuditAction.CDSS_REVIEWED`).
- **UI ([CdssPage.tsx](file:///c:/Users/pc/Downloads/final/Neuro/frontend/src/features/cdss/CdssPage.tsx)):**
  - Displays the linked DICOM study and detected sequences with a **Run CDSS-A on DICOM study** button (no manual sequence typing needed).

---

## 2. CDSS-B (Brain Tumour Triage — 2D ResNet50) + DICOM Integration

CDSS-B runs deep-learning tumour classification on stored DICOM studies/series/slices as well as uploaded `.dcm` / `.zip` / `.png` / `.jpg` files.

### Making 2D ResNet50 Work on 3D/Multi-Slice DICOMs
Because ResNet50 accepts 2D `224×224` RGB images while clinical MRI DICOMs are 16-bit grayscale stacks (often with large black margins and varying transfer syntaxes):

1. **DICOM → 2D Image Preprocessing ([dicom_processor.py](file:///c:/Users/pc/Downloads/final/Neuro/backend/ml/app/dicom_processor.py)):**
   - `dicom_bytes_to_pil_image`: Reads DICOM bytes via `pydicom` (with a `SimpleITK` fallback for compressed transfer syntaxes), applies `RescaleSlope` / `RescaleIntercept`, handles `MONOCHROME1` inversion and multi-frame DICOMs, applies DICOM `WindowCenter`/`WindowWidth` (or 1st–99th percentile clipping), and runs `_crop_brain_foreground` to remove empty black margins around the skull before converting to a 2D RGB `PIL.Image`.
   - `extract_sorted_dicom_slices`: Spatially sorts MR slices using `SliceLocation`, `ImagePositionPatient`, and `InstanceNumber`.

2. **Single-Slice & Multi-Slice Series Inference ([predict.py](file:///c:/Users/pc/Downloads/final/Neuro/backend/ml/app/predict.py) & [main.py](file:///c:/Users/pc/Downloads/final/Neuro/backend/ml/app/main.py)):**
   - `POST /internal/cdss/classify-dicom` routes a single file to `predict_dicom_slice` and multiple slices to `predict_dicom_series`.
   - For a series, `predict_dicom_series` samples up to **11 evenly spaced central slices** (20%–80% of the stack to skip empty top/bottom skull edges), runs 2D ResNet50 on each, reports `slicesEvaluated`, `totalSlices`, `bestSlice`, and aggregates `classProbabilities`.

3. **Dynamic Checkpoint & DICOM Training Pipeline ([model.py](file:///c:/Users/pc/Downloads/final/Neuro/backend/ml/app/model.py) & [train.py](file:///c:/Users/pc/Downloads/final/Neuro/backend/ml/training/train.py)):**
   - `load_trained_model` reads `classes` and `model_version` dynamically from the saved `.pth` checkpoint (`resnet50-dicom-v2`, e.g., `PRIMARY_GLIOMA` vs `BRAIN_METASTASIS`).
   - `train.py` trains directly on subject-grouped `.dcm` / `.zip` folders under `backend/ml/data/dicom/` using `dicom_bytes_to_pil_image`, subject-level 80/20 train/val splitting (preventing patient data leakage), class-weighted `CrossEntropyLoss`, and `layer4` + `fc` fine-tuning.

### Backend & UI Integration
- **ML Client ([CdssMlClient.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/cdss/client/CdssMlClient.java)):** Added `classifyDicom(...)` calling `/internal/cdss/classify-dicom`.
- **Service & Controllers ([TumourTriageService.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/cdss/service/TumourTriageService.java), [CdssController.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/cdss/controller/CdssController.java), [CdssDemoController.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/cdss/controller/CdssDemoController.java)):**
  - `POST /api/mri-orders/{orderId}/cdss/tumour-triage` — runs CDSS-B on the order's linked DICOM study/series (or specific slice) and persists `CdssResult` (`CdssType.TUMOUR_TRIAGE`) for clinician review.
  - `POST /api/dicom/series/{seriesId}/cdss/tumour-triage` — runs CDSS-B on any verified DICOM series or single instance (`?instanceId=...`).
  - `POST /api/cdss/demo/classify-dicom` — classifies uploaded `.dcm` or `.zip` files directly.
- **DICOM Study Re-linking & Replacement ([DicomIngestionService.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/imaging/service/DicomIngestionService.java), [DicomStudyService.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/imaging/service/DicomStudyService.java)):**
  - Uploading a new `.zip` for an order (or re-uploading a study to a different order) and reconciling it cleanly replaces the previous study link on that order.
- **UI Pages:**
  - [CdssPage.tsx](file:///c:/Users/pc/Downloads/final/Neuro/frontend/src/features/cdss/CdssPage.tsx): Select any series on the linked DICOM study and click **Run CDSS-B on DICOM series**, then submit a clinician review.
  - [TumourTriagePage.tsx](file:///c:/Users/pc/Downloads/final/Neuro/frontend/src/features/cdss/TumourTriagePage.tsx): Run CDSS-B on any verified DICOM study/series in the database, or upload `.dcm` / `.zip` / `.png` / `.jpg` files.
  - [ViewerPage.tsx](file:///c:/Users/pc/Downloads/final/Neuro/frontend/src/features/imaging/viewer/ViewerPage.tsx): **Run CDSS-B on slice** button directly in the DICOM Viewer toolbar.

---

## 3. Radiology Reports + HL7 `ORU^R01` EMR Sync

### Database & Backend
- **Migration ([V12__radiology_reports.sql](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/resources/db/migration/V12__radiology_reports.sql)):** Adds `radiology_report` (`DRAFT` / `SIGNED`, `findings`, `impression`, `icd10_code`, `signed_at`).
- **Report Module (`com.neuroguard.report`):**
  - [RadiologyReport.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/report/entity/RadiologyReport.java), [ReportStatus.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/report/entity/ReportStatus.java), [RadiologyReportRepository.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/report/repository/RadiologyReportRepository.java).
  - [RadiologyReportService.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/report/service/RadiologyReportService.java) & [RadiologyReportController.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/report/controller/RadiologyReportController.java):
    - `POST /api/reports` — Radiologist creates a `DRAFT` report on an `ACQUIRED` or `REPORTED` MRI order (`AuditAction.REPORT_CREATED`).
    - `PUT /api/reports/{id}` — Radiologist edits a `DRAFT` report (signed reports are immutable).
    - `POST /api/reports/{id}/sign` — Radiologist signs the report (`SIGNED`), transitions `ACQUIRED` order → `REPORTED`, records `AuditAction.REPORT_SIGNED`, and publishes `ReportSignedEvent`.
    - `GET /api/reports`, `GET /api/reports/{id}`, `GET /api/patients/{patientId}/reports` — Radiologist and Neurologist can read clinical reports; Patients can only read their own `SIGNED` reports. Admin has no report access under the least-privilege policy.
- **HL7 `ORU^R01` Integration:**
  - [Hl7EventListener.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/hl7/service/Hl7EventListener.java) listens to `ReportSignedEvent` (`AFTER_COMMIT`, `@Async`) and calls `Hl7DispatchService.sendOruR01(reportId)`.
  - [Hl7DispatchService.java](file:///c:/Users/pc/Downloads/final/Neuro/backend/src/main/java/com/neuroguard/hl7/service/Hl7DispatchService.java) builds the `ORU^R01` message via `Hl7MessageBuilder.buildOruR01(...)`, saves it in `hl7_message` (`ORU_R01`, linked `report_id`), and transmits it over MLLP to `emr-simulator`.

### Frontend UI
- [ReportsPage.tsx](file:///c:/Users/pc/Downloads/final/Neuro/frontend/src/features/reports/ReportsPage.tsx) (`/reports`): Radiologists draft, edit, and **Sign & send to EMR**.
- [MyReportsPage.tsx](file:///c:/Users/pc/Downloads/final/Neuro/frontend/src/features/reports/MyReportsPage.tsx) (`/my/reports`): Patients view their signed MRI reports.
- [EmrRecordsPage.tsx](file:///c:/Users/pc/Downloads/final/Neuro/frontend/src/features/hl7/EmrRecordsPage.tsx) (`/emr-records`): Displays the **Radiology reports** table synced to the external EMR simulator via `ORU^R01`.

---

## 4. Role Permissions Summary (DICOM, CDSS & Reports)

| Feature / Page | Admin | Neurologist | Radiologist | MRI Tech | Patient |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `/dicom-upload` (Upload & Reconcile) | - | - | - | RW | - |
| `/studies` & `/studies/:uid/viewer` | - | R | R | R | - |
| `/mri-orders/:orderId/cdss` (CDSS-A & B) | - | RW | RW | - | - |
| `/cdss/tumour-triage` (CDSS-B) | - | RW | RW | - | - |
| `/reports` (Create / Sign) | R | R | RW | - | - |
| `/my/reports` (Own Signed) | - | - | - | - | own R |
| `/hl7-messages` | R + Retry | - | - | - | - |
| `/emr-records` | - | R | R | - | - |

---

## 5. How to Run the Project

Open **5 terminals** from the project root (`Neuro/`):

1. **PostgreSQL** (`backend/`)
   ```powershell
   cd backend
   docker compose up -d
   ```

2. **External EMR Simulator** (`emr-simulator/` — HTTP `8002` + MLLP `2575`)
   ```powershell
   cd emr-simulator
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   .\.venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8002
   ```

3. **Python ML Service** (`backend/ml/` — port `8001`)
   ```powershell
   cd backend\ml
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
   ```

4. **Java Spring Boot Backend** (`backend/` — port `8080`)
   ```powershell
   cd backend
   .\mvnw.cmd spring-boot:run
   ```

5. **React Frontend** (`frontend/` — port `5173`)
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```
   Open **http://localhost:5173**.

---

## 6. End-to-End UI Testing Flow

1. **Appointment & MRI Order (Neurologist):**
   - Book an appointment (`/appointments`) → triggers HL7 `SIU^S12`.
   - Create an MRI order (`/mri-orders`) with indication `Rule out brain tumour` → triggers HL7 `ORM^O01`.
2. **DICOM Upload & Reconciliation (MRI Technologist):**
   - Go to **DICOM upload** (`/dicom-upload`), select the MRI order, upload a brain MRI `.zip`, and click **Upload DICOM**.
   - In **Patient verification & reconciliation queue**, select the order and click **Approve & link study** (order becomes `ACQUIRED`).
   - Click **Open Series Browser** (`/studies`) → **Open in viewer** to inspect slices.
3. **CDSS-A & CDSS-B (Neurologist or Radiologist):**
   - On `/mri-orders` → click **CDSS** on the order.
   - Click **Run CDSS-A on DICOM study** → verifies `T1`, `T2`, `FLAIR`, `T1+C`.
   - Select a series (e.g., `FLAIR` or `T1+C`) and click **Run CDSS-B on DICOM series**, then submit a clinician review (**Accept / Modify / Reject**).
4. **Radiology Report & HL7 `ORU^R01` (Radiologist):**
   - Go to **Reports** (`/reports`), select the `ACQUIRED` order, enter findings/impression/ICD-10, click **Create draft report**, then click **Sign & send to EMR**.
5. **Verify Sync (Admin, Clinician & Patient):**
   - **Admin** (`/hl7-messages`): `ORU^R01` shows `ACKNOWLEDGED`.
   - **Neurologist / Radiologist** (`/emr-records`): Patient shows synced demographics, appointments, MRI orders, and **Radiology reports**.
   - **Patient** (`/my/reports`): Signed report is visible.
