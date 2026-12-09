package com.neuroguard.hl7.service;

import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class Hl7RetryScheduler {

    private final Hl7DispatchService dispatchService;

    @Scheduled(fixedDelay = 30_000)
    public void processRetries() {
        dispatchService.retryFailedMessages();
    }
}