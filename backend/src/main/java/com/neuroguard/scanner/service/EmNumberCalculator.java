package com.neuroguard.scanner.service;

/**
 * Equipment management (EM) number of an MRI scanner.
 *
 * <pre>
 * EM = Function + Application (physical risk) + Maintenance + History
 * </pre>
 *
 * Source: WHO, <i>Medical equipment maintenance programme overview</i> (2011), Appendix A.1, pages 44-45, a
 * modified Fennigkoh and Smith (1989) model. A device with EM of 12 or more belongs in the maintenance
 * programme. The appendix is a sample scheme.
 *
 * <p>WHO does not score MRI scanners itself. Our classification: Function 6 (additional physiological
 * monitoring and diagnostic), Application 4 (potential patient or operator injury: projectiles, burns),
 * Maintenance 5 (extensive: routine calibration and part replacement). "Equipment failures" are counted as
 * failed QA sessions plus quality issues confirmed as faults, over the last 30 months.
 */
public final class EmNumberCalculator {

    public static final int FUNCTION = 6;
    public static final int APPLICATION = 4;
    public static final int MAINTENANCE = 5;
    public static final int WINDOW_MONTHS = 30;

    public record Em(int number, int historyFactor, String failureHistory) {
    }

    private EmNumberCalculator() {
    }

    /**
     * WHO history bands, applied to the average time between failures over 30 months:
     * more than one every 6 months +2; one every 6-9 months +1; one every 9-18 months 0;
     * one every 18-30 months -1; less than one in the past 30 months -2.
     */
    public static Em of(long failuresInWindow) {
        int factor;
        String label;
        if (failuresInWindow <= 0) {
            factor = -2;
            label = "Insignificant";
        } else {
            double monthsPerFailure = (double) WINDOW_MONTHS / failuresInWindow;
            if (monthsPerFailure < 6) {
                factor = 2;
                label = "Significant";
            } else if (monthsPerFailure < 9) {
                factor = 1;
                label = "Moderate";
            } else if (monthsPerFailure < 18) {
                factor = 0;
                label = "Average";
            } else {
                factor = -1;
                label = "Minimal";
            }
        }
        return new Em(FUNCTION + APPLICATION + MAINTENANCE + factor, factor, label);
    }
}
