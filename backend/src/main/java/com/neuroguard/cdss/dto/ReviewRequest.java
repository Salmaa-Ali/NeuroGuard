package com.neuroguard.cdss.dto;
import com.neuroguard.cdss.entity.ClinicianDecision;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
public record ReviewRequest(@NotNull ClinicianDecision decision, @Size(max = 4000) String notes) {}
