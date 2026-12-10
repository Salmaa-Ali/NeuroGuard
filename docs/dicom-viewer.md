# NeuroGuard — DICOM Module Implementation, Permissions & UI Testing Guide

This document summarizes what has been implemented in the NeuroGuard DICOM module so far (Tasks **1–6** plus **CDSS-A integration**), the exact role permissions across backend and frontend, what remains, and step-by-step instructions to test everything in the web UI.

---

## 1. What Is Implemented So Far

### Task 1 — DICOM Ingestion
- **Backend:** `DicomIngestionService`, `DicomMetadataExtractor`, `DicomController` (`POST /api/dicom/upload`).
- Accepts individual `.dcm` files or `.zip` archives (with Zip-Slip and entry-size protection; multipart limit set to `250MB` in `application.yml`).
- Parses DICOM Part-10 files using **dcm4che** (`org.dcm4che:dcm4che-core:5.33.0`) and validates required tags (`StudyInstanceUID`, `SeriesInstanceUID`, `SOPInstanceUID`, `Modality`).
- Groups imported instances into **Study → Series → Instance** records.
- Links studies to an `MriOrder` by explicit `orderId` (if selected on upload) or by DICOM `AccessionNumber`.
- Matches the study to a registered `ScannerDevice` using `DeviceSerialNumber` or `StationName` (otherwise left unlinked as *Scanner unverified*).

### Task 2 — Patient Verification & Reconciliation
- **Backend:** `DicomIngestionService`, `DicomStudyService`, `DicomController` (`GET /api/dicom/reconciliation`, `POST /api/dicom/studies/{studyId}/reconcile`).
- Compares DICOM `PatientID` against `order.patient.patientNumber`:
  - **`MATCHED`:** `patient_id` and `order_id` are linked, and `ORDERED` / `SCHEDULED` MRI orders transition to `ACQUIRED`.
  - **`MISMATCHED` / `UNMATCHED`:** `patient_id` is kept `null` and the study is routed to the **Reconciliation Queue** so mismatched studies are never shown under any patient until resolved.
- Authorized staff (`MRI_TECHNOLOGIST`, `RADIOLOGIST`) can resolve queued studies by linking them to the correct MRI order (`RECONCILED`), recording `reconciled_by`, `reconciled_at`, `reconciliation_notes`, and an audit log entry (`DICOM_STUDY_RECONCILED`).

### Task 3 — DICOM Storage & Database Management
- **Database:** Flyway migration `V10__dicom_studies.sql` (`dicom_study`, `dicom_series`, `dicom_instance`).
- **Disk Storage:** `DicomStorageService` stores original `.dcm` files on disk under `${neuroguard.dicom.storage-dir}` (`./data/dicom/{studyUid}/{seriesUid}/{sopUid}.dcm`). This file storage is local to each backend machine; sharing the database does not share DICOM bytes, so upload the study on every machine that needs to view it.
- **Retrieval APIs:**
  - `GET /api/dicom/studies` (verified studies only; filterable by `patientId`, `orderId`)
  - `GET /api/dicom/studies/{studyId}` and `GET /api/dicom/studies/by-uid/{studyUid}`
  - `GET /api/dicom/series/{seriesId}/instances`
  - `GET /api/dicom/instances/{instanceId}/file` (streams raw `.dcm` with `application/dicom`)

### Task 4 — DICOM Series Browser
- **Backend:** `DicomSequenceClassifier` classifies series into `T1`, `T1(3D)`, `T1+C`, `T2`, `FLAIR`, `DWI`, `T2*/SWI`, `MRA`, or `OTHER` using DICOM description/sequence/contrast tags and TR/TE heuristics.
- **Frontend:** `StudiesPage.tsx` (`/studies`) lists verified studies with search/filtering, sequence badges, series numbers, series descriptions, slice counts, slice thickness (mm), TR/TE (ms), **"Open in viewer"**, and **"Run CDSS-A"**.

