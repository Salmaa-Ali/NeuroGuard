package com.neuroguard.imaging;

import com.fasterxml.jackson.databind.JsonNode;
import com.neuroguard.appointment.entity.Appointment;
import com.neuroguard.appointment.entity.AppointmentStatus;
import com.neuroguard.appointment.repository.AppointmentRepository;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.imaging.entity.MriOrderStatus;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.imaging.service.AccessionNumberGenerator;
import com.neuroguard.patient.entity.Patient;
import com.neuroguard.support.AbstractIntegrationTest;
import org.dcm4che3.data.Attributes;
import org.dcm4che3.data.Tag;
import org.dcm4che3.data.UID;
import org.dcm4che3.data.VR;
import org.dcm4che3.io.DicomOutputStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class DicomIngestionTest extends AbstractIntegrationTest {

    @Autowired
    private AppointmentRepository appointmentRepository;

    @Autowired
    private MriOrderRepository mriOrderRepository;

    @Autowired
    private AccessionNumberGenerator accessionNumberGenerator;

    private MriOrder orderA;

    @BeforeEach
    void setupOrder() {
        Appointment appt = new Appointment();
        appt.setPatient(patientA);
        appt.setStaff(neurologist);
        appt.setScheduledTime(Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MICROS));
        appt.setStatus(AppointmentStatus.SCHEDULED);
        appt.setReason("TEST headache");
        appt = appointmentRepository.saveAndFlush(appt);

        MriOrder order = new MriOrder();
        order.setAppointment(appt);
        order.setPatient(patientA);
        order.setAccessionNumber(accessionNumberGenerator.next());
        order.setIndication("Brain tumour evaluation");
        order.setStatus(MriOrderStatus.ORDERED);
        orderA = mriOrderRepository.saveAndFlush(order);
    }

    private static byte[] buildDicomBytes(
            String studyUid,
            String seriesUid,
            String sopUid,
            String patientId,
            String patientName,
            String accessionNumber,
            String seriesDescription,
            int seriesNumber,
            int instanceNumber
    ) throws Exception {
        Attributes attrs = new Attributes();
        attrs.setString(Tag.StudyInstanceUID, VR.UI, studyUid);
        attrs.setString(Tag.SeriesInstanceUID, VR.UI, seriesUid);
        attrs.setString(Tag.SOPInstanceUID, VR.UI, sopUid);
        attrs.setString(Tag.SOPClassUID, VR.UI, UID.MRImageStorage);
        attrs.setString(Tag.Modality, VR.CS, "MR");
        attrs.setString(Tag.PatientID, VR.LO, patientId);
        attrs.setString(Tag.PatientName, VR.PN, patientName);
        if (accessionNumber != null) {
            attrs.setString(Tag.AccessionNumber, VR.SH, accessionNumber);
        }
        attrs.setString(Tag.StudyDescription, VR.LO, "Brain MRI w/ and w/o contrast");
        attrs.setString(Tag.SeriesDescription, VR.LO, seriesDescription);
        attrs.setInt(Tag.SeriesNumber, VR.IS, seriesNumber);
        attrs.setInt(Tag.InstanceNumber, VR.IS, instanceNumber);
        attrs.setDouble(Tag.SliceThickness, VR.DS, 1.5);
        attrs.setDouble(Tag.RepetitionTime, VR.DS, 2000.0);
        attrs.setDouble(Tag.EchoTime, VR.DS, 15.0);

        Attributes fmi = attrs.createFileMetaInformation(UID.ExplicitVRLittleEndian);
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (DicomOutputStream dos = new DicomOutputStream(baos, UID.ExplicitVRLittleEndian)) {
            dos.writeDataset(fmi, attrs);
        }
        return baos.toByteArray();
    }

    @Test
    void uploadZipAndRunCdssFromRealDicom() throws Exception {
        String studyUid = "1.2.826.0.1.3680043.8.498.1001";
        byte[] t1 = buildDicomBytes(studyUid, studyUid + ".1", studyUid + ".1.1",
                patientA.getPatientNumber(), patientA.getName(), orderA.getAccessionNumber(),
                "Axial T1 SE", 1, 1);
        byte[] t2 = buildDicomBytes(studyUid, studyUid + ".2", studyUid + ".2.1",
                patientA.getPatientNumber(), patientA.getName(), orderA.getAccessionNumber(),
                "Axial T2 TSE", 2, 1);
        byte[] flair = buildDicomBytes(studyUid, studyUid + ".3", studyUid + ".3.1",
                patientA.getPatientNumber(), patientA.getName(), orderA.getAccessionNumber(),
                "Axial FLAIR", 3, 1);
        byte[] t1c = buildDicomBytes(studyUid, studyUid + ".4", studyUid + ".4.1",
                patientA.getPatientNumber(), patientA.getName(), orderA.getAccessionNumber(),
                "Axial T1+C Post Contrast", 4, 1);

        ByteArrayOutputStream zipBaos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(zipBaos)) {
            zos.putNextEntry(new ZipEntry("t1.dcm"));
            zos.write(t1);
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("t2.dcm"));
            zos.write(t2);
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("flair.dcm"));
            zos.write(flair);
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("t1c.dcm"));
            zos.write(t1c);
            zos.closeEntry();
        }

        MockMultipartFile zipFile = new MockMultipartFile(
                "files", "brain_study.zip", "application/zip", zipBaos.toByteArray());

        mockMvc.perform(MockMvcRequestBuilders.multipart("/api/dicom/upload")
                        .file(zipFile)
                        .header("Authorization", bearer(mriTech)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.importedInstances").value(4))
                .andExpect(jsonPath("$.studies", hasSize(1)))
                .andExpect(jsonPath("$.studies[0].patientMatchStatus").value("MATCHED"))
                .andExpect(jsonPath("$.studies[0].series", hasSize(4)))
                .andExpect(jsonPath("$.studies[0].series[0].sequenceType").value("T1"))
                .andExpect(jsonPath("$.studies[0].series[1].sequenceType").value("T2"))
                .andExpect(jsonPath("$.studies[0].series[2].sequenceType").value("FLAIR"))
                .andExpect(jsonPath("$.studies[0].series[3].sequenceType").value("T1+C"));

        // CDSS-A runs directly from the real DICOM study
        mockMvc.perform(MockMvcRequestBuilders.post("/api/mri-orders/" + orderA.getId() + "/cdss/run-from-dicom")
                        .header("Authorization", bearer(radiologist)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.protocolVerified").value(true));
    }

    @Test
    void mismatchedPatientGoesToReconciliationQueueAndCanBeResolved() throws Exception {
        String studyUid = "1.2.826.0.1.3680043.8.498.2002";
        byte[] dcm = buildDicomBytes(studyUid, studyUid + ".1", studyUid + ".1.1",
                "WRONG-PID-999", "Wrong Patient", orderA.getAccessionNumber(),
                "Axial T1", 1, 1);

        MockMultipartFile file = new MockMultipartFile("files", "mismatch.dcm", "application/dicom", dcm);

        String uploadJson = mockMvc.perform(MockMvcRequestBuilders.multipart("/api/dicom/upload")
                        .file(file)
                        .header("Authorization", bearer(mriTech)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.studies[0].patientMatchStatus").value("MISMATCHED"))
                .andReturn().getResponse().getContentAsString();

        JsonNode root = objectMapper.readTree(uploadJson);
        String studyId = root.get("studies").get(0).get("id").asText();

        // Patient must NOT see mismatched study
        mockMvc.perform(MockMvcRequestBuilders.get("/api/dicom/studies")
                        .header("Authorization", bearer(patientA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(0)));

        // Reconciliation queue shows it
        mockMvc.perform(MockMvcRequestBuilders.get("/api/dicom/reconciliation")
                        .header("Authorization", bearer(mriTech)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)));

        // Reconcile it
        postJson("/api/dicom/studies/" + studyId + "/reconcile", bearer(mriTech),
                Map.of("orderId", orderA.getId().toString(), "notes", "Verified patient identity"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.patientMatchStatus").value("RECONCILED"));

        // Now patient can see it
        mockMvc.perform(MockMvcRequestBuilders.get("/api/dicom/studies")
                        .header("Authorization", bearer(patientA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)));
    }
}
