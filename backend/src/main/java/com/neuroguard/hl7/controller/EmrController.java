package com.neuroguard.hl7.controller;

import com.neuroguard.hl7.dto.EmrPatientRecordResponse;
import com.neuroguard.hl7.service.EmrReadbackService;
import com.neuroguard.security.Authz;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/emr")
@RequiredArgsConstructor
public class EmrController {

    private final EmrReadbackService emrReadbackService;

    @GetMapping("/patients/{patientNumber}")
    @PreAuthorize(Authz.EMR_READ)
    public EmrPatientRecordResponse getPatient(@PathVariable String patientNumber) {
        return emrReadbackService.getPatientRecord(patientNumber);
    }
}