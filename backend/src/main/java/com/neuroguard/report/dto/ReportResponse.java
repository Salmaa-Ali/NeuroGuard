package com.neuroguard.report.dto;

import com.neuroguard.report.entity.RadiologyReport;
import com.neuroguard.report.entity.ReportStatus;

import java.time.Instant;
import java.util.UUID;

public record ReportResponse(
        UUID id,
        UUID orderId,
        String accessionNumber,
        String indication,
        UUID patientId,
        String patientNumber,
        String patientName,
        UUID radiologistId,
        String radiologistName,
        ReportStatus status,
        String findings,
        String impression,
        String icd10Code,
        Instant signedAt,
        Instant createdAt,
        Instant updatedAt
) {
    public static ReportResponse from(RadiologyReport r) {
        return new ReportResponse(
                r.getId(),
                r.getOrder().getId(),
                r.getOrder().getAccessionNumber(),
                r.getOrder().getIndication(),
                r.getPatient().getId(),
                r.getPatient().getPatientNumber(),
                r.getPatient().getName(),
                r.getRadiologist().getId(),
                r.getRadiologist().getName(),
                r.getStatus(),
                r.getFindings(),
                r.getImpression(),
                r.getIcd10Code(),
                r.getSignedAt(),
                r.getCreatedAt(),
                r.getUpdatedAt()
        );
    }
}
