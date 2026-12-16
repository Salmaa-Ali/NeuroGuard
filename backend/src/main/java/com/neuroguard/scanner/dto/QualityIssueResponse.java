package com.neuroguard.scanner.dto;

import com.neuroguard.scanner.entity.QualityIssue;
import com.neuroguard.scanner.entity.QualityIssueStatus;

import java.time.Instant;
import java.util.UUID;

public record QualityIssueResponse(
        UUID id,
        UUID scannerId,
        String scannerName,
        UUID studyId,
        String description,
        QualityIssueStatus status,
        boolean confirmedFault,
        String resolutionNote,
        String openedByName,
        String resolvedByName,
        Instant openedAt,
        Instant resolvedAt) {

    public static QualityIssueResponse from(QualityIssue i) {
        return new QualityIssueResponse(i.getId(), i.getScanner().getId(), i.getScanner().getName(),
                i.getStudy() == null ? null : i.getStudy().getId(), i.getDescription(), i.getStatus(),
                i.isConfirmedFault(), i.getResolutionNote(), i.getOpenedBy().getName(),
                i.getResolvedBy() == null ? null : i.getResolvedBy().getName(), i.getCreatedAt(), i.getResolvedAt());
    }
}
