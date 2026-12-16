# NeuroGuard Backend

Spring Boot 3.5 / Java 21 / PostgreSQL 16 / Flyway. Status: data model, JWT authentication, role/scope authorization and admin staff endpoints. Permission rules: [`docs/permissions.md`](../docs/permissions.md).

## Prerequisites
- JDK 21
- Docker (for local Postgres and for the Testcontainers test)

## Team database (shared, hosted on Neon)
The team shares ONE hosted Postgres, so everyone sees the same data. You do not need Docker for this.

1. Ask the backend owner for the credentials (privately: password manager or DM, never in git, issues or group chats).
2. `cp .env.example .env` in `backend/` and fill in `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`.
   `.env` is git-ignored. Never commit it.
3. `./mvnw spring-boot:run`. Flyway applies any new migrations to the shared DB automatically.

The shared database contains DICOM study metadata only. Original DICOM files are stored on each backend machine's local disk, so upload a study on each machine that needs to display it. The default local storage directory is `backend/data/dicom` when started from `backend/`; it can be changed with `DICOM_STORAGE_DIR`.

Rules for the shared DB:
- Schema changes only through a new `src/main/resources/db/migration/V<n>__description.sql`. Never edit an applied migration (Flyway will refuse to start for everyone). Tell the team before pushing one, and renumber if two people create the same version.
- Do not store real patient data. Prefix test records (e.g. name "TEST ...") so they are easy to clean up.
- To browse data, use the Neon console (Tables tab) or a client like DBeaver with the same credentials (host, port 5432, database, user, password, SSL required).
- If the password leaks: reset it in Neon (Connection details > Reset password) and send the new one to the team.

## Run locally with your own throwaway database (optional)
Leave `DB_URL` out of `.env` and use Docker:
```bash
cd backend
docker compose up -d          # Postgres 16 on localhost:5432
./mvnw spring-boot:run        # starts on http://localhost:8080 (profile "dev" is the default)
```
Flyway applies `V1__init_schema.sql` on startup and Hibernate validates the entities against it
(`ddl-auto=validate`). Schema changes go in new `V<n>__*.sql` files; never edit an applied migration.

## Tests
```bash
./mvnw test
```
**Docker Desktop must be running.** The integration tests start a throwaway Postgres 16 with Testcontainers
and run Flyway for real, so they never touch the shared Neon database (even if your `.env` points at it).
Running the app itself does not need Docker.

## Environment variables
Set them in `backend/.env` (git-ignored, see `.env.example`) or as real environment variables.

| Variable | Default | Purpose |
|---|---|---|
| `DB_URL` | `jdbc:postgresql://localhost:5432/neuroguard` | JDBC URL |
| `DB_USERNAME` | `neuroguard` | DB user (also used by docker-compose) |
| `DB_PASSWORD` | `neuroguard` | DB password (also used by docker-compose) |
| `DB_NAME`, `DB_PORT` | `neuroguard`, `5432` | docker-compose only |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated allowed origins |
| `JWT_SECRET` | none | HS256 signing key, **at least 32 bytes**. Required outside the `dev` profile (startup fails if missing/short). In `dev`, if unset, a random per-run key is used, so tokens stop working after every restart: set it in `.env` for a stable token. Generate one: `openssl rand -base64 48` |
| `JWT_EXPIRY_MINUTES` | `60` | Access token lifetime |
| `SCANNER_QA_DUE_SOON_DAYS` | `30` | `app.scanner.qa.due-soon-days`: a scanner whose QA is due within this many days shows as `DUE_SOON` |
| `DEMO_DATA_ENABLED` | `false` | `app.demo-data.enabled`, dev profile only: `true` adds demo history to existing patients on startup (see "Demo data" below) |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | none | If no ADMIN exists at startup, one is created from these (password min 8 chars). Skipped with a warning if unset. The password is never logged. Once an admin exists they are ignored, so remove them from `.env` afterwards. |

All teammates share the same database, so share one `JWT_SECRET` only if you want to reuse each other's tokens (not required).

## API docs
- Swagger UI: http://localhost:8080/swagger-ui.html
- OpenAPI JSON: http://localhost:8080/v3/api-docs
- Health: http://localhost:8080/actuator/health

## Authentication: how to get a token
1. Make sure an admin exists (set `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` in `.env` for the first start).
2. Log in:
   ```bash
   curl -s -X POST http://localhost:8080/api/auth/staff/login \
     -H 'Content-Type: application/json' \
     -d '{"email":"admin@example.com","password":"your-password"}'
   ```
   Response: `{ "accessToken": "...", "tokenType": "Bearer", "expiresIn": 3600, "userType": "STAFF", "role": "ADMIN", "scope": null }`.
   Patients use `POST /api/auth/patient/login`.
3. Call protected endpoints with `Authorization: Bearer <accessToken>`.
4. In Swagger UI: run the login request under "Authentication", copy `accessToken`, click **Authorize**,
   paste the token (without the word "Bearer"), then try e.g. `GET /api/admin/staff`.

