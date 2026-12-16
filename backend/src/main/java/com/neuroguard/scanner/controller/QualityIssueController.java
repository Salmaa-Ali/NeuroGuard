package com.neuroguard.scanner.controller;

import com.neuroguard.scanner.dto.OpenQualityIssueRequest;
import com.neuroguard.scanner.dto.QualityIssueResponse;
import com.neuroguard.scanner.dto.UpdateQualityIssueRequest;
import com.neuroguard.scanner.service.QualityIssueService;
import com.neuroguard.security.Authz;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/quality-issues")
@Tag(name = "Scanners & QA")
public class QualityIssueController {

    private final QualityIssueService service;

    public QualityIssueController(QualityIssueService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize(Authz.SCANNER_READ)
    public List<QualityIssueResponse> list(@RequestParam(required = false) UUID scannerId) {
        return scannerId == null ? service.listUnresolved() : service.listForScanner(scannerId);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize(Authz.QUALITY_ISSUE_OPEN)
    public QualityIssueResponse open(@Valid @RequestBody OpenQualityIssueRequest request) {
        return service.open(request);
    }

    @PatchMapping("/{id}")
    @PreAuthorize(Authz.SCANNER_WRITE)
    public QualityIssueResponse update(@PathVariable UUID id, @Valid @RequestBody UpdateQualityIssueRequest request) {
        return service.update(id, request);
    }
}
