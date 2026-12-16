package com.neuroguard.scanner.entity;

import com.neuroguard.common.BaseEntity;
import com.neuroguard.imaging.entity.DicomStudy;
import com.neuroguard.staff.entity.Staff;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** A suspected scanner problem reported by a clinician. It never changes a study or a report. */
@Entity
@Table(name = "quality_issue")
@Getter
@Setter
@NoArgsConstructor
public class QualityIssue extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "quality_issue_id")
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "scanner_id", nullable = false)
    private ScannerDevice scanner;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "study_id")
    private DicomStudy study;

    @Column(nullable = false, columnDefinition = "text")
    private String description;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private QualityIssueStatus status = QualityIssueStatus.OPEN;

    /** Set by the engineer when resolving: a real equipment fault counts as a failure in the EM number. */
    @Column(name = "confirmed_fault", nullable = false)
    private boolean confirmedFault;

    @Column(name = "resolution_note", columnDefinition = "text")
    private String resolutionNote;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "opened_by", nullable = false)
    private Staff openedBy;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "resolved_by")
    private Staff resolvedBy;

    @Column(name = "resolved_at")
    private Instant resolvedAt;
}