Wrong email and wrong password both return 401 "Invalid email or password". Missing, malformed, expired or
tampered tokens return 401; a valid token without permission returns 403 (same JSON error shape).
Logins (success and failure) and staff changes are written to `audit_log`.
Not implemented yet: login rate limiting/lockout and token revocation (role changes apply after the token expires).

## Endpoints so far
| Endpoint | Access |
|---|---|
| `POST /api/auth/staff/login`, `POST /api/auth/patient/login` | public |
| `POST /api/admin/staff`, `GET /api/admin/staff` (paged: `page`, `size` max 100, `sortBy` = name/email/createdAt), `GET /api/admin/staff/{id}`, `PATCH /api/admin/staff/{id}/role` | Admin |
| `GET /api/me` | Any authenticated user: returns `{ id, name, email, userType, role, scope }` for the caller |
| `GET /api/patients/{patientId}` | Neurologist, Radiologist, MRI tech, Billing clerk, or the patient (own) |

Staff rules: `CLINICAL_STAFF` needs a `permissionScope`, `ADMIN` must have none (400); duplicate email 409;
password 8 to 72 characters; the last remaining ADMIN cannot be demoted (409). Password hashes are never returned.

## Scanner QA (calibration) module
Biomedical engineers record QA sessions for MRI scanners; everyone else in `Authz.SCANNER_READ` can read them.
Endpoints and permissions: see [`docs/permissions.md`](../docs/permissions.md). Migrations: `V7__scanner_qa.sql`,
`V13__scanner_quality_issues.sql`.

**Safety:** a failed or overdue QA status means **"Flagged for review"**. It never blocks, invalidates or
changes any patient study or report. The EM number ranks maintenance priority; it is not a safety verdict.

- **Tolerances are data**, entered per QA test by the biomedical engineer (`qa_test.lower_limit` /
  `upper_limit`, either may be empty = no bound on that side). They are never hard-coded.
- **Recording a session** (`POST /api/scanners/{id}/calibrations`): the client sends only `performedAt`,
  notes, certificate ref and `{ qaTestId, measuredValue }` rows. The server copies each test's current limits
  onto the measurement (so later tolerance edits never rewrite history), checks every value
  (inclusive bounds), sets `result` = PASS only if all are within tolerance, `next_due_date` = performed date
  (UTC) + the scanner's `calibration_interval_days`, `performed_by` = the caller, and stores the EM number (in the
  `risk_score` column). A test that does not apply to the scanner's field strength is rejected (400).
  Errors: unknown/inactive test or the same test twice 400, `performedAt` in the future 400,
  RETIRED scanner 409, duplicate serial number 409.
- **QA status** (derived on every read, never stored), from the latest session by `performed_at`:
  `NEVER_CALIBRATED` (no session), `FAILED` (latest result FAIL), `OVERDUE` (today after the due date),
  `DUE_SOON` (due within `app.scanner.qa.due-soon-days`, default 30, inclusive), else `OK`.
  "Today" is the UTC date from the injectable `Clock` bean (tests use a fixed `MutableClock`).
  `qa-overview` counts leave out RETIRED scanners.
