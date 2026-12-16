package com.neuroguard.patient.service;

import com.neuroguard.audit.service.AuditService;
import com.neuroguard.hl7.event.PatientProfileUpdatedEvent;
import com.neuroguard.patient.dto.PatientSummary;
import com.neuroguard.patient.dto.UpdatePatientProfileRequest;
import com.neuroguard.patient.entity.Patient;
import com.neuroguard.patient.repository.PatientRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PatientServiceTest {

    @Mock private PatientRepository patientRepository;
    @Mock private AuditService auditService;
    @Mock private ApplicationEventPublisher eventPublisher;

    private PatientService patientService;
    private UUID patientId;

    @BeforeEach
    void setUp() {
        patientService = new PatientService(patientRepository, auditService, eventPublisher);
        patientId = UUID.randomUUID();
        Jwt jwt = Jwt.withTokenValue("test-token")
                .header("alg", "none")
                .subject(patientId.toString())
                .claim("user_type", "PATIENT")
                .claim("role", "PATIENT")
                .issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(3600))
                .build();
        SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void updateOwnProfile_publishesPatientProfileUpdatedEventForEmrSync() {
        Patient patient = new Patient();
        patient.setId(patientId);
        patient.setPatientNumber("NG-01028");
        patient.setName("Basant Ali");
        patient.setDateOfBirth(LocalDate.of(1999, 5, 10));

        when(patientRepository.findById(patientId)).thenReturn(Optional.of(patient));
        when(patientRepository.saveAndFlush(any(Patient.class))).thenAnswer(inv -> inv.getArgument(0));

        PatientSummary updated = patientService.updateOwnProfile(
                patientId,
                new UpdatePatientProfileRequest("Basant Ali", LocalDate.of(1999, 5, 10), "01012345678")
        );

        assertThat(updated.phone()).isEqualTo("01012345678");
        ArgumentCaptor<Object> eventCaptor = ArgumentCaptor.forClass(Object.class);
        verify(eventPublisher).publishEvent(eventCaptor.capture());
        assertThat(eventCaptor.getValue()).isEqualTo(new PatientProfileUpdatedEvent(patientId));
    }
}
