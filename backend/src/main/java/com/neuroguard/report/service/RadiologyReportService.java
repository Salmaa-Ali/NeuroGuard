package com.neuroguard.report.service;

import com.neuroguard.audit.AuditAction;
import com.neuroguard.audit.service.AuditService;
import com.neuroguard.common.ConflictException;
import com.neuroguard.common.PatientRecordAccess;
import com.neuroguard.common.ResourceNotFoundException;
import com.neuroguard.hl7.event.ReportSignedEvent;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.imaging.entity.MriOrderStatus;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.patient.repository.PatientRepository;
import com.neuroguard.report.dto.CreateReportRequest;
import com.neuroguard.report.dto.ReportResponse;
import com.neuroguard.report.dto.UpdateReportRequest;
import com.neuroguard.report.entity.RadiologyReport;
import com.neuroguard.report.entity.ReportStatus;
import com.neuroguard.report.repository.RadiologyReportRepository;
import com.neuroguard.security.CurrentUser;
import com.neuroguard.staff.entity.Staff;
import com.neuroguard.staff.repository.StaffRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class RadiologyReportService {

    private final RadiologyReportRepository reports;
    private final MriOrderRepository orders;
    private final PatientRepository patients;
    private final StaffRepository staffRepo;
    private final AuditService audit;
    private final ApplicationEventPublisher eventPublisher;
    private final Clock clock;

    @Transactional
    public ReportResponse create(CreateReportRequest req) {
        MriOrder order = orders.findById(req.orderId())
                .orElseThrow(() -> new ResourceNotFoundException("MRI order", req.orderId()));

        if (order.getStatus() != MriOrderStatus.ACQUIRED && order.getStatus() != MriOrderStatus.REPORTED) {
            throw new ConflictException("Radiology reports can only be created after the MRI order is ACQUIRED.");
        }

        CurrentUser caller = CurrentUser.require();
        Staff radiologist = staffRepo.findById(caller.id())
                .orElseThrow(() -> new ResourceNotFoundException("Staff", caller.id()));

        RadiologyReport report = new RadiologyReport();
        report.setOrder(order);
        report.setPatient(order.getPatient());
        report.setRadiologist(radiologist);
        report.setStatus(ReportStatus.DRAFT);
        report.setFindings(req.findings().trim());
        report.setImpression(trimToNull(req.impression()));
        report.setIcd10Code(trimToNull(req.icd10Code()));

        report = reports.saveAndFlush(report);
        audit.record(caller.actorType(), caller.id(), AuditAction.REPORT_CREATED, "RADIOLOGY_REPORT", report.getId());
        return ReportResponse.from(report);
    }

    @Transactional
    public ReportResponse update(UUID reportId, UpdateReportRequest req) {
        RadiologyReport report = reports.findById(reportId)
                .orElseThrow(() -> new ResourceNotFoundException("Radiology report", reportId));

        if (report.getStatus() == ReportStatus.SIGNED) {
            throw new ConflictException("Signed radiology reports cannot be modified.");
        }

        report.setFindings(req.findings().trim());
        report.setImpression(trimToNull(req.impression()));
        report.setIcd10Code(trimToNull(req.icd10Code()));

        report = reports.saveAndFlush(report);
        return ReportResponse.from(report);
    }

    @Transactional
    public ReportResponse sign(UUID reportId) {
        RadiologyReport report = reports.findById(reportId)
                .orElseThrow(() -> new ResourceNotFoundException("Radiology report", reportId));

        if (report.getStatus() == ReportStatus.SIGNED) {
            throw new ConflictException("Radiology report is already signed.");
        }

        CurrentUser caller = CurrentUser.require();
        report.setStatus(ReportStatus.SIGNED);
        report.setSignedAt(Instant.now(clock));
        report = reports.saveAndFlush(report);

        MriOrder order = report.getOrder();
        if (order.getStatus() == MriOrderStatus.ACQUIRED) {
            order.setStatus(MriOrderStatus.REPORTED);
            orders.save(order);
        }

        audit.record(caller.actorType(), caller.id(), AuditAction.REPORT_SIGNED, "RADIOLOGY_REPORT", report.getId());
        eventPublisher.publishEvent(new ReportSignedEvent(report.getId()));
        return ReportResponse.from(report);
    }

    @Transactional(readOnly = true)
    public List<ReportResponse> listAll(UUID orderId, ReportStatus status) {
        List<RadiologyReport> found = orderId != null
                ? reports.findByOrderIdOrderByCreatedAtDesc(orderId)
                : reports.findAllByOrderByCreatedAtDesc();

        return found.stream()
                .filter(r -> status == null || r.getStatus() == status)
                .map(ReportResponse::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<ReportResponse> listForPatient(UUID patientId) {
        if (!patients.existsById(patientId)) {
            throw new ResourceNotFoundException("Patient", patientId);
        }
        CurrentUser caller = CurrentUser.require();
        List<RadiologyReport> found = caller.isPatient()
                ? reports.findByPatientIdAndStatusOrderByCreatedAtDesc(patientId, ReportStatus.SIGNED)
                : reports.findByPatientIdOrderByCreatedAtDesc(patientId);
        return found.stream().map(ReportResponse::from).toList();
    }

    @Transactional(readOnly = true)
    public ReportResponse getOne(UUID reportId) {
        Optional<RadiologyReport> found = reports.findById(reportId);
        CurrentUser caller = CurrentUser.require();
        if (caller.isPatient()) {
            RadiologyReport report = PatientRecordAccess.requireReadable(
                    found,
                    r -> r.getPatient().getId(),
                    "Radiology report",
                    reportId
            );
            if (report.getStatus() != ReportStatus.SIGNED) {
                throw new AccessDeniedException("Not allowed");
            }
            return ReportResponse.from(report);
        }
        return ReportResponse.from(
                found.orElseThrow(() -> new ResourceNotFoundException("Radiology report", reportId))
        );
    }

    private static String trimToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
