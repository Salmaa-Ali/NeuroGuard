package com.neuroguard.scanner;

import com.neuroguard.scanner.repository.QaTestRepository;
import com.neuroguard.scanner.repository.ScannerDeviceRepository;
import com.neuroguard.scanner.service.CalibrationService;
import com.neuroguard.scanner.service.ScannerDemoSeeder;
import com.neuroguard.staff.repository.StaffRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Quality issues, trend, interval suggestion, manual scanner linking and the demo data. */
class ScannerImprovementsTest extends ScannerTestSupport {

    private static final Instant NOW = Instant.parse("2026-12-16T12:00:00Z");

    @Autowired ScannerDeviceRepository scannerRepository;
    @Autowired QaTestRepository qaTestRepository;
    @Autowired StaffRepository staffRepository;
    @Autowired PasswordEncoder encoder;
    @Autowired CalibrationService calibrationService;
    @Autowired com.neuroguard.scanner.repository.CalibrationSessionRepository sessionRepository;

    private String scannerId;
    private String geom;

    @BeforeEach
    void setUp() throws Exception {
        testClock.setInstant(NOW);
        scannerId = createScanner("TEST MRI-1", "TEST-SN-1", 100);
        geom = createQaTest("TEST_GEOM", 188, 192);
    }

    private Map<String, Object> issueBody(String description) {
        Map<String, Object> body = new HashMap<>();
        body.put("scannerId", scannerId);
        body.put("description", description);
        return body;
    }

    private Map<String, Object> update(String newStatus, String note, boolean fault) {
        Map<String, Object> body = new HashMap<>();
        body.put("status", newStatus);
        body.put("resolutionNote", note);
        body.put("confirmedFault", fault);
        return body;
    }

    @Test
    void qualityIssueGoesFromClinicianToEngineerAndIsAudited() throws Exception {
        postJson("/api/quality-issues", bearer(biomedEngineer), issueBody("x")).andExpect(status().isForbidden());
        postJson("/api/quality-issues", bearer(mriTech), issueBody("x")).andExpect(status().isForbidden());
        String issue = id(postJson("/api/quality-issues", bearer(radiologist), issueBody("Ghosting on T2"))
                .andExpect(status().isCreated()));

        get("/api/scanners/" + scannerId + "/qa-summary", bearer(neurologist))
                .andExpect(jsonPath("$.flaggedForReview").value(true))
                .andExpect(jsonPath("$.openAlerts[0]").value("Unresolved quality issue: Ghosting on T2"));

        String url = "/api/quality-issues/" + issue;
        get("/api/quality-issues", bearer(biomedEngineer))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].scannerName").value("TEST MRI-1"));
        patch(url, bearer(radiologist), update("RESOLVED", "no", false)).andExpect(status().isForbidden());
        patch(url, bearer(biomedEngineer), update("IN_REVIEW", null, false)).andExpect(status().isOk());
        patch(url, bearer(biomedEngineer), update("RESOLVED", " ", true)).andExpect(status().isBadRequest());
        patch(url, bearer(biomedEngineer), update("RESOLVED", "Coil replaced", true))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RESOLVED"));
        patch(url, bearer(biomedEngineer), update("IN_REVIEW", null, false)).andExpect(status().isConflict());
        get("/api/quality-issues", bearer(biomedEngineer)).andExpect(jsonPath("$.length()").value(0));

        // resolved: no alert left, but the confirmed fault counts as one failure in the EM number
        get("/api/scanners/" + scannerId + "/qa-summary", bearer(neurologist))
                .andExpect(jsonPath("$.flaggedForReview").value(false))
                .andExpect(jsonPath("$.emNumber").value(14));
        assertEquals(1, auditCount("QUALITY_ISSUE_OPENED"));
        assertEquals(2, auditCount("QUALITY_ISSUE_UPDATED"));
    }

    @Test
    void trendAndIntervalSuggestionFollowTheMeasurements() throws Exception {
        get("/api/scanners/" + scannerId + "/interval-suggestion", bearer(biomedEngineer))
                .andExpect(jsonPath("$.suggestedDays").doesNotExist());

        recordOk(scannerId, NOW.minusSeconds(200), geom, 190);
        get("/api/scanners/" + scannerId + "/interval-suggestion", bearer(biomedEngineer))
                .andExpect(jsonPath("$.suggestedDays").value(125));

        recordOk(scannerId, NOW.minusSeconds(100), geom, 191.9); // passes, but near the limit
        get("/api/scanners/" + scannerId + "/interval-suggestion", bearer(biomedEngineer))
                .andExpect(jsonPath("$.suggestedDays").value(75));

        // once the interval has been changed, the same session is not used to step it again
        jdbc.update("UPDATE scanner_device SET calibration_interval_days = 75 WHERE scanner_id = ?",
                UUID.fromString(scannerId));
        get("/api/scanners/" + scannerId + "/interval-suggestion", bearer(biomedEngineer))
                .andExpect(jsonPath("$.currentDays").value(75))
                .andExpect(jsonPath("$.suggestedDays").doesNotExist());

        get("/api/scanners/" + scannerId + "/trend?qaTestId=" + geom, bearer(neurologist))
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].value").value(190))
                .andExpect(jsonPath("$[1].value").value(191.9));
    }

    @Test
    void technologistOrRadiologistCanLinkAStudyToAScanner() throws Exception {
        UUID study = UUID.randomUUID();
        jdbc.update("INSERT INTO dicom_study (study_id, study_instance_uid) VALUES (?, ?)", study, "1.2.3." + study);
        String url = "/api/dicom/studies/" + study + "/scanner";

        put(url, bearer(neurologist), Map.of("scannerId", scannerId)).andExpect(status().isForbidden());
        put(url, bearer(mriTech), Map.of("scannerId", scannerId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.scannerId").value(scannerId));
        put(url, bearer(radiologist), new HashMap<>(Map.of()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.scannerId").doesNotExist());
        assertEquals(2, auditCount("DICOM_STUDY_SCANNER_ASSIGNED"));
    }

    @Test
    void demoDataAddsAcrTestsAndScannersWithMatchingTheSampleDatasetOnlyOnce() {
        ScannerDemoSeeder seeder = new ScannerDemoSeeder(scannerRepository, qaTestRepository, staffRepository,
                encoder, calibrationService, sessionRepository, testClock);
        seeder.run(null);
        seeder.run(null);

        assertEquals(13, jdbc.queryForObject("SELECT count(*) FROM scanner_device", Integer.class));
        assertEquals("2018-01-15", jdbc.queryForObject(
                "SELECT min(performed_at AT TIME ZONE 'UTC')::date::text FROM calibration_session", String.class));
        // a 1.5 T scanner is never measured with a 3 T test
        assertEquals(0, jdbc.queryForObject("""
                SELECT count(*) FROM calibration_measurement m
                JOIN calibration_session s USING (session_id) JOIN scanner_device d USING (scanner_id)
                JOIN qa_test t USING (qa_test_id)
                WHERE d.field_strength < 3 AND t.min_field_strength >= 3""", Integer.class));
        assertEquals("FAIL", latestResult("45675"));
        assertEquals("PASS", latestResult("60041"));
    }

    private String latestResult(String serial) {
        return jdbc.queryForObject("""
                SELECT s.result FROM calibration_session s JOIN scanner_device d USING (scanner_id)
                WHERE d.serial_number = ? ORDER BY s.performed_at DESC LIMIT 1""", String.class, serial);
    }
}
