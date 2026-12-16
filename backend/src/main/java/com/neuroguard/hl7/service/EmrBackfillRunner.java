package com.neuroguard.hl7.service;

import com.neuroguard.appointment.repository.AppointmentRepository;
import com.neuroguard.hl7.dto.EmrPatientRecordResponse;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.patient.entity.Patient;
import com.neuroguard.patient.repository.PatientRepository;
import com.neuroguard.report.entity.ReportStatus;
import com.neuroguard.report.repository.RadiologyReportRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "neuroguard.hl7.enabled", havingValue = "true", matchIfMissing = true)
public class EmrBackfillRunner {

    private final PatientRepository patientRepository;
    private final AppointmentRepository appointmentRepository;
    private final MriOrderRepository mriOrderRepository;
    private final RadiologyReportRepository reportRepository;
    private final EmrReadbackService emrReadbackService;
    private final Hl7DispatchService hl7DispatchService;

    @Async
    @EventListener(ApplicationReadyEvent.class)
    public void backfillMissingPatients() {
        if (!emrReadbackService.isEmrHealthy()) {
            log.debug("Skipping EMR startup backfill: EMR simulator is not reachable");
            return;
        }
        int synced = 0;
        for (Patient patient : patientRepository.findAll()) {
            if (needsSync(patient)) {
                if (hl7DispatchService.syncPatientToEmr(patient.getPatientNumber())) {
                    synced++;
                }
            }
        }
        if (synced > 0) {
            log.info("EMR startup backfill synced {} patient(s)", synced);
        }
    }

    private boolean needsSync(Patient patient) {
        EmrPatientRecordResponse existing = emrReadbackService.fetchIfPresent(patient.getPatientNumber());
        if (existing == null) {
            return true;
        }
        if ((existing.appointments() == null || existing.appointments().isEmpty())
                && appointmentRepository.findByPatientId(patient.getId(), PageRequest.of(0, 1)).hasContent()) {
            return true;
        }
        if ((existing.orders() == null || existing.orders().isEmpty())
                && mriOrderRepository.findByPatientId(patient.getId(), PageRequest.of(0, 1)).hasContent()) {
            return true;
        }
        return (existing.reports() == null || existing.reports().isEmpty())
                && !reportRepository.findByPatientIdAndStatusOrderByCreatedAtDesc(patient.getId(), ReportStatus.SIGNED)
                        .isEmpty();
    }
}
