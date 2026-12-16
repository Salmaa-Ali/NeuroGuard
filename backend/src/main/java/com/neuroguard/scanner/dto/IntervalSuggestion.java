package com.neuroguard.scanner.dto;

/** A suggestion only: the biomedical engineer decides. suggestedDays is null when nothing can be said. */
public record IntervalSuggestion(int currentDays, Integer suggestedDays, String reason) {
}
