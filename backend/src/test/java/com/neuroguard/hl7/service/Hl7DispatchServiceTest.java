package com.neuroguard.hl7.service;

import com.neuroguard.appointment.entity.Appointment;
import com.neuroguard.appointment.repository.AppointmentRepository;
import com.neuroguard.audit.service.AuditService;
import com.neuroguard.hl7.entity.Hl7Message;
import com.neuroguard.hl7.entity.Hl7MessageStatus;
import com.neuroguard.hl7.repository.Hl7MessageRepository;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.patient.entity.Patient;
import com.neuroguard.patient.repository.PatientRepository;
import com.neuroguard.report.entity.RadiologyReport;
import com.neuroguard.report.entity.ReportStatus;
import com.neuroguard.report.repository.RadiologyReportRepository;
import com.neuroguard.staff.entity.Staff;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class Hl7DispatchServiceTest {

    @Mock private Hl7MessageRepository hl7Repository;
    @Mock private PatientRepository patientRepository;
    @Mock private AppointmentRepository appointmentRepository;
    @Mock private MriOrderRepository mriOrderRepository;
    @Mock private RadiologyReportRepository reportRepository;
    @Mock private Hl7MessageBuilder messageBuilder;
    @Mock private MllpClientService mllpClient;
    @Mock private AuditService auditService;

    @InjectMocks
    private Hl7DispatchService dispatchService;

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(dispatchService, "maxRetries", 3);
    }

    @Test
    void sendAdtA04_marksFailedAndSchedulesBackoff_whenEmrUnreachable() {
        UUID patientId = UUID.randomUUID();
        Patient patient = new Patient();
        patient.setId(patientId);
        patient.setPatientNumber("NG-01007");

        when(patientRepository.findById(patientId)).thenReturn(Optional.of(patient));
        when(messageBuilder.newControlId()).thenReturn("NG-CTRL-1");
        when(messageBuilder.buildAdtA04(patient, "NG-CTRL-1")).thenReturn("MSH|...");
        when(mllpClient.send("MSH|..."))
                .thenReturn(new MllpClientService.MllpResult(false, null, "CONNECTION_ERROR", "Connection refused"));

        dispatchService.sendAdtA04(patientId);

        ArgumentCaptor<Hl7Message> captor = ArgumentCaptor.forClass(Hl7Message.class);
        verify(hl7Repository, atLeastOnce()).save(captor.capture());
        Hl7Message saved = captor.getValue();

        assertThat(saved.getStatus()).isEqualTo(Hl7MessageStatus.FAILED);
        assertThat(saved.getErrorCode()).isEqualTo("CONNECTION_ERROR");
        assertThat(saved.getNextRetryAt()).isAfter(Instant.now());
    }

    @Test
    void retryFailedMessages_incrementsRetryAndAcknowledges_whenEmrRecovers() {
        Hl7Message failed = new Hl7Message();
        failed.setId(UUID.randomUUID());
        failed.setStatus(Hl7MessageStatus.FAILED);
        failed.setRetryCount(0);
        failed.setRawMessage("MSH|...");
        failed.setNextRetryAt(Instant.now().minusSeconds(10));

        when(hl7Repository.findByStatusAndRetryCountLessThanAndNextRetryAtLessThanEqual(
                eq(Hl7MessageStatus.FAILED), anyInt(), any(Instant.class)))
                .thenReturn(List.of(failed));
        when(mllpClient.send("MSH|..."))
                .thenReturn(new MllpClientService.MllpResult(true, "AA", null, null));

        dispatchService.retryFailedMessages();

        assertThat(failed.getRetryCount()).isEqualTo(1);
        assertThat(failed.getStatus()).isEqualTo(Hl7MessageStatus.ACKNOWLEDGED);
        assertThat(failed.getAckCode()).isEqualTo("AA");
        assertThat(failed.getNextRetryAt()).isNull();
    }

    @Test
    void sendOruR01_combinesFindingsAndImpressionAndAcknowledges() {
        UUID reportId = UUID.randomUUID();
        Patient patient = new Patient();
        patient.setId(UUID.randomUUID());
        patient.setPatientNumber("NG-01007");
        Staff radiologist = new Staff();
        radiologist.setName("Sara Ali");
        MriOrder order = new MriOrder();
        order.setAccessionNumber("ACC-2026-000025");

        RadiologyReport report = new RadiologyReport();
        report.setId(reportId);
        report.setPatient(patient);
        report.setRadiologist(radiologist);
        report.setOrder(order);
        report.setFindings("Line 1\nLine 2");
        report.setImpression("Normal brain MRI");
        report.setIcd10Code("R51");

        when(reportRepository.findById(reportId)).thenReturn(Optional.of(report));
        when(messageBuilder.newControlId()).thenReturn("NG-CTRL-ORU");
        when(messageBuilder.buildOruR01(
                patient,
                "ACC-2026-000025",
                "Sara Ali",
                "Line 1\nLine 2\nImpression: Normal brain MRI",
                "R51",
                "NG-CTRL-ORU")).thenReturn("MSH|...");
        when(mllpClient.send("MSH|..."))
                .thenReturn(new MllpClientService.MllpResult(true, "AA", null, null));

        dispatchService.sendOruR01(reportId);

        ArgumentCaptor<Hl7Message> captor = ArgumentCaptor.forClass(Hl7Message.class);
        verify(hl7Repository, atLeastOnce()).save(captor.capture());
        assertThat(captor.getValue().getStatus()).isEqualTo(Hl7MessageStatus.ACKNOWLEDGED);
    }

    @Test
    void syncPatientToEmr_dispatchesDemographicsAppointmentsOrdersAndSignedReports() {
        UUID patientId = UUID.randomUUID();
        Patient patient = new Patient();
        patient.setId(patientId);
        patient.setPatientNumber("NG-01014");
        patient.setName("Sozy Mohamed");

        Appointment appt = new Appointment();
        appt.setId(UUID.randomUUID());
        appt.setPatient(patient);

        MriOrder order = new MriOrder();
        order.setId(UUID.randomUUID());
        order.setPatient(patient);
        order.setAppointment(appt);
        order.setAccessionNumber("ACC-2026-001014");

        Staff radiologist = new Staff();
        radiologist.setName("Sara Ali");
        RadiologyReport report = new RadiologyReport();
        report.setId(UUID.randomUUID());
        report.setPatient(patient);
        report.setOrder(order);
        report.setRadiologist(radiologist);
        report.setStatus(ReportStatus.SIGNED);
        report.setFindings("Normal scan");

        when(patientRepository.findByPatientNumber("NG-01014")).thenReturn(Optional.of(patient));
        when(appointmentRepository.findByPatientId(eq(patientId), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(appt)));
        when(mriOrderRepository.findByPatientId(eq(patientId), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(order)));
        when(reportRepository.findByPatientIdAndStatusOrderByCreatedAtDesc(patientId, ReportStatus.SIGNED))
                .thenReturn(List.of(report));

        when(messageBuilder.newControlId()).thenReturn("C1", "C2", "C3", "C4");
        when(messageBuilder.buildAdtA04(patient, "C1")).thenReturn("ADT");
        when(messageBuilder.buildSiuS12(appt, "C2")).thenReturn("SIU");
        when(messageBuilder.buildOrmO01(order, "C3")).thenReturn("ORM");
        when(messageBuilder.buildOruR01(patient, "ACC-2026-001014", "Sara Ali", "Normal scan", null, "C4"))
                .thenReturn("ORU");
        when(mllpClient.send(any())).thenReturn(new MllpClientService.MllpResult(true, "AA", null, null));

        boolean synced = dispatchService.syncPatientToEmr("NG-01014");

        assertThat(synced).isTrue();
        verify(mllpClient).send("ADT");
        verify(mllpClient).send("SIU");
        verify(mllpClient).send("ORM");
        verify(mllpClient).send("ORU");
    }
}