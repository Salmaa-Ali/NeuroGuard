package com.neuroguard.report;

import com.fasterxml.jackson.databind.JsonNode;
import com.neuroguard.appointment.entity.Appointment;
import com.neuroguard.appointment.entity.AppointmentStatus;
import com.neuroguard.appointment.repository.AppointmentRepository;
import com.neuroguard.hl7.entity.Hl7MessageType;
import com.neuroguard.hl7.repository.Hl7MessageRepository;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.imaging.entity.MriOrderStatus;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class RadiologyReportTest extends AbstractIntegrationTest {

    @Autowired
    private AppointmentRepository appointmentRepository;

    @Autowired
    private MriOrderRepository mriOrderRepository;

    @Autowired
    private Hl7MessageRepository hl7MessageRepository;

    private MriOrder createOrder(MriOrderStatus status) {
        Appointment appt = new Appointment();
        appt.setPatient(patientA);
        appt.setStaff(neurologist);
        appt.setScheduledTime(Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MICROS));
        appt.setStatus(AppointmentStatus.COMPLETED);
        appt.setReason("TEST report visit");
        appt = appointmentRepository.saveAndFlush(appt);

        MriOrder order = new MriOrder();
        order.setAppointment(appt);
        order.setPatient(patientA);
        order.setAccessionNumber("ACC-2026-" + UUID.randomUUID().toString().substring(0, 6));
        order.setIndication("Rule out glioma");
        order.setStatus(status);
        return mriOrderRepository.saveAndFlush(order);
    }

    @Test
    void radiologistCreatesUpdatesSignsReportAndTriggersOruR01() throws Exception {
        MriOrder ordered = createOrder(MriOrderStatus.ORDERED);
        assertStandardError(
                postJson("/api/reports", bearer(radiologist),
                        Map.of("orderId", ordered.getId(), "findings", "Cannot draft yet")),
                409
        );

        MriOrder acquired = createOrder(MriOrderStatus.ACQUIRED);

        String draftJson = postJson("/api/reports", bearer(radiologist),
                Map.of("orderId", acquired.getId(),
                        "findings", "Hyperintense FLAIR lesion in left frontal lobe",
                        "impression", "Suspicious for low-grade glioma",
                        "icd10Code", "C71.1"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.accessionNumber").value(acquired.getAccessionNumber()))
                .andReturn().getResponse().getContentAsString();

        JsonNode created = objectMapper.readTree(draftJson);
        String reportId = created.get("id").asText();

        // Patient cannot see DRAFT report yet
        get("/api/patients/" + patientA.getId() + "/reports", bearer(patientA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(0)));

        // Radiologist updates draft
        mockMvc.perform(MockMvcRequestBuilders.put("/api/reports/" + reportId)
                        .header("Authorization", bearer(radiologist))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "findings", "Updated FLAIR lesion findings",
                                "impression", "Consistent with glioma",
                                "icd10Code", "C71.1"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.findings").value("Updated FLAIR lesion findings"));

        // Sign report -> transitions order to REPORTED and dispatches ORU^R01
        postJson("/api/reports/" + reportId + "/sign", bearer(radiologist), Map.of())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("SIGNED"));

        MriOrder updatedOrder = mriOrderRepository.findById(acquired.getId()).orElseThrow();
        assertEquals(MriOrderStatus.REPORTED, updatedOrder.getStatus());

        // Patient now sees their SIGNED report
        get("/api/patients/" + patientA.getId() + "/reports", bearer(patientA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].status").value("SIGNED"));

        // Verify ORU^R01 HL7 message was logged asynchronously after commit
        long oruCount = 0;
        long deadline = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < deadline) {
            oruCount = hl7MessageRepository
                    .findFiltered(null, Hl7MessageType.ORU_R01, PageRequest.of(0, 10))
                    .getTotalElements();
            if (oruCount >= 1) {
                break;
            }
            Thread.sleep(100);
        }
        assertEquals(1, oruCount);
    }

    @Test
    void enforcesReportPermissions() throws Exception {
        MriOrder acquired = createOrder(MriOrderStatus.ACQUIRED);
        assertStandardError(
                postJson("/api/reports", bearer(neurologist),
                        Map.of("orderId", acquired.getId(), "findings", "Not allowed")),
                403
        );
        assertStandardError(get("/api/reports", bearer(mriTech)), 403);
        assertStandardError(get("/api/reports", bearer(patientA)), 403);
        assertStandardError(get("/api/patients/" + patientA.getId() + "/reports", bearer(patientB)), 403);
    }
}
