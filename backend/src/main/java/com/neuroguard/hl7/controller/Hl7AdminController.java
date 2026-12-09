package com.neuroguard.hl7.controller;

import com.neuroguard.common.PageResponse;
import com.neuroguard.hl7.dto.Hl7MessageResponse;
import com.neuroguard.hl7.entity.Hl7MessageStatus;
import com.neuroguard.hl7.entity.Hl7MessageType;
import com.neuroguard.hl7.service.Hl7DispatchService;
import com.neuroguard.security.Authz;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/admin/hl7-messages")
@RequiredArgsConstructor
public class Hl7AdminController {

    private final Hl7DispatchService dispatchService;

    @GetMapping
    @PreAuthorize(Authz.ADMIN_ONLY)
    public PageResponse<Hl7MessageResponse> list(
            @RequestParam(required = false) Hl7MessageStatus status,
            @RequestParam(required = false) Hl7MessageType messageType,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        int clampedSize = Math.min(Math.max(size, 1), 100);
        return PageResponse.from(dispatchService.listMessages(status, messageType, PageRequest.of(page, clampedSize)));
    }

    @PostMapping("/{id}/retry")
    @PreAuthorize(Authz.ADMIN_ONLY)
    public Hl7MessageResponse retry(@PathVariable UUID id) {
        return dispatchService.manualRetry(id);
    }
}