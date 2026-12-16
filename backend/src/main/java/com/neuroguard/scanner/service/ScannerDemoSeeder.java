package com.neuroguard.scanner.service;

import com.neuroguard.scanner.dto.RecordCalibrationRequest;
import com.neuroguard.scanner.entity.QaTest;
import com.neuroguard.scanner.entity.ScannerDevice;
import com.neuroguard.scanner.repository.CalibrationSessionRepository;
import com.neuroguard.scanner.repository.QaTestRepository;
import com.neuroguard.scanner.repository.ScannerDeviceRepository;
import com.neuroguard.staff.entity.BaseRole;
import com.neuroguard.staff.entity.PermissionScope;
import com.neuroguard.staff.entity.Staff;
import com.neuroguard.staff.repository.StaffRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Dev-only data for the scanner QA module: the ACR large-phantom tests and demo scanners with history from
 * 2018. The twelve scanners carry the manufacturer, model, serial number and field strength found in the headers
 * of the public sample MRI dataset the project is demonstrated with (scans from May 2018 to October 2023), so an
 * uploaded study links to its scanner by serial number. Their QA sessions and measurements are invented, hence
 * the TEST prefix. Safe to run on every start: a test is only written while it is missing or still a placeholder,
 * and a scanner only gets history while it has none.
 *
 * <p>Tolerances: ACR "Large and Medium Phantom Test Guidance" (19 October 2022), large phantom accreditation
 * pass/fail limits. These are not routine quality control action limits; a medical physicist should confirm them.
 */
