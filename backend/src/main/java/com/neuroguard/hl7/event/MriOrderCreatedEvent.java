package com.neuroguard.hl7.event;

import java.util.UUID;

public record MriOrderCreatedEvent(UUID orderId) {
}