package com.neuroguard.scanner.service;

import com.neuroguard.scanner.entity.CalibrationResult;
import com.neuroguard.scanner.repository.CalibrationSessionRepository;
import com.neuroguard.scanner.repository.QualityIssueRepository;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;

/** Counts a scanner's failures and turns them into its EM number. */
@Service
public class ScannerRiskService {

    private final CalibrationSessionRepository sessions;
    private final QualityIssueRepository issues;

    public ScannerRiskService(CalibrationSessionRepository sessions, QualityIssueRepository issues) {
        this.sessions = sessions;
        this.issues = issues;
    }

    /** EM number at the end of the given UTC day. */
    public EmNumberCalculator.Em em(UUID scannerId, LocalDate asOf) {
        return EmNumberCalculator.of(failures(scannerId, asOf.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant()));
    }

    /** EM number including a session that is being recorded and is not saved yet. */
    EmNumberCalculator.Em emAfterSession(UUID scannerId, Instant performedAt, boolean failed) {
        return EmNumberCalculator.of(failures(scannerId, performedAt) + (failed ? 1 : 0));
    }

    private long failures(UUID scannerId, Instant before) {
        Instant from = before.atZone(ZoneOffset.UTC).minusMonths(EmNumberCalculator.WINDOW_MONTHS).toInstant();
        return sessions.countByScannerIdAndResultAndPerformedAtGreaterThanEqualAndPerformedAtBefore(
                scannerId, CalibrationResult.FAIL, from, before)
                + issues.countByScannerIdAndConfirmedFaultTrueAndCreatedAtGreaterThanEqualAndCreatedAtBefore(
                        scannerId, from, before);
    }
}
