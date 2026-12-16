package com.neuroguard.cdss;

import com.fasterxml.jackson.databind.JsonNode;
import com.neuroguard.appointment.entity.Appointment;
import com.neuroguard.appointment.entity.AppointmentStatus;
import com.neuroguard.appointment.repository.AppointmentRepository;
import com.neuroguard.imaging.entity.DicomInstance;
import com.neuroguard.imaging.entity.DicomSeries;
import com.neuroguard.imaging.entity.DicomStudy;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.imaging.entity.MriOrderStatus;
import com.neuroguard.imaging.entity.PatientMatchStatus;
import com.neuroguard.imaging.repository.DicomInstanceRepository;
import com.neuroguard.imaging.repository.DicomSeriesRepository;
import com.neuroguard.imaging.repository.DicomStudyRepository;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.imaging.service.DicomStorageService;
import com.neuroguard.staff.entity.Staff;
import com.neuroguard.support.AbstractIntegrationTest;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class CdssTest extends AbstractIntegrationTest {

    private static HttpServer mlStubServer;
    private static volatile int mlStubStatus = 200;
    private static volatile String mlStubBody = """
            {"predictedClass":"GLIOMA","confidence":0.87,"classProbabilities":{"GLIOMA":0.87,"MENINGIOMA":0.06,"NOTUMOR":0.04,"PITUITARY":0.03},"modelVersion":"resnet50-brain-mri-v1","assistiveOnly":true,"requiresClinicianReview":true}
            """;
    private static volatile byte[] lastReceivedBody = new byte[0];
    private static volatile String lastContentType = "";

    @BeforeAll
    static void startMlStub() throws Exception {
        mlStubServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mlStubServer.createContext("/internal/cdss/classify-image", exchange -> {
            lastContentType = exchange.getRequestHeaders().getFirst("Content-Type");
            lastReceivedBody = exchange.getRequestBody().readAllBytes();
            byte[] resp = mlStubBody.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(mlStubStatus, resp.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(resp);
            }
        });
        mlStubServer.createContext("/internal/cdss/classify-dicom", exchange -> {
            lastContentType = exchange.getRequestHeaders().getFirst("Content-Type");
            lastReceivedBody = exchange.getRequestBody().readAllBytes();
            byte[] resp = mlStubBody.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(mlStubStatus, resp.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(resp);
            }
        });
        mlStubServer.start();
    }

    @AfterAll
    static void stopMlStub() {
        if (mlStubServer != null) {
            mlStubServer.stop(0);
        }
    }

    @DynamicPropertySource
    static void mlProps(DynamicPropertyRegistry registry) {
        registry.add("neuroguard.ml.base-url", () -> "http://127.0.0.1:" + mlStubServer.getAddress().getPort());
    }

    @Autowired
    private AppointmentRepository appointmentRepository;

    @Autowired
    private MriOrderRepository mriOrderRepository;

    @Autowired
    private DicomStudyRepository dicomStudyRepository;

    @Autowired
    private DicomSeriesRepository dicomSeriesRepository;

    @Autowired
    private DicomInstanceRepository dicomInstanceRepository;

    @Autowired
    private DicomStorageService dicomStorageService;

    private MriOrder createOrder(MriOrderStatus status, String indication) {
        Appointment appt = new Appointment();
        appt.setPatient(patientA);
        appt.setStaff(neurologist);
        appt.setScheduledTime(Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MICROS));
        appt.setStatus(AppointmentStatus.COMPLETED);
        appt.setReason("TEST cdss visit");
        appt = appointmentRepository.saveAndFlush(appt);

        MriOrder order = new MriOrder();
        order.setAppointment(appt);
        order.setPatient(patientA);
        order.setAccessionNumber("ACC-2026-" + UUID.randomUUID().toString().substring(0, 6));
        order.setIndication(indication);
        order.setStatus(status);
        return mriOrderRepository.saveAndFlush(order);
    }

    @Test
    void cdssAChecksOrderStatusAndProtocolAndSupportsReviews() throws Exception {
        MriOrder ordered = createOrder(MriOrderStatus.ORDERED, "Brain tumour evaluation");
        assertStandardError(
                postJson("/api/mri-orders/" + ordered.getId() + "/cdss/run", bearer(neurologist),
                        Map.of("seriesUid", "1.2.3.4", "availableSequences", List.of("T1", "T2", "FLAIR", "T1+C"))),
                409
        );

        MriOrder acquired = createOrder(MriOrderStatus.ACQUIRED, "Rule out brain tumour");
        String runJson = postJson("/api/mri-orders/" + acquired.getId() + "/cdss/run", bearer(radiologist),
                Map.of("seriesUid", "1.2.840.10008.1", "availableSequences", List.of("T1", "T2", "FLAIR")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.type").value("PROTOCOL_CHECK"))
                .andExpect(jsonPath("$.protocolVerified").value(false))
                .andExpect(jsonPath("$.missingSequences", contains("T1+C")))
                .andExpect(jsonPath("$.output.indicationCategory").value("BRAIN_TUMOUR_MASS"))
                .andReturn().getResponse().getContentAsString();

        JsonNode created = objectMapper.readTree(runJson);
        String resultId = created.get("id").asText();

        postJson("/api/mri-orders/" + acquired.getId() + "/cdss/run", bearer(neurologist),
                Map.of("seriesUid", "1.2.840.10008.2", "availableSequences", List.of("T1", "T2", "FLAIR", "T1+C", "DWI")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.protocolVerified").value(true))
                .andExpect(jsonPath("$.missingSequences", hasSize(0)));

        postJson("/api/cdss/results/" + resultId + "/review", bearer(radiologist),
                Map.of("decision", "MODIFY", "notes", "Order post-contrast T1 sequence"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.decision").value("MODIFY"))
                .andExpect(jsonPath("$.notes").value("Order post-contrast T1 sequence"));

        get("/api/mri-orders/" + acquired.getId() + "/cdss", bearer(neurologist))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(2)))
                .andExpect(jsonPath("$[1].reviews", hasSize(1)))
                .andExpect(jsonPath("$[1].reviews[0].decision").value("MODIFY"));
    }

    @Test
    void cdssAMatchesSuspectedMsIndication() throws Exception {
        MriOrder msOrder = createOrder(MriOrderStatus.ACQUIRED, "Suspected MS");
        postJson("/api/mri-orders/" + msOrder.getId() + "/cdss/run", bearer(neurologist),
                Map.of("seriesUid", "1.2.3.5", "availableSequences", List.of("T2", "FLAIR", "T1+C")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.protocolVerified").value(true))
                .andExpect(jsonPath("$.output.indicationCategory").value("MULTIPLE_SCLEROSIS"));
    }

    @Test
    void cdssAMatchesTiaAsWholeWordOnly() throws Exception {
        MriOrder initialHeadache = createOrder(MriOrderStatus.ACQUIRED, "Initial evaluation of headache");
        postJson("/api/mri-orders/" + initialHeadache.getId() + "/cdss/run", bearer(neurologist),
                Map.of("seriesUid", "1.2.3.6", "availableSequences", List.of("T1", "T2", "FLAIR")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.output.indicationCategory").value("HEADACHE_ROUTINE"))
                .andExpect(jsonPath("$.protocolVerified").value(true));

        MriOrder potentialMs = createOrder(MriOrderStatus.ACQUIRED, "Potential demyelination");
        postJson("/api/mri-orders/" + potentialMs.getId() + "/cdss/run", bearer(neurologist),
                Map.of("seriesUid", "1.2.3.7", "availableSequences", List.of("T2", "FLAIR", "C+ T1W")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.output.indicationCategory").value("MULTIPLE_SCLEROSIS"))
                .andExpect(jsonPath("$.protocolVerified").value(true));

        MriOrder actualTia = createOrder(MriOrderStatus.ACQUIRED, "Suspected TIA");
        postJson("/api/mri-orders/" + actualTia.getId() + "/cdss/run", bearer(neurologist),
                Map.of("seriesUid", "1.2.3.8", "availableSequences", List.of("DWI", "FLAIR", "T2*/SWI")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.output.indicationCategory").value("ACUTE_STROKE_TIA"))
                .andExpect(jsonPath("$.protocolVerified").value(true));
    }

    @Test
    void cdssPermissionsRestrictNonClinicians() throws Exception {
        MriOrder order = createOrder(MriOrderStatus.ACQUIRED, "Headache");
        for (Staff s : List.of(admin, mriTech, biomedEngineer, billingClerk)) {
            assertStandardError(get("/api/mri-orders/" + order.getId() + "/cdss", bearer(s)), 403);
        }
        assertStandardError(get("/api/mri-orders/" + order.getId() + "/cdss", bearer(patientA)), 403);
    }

    @Test
    void cdssBClassifiesValidImageAndRejectsInvalidUploads() throws Exception {
        mlStubStatus = 200;
        mlStubBody = """
                {"predictedClass":"GLIOMA","confidence":0.87,"classProbabilities":{"GLIOMA":0.87,"MENINGIOMA":0.06,"NOTUMOR":0.04,"PITUITARY":0.03},"modelVersion":"resnet50-brain-mri-v1","assistiveOnly":true,"requiresClinicianReview":true}
                """;

        MockMultipartFile validFile = new MockMultipartFile(
                "file", "scan.jpg", "image/jpeg", new byte[]{1, 2, 3, 4});

        mockMvc.perform(MockMvcRequestBuilders.multipart("/api/cdss/demo/classify")
                        .file(validFile)
                        .header("Authorization", bearer(radiologist)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.predictedClass").value("GLIOMA"))
                .andExpect(jsonPath("$.modelVersion").value("resnet50-brain-mri-v1"));

        assertTrue(lastContentType != null && lastContentType.startsWith("multipart/form-data"));
        assertTrue(new String(lastReceivedBody, StandardCharsets.UTF_8).contains("scan.jpg"));

        MockMultipartFile badType = new MockMultipartFile(
                "file", "notes.txt", "text/plain", "hello".getBytes(StandardCharsets.UTF_8));
        assertStandardError(
                mockMvc.perform(MockMvcRequestBuilders.multipart("/api/cdss/demo/classify")
                        .file(badType)
                        .header("Authorization", bearer(neurologist))),
                400
        );

        MockMultipartFile emptyFile = new MockMultipartFile(
                "file", "empty.png", "image/png", new byte[0]);
        assertStandardError(
                mockMvc.perform(MockMvcRequestBuilders.multipart("/api/cdss/demo/classify")
                        .file(emptyFile)
                        .header("Authorization", bearer(neurologist))),
                400
        );

        assertStandardError(
                mockMvc.perform(MockMvcRequestBuilders.multipart("/api/cdss/demo/classify")
                        .file(validFile)
                        .header("Authorization", bearer(mriTech))),
                403
        );
    }

    @Test
    void cdssBPropagatesMlErrorsCleanly() throws Exception {
        mlStubStatus = 422;
        mlStubBody = """
                {"detail":"Cannot identify image file"}
                """;
        MockMultipartFile corrupt = new MockMultipartFile(
                "file", "corrupt.png", "image/png", new byte[]{9, 9, 9});
        var corruptRes = mockMvc.perform(MockMvcRequestBuilders.multipart("/api/cdss/demo/classify")
                .file(corrupt)
                .header("Authorization", bearer(neurologist)));
        assertStandardError(corruptRes, 400);
        corruptRes.andExpect(jsonPath("$.message").value("Cannot identify image file"));
    }

    @Test
    void cdssBRunsOnStoredDicomStudyAndUploadedDicom() throws Exception {
        mlStubStatus = 200;
        mlStubBody = """
                {"predictedClass":"MENINGIOMA","confidence":0.92,"classProbabilities":{"GLIOMA":0.03,"MENINGIOMA":0.92,"NOTUMOR":0.03,"PITUITARY":0.02},"modelVersion":"resnet50-brain-mri-v1","assistiveOnly":true,"requiresClinicianReview":true,"inputMode":"DICOM_SERIES","slicesEvaluated":1,"totalSlices":1}
                """;

        MriOrder order = createOrder(MriOrderStatus.ACQUIRED, "Rule out meningioma");
        DicomStudy study = new DicomStudy();
        study.setOrder(order);
        study.setPatient(patientA);
        study.setStudyInstanceUid("1.2.840.10008.99." + UUID.randomUUID());
        study.setAccessionNumber(order.getAccessionNumber());
        study.setPatientMatchStatus(PatientMatchStatus.MATCHED);
        study = dicomStudyRepository.saveAndFlush(study);

        DicomSeries series = new DicomSeries();
        series.setStudy(study);
        series.setSeriesInstanceUid("1.2.840.10008.99.1." + UUID.randomUUID());
        series.setSequenceType("T1+C");
        series.setSliceCount(1);
        series = dicomSeriesRepository.saveAndFlush(series);

        String sopUid = "1.2.840.10008.99.1.1." + UUID.randomUUID();
        String path = dicomStorageService.store(study.getStudyInstanceUid(), series.getSeriesInstanceUid(), sopUid, new byte[]{1, 2, 3, 4});
        DicomInstance inst = new DicomInstance();
        inst.setSeries(series);
        inst.setSopInstanceUid(sopUid);
        inst.setInstanceNumber(1);
        inst.setFilePath(path);
        inst.setFileSizeBytes(4);
        inst = dicomInstanceRepository.saveAndFlush(inst);

        postJson("/api/mri-orders/" + order.getId() + "/cdss/tumour-triage?seriesId=" + series.getId(), bearer(radiologist), Map.of())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.type").value("TUMOUR_TRIAGE"))
                .andExpect(jsonPath("$.output.predictedClass").value("MENINGIOMA"));

        postJson("/api/dicom/series/" + series.getId() + "/cdss/tumour-triage?instanceId=" + inst.getId(), bearer(neurologist), Map.of())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.predictedClass").value("MENINGIOMA"))
                .andExpect(jsonPath("$.orderId").value(order.getId().toString()));

        MockMultipartFile dcmFile = new MockMultipartFile(
                "files", "slice1.dcm", "application/dicom", new byte[]{1, 2, 3, 4});
        mockMvc.perform(MockMvcRequestBuilders.multipart("/api/cdss/demo/classify-dicom")
                        .file(dcmFile)
                        .header("Authorization", bearer(radiologist)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.predictedClass").value("MENINGIOMA"));
    }
}