- **EM number** (`EmNumberCalculator`), the WHO modified Fennigkoh–Smith score
  (WHO, *Medical equipment maintenance programme overview*, 2011, Appendix A.1, pp. 44–45, marked "sample"
  there; <https://iris.who.int/handle/10665/44587>):

  `EM = Function + Application (physical risk) + Maintenance + Failure history`, included in a maintenance
  programme if EM ≥ 12.

  WHO gives the scales; **choosing MRI's values is this project's judgement**: Function 6 (additional
  physiological monitoring and diagnostic), physical risk 4 (patient or operator injury), maintenance 5
  (extensive: routine calibration and part replacement). The range for MRI is 13 to 17.

  Failure history counts failed QA sessions plus quality issues confirmed as scanner faults in the last 30 months
  (counting those as "failures" is also our definition):

  | Failures in 30 months | WHO label | Points |
  |---|---|---|
  | 0 | Insignificant | −2 |
  | 1 | Minimal | −1 |
  | 2–3 | Average | 0 |
  | 4–5 | Moderate | +1 |
  | 6 or more | Significant | +2 |

- **Interval suggestion** (`GET /api/scanners/{id}/interval-suggestion`): the "staircase" method of
  ILAC-G24:2022 / OIML D 10:2022, section 6.2. If every result of the last session passed and lies within the
  middle 80 % of its tolerance range, the interval is lengthened by 25 %, otherwise shortened by 25 % (kept
  between 7 and 365 days). The guide does not fix the 80 % or the 25 %; they are our choices, and it was written
  for measuring equipment, not MRI specifically. Nothing changes until the biomedical engineer applies it.
- **Trend** (`GET /api/scanners/{id}/trend?qaTestId=`): every measurement of one test with the limits it was
  judged against.
- **Open alerts** (in `qa-summary`): "QA failed", "QA overdue", "Unresolved quality issue: …".
- **Quality issues** (`/api/quality-issues`): a neurologist or radiologist reports one (optionally from a study
  linked to that scanner); the biomedical engineer moves it Open → In review → Resolved (or straight to
  Resolved). Resolving needs a note and says whether it was a confirmed fault. A resolved issue is final.
  Opening and updating are audited.
- **`GET /api/scanners/{id}/qa-summary`** is a compact read-only object for the Phase 3 viewer's equipment
  panel (frontend: `<ScannerQaPanel scannerId=… />`), with `flaggedForReview` and the ids/timestamps it comes
  from (`sourceSessionId`, `sourceSessionRecordedAt`, `evaluatedOn`).
- **Demo data (dev profile only):** `ScannerDemoSeeder` adds twelve `TEST` scanners with the manufacturer,
  model, serial number and field strength found in the headers of the sample MRI dataset (scans from May 2018 to
  October 2023), so an uploaded study links to its scanner by serial number. QA history starts in January 2018;
  one scanner currently fails and one is overdue. **All QA sessions and measured values are invented.** A scanner
  only gets history while it has none, and the seeder never deletes anything. It never runs in tests. Because the
  default profile is `dev` and the team DB is Neon, it seeds the shared DB. Seeded sessions are attributed to an
  existing biomedical engineer, or to a `TEST` engineer account that cannot log in.
- **ACR tolerances:** the seeder adds them, and replaces older placeholder limits, with the **large phantom
  accreditation pass/fail criteria** from the ACR *Large and Medium Phantom Test Guidance* (19 October 2022).
  These are accreditation criteria, not a site's routine QC action limits, so a medical physicist should confirm
  them before any real use. PIU and low-contrast limits differ by field strength; no low-contrast row is seeded
  below 1.5 T.

### QA status next to a study
- `GET /api/scanners/{id}/qa-summary?asOf=YYYY-MM-DD` gives the status **on that date**. Only sessions performed up
  to the end of that day (UTC) count. Without `asOf` it gives today's status.
- The image viewer and the Reports page pass the DICOM StudyDate as `asOf`. A study is linked to a scanner on upload,
  by device serial number or else station name; otherwise the screens say "Scanner unverified". An MRI technologist
  or radiologist can also set or clear the link by hand in the viewer
  (`PUT /api/dicom/studies/{studyId}/scanner`, body `{ "scannerId": … }`; audited).
- It only informs. A flagged status never blocks viewing, reporting or signing.
- Limit: only the date is used, so a session performed later on the scan day also counts.

## MRI orders
- A neurologist creates an order with `POST /api/mri-orders` and a body of `{ appointmentId, indication }`.
  The response is **201 Created** with the full order.
- **The server generates the accession number**, as `ACC-YYYY-NNNNNN`, for example `ACC-2026-001000`.
  - `YYYY` is the year the order was created, in UTC.
  - `NNNNNN` comes from `accession_number_seq` (migration V8). It starts at 1000, never resets each year, and is
    zero-padded to 6 digits.
  - Numbers are 15 characters long, within the 16-character limit of the DICOM AccessionNumber tag.
  - Any `accessionNumber` sent in the request is ignored.
  - Orders created before V8 keep the numbers they already had.
  - The sequence is not rolled back when a create fails, so the numbers can have gaps. That is expected.
- The patient on an order is always the appointment's patient.
- You can't order on a CANCELLED or MISSED appointment (no visit took place): the request gets 409. SCHEDULED and
  COMPLETED are allowed, since ordering during or right after the visit is the usual case.
- Creating an order writes `MRI_ORDER_CREATED` to the audit log, and a status change by the MRI tech writes
  `MRI_ORDER_STATUS_CHANGED`. Both use entity type `MRI_ORDER`.

## Demo data
`DemoDataSeeder` runs only in the dev profile and only with `DEMO_DATA_ENABLED=true`, so a normal start never writes
anything. For every existing patient, it adds:
- two COMPLETED visits, one CANCELLED visit and one upcoming SCHEDULED visit, each with a neurologist that already
  exists;
- a REPORTED MRI order and an ORDERED MRI order, with generated accession numbers;
- a PAID invoice (consultation plus MRI) with its payment, and an UNPAID invoice (consultation).

Every seeded reason and indication starts with `Demo:`. A patient who already has a `Demo:` appointment is skipped,
so running it again is safe. If the catalogue has no "Neurology consultation" service it adds one (500.00), and it
reuses an existing MRI service. Run it once, then set the variable back to `false`:
`DEMO_DATA_ENABLED=true ./mvnw spring-boot:run`

## Errors
Every error uses one shape:
```json
{ "timestamp": "...", "status": 401, "error": "Unauthorized", "message": "...", "path": "/api/...", "fieldErrors": [ { "field": "...", "message": "..." } ] }
```
Throw `ResourceNotFoundException` (404), `ConflictException` (409) or `BadRequestException` (400) from services.

## Layout
`com.neuroguard.{config, common, security, auth, patient, staff, appointment, clinical, billing, imaging, scanner, audit}`;
each module has `entity/`, `repository/` and placeholder `service/`, `controller/`, `dto/` packages.
Notes: the `service` table maps to `ServiceItem`; `audit_log.actor_id` is polymorphic (staff or patient) so it has no FK.
