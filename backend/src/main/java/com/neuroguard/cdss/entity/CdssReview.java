package com.neuroguard.cdss.entity;

import com.neuroguard.common.BaseEntity;
import com.neuroguard.staff.entity.Staff;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import java.util.UUID;

@Entity
@Table(name = "cdss_review")
@Getter @Setter @NoArgsConstructor
public class CdssReview extends BaseEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "review_id")
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "result_id", nullable = false)
    private CdssResult result;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "staff_id", nullable = false)
    private Staff staff;

    @Enumerated(EnumType.STRING)
    @Column(name = "clinician_decision", nullable = false, length = 10)
    private ClinicianDecision decision;

    @Column(name = "documented_notes", columnDefinition = "text")
    private String notes;
}
