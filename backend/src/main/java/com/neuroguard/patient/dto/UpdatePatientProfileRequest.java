package com.neuroguard.patient.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/** Patient-editable demographics. Login email, patient number, credentials, and clinical history are excluded. */
public record UpdatePatientProfileRequest(
        @NotBlank(message = "is required")
        @Size(max = 255, message = "must be at most 255 characters")
        String name,

        @NotNull(message = "is required")
        @Past(message = "must be in the past")
        LocalDate dateOfBirth,

        @Size(max = 50, message = "must be at most 50 characters")
        String phone
) {
}
