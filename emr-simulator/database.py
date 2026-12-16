import sqlite3
from pathlib import Path
from typing import Any

DB_PATH = Path(__file__).parent / "emr_simulator.db"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS emr_patients (
                patient_number TEXT PRIMARY KEY,
                full_name      TEXT NOT NULL,
                date_of_birth  TEXT,
                phone          TEXT,
                patient_class  TEXT DEFAULT 'O',
                updated_at     TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS emr_appointments (
                appointment_id   TEXT PRIMARY KEY,
                patient_number   TEXT NOT NULL,
                reason           TEXT,
                duration_minutes TEXT,
                scheduled_time   TEXT,
                staff_name       TEXT,
                updated_at       TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS emr_orders (
                order_id         TEXT PRIMARY KEY,
                patient_number   TEXT NOT NULL,
                accession_number TEXT,
                procedure_code   TEXT,
                indication       TEXT,
                updated_at       TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS emr_reports (
                accession_number TEXT PRIMARY KEY,
                patient_number   TEXT NOT NULL,
                radiologist      TEXT,
                findings         TEXT,
                icd10_code       TEXT,
                updated_at       TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS emr_message_log (
                id           INTEGER PRIMARY KEY AUTOINCREMENT,
                control_id   TEXT,
                message_type TEXT,
                ack_code     TEXT,
                raw_message  TEXT NOT NULL,
                received_at  TEXT DEFAULT CURRENT_TIMESTAMP
            );
            """
        )


def upsert_patient(patient_number: str, full_name: str, dob: str, phone: str, patient_class: str) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO emr_patients (patient_number, full_name, date_of_birth, phone, patient_class, updated_at)
            VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(patient_number) DO UPDATE SET
                full_name = excluded.full_name,
                date_of_birth = excluded.date_of_birth,
                phone = excluded.phone,
                patient_class = excluded.patient_class,
                updated_at = CURRENT_TIMESTAMP
            """,
            (patient_number, full_name, dob, phone, patient_class or "O"),
        )


def ensure_patient(patient_number: str, full_name: str, dob: str, phone: str) -> None:
    """Create or backfill emr_patients from the PID segment of non-ADT messages (SIU/ORM/ORU)."""
    if not patient_number:
        return
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO emr_patients (patient_number, full_name, date_of_birth, phone, patient_class, updated_at)
            VALUES (?, ?, ?, ?, 'O', CURRENT_TIMESTAMP)
            ON CONFLICT(patient_number) DO UPDATE SET
                full_name = CASE WHEN excluded.full_name != '' THEN excluded.full_name ELSE emr_patients.full_name END,
                date_of_birth = CASE WHEN excluded.date_of_birth != '' THEN excluded.date_of_birth ELSE emr_patients.date_of_birth END,
                phone = CASE WHEN excluded.phone != '' THEN excluded.phone ELSE emr_patients.phone END,
                updated_at = CURRENT_TIMESTAMP
            """,
            (patient_number, full_name or patient_number, dob, phone),
        )


def upsert_appointment(
    appointment_id: str,
    patient_number: str,
    reason: str,
    duration_minutes: str,
    scheduled_time: str,
    staff_name: str,
) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO emr_appointments
                (appointment_id, patient_number, reason, duration_minutes, scheduled_time, staff_name, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(appointment_id) DO UPDATE SET
                patient_number = excluded.patient_number,
                reason = excluded.reason,
                duration_minutes = excluded.duration_minutes,
                scheduled_time = excluded.scheduled_time,
                staff_name = excluded.staff_name,
                updated_at = CURRENT_TIMESTAMP
            """,
            (appointment_id, patient_number, reason, duration_minutes, scheduled_time, staff_name),
        )


def upsert_order(
    order_id: str,
    patient_number: str,
    accession_number: str,
    procedure_code: str,
    indication: str,
) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO emr_orders
                (order_id, patient_number, accession_number, procedure_code, indication, updated_at)
            VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(order_id) DO UPDATE SET
                patient_number = excluded.patient_number,
                accession_number = excluded.accession_number,
                procedure_code = excluded.procedure_code,
                indication = excluded.indication,
                updated_at = CURRENT_TIMESTAMP
            """,
            (order_id, patient_number, accession_number, procedure_code, indication),
        )


def upsert_report(
    accession_number: str,
    patient_number: str,
    radiologist: str,
    findings: str,
    icd10_code: str,
) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO emr_reports
                (accession_number, patient_number, radiologist, findings, icd10_code, updated_at)
            VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(accession_number) DO UPDATE SET
                patient_number = excluded.patient_number,
                radiologist = excluded.radiologist,
                findings = excluded.findings,
                icd10_code = excluded.icd10_code,
                updated_at = CURRENT_TIMESTAMP
            """,
            (accession_number, patient_number, radiologist, findings, icd10_code),
        )


def log_message(control_id: str, message_type: str, ack_code: str, raw_message: str) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO emr_message_log (control_id, message_type, ack_code, raw_message)
            VALUES (?, ?, ?, ?)
            """,
            (control_id, message_type, ack_code, raw_message),
        )


def _extract_demographics_from_log(conn: sqlite3.Connection, patient_number: str) -> tuple[str, str, str]:
    rows = conn.execute(
        "SELECT raw_message FROM emr_message_log WHERE ack_code = 'AA' AND raw_message LIKE ? ORDER BY id DESC LIMIT 10",
        (f"%{patient_number}%",),
    ).fetchall()
    for row in rows:
        for seg in row["raw_message"].replace("\r\n", "\r").replace("\n", "\r").split("\r"):
            fields = seg.split("|")
            if fields and fields[0] == "PID" and len(fields) > 3 and fields[3].split("^")[0].strip() == patient_number:
                xpn = fields[5] if len(fields) > 5 else ""
                name_parts = [p.strip() for p in xpn.split("^") if p.strip()]
                full_name = f"{name_parts[1]} {name_parts[0]}" if len(name_parts) >= 2 else (name_parts[0] if name_parts else patient_number)
                dob = fields[7].strip() if len(fields) > 7 else ""
                phone = fields[13].split("^")[0].strip() if len(fields) > 13 else ""
                return full_name, dob, phone
    return patient_number, "", ""


def get_patient_record(patient_number: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        patient = conn.execute(
            "SELECT * FROM emr_patients WHERE patient_number = ?", (patient_number,)
        ).fetchone()

        appointments = conn.execute(
            "SELECT * FROM emr_appointments WHERE patient_number = ? ORDER BY scheduled_time DESC",
            (patient_number,),
        ).fetchall()
        orders = conn.execute(
            "SELECT * FROM emr_orders WHERE patient_number = ? ORDER BY updated_at DESC",
            (patient_number,),
        ).fetchall()
        reports = conn.execute(
            "SELECT * FROM emr_reports WHERE patient_number = ? ORDER BY updated_at DESC",
            (patient_number,),
        ).fetchall()

        if not patient and not appointments and not orders and not reports:
            return None

        if patient:
            full_name = patient["full_name"]
            dob = patient["date_of_birth"]
            phone = patient["phone"]
            patient_class = patient["patient_class"]
            updated_at = patient["updated_at"]
        else:
            full_name, dob, phone = _extract_demographics_from_log(conn, patient_number)
            patient_class = "O"
            updated_at = (
                reports[0]["updated_at"]
                if reports
                else (orders[0]["updated_at"] if orders else appointments[0]["updated_at"])
            )

        return {
            "patientNumber": patient_number,
            "fullName": full_name,
            "dateOfBirth": dob,
            "phone": phone,
            "patientClass": patient_class,
            "updatedAt": updated_at,
            "appointments": [dict(r) for r in appointments],
            "orders": [dict(r) for r in orders],
            "reports": [dict(r) for r in reports],
        }