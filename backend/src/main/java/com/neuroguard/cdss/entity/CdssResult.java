package com.neuroguard.cdss.entity;

import com.neuroguard.common.BaseEntity;
import com.neuroguard.imaging.entity.MriOrder;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import java.util.*;

@Entity
@Table(name = "cdss_result")
@Getter @Setter @NoArgsConstructor
public class CdssResult extends BaseEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "result_id")
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "order_id", nullable = false)
    private MriOrder order;

    @Column(name = "series_uid", nullable = false, length = 128)
    private String seriesUid;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 30)
    private CdssType type;

    @Column(name = "model_version", nullable = false, length = 80)
    private String modelVersion;

    @Column(name = "protocol_verified", nullable = false)
    private boolean protocolVerified;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "missing_sequences", nullable = false, columnDefinition = "jsonb")
    private List<String> missingSequences = new ArrayList<>();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "output", nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> output = new LinkedHashMap<>();
}
