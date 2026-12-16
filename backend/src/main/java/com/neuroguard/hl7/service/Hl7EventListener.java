package com.neuroguard.hl7.service;

import com.neuroguard.hl7.event.AppointmentBookedEvent;
import com.neuroguard.hl7.event.MriOrderCreatedEvent;
import com.neuroguard.hl7.event.PatientProfileUpdatedEvent;
import com.neuroguard.hl7.event.PatientRegisteredEvent;
import com.neuroguard.hl7.event.ReportSignedEvent;
import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "neuroguard.hl7.enabled", havingValue = "true", matchIfMissing = true)
public class Hl7EventListener {

    private final Hl7DispatchService dispatchService;

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onPatientRegistered(PatientRegisteredEvent event) {
        dispatchService.sendAdtA04(event.patientId());
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onPatientProfileUpdated(PatientProfileUpdatedEvent event) {
        dispatchService.sendAdtA04(event.patientId());
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onAppointmentBooked(AppointmentBookedEvent event) {
        dispatchService.sendSiuS12(event.appointmentId());
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onMriOrderCreated(MriOrderCreatedEvent event) {
        dispatchService.sendOrmO01(event.orderId());
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onReportSigned(ReportSignedEvent event) {
        dispatchService.sendOruR01(event.reportId());
    }
}