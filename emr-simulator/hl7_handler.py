from datetime import datetime, timezone
import uuid
from hl7apy.core import Message
from hl7apy.parser import parse_message
import logging

import database

logger = logging.getLogger("emr.hl7")

def _get_segments(msg, name: str) -> list:
    return [seg for seg in msg.children if seg.name == name]


def _get_first(msg, name: str):
    segs = _get_segments(msg, name)
    return segs[0] if segs else None


def _val(seg, attr: str) -> str:
    if seg is None:
        return ""
    try:
        field = getattr(seg, attr)
        return (field.value or "").strip()
    except Exception:
        return ""


def _first_component(value: str) -> str:
    return value.split("^")[0].strip() if value else ""


def _format_name(xpn_value: str) -> str:
    parts = [p.strip() for p in xpn_value.split("^") if p.strip()]
    if len(parts) >= 2:
        return f"{parts[1]} {parts[0]}"
    return parts[0] if parts else ""


def _format_ndl_name(ndl_value: str) -> str:
    """Format NDL.1 (CNN: ID&Family&Given) or fallback XCN/XPN name."""
    if not ndl_value:
        return ""
    first_comp = ndl_value.split("^")[0].strip()
    if "&" in first_comp:
        subparts = [p.strip() for p in first_comp.split("&")]
        family = subparts[1] if len(subparts) > 1 else ""
        given = subparts[2] if len(subparts) > 2 else ""
        if given and family:
            return f"{given} {family}"
        return family or given or (subparts[0] if subparts else "")
    return _format_name(ndl_value)


def _unescape_hl7_text(value: str) -> str:
    if not value:
        return ""
    return (
        value.replace("\\F\\", "|")
        .replace("\\S\\", "^")
        .replace("\\T\\", "&")
        .replace("\\R\\", "~")
        .replace("\\.br\\", "\n")
        .replace("\\E\\", "\\")
    )


def build_ack(control_id: str, ack_code: str, trigger_event: str = "", text: str = "") -> str:
    ack = Message("ACK", version="2.5.1")
    ack.msh.msh_3 = "EMR_SIMULATOR"
    ack.msh.msh_4 = "HOSPITAL"
    ack.msh.msh_5 = "NEUROGUARD"
    ack.msh.msh_6 = "NEUROLOGY"
    ack.msh.msh_7 = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    ack.msh.msh_9 = f"ACK^{trigger_event}" if trigger_event else "ACK"
    ack.msh.msh_10 = f"ACK-{uuid.uuid4().hex[:12].upper()}"
    ack.msh.msh_11 = "P"
    ack.msh.msh_12 = "2.5.1"

    ack.msa.msa_1 = ack_code
    ack.msa.msa_2 = control_id or "UNKNOWN"
    if text:
        ack.msa.msa_3 = text
    return ack.to_er7()


