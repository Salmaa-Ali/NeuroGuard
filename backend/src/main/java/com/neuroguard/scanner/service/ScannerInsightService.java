package com.neuroguard.scanner.service;

import com.neuroguard.scanner.dto.IntervalSuggestion;
import com.neuroguard.scanner.dto.TrendPoint;
import com.neuroguard.scanner.entity.CalibrationMeasurement;
import com.neuroguard.scanner.entity.CalibrationSession;
import com.neuroguard.scanner.entity.ScannerDevice;
import com.neuroguard.scanner.repository.CalibrationMeasurementRepository;
import com.neuroguard.scanner.repository.CalibrationSessionRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

/**
 * Trends and the QA interval suggestion.
 *
 * <p>The suggestion follows the "staircase" method of ILAC-G24:2022 / OIML D 10:2022, section 6.2: extend (or
 * keep) the interval if results are within a chosen percentage of the tolerance range, otherwise reduce it. The
 * guide fixes neither the percentage nor the step size: 80 % and 25 % are our choices, and it was written for
 * measuring equipment, not specifically for MRI scanners.
 */
@Service
public class ScannerInsightService {

    static final double ACCEPT_FRACTION = 0.8;
    static final double STEP = 0.25;
    static final int MIN_DAYS = 7;
    static final int MAX_DAYS = 365;

    private final ScannerService scannerService;
    private final CalibrationSessionRepository sessions;
    private final CalibrationMeasurementRepository measurements;

    public ScannerInsightService(ScannerService scannerService, CalibrationSessionRepository sessions,
                                 CalibrationMeasurementRepository measurements) {
        this.scannerService = scannerService;
        this.sessions = sessions;
        this.measurements = measurements;
    }

    @Transactional(readOnly = true)
    public List<TrendPoint> trend(UUID scannerId, UUID qaTestId) {
        scannerService.find(scannerId);
        return measurements.findTrend(scannerId, qaTestId).stream()
                .map(m -> new TrendPoint(m.getSession().getPerformedAt(), m.getMeasuredValue(), m.getLowerLimit(),
                        m.getUpperLimit(), m.isWithinTolerance()))
                .toList();
    }

    @Transactional(readOnly = true)
    public IntervalSuggestion intervalSuggestion(UUID scannerId) {
        ScannerDevice scanner = scannerService.find(scannerId);
        int current = scanner.getCalibrationIntervalDays();
        CalibrationSession last = sessions.findFirstByScannerIdOrderByPerformedAtDescIdDesc(scannerId).orElse(null);
        if (last == null) {
            return new IntervalSuggestion(current, null, "No QA session has been recorded yet.");
        }
        // The step starts from the interval the last session was recorded under. If the scanner's interval differs,
        // it was already changed after that session: stepping again from the same results would compound.
        long usedByLastSession = ChronoUnit.DAYS.between(
                LocalDate.ofInstant(last.getPerformedAt(), ZoneOffset.UTC), last.getNextDueDate());
        if (usedByLastSession != current) {
            return new IntervalSuggestion(current, null,
                    "The interval was changed after the last QA session. It applies from the next session, "
                            + "which also brings the next suggestion.");
        }
        long outside = measurements.findBySessionIdIn(List.of(last.getId())).stream()
                .filter(m -> !wellWithin(m))
                .count();
        if (outside == 0) {
            int longer = (int) Math.min(MAX_DAYS, Math.round(current * (1 + STEP)));
            return new IntervalSuggestion(current, Math.max(current, longer),
                    "Every result of the last session was within 80 % of its tolerance range.");
        }
        int shorter = (int) Math.max(MIN_DAYS, Math.round(current * (1 - STEP)));
        return new IntervalSuggestion(current, Math.min(current, shorter),
                outside + " result(s) of the last session were outside 80 % of the tolerance range.");
    }

    /** Failed is never acceptable; with two limits the value must also lie in the middle 80 % of the range. */
    private static boolean wellWithin(CalibrationMeasurement m) {
        if (!m.isWithinTolerance()) {
            return false;
        }
        BigDecimal lower = m.getLowerLimit();
        BigDecimal upper = m.getUpperLimit();
        if (lower == null || upper == null) {
            return true;
        }
        double centre = (lower.doubleValue() + upper.doubleValue()) / 2;
        double half = (upper.doubleValue() - lower.doubleValue()) / 2;
        return Math.abs(m.getMeasuredValue().doubleValue() - centre) <= ACCEPT_FRACTION * half + 1e-9;
    }
}
