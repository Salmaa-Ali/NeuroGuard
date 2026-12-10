# NeuroGuard — HL7 & EMR Interoperability Implementation, Permissions & Testing Guide

This document summarizes what has been implemented in the NeuroGuard **HL7 v2.5.1 & External EMR Interoperability** module so far, the role-based permissions across backend and frontend, what remains (notably the pending Radiology Reports / `ORU^R01` integration), and step-by-step test cases to verify the full end-to-end flow.

---

## 1. What Is Implemented So Far

### External Hospital EMR Simulator (`emr-simulator/`)
- **Standalone Service:** Independent Python **FastAPI** application (`main.py`) with its own local **SQLite** database (`emr_simulator.db`, managed by `database.py`), completely separate from NeuroGuard's PostgreSQL database.
- **MLLP Listener (`mllp_server.py`):** Async TCP server listening on port `2575`, framing/unframing HL7 v2.5.1 messages using standard MLLP bytes (`0x0B` start, `0x1C 0x0D` end).
- **HL7 Handler (`hl7_handler.py`):** Parses inbound `ADT^A04`, `SIU^S12`, `ORM^O01`, and `ORU^R01` messages, upserts records into the EMR SQLite tables (`patients`, `appointments`, `orders`, `reports`), logs received message types/control IDs, and returns standard HL7 `ACK` responses (`AA` on success, `AE` on error).
- **Read-Back REST API (`main.py` on port `8002`):**
  - `GET /health` — Service health check.
  - `GET /emr/patients/{patient_number}` — Returns the patient's synced demographics, appointments, MRI orders, and reports from the EMR database.

### Database & Persistence (`backend/`)
- **Migration:** Flyway migration `V11` creating the `hl7_message` table to track every outbound HL7 message, its `message_control_id`, `message_type`, `direction`, `status` (`PENDING`, `SENT`, `ACKNOWLEDGED`, `FAILED`), `ack_code`, error details, `raw_message`, `retry_count`, `next_retry_at`, and linked entity references (`patient_id`, `appointment_id`, `order_id`, `report_id`).
- **Entities & Repository:** `Hl7Message`, `Hl7MessageType`, `Hl7Direction`, `Hl7MessageStatus`, and `Hl7MessageRepository` with filtered pagination and retry-due queries.

### Backend HL7 Module (`com.neuroguard.hl7`)
- **HAPI HL7 v2.5.1:** Configured via `ca.uhn.hapi:hapi-base:2.5.1` and `ca.uhn.hapi:hapi-structures-v251:2.5.1` in `pom.xml`.
- **Message Builder (`Hl7MessageBuilder`):** Builds standard ER7-encoded HL7 v2.5.1 messages:
  - `ADT^A04` (using `ADT_A01` structure) — Patient registration (`MSH`, `EVN`, `PID`, `PV1`).
  - `SIU^S12` — Appointment scheduling (`MSH`, `SCH`, `PID`, `AIP`).
  - `ORM^O01` — MRI order creation (`MSH`, `PID`, `ORC`, `OBR`).
  - `ORU^R01` — Builder method prepared for signed radiology reports (`MSH`, `PID`, `OBR`, `OBX`).
- **MLLP Client (`MllpClientService`):** Connects to `${neuroguard.hl7.emr-mllp-host}:${neuroguard.hl7.emr-mllp-port}` (default `127.0.0.1:2575`), transmits MLLP-framed HL7 payloads, and parses the returned `ACK` (`MSA-1`, `MSA-3`).
- **Dispatch & Retry (`Hl7DispatchService`, `Hl7RetryScheduler`):**
  - Persists outbound messages as `PENDING`, transmits over MLLP, and updates status to `ACKNOWLEDGED` (`ACK: AA`) or `FAILED` with exponential backoff (`1`, `2`, `4` minutes).
  - Background scheduler (`@Scheduled(fixedDelay = 30_000)`) automatically retries eligible `FAILED` messages up to `neuroguard.hl7.max-retries` (default `3`).
  - Manual retry endpoint records an audit entry (`AuditAction.HL7_MESSAGE_RETRIED`).
