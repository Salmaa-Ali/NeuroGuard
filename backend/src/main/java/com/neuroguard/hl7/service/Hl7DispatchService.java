package com.neuroguard.hl7.service;

import com.neuroguard.appointment.entity.Appointment;
import com.neuroguard.appointment.repository.AppointmentRepository;
import com.neuroguard.audit.AuditAction;
import com.neuroguard.audit.service.AuditService;
import com.neuroguard.audit.entity.ActorType;
import com.neuroguard.security.CurrentUser;
import com.neuroguard.common.ResourceNotFoundException;
import com.neuroguard.hl7.dto.Hl7MessageResponse;
import com.neuroguard.hl7.entity.Hl7Direction;
import com.neuroguard.hl7.entity.Hl7Message;
import com.neuroguard.hl7.entity.Hl7MessageStatus;
import com.neuroguard.hl7.entity.Hl7MessageType;
import com.neuroguard.hl7.repository.Hl7MessageRepository;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.patient.entity.Patient;
import com.neuroguard.patient.repository.PatientRepository;
import com.neuroguard.report.entity.RadiologyReport;
import com.neuroguard.report.entity.ReportStatus;
import com.neuroguard.report.repository.RadiologyReportRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class Hl7DispatchService {

    private final Hl7MessageRepository hl7Repository;
    private final PatientRepository patientRepository;
    private final AppointmentRepository appointmentRepository;
    private final MriOrderRepository mriOrderRepository;
    private final RadiologyReportRepository reportRepository;
    private final Hl7MessageBuilder messageBuilder;
    private final MllpClientService mllpClient;
    private final AuditService auditService;

    @Value("${neuroguard.hl7.max-retries:3}")
    private int maxRetries;

    @Transactional
    public void sendAdtA04(UUID patientId) {
        Patient patient = patientRepository.findById(patientId).orElse(null);
        if (patient == null) {
            log.warn("Skipping ADT^A04: patient {} not found", patientId);
            return;
        }
        doSendAdtA04(patient);
    }

    @Transactional
    public void sendSiuS12(UUID appointmentId) {
        Appointment appointment = appointmentRepository.findById(appointmentId).orElse(null);
        if (appointment == null) {
            log.warn("Skipping SIU^S12: appointment {} not found", appointmentId);
            return;
        }
        doSendSiuS12(appointment);
    }

    @Transactional
    public void sendOrmO01(UUID orderId) {
        MriOrder order = mriOrderRepository.findById(orderId).orElse(null);
        if (order == null) {
            log.warn("Skipping ORM^O01: MRI order {} not found", orderId);
            return;
        }
        doSendOrmO01(order);
    }

    @Transactional
    public void sendOruR01(UUID reportId) {
        RadiologyReport report = reportRepository.findById(reportId).orElse(null);
        if (report == null) {
            log.warn("Skipping ORU^R01: radiology report {} not found", reportId);
            return;
        }
        doSendOruR01(report);
    }

    @Transactional
    public boolean syncPatientToEmr(String patientNumber) {
        if (patientNumber == null || patientNumber.isBlank()) {
            return false;
        }
        Patient patient = patientRepository.findByPatientNumber(patientNumber.trim()).orElse(null);
        if (patient == null) {
            return false;
        }
        if (!doSendAdtA04(patient)) {
            return false;
        }
        List<Appointment> appts = appointmentRepository.findByPatientId(patient.getId(), Pageable.unpaged()).getContent();
        for (Appointment appt : appts) {
            doSendSiuS12(appt);
        }
        List<MriOrder> patientOrders = mriOrderRepository.findByPatientId(patient.getId(), Pageable.unpaged()).getContent();
        for (MriOrder order : patientOrders) {
            doSendOrmO01(order);
        }
        List<RadiologyReport> signedReports = reportRepository.findByPatientIdAndStatusOrderByCreatedAtDesc(
                patient.getId(), ReportStatus.SIGNED);
        for (RadiologyReport report : signedReports) {
            doSendOruR01(report);
        }
        return true;
    }

    @Transactional(readOnly = true)
    public Page<Hl7MessageResponse> listMessages(Hl7MessageStatus status, Hl7MessageType type, Pageable pageable) {
        return hl7Repository.findFiltered(status, type, pageable).map(Hl7MessageResponse::from);
    }

    @Transactional
    public Hl7MessageResponse manualRetry(UUID messageId) {
        Hl7Message msg = hl7Repository.findById(messageId)
                .orElseThrow(() -> new ResourceNotFoundException("HL7 message not found: " + messageId));
        refreshRawMessageIfPossible(msg);
        transmitAndUpdate(msg);
        auditService.record(ActorType.STAFF,
                            CurrentUser.require().id(),
                            AuditAction.HL7_MESSAGE_RETRIED,
                            "HL7_MESSAGE",
                            msg.getId());
        return Hl7MessageResponse.from(msg);
    }

    @Transactional
    public void retryFailedMessages() {
        var due = hl7Repository.findByStatusAndRetryCountLessThanAndNextRetryAtLessThanEqual(
                Hl7MessageStatus.FAILED, maxRetries, Instant.now());
        for (Hl7Message msg : due) {
            msg.setRetryCount(msg.getRetryCount() + 1);
            refreshRawMessageIfPossible(msg);
            transmitAndUpdate(msg);
        }
    }

    private boolean doSendAdtA04(Patient patient) {
        String controlId = messageBuilder.newControlId();
        String raw = messageBuilder.buildAdtA04(patient, controlId);

        Hl7Message msg = new Hl7Message();
        msg.setMessageControlId(controlId);
        msg.setMessageType(Hl7MessageType.ADT_A04);
        msg.setDirection(Hl7Direction.OUTBOUND);
        msg.setStatus(Hl7MessageStatus.PENDING);
        msg.setRawMessage(raw);
        msg.setPatient(patient);
        hl7Repository.save(msg);

        return transmitAndUpdate(msg);
    }

    private void doSendSiuS12(Appointment appointment) {
        String controlId = messageBuilder.newControlId();
        String raw = messageBuilder.buildSiuS12(appointment, controlId);

        Hl7Message msg = new Hl7Message();
        msg.setMessageControlId(controlId);
        msg.setMessageType(Hl7MessageType.SIU_S12);
        msg.setDirection(Hl7Direction.OUTBOUND);
        msg.setStatus(Hl7MessageStatus.PENDING);
        msg.setRawMessage(raw);
        msg.setPatient(appointment.getPatient());
        msg.setAppointment(appointment);
        hl7Repository.save(msg);

        transmitAndUpdate(msg);
    }

    private void doSendOrmO01(MriOrder order) {
        String controlId = messageBuilder.newControlId();
        String raw = messageBuilder.buildOrmO01(order, controlId);

        Hl7Message msg = new Hl7Message();
        msg.setMessageControlId(controlId);
        msg.setMessageType(Hl7MessageType.ORM_O01);
        msg.setDirection(Hl7Direction.OUTBOUND);
        msg.setStatus(Hl7MessageStatus.PENDING);
        msg.setRawMessage(raw);
        msg.setPatient(order.getPatient());
        msg.setAppointment(order.getAppointment());
        msg.setMriOrder(order);
        hl7Repository.save(msg);

        transmitAndUpdate(msg);
    }

    private void doSendOruR01(RadiologyReport report) {
        String combinedFindings = buildCombinedFindings(report);
        String controlId = messageBuilder.newControlId();
        String raw = messageBuilder.buildOruR01(
                report.getPatient(),
                report.getOrder().getAccessionNumber(),
                report.getRadiologist().getName(),
                combinedFindings,
                report.getIcd10Code(),
                controlId
        );

        Hl7Message msg = new Hl7Message();
        msg.setMessageControlId(controlId);
        msg.setMessageType(Hl7MessageType.ORU_R01);
        msg.setDirection(Hl7Direction.OUTBOUND);
        msg.setStatus(Hl7MessageStatus.PENDING);
        msg.setRawMessage(raw);
        msg.setPatient(report.getPatient());
        msg.setAppointment(report.getOrder().getAppointment());
        msg.setMriOrder(report.getOrder());
        msg.setReportId(report.getId());
        hl7Repository.save(msg);

        transmitAndUpdate(msg);
    }

    private void refreshRawMessageIfPossible(Hl7Message msg) {
        if (msg.getMessageType() == Hl7MessageType.ORU_R01 && msg.getReportId() != null) {
            reportRepository.findById(msg.getReportId()).ifPresent(report ->
                    msg.setRawMessage(messageBuilder.buildOruR01(
                            report.getPatient(),
                            report.getOrder().getAccessionNumber(),
                            report.getRadiologist().getName(),
                            buildCombinedFindings(report),
                            report.getIcd10Code(),
                            msg.getMessageControlId()
                    )));
        } else if (msg.getMessageType() == Hl7MessageType.ADT_A04 && msg.getPatient() != null) {
            patientRepository.findById(msg.getPatient().getId()).ifPresent(patient ->
                    msg.setRawMessage(messageBuilder.buildAdtA04(patient, msg.getMessageControlId())));
        }
    }

    private static String buildCombinedFindings(RadiologyReport report) {
        return report.getImpression() != null && !report.getImpression().isBlank()
                ? report.getFindings() + "\nImpression: " + report.getImpression()
                : report.getFindings();
    }

    private boolean transmitAndUpdate(Hl7Message msg) {
        msg.setStatus(Hl7MessageStatus.SENT);
        MllpClientService.MllpResult result = mllpClient.send(msg.getRawMessage());
        if (result.acknowledged()) {
            msg.setStatus(Hl7MessageStatus.ACKNOWLEDGED);
            msg.setAckCode(result.ackCode());
            msg.setErrorCode(null);
            msg.setErrorMessage(null);
            msg.setNextRetryAt(null);
        } else {
            msg.setStatus(Hl7MessageStatus.FAILED);
            msg.setAckCode(result.ackCode());
            msg.setErrorCode(result.errorCode());
            msg.setErrorMessage(result.errorMessage());
            long backoffMinutes = (long) Math.pow(2, msg.getRetryCount()); // 1, 2, 4 min
            msg.setNextRetryAt(Instant.now().plus(backoffMinutes, ChronoUnit.MINUTES));
        }
        hl7Repository.save(msg);
        return result.acknowledged();
    }
}