package com.neuroguard.scanner.dto;

import com.neuroguard.scanner.entity.CalibrationResult;
import com.neuroguard.scanner.entity.QaStatus;
import com.neuroguard.scanner.entity.ScannerStatus;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/** One row of the scanner list. emNumber is today's equipment management number (see EmNumberCalculator). */
public record ScannerListItem(
        UUID id,
        String name,
        String manufacturer,
        String model,
        double fieldStrength,
        String stationName,
        ScannerStatus status,
        QaStatus qaStatus,
        Instant lastQaAt,
        CalibrationResult lastQaResult,
        LocalDate nextDueDate,
        int emNumber,
        int historyFactor,
        String failureHistory) {
}
