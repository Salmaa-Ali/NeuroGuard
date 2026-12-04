
package com.neuroguard.cdss.dto;

import com.neuroguard.cdss.entity.CdssResult;
import com.neuroguard.cdss.entity.CdssType;

import java.time.Instant;
import java.util.*;

public record CdssResultResponse(
    UUID id,
    UUID orderId,
    String seriesUid,
    CdssType type,
    String modelVersion,
    boolean protocolVerified,
    List<String> missingSequences,
    Map<String, Object> output,
    List<CdssReviewResponse> reviews,
    Instant createdAt
) {
    public static CdssResultResponse from(CdssResult r) {
        return from(r, List.of());
    }

    public static CdssResultResponse from(
        CdssResult r,
        List<CdssReviewResponse> reviews
    ) {
        return new CdssResultResponse(
            r.getId(),
            r.getOrder().getId(),
            r.getSeriesUid(),
            r.getType(),
            r.getModelVersion(),
            r.isProtocolVerified(),
            r.getMissingSequences(),
            r.getOutput(),
            reviews,
            r.getCreatedAt()
        );
    }
}
