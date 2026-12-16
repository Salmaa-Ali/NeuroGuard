package com.neuroguard.scanner.dto;

import com.neuroguard.scanner.entity.QualityIssueStatus;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record UpdateQualityIssueRequest(
        @NotNull QualityIssueStatus status,
        @Size(max = 2000) String resolutionNote,
        boolean confirmedFault) {
}
