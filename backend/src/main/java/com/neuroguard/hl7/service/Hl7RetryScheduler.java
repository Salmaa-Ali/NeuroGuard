package com.neuroguard.hl7.service;

import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "neuroguard.hl7.retry.enabled", havingValue = "true", matchIfMissing = true)
public class Hl7RetryScheduler {

    private final Hl7DispatchService dispatchService;

    @Scheduled(fixedDelay = 30_000)
    public void processRetries() {
        dispatchService.retryFailedMessages();
    }
}