package com.neuroguard.report.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UpdateReportRequest(
        @NotBlank String findings,
        String impression,
        @Size(max = 10) String icd10Code
) {
}
