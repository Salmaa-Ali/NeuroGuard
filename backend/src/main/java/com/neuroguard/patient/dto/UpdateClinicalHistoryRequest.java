package com.neuroguard.patient.dto;

import jakarta.validation.constraints.Size;

/** Clinician-managed history; null or blank clears the current value. */
public record UpdateClinicalHistoryRequest(
        @Size(max = 5000, message = "must be at most 5000 characters")
        String neurologyHistory
) {
}