def handle_hl7_message(raw_message: str) -> str:
    normalized = raw_message.replace("\r\n", "\r").replace("\n", "\r").strip()
    control_id = "UNKNOWN"
    msg_type_str = "UNKNOWN"
    trigger = ""

    try:
        msg = parse_message(normalized, find_groups=False)
        msh = _get_first(msg, "MSH")
        if msh is None:
            raise ValueError("Missing MSH segment")

        control_id = _val(msh, "msh_10") or "UNKNOWN"
        msh_9 = _val(msh, "msh_9")
        parts = msh_9.split("^")
        code = parts[0] if len(parts) > 0 else ""
        trigger = parts[1] if len(parts) > 1 else ""
        msg_type_str = f"{code}^{trigger}" if trigger else code

        pid = _get_first(msg, "PID")
        patient_number = _first_component(_val(pid, "pid_3"))
        if not patient_number:
            raise ValueError("Missing PID-3 patient number")

        full_name = _format_name(_val(pid, "pid_5"))
        dob = _val(pid, "pid_7")
        phone = _first_component(_val(pid, "pid_13"))

        if msg_type_str == "ADT^A04":
            pv1 = _get_first(msg, "PV1")
            patient_class = _val(pv1, "pv1_2") or "O"
            database.upsert_patient(patient_number, full_name, dob, phone, patient_class)

        elif msg_type_str == "SIU^S12":
            sch = _get_first(msg, "SCH")
            aip = _get_first(msg, "AIP")
            if sch is None:
                raise ValueError("Missing SCH segment for SIU^S12")
            appointment_id = _first_component(_val(sch, "sch_1"))
            reason = _first_component(_val(sch, "sch_7"))
            duration = _val(sch, "sch_9")
            # SCH-11 timing quantity: ^^^start_time
            sch_11 = _val(sch, "sch_11")
            sch_11_parts = sch_11.split("^")
            scheduled_time = sch_11_parts[3] if len(sch_11_parts) > 3 else sch_11
            staff_name = _format_name(_val(aip, "aip_3"))
            if not appointment_id:
                raise ValueError("Missing SCH-1 appointment ID")
            database.ensure_patient(patient_number, full_name, dob, phone)
            database.upsert_appointment(
                appointment_id, patient_number, reason, duration, scheduled_time, staff_name
            )

        elif msg_type_str == "ORM^O01":
            orc = _get_first(msg, "ORC")
            obr = _get_first(msg, "OBR")
            if orc is None or obr is None:
                raise ValueError("Missing ORC or OBR segment for ORM^O01")
            order_id = _first_component(_val(orc, "orc_2"))
            accession_number = _first_component(_val(obr, "obr_3")) or _first_component(_val(orc, "orc_3"))
            procedure_code = _first_component(_val(obr, "obr_4")) or "MRI_BRAIN"
            indication = _val(obr, "obr_13") or _first_component(_val(obr, "obr_31"))
            if not order_id:
                raise ValueError("Missing ORC-2 order ID")
            database.ensure_patient(patient_number, full_name, dob, phone)
            database.upsert_order(order_id, patient_number, accession_number, procedure_code, indication)

        elif msg_type_str == "ORU^R01":
            obr = _get_first(msg, "OBR")
            obx_list = _get_segments(msg, "OBX")
            if obr is None:
                raise ValueError("Missing OBR segment for ORU^R01")
            accession_number = _first_component(_val(obr, "obr_3"))
            radiologist = _format_ndl_name(_val(obr, "obr_32")) or _format_name(_val(obr, "obr_16"))
            findings_parts = []
            icd10_code = ""
            for obx in obx_list:
                obx_3 = _first_component(_val(obx, "obx_3")).upper()
                obx_5 = _val(obx, "obx_5")
                if "ICD" in obx_3:
                    icd10_code = _first_component(_unescape_hl7_text(obx_5))
                elif obx_5:
                    findings_parts.append(_unescape_hl7_text(obx_5))
            if not accession_number:
                raise ValueError("Missing OBR-3 accession number")
            database.ensure_patient(patient_number, full_name, dob, phone)
            database.upsert_report(
                accession_number, patient_number, radiologist, "\n".join(findings_parts), icd10_code
            )

        else:
            database.log_message(control_id, msg_type_str, "AR", normalized)
            return build_ack(control_id, "AR", trigger, f"Unsupported message type: {msg_type_str}")

        database.log_message(control_id, msg_type_str, "AA", normalized)
        logger.info(
        "[HL7 RECEIVED] Type=%s | ControlID=%s | Patient=%s | ACK=AA",
        msg_type_str,
        control_id,
        patient_number,
)
        return build_ack(control_id, "AA", trigger, "Message accepted")

    except Exception as exc:
        logger.error(
            "[HL7 ERROR] Type=%s | ControlID=%s | Error=%s | ACK=AE",
            msg_type_str,
            control_id,
            str(exc),
        )
        database.log_message(control_id, msg_type_str, "AE", normalized)
        return build_ack(control_id, "AE", trigger, str(exc))