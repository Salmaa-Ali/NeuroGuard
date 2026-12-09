package com.neuroguard.hl7.dto;

import java.util.List;
import java.util.Map;

public record EmrPatientRecordResponse(
        String patientNumber,
        String fullName,
        String dateOfBirth,
        String phone,
        String patientClass,
        String updatedAt,
        List<Map<String, Object>> appointments,
        List<Map<String, Object>> orders,
        List<Map<String, Object>> reports
) {
}