package com.neuroguard.imaging.dto;

import jakarta.validation.constraints.NotNull;

import java.util.UUID;

public record ReconcileStudyRequest(
        @NotNull UUID orderId,
        String notes
) {
}
