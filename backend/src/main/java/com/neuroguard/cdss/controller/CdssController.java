package com.neuroguard.cdss.controller;

import com.neuroguard.cdss.dto.*;
import com.neuroguard.cdss.service.MriProtocolService;
import com.neuroguard.cdss.service.TumourTriageService;
import com.neuroguard.security.Authz;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api")
public class CdssController {
    private final MriProtocolService service;
    private final TumourTriageService tumourTriageService;

    public CdssController(MriProtocolService service, TumourTriageService tumourTriageService) {
        this.service = service;
        this.tumourTriageService = tumourTriageService;
    }

    @PostMapping("/mri-orders/{orderId}/cdss/run")
    @PreAuthorize(Authz.CDSS_RUN)
    public CdssResultResponse run(@PathVariable UUID orderId, @Valid @RequestBody RunProtocolRequest request) {
        return service.run(orderId, request);
    }

    @PostMapping("/mri-orders/{orderId}/cdss/run-from-dicom")
    @PreAuthorize(Authz.CDSS_RUN)
    public CdssResultResponse runFromDicom(@PathVariable UUID orderId) {
        return service.runFromDicom(orderId);
    }

    @PostMapping("/mri-orders/{orderId}/cdss/tumour-triage")
    @PreAuthorize(Authz.CDSS_RUN)
    public CdssResultResponse runTumourTriage(
            @PathVariable UUID orderId,
            @RequestParam(value = "seriesId", required = false) UUID seriesId,
            @RequestParam(value = "instanceId", required = false) UUID instanceId
    ) {
        return tumourTriageService.runOnOrder(orderId, seriesId, instanceId);
    }

    @PostMapping("/dicom/series/{seriesId}/cdss/tumour-triage")
    @PreAuthorize(Authz.CDSS_RUN)
    public Map<String, Object> runTumourTriageOnSeries(
            @PathVariable UUID seriesId,
            @RequestParam(value = "instanceId", required = false) UUID instanceId
    ) {
        return tumourTriageService.runOnSeries(seriesId, instanceId);
    }

    @GetMapping("/mri-orders/{orderId}/cdss")
    @PreAuthorize(Authz.CDSS_READ)
    public List<CdssResultResponse> list(@PathVariable UUID orderId) { return service.list(orderId); }

    @PostMapping("/cdss/results/{resultId}/review")
    @PreAuthorize(Authz.CDSS_REVIEW)
    public CdssReviewResponse review(@PathVariable UUID resultId, @Valid @RequestBody ReviewRequest request) {
        return service.review(resultId, request);
    }
}