@Component
@Profile("dev")
public class ScannerDemoSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(ScannerDemoSeeder.class);

    static final LocalDate HISTORY_START = LocalDate.of(2018, 1, 15);
    private static final int INTERVAL_DAYS = 90;

    static final String REFERENCE = "ACR Large and Medium Phantom Test Guidance (19 Oct 2022), large phantom "
            + "accreditation pass/fail limit. Confirm with a medical physicist.";

    private final ScannerDeviceRepository scanners;
    private final QaTestRepository qaTests;
    private final StaffRepository staffRepository;
    private final PasswordEncoder passwordEncoder;
    private final CalibrationService calibrationService;
    private final CalibrationSessionRepository sessions;
    private final Clock clock;

    public ScannerDemoSeeder(ScannerDeviceRepository scanners, QaTestRepository qaTests,
                             StaffRepository staffRepository, PasswordEncoder passwordEncoder,
                             CalibrationService calibrationService, CalibrationSessionRepository sessions,
                             Clock clock) {
        this.scanners = scanners;
        this.qaTests = qaTests;
        this.staffRepository = staffRepository;
        this.passwordEncoder = passwordEncoder;
        this.calibrationService = calibrationService;
        this.sessions = sessions;
        this.clock = clock;
    }

    /**
     * One demo scanner. {@code failedSessions} are session numbers (0 = January 2018) with a ghosting failure;
     * {@code lastDay} stops the history early, which leaves a scanner overdue.
     */
    private record Demo(String name, String manufacturer, String model, String serial, double tesla,
                        Set<Integer> failedSessions, LocalDate lastDay) {
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        List<QaTest> tests = seedQaTests();
        LocalDate today = LocalDate.now(clock);
        List<Demo> demos = List.of(
                new Demo("TEST Siemens Verio 3T", "Siemens", "Verio", "60041", 3.0, Set.of(18), today),
                new Demo("TEST Siemens Avanto 1.5T (26776)", "Siemens", "Avanto", "26776", 1.5,
                        Set.of(12, 29), today),
                new Demo("TEST Siemens Avanto 1.5T (27129)", "Siemens", "Avanto", "27129", 1.5, Set.of(), today),
                new Demo("TEST Siemens Skyra 3T", "Siemens", "Skyra", "45675", 3.0, Set.of(34, 35, 36), today),
                new Demo("TEST Siemens Vida 3T", "Siemens", "MAGNETOM Vida", "176436", 3.0, Set.of(), today),
                new Demo("TEST Siemens TrioTim 3T", "Siemens", "TrioTim", "35148", 3.0, Set.of(9), today),
                new Demo("TEST Philips Achieva 1.5T", "Philips", "Achieva", "32451", 1.5,
                        Set.of(), LocalDate.of(2026, 3, 1)),
                new Demo("TEST Philips Achieva 3T (34082)", "Philips", "Achieva", "34082", 3.0, Set.of(), today),
                new Demo("TEST Philips Achieva 3T (38185)", "Philips", "Achieva", "38185", 3.0,
                        Set.of(30, 33), today),
                new Demo("TEST Philips Ingenia 3T", "Philips", "Ingenia", "71702", 3.0, Set.of(21), today),
                new Demo("TEST GE Discovery MR750w 3T", "GE", "Discovery MR750w", "000000000000gehc", 3.0,
                        Set.of(), today),
                new Demo("TEST GE Signa Excite 1.5T", "GE", "Signa Excite", "0000082427130025", 1.5,
                        Set.of(14, 31), today));
        Staff engineer = null;
        for (Demo demo : demos) {
            ScannerDevice scanner = scanners.findBySerialNumberIgnoreCase(demo.serial()).orElse(null);
            if (scanner != null && sessions.existsByScannerId(scanner.getId())) {
                continue;
            }
            if (engineer == null) {
                engineer = seedEngineer();
            }
            seedHistory(scanner != null ? scanner : createScanner(demo), demo, tests, engineer, today);
        }
    }

    private ScannerDevice createScanner(Demo demo) {
        ScannerDevice s = new ScannerDevice();
        s.setName(demo.name());
        s.setManufacturer(demo.manufacturer());
        s.setModel(demo.model());
        s.setSerialNumber(demo.serial());
        s.setFieldStrength(demo.tesla());
        s.setLocation("TEST Radiology");
        s.setInstallDate(LocalDate.of(2017, 6, 1));
        s.setCalibrationIntervalDays(INTERVAL_DAYS);
        return scanners.save(s);
    }

    private void seedHistory(ScannerDevice s, Demo demo, List<QaTest> tests, Staff engineer, LocalDate today) {
        LocalDate day = HISTORY_START;
        for (int n = 0; !day.isAfter(demo.lastDay()) && !day.isAfter(today); n++) {
            List<RecordCalibrationRequest.Measurement> rows = new ArrayList<>();
            boolean fail = demo.failedSessions().contains(n);
            for (QaTest t : tests) {
                if (t.appliesTo(demo.tesla())) {
                    boolean failThis = fail && t.getCode().equals("ACR_GHOST");
                    rows.add(new RecordCalibrationRequest.Measurement(t.getId(), value(t, n, failThis)));
                }
            }
            Instant when = day.atStartOfDay(ZoneOffset.UTC).toInstant();
            calibrationService.persist(s, new RecordCalibrationRequest(when,
                    fail ? "TEST ghosting above limit" : "TEST routine QA", "TEST-CERT-" + day, rows), engineer);
            day = day.plusDays(s.getCalibrationIntervalDays());
        }
        log.info("Seeded demo scanner {} with QA history from {}", demo.name(), HISTORY_START.getYear());
    }

    /** A synthetic value: comfortably inside the limits, with a little variation; above the limit when failing. */
    private static BigDecimal value(QaTest t, int n, boolean fail) {
        Double lower = t.getLowerLimit() == null ? null : t.getLowerLimit().doubleValue();
        Double upper = t.getUpperLimit() == null ? null : t.getUpperLimit().doubleValue();
        double wobble = Math.sin(n * 1.7 + t.getCode().length());
        double v;
        if (fail && upper != null) {
            v = upper * 1.3;
        } else if (lower != null && upper != null) {
            v = (lower + upper) / 2 + (upper - lower) / 2 * 0.4 * wobble;
        } else if (upper != null) {
            v = upper * (0.7 + 0.08 * wobble);
        } else if (lower != null) {
            v = lower * 1.06 + wobble;
        } else {
            v = 0;
        }
        boolean count = "spokes".equals(t.getUnit());
        return BigDecimal.valueOf(v).setScale(count ? 0 : 2, RoundingMode.HALF_UP);
    }

    private List<QaTest> seedQaTests() {
        List<QaTest> tests = new ArrayList<>();
        tests.add(qaTest("ACR_GEOM", "Geometric accuracy (190 mm length)", "mm", "187", "193", null, null));
        tests.add(qaTest("ACR_HCSR", "High-contrast spatial resolution", "mm", null, "1.0", null, null));
        tests.add(qaTest("ACR_SLICE_THK", "Slice thickness accuracy", "mm", "4.0", "6.0", null, null));
        tests.add(qaTest("ACR_SLICE_POS", "Slice position accuracy (bar difference)", "mm", "-7", "7", null, null));
        tests.add(qaTest("ACR_PIU", "Image intensity uniformity, below 3 T", "%", "85", null, null, 3.0));
        tests.add(qaTest("ACR_PIU_3T", "Image intensity uniformity, 3 T", "%", "80", null, 3.0, null));
        tests.add(qaTest("ACR_GHOST", "Percent signal ghosting", "%", null, "3.0", null, null));
        tests.add(qaTest("ACR_LCD_T1", "Low-contrast detectability T1, 1.5 T", "spokes", "30", null, 1.5, 3.0));
        tests.add(qaTest("ACR_LCD_T2", "Low-contrast detectability T2, 1.5 T", "spokes", "25", null, 1.5, 3.0));
        tests.add(qaTest("ACR_LCD_T1_3T", "Low-contrast detectability T1, 3 T", "spokes", "37", null, 3.0, null));
        tests.add(qaTest("ACR_LCD_T2_3T", "Low-contrast detectability T2, 3 T", "spokes", "37", null, 3.0, null));
        // The old single low-contrast placeholder is replaced by the field-strength rows above.
        qaTests.findAll().stream()
                .filter(t -> t.getCode().equals("ACR_LCD") && t.isPlaceholder())
                .forEach(t -> t.setActive(false));
        return tests;
    }

    private QaTest qaTest(String code, String name, String unit, String lower, String upper,
                          Double minTesla, Double maxTesla) {
        QaTest t = qaTests.findAll().stream().filter(q -> q.getCode().equals(code)).findFirst().orElse(null);
        if (t != null && !t.isPlaceholder()) {
            return t;
        }
        if (t == null) {
            t = new QaTest();
            t.setCode(code);
            t.setActive(true);
        }
        t.setName(name);
        t.setUnit(unit);
        t.setLowerLimit(lower == null ? null : new BigDecimal(lower));
        t.setUpperLimit(upper == null ? null : new BigDecimal(upper));
        t.setMinFieldStrength(minTesla);
        t.setMaxFieldStrength(maxTesla);
        t.setReference(REFERENCE);
        t.setPlaceholder(false);
        return qaTests.save(t);
    }

    /** Uses an existing biomedical engineer, or creates a TEST one that cannot log in (random password). */
    private Staff seedEngineer() {
        return staffRepository.findAll().stream()
                .filter(s -> s.getPermissionScope() == PermissionScope.BIOMEDICAL_ENGINEER)
                .findFirst()
                .orElseGet(() -> {
                    Staff s = new Staff();
                    s.setName("TEST Biomedical Engineer (seed)");
                    s.setEmail("test.biomed.seed@neuroguard.invalid");
                    s.setPasswordHash(passwordEncoder.encode(UUID.randomUUID().toString()));
                    s.setBaseRole(BaseRole.CLINICAL_STAFF);
                    s.setPermissionScope(PermissionScope.BIOMEDICAL_ENGINEER);
                    return staffRepository.save(s);
                });
    }
}
