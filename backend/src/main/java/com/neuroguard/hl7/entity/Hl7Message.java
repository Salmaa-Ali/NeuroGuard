package com.neuroguard.hl7.entity;

import com.neuroguard.appointment.entity.Appointment;
import com.neuroguard.common.BaseEntity;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.patient.entity.Patient;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "hl7_message")
@Getter
@Setter
@NoArgsConstructor
public class Hl7Message extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "message_id")
    private UUID id;

    @Column(name = "message_control_id", nullable = false, unique = true, length = 64)
    private String messageControlId;

    @Enumerated(EnumType.STRING)
    @Column(name = "message_type", nullable = false, length = 20)
    private Hl7MessageType messageType;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Hl7Direction direction = Hl7Direction.OUTBOUND;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Hl7MessageStatus status = Hl7MessageStatus.PENDING;

    @Column(name = "ack_code", length = 8)
    private String ackCode;

    @Column(name = "error_code", length = 64)
    private String errorCode;

    @Column(name = "error_message", columnDefinition = "text")
    private String errorMessage;

    @Column(name = "raw_message", nullable = false, columnDefinition = "text")
    private String rawMessage;

    @Column(name = "retry_count", nullable = false)
    private int retryCount = 0;

    @Column(name = "next_retry_at")
    private Instant nextRetryAt;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "patient_id")
    private Patient patient;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "appointment_id")
    private Appointment appointment;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "order_id")
    private MriOrder mriOrder;

    @Column(name = "report_id")
    private UUID reportId;
}