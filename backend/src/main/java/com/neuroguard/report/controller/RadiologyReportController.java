package com.neuroguard.report.controller;

import com.neuroguard.report.dto.CreateReportRequest;
import com.neuroguard.report.dto.ReportResponse;
import com.neuroguard.report.dto.UpdateReportRequest;
import com.neuroguard.report.entity.ReportStatus;
import com.neuroguard.report.service.RadiologyReportService;
import com.neuroguard.security.Authz;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class RadiologyReportController {

    private final RadiologyReportService service;

    @PostMapping("/reports")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize(Authz.REPORT_WRITE)
    public ReportResponse create(@Valid @RequestBody CreateReportRequest request) {
        return service.create(request);
    }

    @PutMapping("/reports/{id}")
    @PreAuthorize(Authz.REPORT_WRITE)
    public ReportResponse update(@PathVariable UUID id, @Valid @RequestBody UpdateReportRequest request) {
        return service.update(id, request);
    }

    @PostMapping("/reports/{id}/sign")
    @PreAuthorize(Authz.REPORT_WRITE)
    public ReportResponse sign(@PathVariable UUID id) {
        return service.sign(id);
    }

    @GetMapping("/reports")
    @PreAuthorize(Authz.REPORT_READ_ALL)
    public List<ReportResponse> listAll(
            @RequestParam(value = "orderId", required = false) UUID orderId,
            @RequestParam(value = "status", required = false) ReportStatus status
    ) {
        return service.listAll(orderId, status);
    }

    @GetMapping("/patients/{patientId}/reports")
    @PreAuthorize(Authz.REPORT_READ_BY_PATIENT)
    public List<ReportResponse> listForPatient(@PathVariable UUID patientId) {
        return service.listForPatient(patientId);
    }

    @GetMapping("/reports/{id}")
    @PreAuthorize(Authz.REPORT_READ_BY_RECORD)
    public ReportResponse getOne(@PathVariable UUID id) {
        return service.getOne(id);
    }
}
