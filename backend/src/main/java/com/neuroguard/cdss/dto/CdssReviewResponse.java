package com.neuroguard.cdss.dto;
import com.neuroguard.cdss.entity.CdssReview;
import com.neuroguard.cdss.entity.ClinicianDecision;
import java.time.Instant;
import java.util.UUID;
public record CdssReviewResponse(UUID id, UUID resultId, UUID staffId,
    ClinicianDecision decision, String notes, Instant createdAt) {
    public static CdssReviewResponse from(CdssReview r) {
        return new CdssReviewResponse(r.getId(), r.getResult().getId(), r.getStaff().getId(),
            r.getDecision(), r.getNotes(), r.getCreatedAt());
    }
}
