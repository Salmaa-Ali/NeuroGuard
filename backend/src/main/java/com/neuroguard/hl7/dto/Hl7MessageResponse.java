package com.neuroguard.hl7.dto;

import com.neuroguard.hl7.entity.Hl7Direction;
import com.neuroguard.hl7.entity.Hl7Message;
import com.neuroguard.hl7.entity.Hl7MessageStatus;
import com.neuroguard.hl7.entity.Hl7MessageType;

import java.time.Instant;
import java.util.UUID;

public record Hl7MessageResponse(
        UUID id,
        String messageControlId,
        Hl7MessageType messageType,
        Hl7Direction direction,
        Hl7MessageStatus status,
        String ackCode,
        String errorCode,
        String errorMessage,
        String rawMessage,
        int retryCount,
        Instant nextRetryAt,
        UUID patientId,
        UUID appointmentId,
        UUID orderId,
        UUID reportId,
        Instant createdAt,
        Instant updatedAt
) {
    public static Hl7MessageResponse from(Hl7Message m) {
        return new Hl7MessageResponse(
                m.getId(),
                m.getMessageControlId(),
                m.getMessageType(),
                m.getDirection(),
                m.getStatus(),
                m.getAckCode(),
                m.getErrorCode(),
                m.getErrorMessage(),
                m.getRawMessage(),
                m.getRetryCount(),
                m.getNextRetryAt(),
                m.getPatient() != null ? m.getPatient().getId() : null,
                m.getAppointment() != null ? m.getAppointment().getId() : null,
                m.getMriOrder() != null ? m.getMriOrder().getId() : null,
                m.getReportId(),
                m.getCreatedAt(),
                m.getUpdatedAt()
        );
    }
}