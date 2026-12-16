package com.neuroguard.hl7.service;

import com.neuroguard.appointment.entity.Appointment;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.patient.entity.Patient;
import com.neuroguard.staff.entity.Staff;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class Hl7MessageBuilderTest {

    private Hl7MessageBuilder builder;
    private Patient patient;

    @BeforeEach
    void setUp() {
        builder = new Hl7MessageBuilder();
        patient = new Patient();
        patient.setId(UUID.randomUUID());
        patient.setPatientNumber("NG-01007");
        patient.setName("Roqa Mohamed");
        patient.setDateOfBirth(LocalDate.of(2001, 1, 1));
        patient.setPhone("010200300");
    }

    @Test
    void buildAdtA04_encodesMshEvnPidPv1() {
        String er7 = builder.buildAdtA04(patient, "NG-TEST-001");

        assertThat(er7).contains("MSH|^~\\&|NEUROGUARD|NEUROLOGY|EMR_SIMULATOR|HOSPITAL|");
        assertThat(er7).contains("ADT^A04^ADT_A01|NG-TEST-001|P|2.5.1");
        assertThat(er7).contains("EVN|A04|");
        assertThat(er7).contains("PID|1||NG-01007||Mohamed^Roqa||20010101||||||010200300");
        assertThat(er7).contains("PV1|1|O");
    }

    @Test
    void buildSiuS12_encodesSchPidAip() {
        Staff neurologist = new Staff();
        neurologist.setName("Mona Ali");

        Appointment appt = new Appointment();
        appt.setId(UUID.randomUUID());
        appt.setPatient(patient);
        appt.setStaff(neurologist);
        appt.setReason("Headache");
        appt.setDurationMinutes(30);
        appt.setScheduledTime(Instant.parse("2026-12-15T14:00:00Z"));

        String er7 = builder.buildSiuS12(appt, "NG-TEST-002");

        assertThat(er7).contains("SIU^S12^SIU_S12|NG-TEST-002|P|2.5.1");
        assertThat(er7).contains("Headache");
        assertThat(er7).contains("20261215140000");
        assertThat(er7).contains("PID|1||NG-01007||Mohamed^Roqa");
        assertThat(er7).contains("AIP|1||^Ali^Mona");
    }

    @Test
    void buildOrmO01_encodesOrcObr() {
        MriOrder order = new MriOrder();
        order.setId(UUID.randomUUID());
        order.setPatient(patient);
        order.setAccessionNumber("ACC-2026-000024");
        order.setIndication("Brain tumour evaluation");

        String er7 = builder.buildOrmO01(order, "NG-TEST-003");

        assertThat(er7).contains("ORM^O01^ORM_O01|NG-TEST-003|P|2.5.1");
        assertThat(er7).contains("ORC|NW|");
        assertThat(er7).contains("ACC-2026-000024");
        assertThat(er7).contains("MRI_BRAIN^Brain MRI");
        assertThat(er7).contains("Brain tumour evaluation");
    }

    @Test
    void buildOruR01_encodesObrAndObxSegments() {
        String er7 = builder.buildOruR01(
                patient,
                "ACC-2026-000024",
                "Radiologist",
                "No acute intracranial hemorrhage.",
                "G43.9",
                "NG-TEST-004"
        );

        assertThat(er7).contains("ORU^R01^ORU_R01|NG-TEST-004|P|2.5.1");
        assertThat(er7).contains("OBX|1|TX|FINDINGS||No acute intracranial hemorrhage.");
        assertThat(er7).contains("OBX|2|CE|ICD10||G43.9");
    }

    @Test
    void buildOruR01_handlesMultilineFindingsImpressionSpecialCharsAndRadiologistName() {
        String er7 = builder.buildOruR01(
                patient,
                "ACC-2026-000025",
                "Sara Ali",
                "Normal brain parenchyma | no mass.\nNo acute infarct ^ hemorrhage.\nImpression: Unremarkable MRI & follow-up PRN.",
                "R51",
                "NG-TEST-005"
        );

        assertThat(er7).doesNotContain("\n");
        assertThat(er7).contains("&Ali&Sara");
        assertThat(er7).doesNotContain("&Sara Ali");
        assertThat(er7).contains("OBX|1|TX|FINDINGS||Normal brain parenchyma \\F\\ no mass.");
        assertThat(er7).contains("OBX|2|TX|FINDINGS||No acute infarct \\S\\ hemorrhage.");
        assertThat(er7).contains("OBX|3|TX|FINDINGS||Impression: Unremarkable MRI \\T\\ follow-up PRN.");
        assertThat(er7).contains("OBX|4|CE|ICD10||R51");
    }
}