package com.neuroguard.hl7.service;

import ca.uhn.hl7v2.DefaultHapiContext;
import ca.uhn.hl7v2.HapiContext;
import ca.uhn.hl7v2.model.v251.message.ADT_A01;
import ca.uhn.hl7v2.model.v251.message.ORM_O01;
import ca.uhn.hl7v2.model.v251.message.ORU_R01;
import ca.uhn.hl7v2.model.v251.message.SIU_S12;
import ca.uhn.hl7v2.parser.PipeParser;
import com.neuroguard.appointment.entity.Appointment;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.patient.entity.Patient;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Component
public class Hl7MessageBuilder {

    private static final DateTimeFormatter HL7_TS =
            DateTimeFormatter.ofPattern("yyyyMMddHHmmss").withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter HL7_DATE =
            DateTimeFormatter.ofPattern("yyyyMMdd");

    private final PipeParser pipeParser;

    public Hl7MessageBuilder() {
        HapiContext context = new DefaultHapiContext();
        context.getParserConfiguration().setValidating(false);
        this.pipeParser = context.getPipeParser();
    }

    public String newControlId() {
        return "NG-" + UUID.randomUUID().toString().replace("-", "").substring(0, 16).toUpperCase();
    }

    public String buildAdtA04(Patient patient, String controlId) {
        try {
            ADT_A01 msg = new ADT_A01();
            msg.initQuickstart("ADT", "A04", "P");
            populateMsh(msg.getMSH(), controlId);

            msg.getEVN().getEventTypeCode().setValue("A04");
            msg.getEVN().getRecordedDateTime().getTime().setValue(HL7_TS.format(Instant.now()));

            populatePid(msg.getPID(), patient);
            msg.getPV1().getSetIDPV1().setValue("1");
            msg.getPV1().getPatientClass().setValue("O");

            return pipeParser.encode(msg);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to build ADT^A04 message", e);
        }
    }

    public String buildSiuS12(Appointment appointment, String controlId) {
        try {
            SIU_S12 msg = new SIU_S12();
            msg.initQuickstart("SIU", "S12", "P");
            populateMsh(msg.getMSH(), controlId);

            var sch = msg.getSCH();
            sch.getPlacerAppointmentID().getEntityIdentifier().setValue(appointment.getId().toString());
            if (appointment.getReason() != null) {
                sch.getAppointmentReason().getIdentifier().setValue(appointment.getReason());
            }
            sch.getAppointmentDuration().setValue(String.valueOf(appointment.getDurationMinutes()));
            sch.getAppointmentDurationUnits().getIdentifier().setValue("MIN");
            if (appointment.getScheduledTime() != null) {
                sch.getAppointmentTimingQuantity(0).getStartDateTime().getTime()
                        .setValue(HL7_TS.format(appointment.getScheduledTime()));
            }

            populatePid(msg.getPATIENT().getPID(), appointment.getPatient());

            if (appointment.getStaff() != null) {
                var aip = msg.getRESOURCES().getPERSONNEL_RESOURCE().getAIP();
                aip.getSetIDAIP().setValue("1");
                setName(aip.getPersonnelResourceID(0).getFamilyName().getSurname(),
                        aip.getPersonnelResourceID(0).getGivenName(),
                        appointment.getStaff().getName());
            }

            return pipeParser.encode(msg);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to build SIU^S12 message", e);
        }
    }

    public String buildOrmO01(MriOrder order, String controlId) {
        try {
            ORM_O01 msg = new ORM_O01();
            msg.initQuickstart("ORM", "O01", "P");
            populateMsh(msg.getMSH(), controlId);

            populatePid(msg.getPATIENT().getPID(), order.getPatient());

            var orc = msg.getORDER().getORC();
            orc.getOrderControl().setValue("NW");
            orc.getPlacerOrderNumber().getEntityIdentifier().setValue(order.getId().toString());
            orc.getFillerOrderNumber().getEntityIdentifier().setValue(order.getAccessionNumber());

            var obr = msg.getORDER().getORDER_DETAIL().getOBR();
            obr.getSetIDOBR().setValue("1");
            obr.getPlacerOrderNumber().getEntityIdentifier().setValue(order.getId().toString());
            obr.getFillerOrderNumber().getEntityIdentifier().setValue(order.getAccessionNumber());
            obr.getUniversalServiceIdentifier().getIdentifier().setValue("MRI_BRAIN");
            obr.getUniversalServiceIdentifier().getText().setValue("Brain MRI");
            if (order.getIndication() != null) {
                obr.getRelevantClinicalInformation().setValue(order.getIndication());
            }

            return pipeParser.encode(msg);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to build ORM^O01 message", e);
        }
    }

