package com.neuroguard.hl7.event;

import java.util.UUID;

public record AppointmentBookedEvent(UUID appointmentId) {
}