- **EMR Read-Back Proxy (`EmrReadbackService`):** Calls `${neuroguard.hl7.emr-api-base-url}/emr/patients/{patientNumber}` (default `http://127.0.0.1:8002`) and maps `404` / connection errors cleanly.
- **REST Controllers:**
  - `Hl7AdminController`: `GET /api/admin/hl7-messages` (filterable by `status` and `messageType`, paginated) and `POST /api/admin/hl7-messages/{id}/retry`.
  - `EmrController`: `GET /api/emr/patients/{patientNumber}`.

### Event-Driven Integration (`AFTER_COMMIT` + `@Async`)
Outbound HL7 messages are dispatched asynchronously after the originating database transaction commits via `Hl7EventListener`:
- `AuthService.registerPatient(...)` $\rightarrow$ `PatientRegisteredEvent` $\rightarrow$ **`ADT^A04`**
- `AppointmentService.create(...)` $\rightarrow$ `AppointmentBookedEvent` $\rightarrow$ **`SIU^S12`**
- `MriOrderService.create(...)` $\rightarrow$ `MriOrderCreatedEvent` $\rightarrow$ **`ORM^O01`**

### Frontend UI (`frontend/src/features/hl7/`)
- **Feature Registration:** Modular feature registered in `frontend/src/features/hl7/feature.tsx` and `frontend/src/features/index.ts`, with access rules in `access.ts`.
- **HL7 Messages Monitor (`Hl7MessagesPage.tsx` at `/hl7-messages`):**
  - Displays outbound messages with human-readable event names (e.g., *Patient registration*, *Appointment booked*, *MRI order created*), HL7 codes/control IDs, parsed patient/source info, status badges, plain-English delivery details, retry counts, and timestamps.
  - **View** button opens a dialog showing the raw HL7 v2.5.1 payload.
  - **Retry** button appears in the `Action` column for `FAILED` messages.
- **EMR Records Lookup (`EmrRecordsPage.tsx` at `/emr-records`):**
  - Displays the patient's synced demographics, appointments table, and MRI orders table fetched live from the external EMR simulator.

---

## 2. Remaining Work

- **Radiology Report Sync (`ORU^R01`) — Not Yet Implemented:**
  - The Radiology Reports module has not been implemented in NeuroGuard yet, so `ORU^R01` messages are not triggered yet.
  - **Already prepared for integration:** `Hl7MessageBuilder.buildOruR01(...)`, `ReportSignedEvent`, the `report_id` column on `hl7_message`, and the EMR simulator's `ORU^R01` parser and `reports` table are already in place. Once the Reports module is built, publishing `ReportSignedEvent` upon report sign-off and adding the listener/dispatch method will complete `ORU^R01` end-to-end.

---

## 3. Permissions by Role

### Backend API Enforcement (`Authz.java`)

| Endpoint | Admin | Neurologist | Radiologist | MRI Tech | Biomed Eng | Billing Clerk | Patient |
|---|---|---|---|---|---|---|---|
| `GET /api/admin/hl7-messages` | Allow | - | - | - | - | - | - |
| `POST /api/admin/hl7-messages/{id}/retry` | Allow | - | - | - | - | - | - |
| `GET /api/emr/patients/{patientNumber}` | - | Allow | Allow | - | - | - | - |

### Frontend UI Navigation & Route Access (`access.ts`)

| UI Route / Menu Item | Who Sees It in Sidebar & Can Open Route |
|---|---|
| **HL7 messages** (`/hl7-messages`) | `ADMIN` |
| **EMR records** (`/emr-records`) | `NEUROLOGIST`, `RADIOLOGIST` |

---

## 4. How to Test (End-to-End Test Cases)

### Prerequisites
Start all three services in separate terminals:

