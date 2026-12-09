# NeuroGuard DICOM Testing Handoff

## Scope

Test DICOM tasks 1-8 after the advanced visualization and enhancement changes.

Implemented areas:

- Task 1: DICOM and ZIP upload, dcm4che metadata extraction, study/series/instance grouping.
- Task 2: Patient/order verification, mismatch queue, authorized reconciliation.
- Task 3: Original-file storage and PostgreSQL metadata retrieval.
- Task 4: Studies and series browser, sequence classification, series metadata.
- Task 5: Cornerstone3D stack viewer, slice scroll, pan, zoom, rotate, flip, invert, reset.
- Task 6: Manual W/L, drag controls, 1st-99th percentile auto W/L, presets.
- Task 7: Axial, sagittal and coronal MPR views with Cornerstone crosshair tool; 3D volume viewport; unsupported/invalid series error state; spatial slice ordering from slice location/image position/instance number.
- Task 8: Gaussian smoothing, median filtering and unsharp masking through the FastAPI SimpleITK service, strength control, processed label and return-to-original action.

## Prerequisites

1. Java 21.
2. Node.js 22 or newer. The project currently showed engine warnings for Node 22.15 on some transitive packages.
3. PostgreSQL/Neon credentials configured in `backend/.env`.
4. Backend running on `http://localhost:8080`.
5. ML/FastAPI service running on `http://127.0.0.1:8001` for enhancement and CDSS processing.
6. Frontend running on `http://localhost:5173`.

Start commands:

```powershell
cd "G:\HCIS Task\HCIS Final Project\NeuroGuard\backend"
.\mvnw.cmd spring-boot:run

cd "G:\HCIS Task\HCIS Final Project\NeuroGuard\backend\ml"
python -m uvicorn app.main:app --host 127.0.0.1 --port 8001

cd "G:\HCIS Task\HCIS Final Project\NeuroGuard\frontend"
npm run dev
```

## Authentication

Use the staff/admin account configured in `backend/.env`, or an authorized staff account with DICOM permissions.

Login endpoint:

```http
POST http://localhost:8080/api/auth/staff/login
Content-Type: application/json

{
  "email": "admin@neuroguard.local",
  "password": "admin2026"
}
```

## API Checks

### Health

```http
GET http://localhost:8080/actuator/health
GET http://127.0.0.1:8001/health
```

### Upload

```http
POST http://localhost:8080/api/dicom/upload
Authorization: Bearer <staff-token>
Content-Type: multipart/form-data

files=<one or more .dcm files or a ZIP>
orderId=<optional MRI order UUID>
```

Then verify:

- Valid `.dcm` files import.
- ZIP files are extracted.
- Invalid/non-MR files are listed or skipped.
- Studies, series and instances are grouped.
- Duplicate SOP Instance UID imports do not create duplicates.

### Series and instances

```http
GET http://localhost:8080/api/dicom/studies
GET http://localhost:8080/api/dicom/studies/by-uid/<studyUid>
GET http://localhost:8080/api/dicom/series/<seriesId>/instances
GET http://localhost:8080/api/dicom/instances/<instanceId>/file
```

Verify instances are ordered by `sliceLocation`, then spatial position, then instance number/created time.

### Enhancement

```http
POST http://localhost:8080/api/dicom/instances/<instanceId>/enhance?filter=gaussian&strength=0.5
Authorization: Bearer <staff-token>
Accept: image/png
```

Filters:

- `gaussian`
- `median`
- `unsharp`

Strength range: `0.0` to `1.0`. The response must be PNG and the original `.dcm` file must remain unchanged.

## Browser Test Matrix

### Task 1-4

1. Log in as staff or admin.
2. Open Imaging > DICOM Upload.
3. Upload a real or test MRI `.dcm` or ZIP.
4. Confirm the study appears in Studies.
5. Open the study and confirm series descriptions, sequence type, count, thickness, TR and TE.
6. Select a series and open the viewer.

### Task 5

1. Confirm MRI slices render.
2. Scroll with mouse wheel and Prev/Next controls.
3. Test Pan, Zoom and Stack Scroll tools.
4. Rotate 90 degrees.
5. Flip horizontally and vertically.
6. Toggle Invert.
7. Reset and confirm presentation values return to defaults.

### Task 6

1. Drag with W/L tool.
2. Change Window Width and Window Level fields.
3. Select T1, T2/FLAIR, high-contrast, soft-tissue and bone presets.
4. Click Auto W/L.
5. Confirm percentile windowing uses 1st-99th intensity values.
6. Confirm original pixels remain unchanged after W/L changes.

### Task 7

1. Select the Advanced (MPR / 3D) mode.
2. Confirm Axial, Sagittal and Coronal viewports render.
3. Confirm the Crosshairs tool is available and moves linked MPR planes.
4. Switch to 3D Volume.
5. Confirm a 3D volume renders or an explicit unsupported/WebGL message appears.
6. Change colour preset and verify the UI state.
7. Change opacity, threshold and rotation controls.
8. Click Reset advanced view.
9. Test a single-slice or unsupported series and confirm graceful handling rather than a blank page.

### Task 8

1. Select Gaussian smoothing and strength `0.0`, `0.5` and `1.0`.
2. Confirm PNG processed output appears and a `PROCESSED` label is visible.
3. Repeat with median and unsharp filters.
4. Confirm each strength change produces a new request/output.
5. Click Return to original and confirm the Cornerstone original returns.
6. Download the original DICOM instance and compare it with its pre-test copy.

## Automated Validation Already Run

- Frontend TypeScript typecheck passed.
- Frontend production build passed.
- Existing Window/Level unit suite passed: 4 tests.
- Backend compile passed.
- `DicomMetadataAndClassifierTest` passed.
- DICOM integration tests could not start because Docker is unavailable in the current environment.

## Claude Prompt

```text
Test the NeuroGuard DICOM module using docs/dicom-claude-test-handoff.md.
Do not change patient or clinical data. Use test DICOM files only.
Run static checks, focused unit tests and the browser/API matrix.
Report each task 1-8 as PASS, PARTIAL or FAIL with evidence.
Prioritize bugs that could break rendering, authorization, original-file integrity or MPR geometry.
Do not claim a feature passed until it has been exercised in the running app or by an executable test.
```
