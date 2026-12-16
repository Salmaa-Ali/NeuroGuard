package com.neuroguard.scanner.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.UUID;

public record OpenQualityIssueRequest(
        @NotNull UUID scannerId,
        UUID studyId,
        @NotBlank @Size(max = 2000) String description) {
}
