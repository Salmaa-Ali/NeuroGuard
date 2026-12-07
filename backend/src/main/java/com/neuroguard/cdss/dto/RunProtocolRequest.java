package com.neuroguard.cdss.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import java.util.List;

public record RunProtocolRequest(
    @NotBlank @Size(max = 128) String seriesUid,
    @NotEmpty List<@NotBlank @Size(max = 120) String> availableSequences
) {}