### Task 5 — Interactive DICOM Viewer
- **Frontend:** `ViewerPage.tsx` (`/studies/:studyUid/viewer`), `cornerstoneInit.ts`.
- Renders MRI slices using **Cornerstone3D** (`@cornerstonejs/core`, `@cornerstonejs/tools`, `@cornerstonejs/dicom-image-loader` `v5.28.0`), attaching the JWT `Authorization: Bearer` header via `beforeSend`.
- Uses the DICOM image loader's legacy metadata provider for the raw Part-10 files returned by the instance endpoint; this keeps pixel data available to the WADO-URI decoder.
- **Slice scrolling:** Mouse wheel, `Scroll` drag mode, Prev/Next buttons, and synchronized slice slider (`Slice X / Y`).
- **Navigation & transforms:** `Pan`, `Zoom`, `Rotate Drag` + `Rotate 90°`, `Flip H`, `Flip V`, `Invert`, and `Reset` (resets properties, camera, flip, and rotation).
- **Series switcher:** Switch between series of the study directly from the viewer header.

### Task 6 — Window & Level Adjustment
- **Frontend:** `windowLevel.ts`, `ViewerPage.tsx`.
- **Manual drag:** `W/L Drag` (`WindowLevelTool`) adjusts contrast interactively and syncs live `W` / `L` values via `VOI_MODIFIED`.
- **Manual numeric inputs:** Direct `W` (Window Width) and `L` (Window Level) inputs.
- **Presets:** `Brain T1 / Anatomical`, `Brain T2 / FLAIR`, `High Contrast`, `Soft Tissue`, `Bone / Skull`.
- **Automatic windowing (1st–99th percentiles):** `Auto W/L (1st–99th %)` computes `p01` and `p99` on the current slice's pixel data without mutating stored original pixels.
- **Initial MRI display:** The viewer applies the same automatic windowing to the first slice in each series, so intensity outliers do not leave the image dark or washed out. `Reset` restores this readable MRI window along with the camera and transforms.

### CDSS-A Connection to Real DICOM Studies
- **Backend:** `POST /api/mri-orders/{orderId}/cdss/run-from-dicom` in `CdssController` / `MriProtocolService`.
- **Frontend:** `CdssPage.tsx` detects the verified DICOM study linked to the MRI order and shows a **"Linked DICOM study (auto-detected sequences)"** card with a **"Run CDSS-A on DICOM study"** button.

---

## 2. Remaining Work

- **Task 7 — Advanced Visualization:** Multiplanar Reconstruction (MPR: Axial, Sagittal, Coronal with linked crosshairs), spatial slice sorting (`ImagePositionPatient` / `ImageOrientationPatient`), 3D brain volume rendering, unsupported-series handling.
- **Task 8 — Image Processing & Enhancement:** SimpleITK backend filters (Gaussian smoothing, median filtering, unsharp masking) with strength sliders, processed labels, and reset to original.
- **Bonus Features:** Annotation & Measurement (length in mm, ROI, arrows, text notes), Comparison Mode (prior vs follow-up / T1 vs FLAIR / MRI vs CT).
- **CDSS-B Connection:** Connecting `TumourTriagePage` / ML service to run directly on stored DICOM series instead of demo PNG/JPEG uploads.

---

## 3. Permissions by Role in the DICOM Module

### Backend API Enforcement (`Authz.java`)

| Endpoint | Admin | Neurologist | Radiologist | MRI Tech | Biomed Eng | Billing Clerk | Patient |
|---|---|---|---|---|---|---|---|
| `POST /api/dicom/upload` | - | - | Allow | Allow | - | - | - |
| `GET /api/dicom/reconciliation` | - | - | Allow | Allow | - | - | - |
| `POST /api/dicom/studies/{id}/reconcile` | - | - | Allow | Allow | - | - | - |
| `GET /api/dicom/studies` | - | Allow | Allow | Allow | - | - | Own verified (`MATCHED` / `RECONCILED`) |
| `GET /api/dicom/studies/{id}` & `by-uid/{uid}` | - | Allow | Allow | Allow | - | - | Own verified only (403 otherwise) |
| `GET /api/dicom/series/{id}/instances` | - | Allow | Allow | Allow | - | - | Own verified only (403 otherwise) |
| `GET /api/dicom/instances/{id}/file` | - | Allow | Allow | Allow | - | - | Own verified only (403 otherwise) |
| `POST /api/mri-orders/{id}/cdss/run-from-dicom` | - | Allow | Allow | - | - | - | - |

### Frontend UI Navigation & Route Access (`access.ts`)

