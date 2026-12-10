package com.neuroguard.report.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.UUID;

public record CreateReportRequest(
        @NotNull UUID orderId,
        @NotBlank String findings,
        String impression,
        @Size(max = 10) String icd10Code
) {
}