    public String buildOruR01(Patient patient, String accessionNumber, String radiologistName,
                              String findings, String icd10Code, String controlId) {
        try {
            ORU_R01 msg = new ORU_R01();
            msg.initQuickstart("ORU", "R01", "P");
            populateMsh(msg.getMSH(), controlId);

            var patientResult = msg.getPATIENT_RESULT();
            populatePid(patientResult.getPATIENT().getPID(), patient);

            var orderObs = patientResult.getORDER_OBSERVATION();
            var obr = orderObs.getOBR();
            obr.getSetIDOBR().setValue("1");
            obr.getFillerOrderNumber().getEntityIdentifier().setValue(accessionNumber);
            obr.getUniversalServiceIdentifier().getIdentifier().setValue("MRI_BRAIN");
            if (radiologistName != null && !radiologistName.isBlank()) {
                var interpreterName = obr.getPrincipalResultInterpreter().getNdl1_Name();
                setName(interpreterName.getFamilyName(), interpreterName.getGivenName(), radiologistName);
            }

            List<String> findingLines = splitLines(findings);
            int obxIndex = 0;
            for (String line : findingLines) {
                var obxFindings = orderObs.getOBSERVATION(obxIndex).getOBX();
                obxFindings.getSetIDOBX().setValue(String.valueOf(obxIndex + 1));
                obxFindings.getValueType().setValue("TX");
                obxFindings.getObservationIdentifier().getIdentifier().setValue("FINDINGS");
                var tx = new ca.uhn.hl7v2.model.v251.datatype.TX(msg);
                tx.setValue(line);
                obxFindings.getObservationValue(0).setData(tx);
                obxIndex++;
            }

            if (icd10Code != null && !icd10Code.isBlank()) {
                var obxIcd = orderObs.getOBSERVATION(obxIndex).getOBX();
                obxIcd.getSetIDOBX().setValue(String.valueOf(obxIndex + 1));
                obxIcd.getValueType().setValue("CE");
                obxIcd.getObservationIdentifier().getIdentifier().setValue("ICD10");
                var ce = new ca.uhn.hl7v2.model.v251.datatype.CE(msg);
                ce.getIdentifier().setValue(icd10Code.trim());
                obxIcd.getObservationValue(0).setData(ce);
            }

            return pipeParser.encode(msg);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to build ORU^R01 message", e);
        }
    }

    private void populateMsh(ca.uhn.hl7v2.model.v251.segment.MSH msh, String controlId) throws Exception {
        msh.getSendingApplication().getNamespaceID().setValue("NEUROGUARD");
        msh.getSendingFacility().getNamespaceID().setValue("NEUROLOGY");
        msh.getReceivingApplication().getNamespaceID().setValue("EMR_SIMULATOR");
        msh.getReceivingFacility().getNamespaceID().setValue("HOSPITAL");
        msh.getDateTimeOfMessage().getTime().setValue(HL7_TS.format(Instant.now()));
        msh.getMessageControlID().setValue(controlId);
    }

    private void populatePid(ca.uhn.hl7v2.model.v251.segment.PID pid, Patient patient) throws Exception {
        pid.getSetIDPID().setValue("1");
        pid.getPatientIdentifierList(0).getIDNumber().setValue(patient.getPatientNumber());
        setName(pid.getPatientName(0).getFamilyName().getSurname(),
                pid.getPatientName(0).getGivenName(),
                patient.getName());
        LocalDate dob = patient.getDateOfBirth();
        if (dob != null) {
            pid.getDateTimeOfBirth().getTime().setValue(HL7_DATE.format(dob));
        }
        if (patient.getPhone() != null && !patient.getPhone().isBlank()) {
            pid.getPhoneNumberHome(0).getTelephoneNumber().setValue(patient.getPhone());
        }
    }

    private void setName(ca.uhn.hl7v2.model.v251.datatype.ST family,
                         ca.uhn.hl7v2.model.v251.datatype.ST given,
                         String fullName) throws Exception {
        if (fullName == null || fullName.isBlank()) {
            return;
        }
        String[] parts = fullName.trim().split("\\s+", 2);
        if (parts.length == 2) {
            given.setValue(parts[0]);
            family.setValue(parts[1]);
        } else {
            family.setValue(parts[0]);
        }
    }

    private static List<String> splitLines(String text) {
        List<String> lines = new ArrayList<>();
        if (text != null && !text.isBlank()) {
            for (String line : text.split("\\r?\\n|\\r")) {
                if (!line.isBlank()) {
                    lines.add(line);
                }
            }
        }
        if (lines.isEmpty()) {
            lines.add("");
        }
        return lines;
    }
}