1. **External EMR Simulator** (HTTP `8002` + MLLP `2575`):
   ```powershell
   cd NeuroGuard\emr-simulator
   .\.venv\Scripts\activate
   uvicorn main:app --host 0.0.0.0 --port 8002
   ```
   Verify `GET http://127.0.0.1:8002/health` returns `200 OK` and the terminal logs `EMR MLLP server listening on 0.0.0.0:2575`.

2. **Spring Boot Backend** (`8080`):
   ```powershell
   cd NeuroGuard\backend
   .\mvnw.cmd spring-boot:run
   ```

3. **Frontend** (`5173`):
   ```powershell
   cd NeuroGuard\frontend
   npm run dev
   ```

---

### Test Case 1 — Patient Registration (`ADT^A04`)
1. Open the registration page and register a new patient (note the generated `NG-xxxxx` patient number).
2. **Expected in EMR terminal:** `[HL7 RECEIVED] Type=ADT^A04 | ControlID=... | Patient=NG-xxxxx | ACK=AA`.
3. **Expected in Admin UI (`/hl7-messages`):** A new **Patient registration (`ADT^A04`)** row with status **`ACKNOWLEDGED`** and details **`Delivered to EMR`**.
4. **Expected in Clinician UI (`/emr-records` as Neurologist/Radiologist):** Selecting the patient displays their synced name, `NG-xxxxx` number, DOB, phone, and class `O (Outpatient)`.

### Test Case 2 — Appointment Booking (`SIU^S12`)
1. Log in as a **Neurologist**, go to **Appointments**, and book an appointment for the test patient.
2. **Expected in EMR terminal:** `[HL7 RECEIVED] Type=SIU^S12 | ... | ACK=AA`.
3. **Expected in Admin UI (`/hl7-messages`):** A new **Appointment booked (`SIU^S12`)** row showing the patient name and neurologist, with status **`ACKNOWLEDGED`**.
4. **Expected in Clinician UI (`/emr-records`):** The appointment appears under the **Appointments** table with reason, formatted scheduled time, duration, and clinician name.

### Test Case 3 — MRI Order Creation (`ORM^O01`)
1. As **Neurologist**, go to **MRI orders** and create an MRI order linked to the appointment.
2. **Expected in EMR terminal:** `[HL7 RECEIVED] Type=ORM^O01 | ... | ACK=AA`.
3. **Expected in Admin UI (`/hl7-messages`):** A new **MRI order created (`ORM^O01`)** row with status **`ACKNOWLEDGED`**.
4. **Expected in Clinician UI (`/emr-records`):** The order appears under the **MRI orders** table with its `ACC-YYYY-NNNNNN` accession number, procedure code (`MRI_BRAIN`), and clinical indication.


### Test Case 4 — Failure Handling & Manual / Automatic Retry
1. Stop the **EMR Simulator** terminal (`Ctrl + C`).
2. As **Neurologist**, create a new appointment or MRI order.
3. Log in as **Admin** and open **HL7 messages** (`/hl7-messages`):
   - **Expected:** The new message appears in red as **`FAILED`** with details **`EMR service unreachable`** and a **Retry** button in the `Action` column.
4. Restart the **EMR Simulator** (`uvicorn main:app --host 0.0.0.0 --port 8002`).
5. Click **Retry** on the failed row (or wait ~1 minute for the automatic retry scheduler):
   - **Expected:** A success toast appears, the row flips to **`ACKNOWLEDGED`** (`Delivered to EMR`), the **Retry** button disappears, and the record is now visible in `/emr-records`.

### Test Case 5 — Role-Based Access Control
1. Log in as **Patient**, **MRI Technologist**, or **Billing Clerk** and navigate to `/hl7-messages` and `/emr-records`:
   - **Expected:** Neither item appears in the sidebar, and direct URL navigation shows the 403 access-denied screen.
2. Log in as **Neurologist** or **Radiologist**:
   - **Expected:** Can open `/emr-records`, but `/hl7-messages` is denied.
3. Log in as **Admin**:
   - **Expected:** Can open `/hl7-messages`, but `/emr-records` is denied.