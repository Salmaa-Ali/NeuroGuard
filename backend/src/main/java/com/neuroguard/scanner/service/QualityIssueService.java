package com.neuroguard.scanner.service;

import com.neuroguard.audit.AuditAction;
import com.neuroguard.audit.service.AuditService;
import com.neuroguard.common.BadRequestException;
import com.neuroguard.common.ConflictException;
import com.neuroguard.common.ResourceNotFoundException;
import com.neuroguard.imaging.entity.DicomStudy;
import com.neuroguard.imaging.repository.DicomStudyRepository;
import com.neuroguard.scanner.dto.OpenQualityIssueRequest;
import com.neuroguard.scanner.dto.QualityIssueResponse;
import com.neuroguard.scanner.dto.UpdateQualityIssueRequest;
import com.neuroguard.scanner.entity.QualityIssue;
import com.neuroguard.scanner.entity.QualityIssueStatus;
import com.neuroguard.scanner.repository.QualityIssueRepository;
import com.neuroguard.security.CurrentUser;
import com.neuroguard.staff.entity.Staff;
import com.neuroguard.staff.repository.StaffRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class QualityIssueService {

    private final QualityIssueRepository issues;
    private final ScannerService scannerService;
    private final DicomStudyRepository studies;
    private final StaffRepository staff;
    private final AuditService audit;
    private final Clock clock;

    public QualityIssueService(QualityIssueRepository issues, ScannerService scannerService,
                               DicomStudyRepository studies, StaffRepository staff, AuditService audit, Clock clock) {
        this.issues = issues;
        this.scannerService = scannerService;
        this.studies = studies;
        this.staff = staff;
        this.audit = audit;
        this.clock = clock;
    }

    /** Every issue not yet resolved, on any scanner: the biomedical engineer's work list. */
    @Transactional(readOnly = true)
    public List<QualityIssueResponse> listUnresolved() {
        return issues.findByStatusNotOrderByCreatedAtDesc(QualityIssueStatus.RESOLVED).stream()
                .map(QualityIssueResponse::from).toList();
    }

    @Transactional(readOnly = true)
    public List<QualityIssueResponse> listForScanner(UUID scannerId) {
        scannerService.find(scannerId);
        return issues.findByScannerIdOrderByCreatedAtDesc(scannerId).stream().map(QualityIssueResponse::from).toList();
    }

    @Transactional
    public QualityIssueResponse open(OpenQualityIssueRequest request) {
        QualityIssue issue = new QualityIssue();
        issue.setScanner(scannerService.find(request.scannerId()));
        if (request.studyId() != null) {
            DicomStudy study = studies.findById(request.studyId())
                    .orElseThrow(() -> new ResourceNotFoundException("DICOM study", request.studyId()));
            if (study.getScanner() == null || !study.getScanner().getId().equals(request.scannerId())) {
                throw new BadRequestException("The study is not linked to this scanner", "studyId");
            }
            issue.setStudy(study);
        }
        issue.setDescription(request.description().trim());
        issue.setOpenedBy(currentStaff());
        issue = issues.saveAndFlush(issue);
        record(AuditAction.QUALITY_ISSUE_OPENED, issue);
        return QualityIssueResponse.from(issue);
    }

    /** OPEN -> IN_REVIEW -> RESOLVED (or straight to RESOLVED). A resolved issue is final. */
    @Transactional
    public QualityIssueResponse update(UUID id, UpdateQualityIssueRequest request) {
        QualityIssue issue = issues.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Quality issue", id));
        if (issue.getStatus() == QualityIssueStatus.RESOLVED) {
            throw new ConflictException("This quality issue is already resolved");
        }
        if (request.status() == QualityIssueStatus.OPEN) {
            throw new ConflictException("A quality issue cannot go back to OPEN");
        }
        issue.setStatus(request.status());
        if (request.status() == QualityIssueStatus.RESOLVED) {
            if (request.resolutionNote() == null || request.resolutionNote().isBlank()) {
                throw new BadRequestException("A resolution note is required", "resolutionNote");
            }
            issue.setResolutionNote(request.resolutionNote().trim());
            issue.setConfirmedFault(request.confirmedFault());
            issue.setResolvedBy(currentStaff());
            issue.setResolvedAt(clock.instant());
        }
        issue = issues.saveAndFlush(issue);
        record(AuditAction.QUALITY_ISSUE_UPDATED, issue);
        return QualityIssueResponse.from(issue);
    }

    private Staff currentStaff() {
        UUID id = CurrentUser.require().id();
        return staff.findById(id).orElseThrow(() -> new ResourceNotFoundException("Staff", id));
    }

    private void record(String action, QualityIssue issue) {
        CurrentUser actor = CurrentUser.require();
        audit.record(actor.actorType(), actor.id(), action, "QUALITY_ISSUE", issue.getId());
    }
}