| UI Route / Menu Item | Who Sees It in Sidebar & Can Open Route |
|---|---|
| **DICOM upload & reconciliation** (`/dicom-upload`) | `MRI_TECHNOLOGIST`, `RADIOLOGIST` |
| **MRI studies / Viewer** (`/studies`, `/studies/:studyUid/viewer`) | `NEUROLOGIST`, `RADIOLOGIST`, `MRI_TECHNOLOGIST` |
| **My MRI studies** (`/my/studies`) | `PATIENT` (own verified study metadata only; no clinical viewer route) |
| **MRI orders** (`/mri-orders`) | `NEUROLOGIST`, `RADIOLOGIST`, `MRI_TECHNOLOGIST`, `PATIENT` |
| **CDSS** (`/mri-orders/:orderId/cdss`) | `NEUROLOGIST`, `RADIOLOGIST` |

> The frontend menu and routes now expose the existing backend workflows: neurologists, radiologists, and MRI technologists can browse studies; radiologists and MRI technologists can upload/reconcile; patients get a separate own-studies page. Backend ownership checks remain the security boundary.

---

## 4. How to Test in the Web UI

### Prerequisites
1. Start PostgreSQL (e.g., `docker compose up -d` in `NeuroGuard/backend` or use your configured Neon DB in `backend/.env`).
2. Start the backend:
   ```powershell
   cd NeuroGuard\backend
   .\mvnw.cmd spring-boot:run
   ```
3. Start the frontend:
   ```powershell
   cd NeuroGuard\frontend
   npm run dev
   ```
4. Prepare a test ZIP from the sample dataset:
   - Compress `C:\Users\salma\Desktop\Senior-Year\HIS\MOTUM_Dataset\DICOM\sub-0001` into `sub-0001.zip` (it contains 4 series folders: `flair`, `t1`, `t1ce`, `t2`).

### Step-by-Step UI Test Flow

1. **Create an MRI Order (as Neurologist):**
   - Log in as a **Neurologist**.
   - Go to **MRI orders** (`/mri-orders`) and create an order for a patient (for example, indication: `Brain tumour evaluation`).
   - Note the generated Accession Number (`ACC-YYYY-NNNNNN`).

2. **Upload DICOM & Test Reconciliation (as MRI Technologist):**
   - Log in as an **MRI Technologist**.
   - Go to **DICOM upload** (`/dicom-upload`).
   - Upload `sub-0001.zip` (leave order as auto-detect or select the order you created).
   - Because `sub-0001` is anonymized, its DICOM `PatientID` will not match the registered patient's `patientNumber`, so it will be flagged as `MISMATCHED` or `UNMATCHED` and appear in the **Patient verification & reconciliation queue**.
   - In the queue card, select your MRI order, optionally enter reconciliation notes, and click **Approve & link study**.
   - Verify the study disappears from the queue and the MRI order status updates to `ACQUIRED`.

3. **Browse Series (as Radiologist):**
   - Log in as a **Radiologist**.
   - Go to **MRI studies / Viewer** (`/studies`).
   - Verify you see the reconciled study with all 4 series (`T1`, `T1+C`, `T2`, `FLAIR`), slice counts, slice thickness, TR, and TE.

4. **Test the Interactive Viewer & Window/Level (as Radiologist):**
   - Click **Open in viewer** on any series.
   - Verify the MRI slice renders in the Cornerstone3D viewport.
   - Test **Slice scrolling** (mouse wheel, `Prev`/`Next`, and bottom slice slider).
   - Test **W/L Drag** (left-click drag on image), **Pan** (middle-drag or `Pan` button), **Zoom** (right-drag or `Zoom` button), **Rotate 90°**, **Flip H**, **Flip V**, **Invert**, and **Reset**.
   - Test **W/L Presets**, manual `W` / `L` inputs, and **Auto W/L (1st–99th %)**.
   - Switch between `T1`, `T2`, `FLAIR`, and `T1+C` using the series dropdown in the header.

5. **Test CDSS-A on the Real DICOM Study (as Radiologist or Neurologist):**
   - From `/studies`, click **Run CDSS-A** on the study (or open `/mri-orders/{orderId}/cdss`).
   - Verify the **Linked DICOM study (auto-detected sequences)** card shows the 4 detected sequences and click **Run CDSS-A on DICOM study**.
