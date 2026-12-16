package com.neuroguard.scanner.dto;

import java.math.BigDecimal;
import java.time.Instant;

/** One measurement of one QA test on one scanner, with the limits that applied that day. */
public record TrendPoint(
        Instant performedAt,
        BigDecimal value,
        BigDecimal lowerLimit,
        BigDecimal upperLimit,
        boolean withinTolerance) {
}
