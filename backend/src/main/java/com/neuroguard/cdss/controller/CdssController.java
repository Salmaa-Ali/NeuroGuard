package com.neuroguard.cdss.controller;

import com.neuroguard.cdss.dto.*;
import com.neuroguard.cdss.service.MriProtocolService;
import com.neuroguard.security.Authz;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api")
public class CdssController {
    private final MriProtocolService service;
    public CdssController(MriProtocolService service) { this.service=service; }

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

    @GetMapping("/mri-orders/{orderId}/cdss")
    @PreAuthorize(Authz.CDSS_READ)
    public List<CdssResultResponse> list(@PathVariable UUID orderId) { return service.list(orderId); }

    @PostMapping("/cdss/results/{resultId}/review")
    @PreAuthorize(Authz.CDSS_REVIEW)
    public CdssReviewResponse review(@PathVariable UUID resultId, @Valid @RequestBody ReviewRequest request) {
        return service.review(resultId, request);
    }
}
