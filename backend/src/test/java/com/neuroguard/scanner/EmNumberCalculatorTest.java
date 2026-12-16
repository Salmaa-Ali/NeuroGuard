package com.neuroguard.scanner;

import com.neuroguard.scanner.service.EmNumberCalculator;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** WHO "Medical equipment maintenance programme overview" (2011), Appendix A.1: 6 + 4 + 5 + history. */
class EmNumberCalculatorTest {

    @ParameterizedTest
    @CsvSource({
            "0, -2, 13, Insignificant",
            "1, -1, 14, Minimal",
            "2,  0, 15, Average",
            "3,  0, 15, Average",
            "4,  1, 16, Moderate",
            "5,  1, 16, Moderate",
            "6,  2, 17, Significant",
    })
    void historyBands(long failuresIn30Months, int factor, int em, String label) {
        EmNumberCalculator.Em result = EmNumberCalculator.of(failuresIn30Months);
        assertEquals(factor, result.historyFactor());
        assertEquals(em, result.number());
        assertEquals(label, result.failureHistory());
    }
}
