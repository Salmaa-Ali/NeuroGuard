package com.neuroguard.patient.service;

import com.neuroguard.audit.AuditAction;
import com.neuroguard.audit.service.AuditService;
import com.neuroguard.common.PageResponse;
import com.neuroguard.common.ResourceNotFoundException;
import com.neuroguard.hl7.event.PatientProfileUpdatedEvent;
import com.neuroguard.patient.dto.PatientSummary;
import com.neuroguard.patient.dto.UpdateClinicalHistoryRequest;
import com.neuroguard.patient.dto.UpdatePatientProfileRequest;
import com.neuroguard.patient.entity.Patient;
import com.neuroguard.patient.repository.PatientRepository;
import com.neuroguard.security.CurrentUser;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
public class PatientService {

    private static final int MAX_PAGE_SIZE = 100;

    private final PatientRepository patientRepository;
    private final AuditService auditService;
    private final ApplicationEventPublisher eventPublisher;

    public PatientService(PatientRepository patientRepository, AuditService auditService,
                          ApplicationEventPublisher eventPublisher) {
        this.patientRepository = patientRepository;
        this.auditService = auditService;
        this.eventPublisher = eventPublisher;
    }

    @Transactional(readOnly = true)
    public PageResponse<PatientSummary> list(String q, int page, int size) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), MAX_PAGE_SIZE);
        String query = q == null ? null : q.trim();
        Page<PatientSummary> result = patientRepository
                .search(query, PageRequest.of(safePage, safeSize))
                .map(PatientSummary::from);
        return PageResponse.from(result);
    }

    @Transactional(readOnly = true)
    public PatientSummary getSummary(UUID patientId) {
        return patientRepository.findById(patientId)
                .map(PatientSummary::from)
                .orElseThrow(() -> new ResourceNotFoundException("Patient", patientId));
    }

    @Transactional(readOnly = true)
    public PatientSummary getByPatientNumber(String patientNumber) {
        return patientRepository.findByPatientNumber(patientNumber.trim())
                .map(PatientSummary::from)
                .orElseThrow(() -> new ResourceNotFoundException("Patient", patientNumber));
    }

    @Transactional
    public PatientSummary updateOwnProfile(UUID patientId, UpdatePatientProfileRequest request) {
        Patient patient = requirePatient(patientId);
        patient.setName(request.name().trim());
        patient.setDateOfBirth(request.dateOfBirth());
        patient.setPhone(request.phone() == null || request.phone().isBlank() ? null : request.phone().trim());
        patient = patientRepository.saveAndFlush(patient);

        CurrentUser actor = CurrentUser.require();
        auditService.record(actor.actorType(), actor.id(), AuditAction.PATIENT_PROFILE_UPDATED,
                "PATIENT", patient.getId());
        eventPublisher.publishEvent(new PatientProfileUpdatedEvent(patient.getId()));
        return PatientSummary.from(patient);
    }

    @Transactional
    public PatientSummary updateClinicalHistory(UUID patientId, UpdateClinicalHistoryRequest request) {
        Patient patient = requirePatient(patientId);
        patient.setNeurologyHistory(request.neurologyHistory() == null || request.neurologyHistory().isBlank()
                ? null : request.neurologyHistory().trim());
        patient = patientRepository.saveAndFlush(patient);

        CurrentUser actor = CurrentUser.require();
        auditService.record(actor.actorType(), actor.id(), AuditAction.PATIENT_HISTORY_UPDATED,
                "PATIENT", patient.getId());
        return PatientSummary.from(patient);
    }

    private Patient requirePatient(UUID patientId) {
        return patientRepository.findById(patientId)
                .orElseThrow(() -> new ResourceNotFoundException("Patient", patientId));
    }
}
