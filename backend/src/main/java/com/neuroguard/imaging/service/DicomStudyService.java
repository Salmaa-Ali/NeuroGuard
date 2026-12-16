package com.neuroguard.imaging.service;

import com.neuroguard.scanner.repository.ScannerDeviceRepository;
import com.neuroguard.audit.AuditAction;
import com.neuroguard.audit.service.AuditService;
import com.neuroguard.common.PatientRecordAccess;
import com.neuroguard.common.ResourceNotFoundException;
import com.neuroguard.imaging.dto.DicomInstanceResponse;
import com.neuroguard.imaging.dto.DicomSeriesResponse;
import com.neuroguard.imaging.dto.DicomStudyResponse;
import com.neuroguard.imaging.dto.ReconcileStudyRequest;
import com.neuroguard.imaging.entity.DicomInstance;
import com.neuroguard.imaging.entity.DicomSeries;
import com.neuroguard.imaging.entity.DicomStudy;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.imaging.entity.MriOrderStatus;
import com.neuroguard.imaging.entity.PatientMatchStatus;
import com.neuroguard.imaging.repository.DicomInstanceRepository;
import com.neuroguard.imaging.repository.DicomSeriesRepository;
import com.neuroguard.imaging.repository.DicomStudyRepository;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.security.CurrentUser;
import com.neuroguard.staff.entity.Staff;
import com.neuroguard.staff.repository.StaffRepository;
import org.springframework.core.io.Resource;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
public class DicomStudyService {

    private static final List<PatientMatchStatus> VERIFIED_STATUSES =
            List.of(PatientMatchStatus.MATCHED, PatientMatchStatus.RECONCILED);

    private static final List<PatientMatchStatus> QUEUE_STATUSES =
            List.of(PatientMatchStatus.MISMATCHED, PatientMatchStatus.UNMATCHED);

    private final DicomStudyRepository studies;
    private final DicomSeriesRepository seriesRepo;
    private final DicomInstanceRepository instances;
    private final MriOrderRepository orders;
    private final StaffRepository staffRepo;
    private final DicomStorageService storage;
    private final AuditService auditService;
    private final Clock clock;
    private final ScannerDeviceRepository scanners;

    public DicomStudyService(
            DicomStudyRepository studies,
            DicomSeriesRepository seriesRepo,
            DicomInstanceRepository instances,
            MriOrderRepository orders,
            StaffRepository staffRepo,
            DicomStorageService storage,
            AuditService auditService,
            Clock clock,
            ScannerDeviceRepository scanners
    ) {
        this.studies = studies;
        this.seriesRepo = seriesRepo;
        this.instances = instances;
        this.orders = orders;
        this.staffRepo = staffRepo;
        this.storage = storage;
        this.auditService = auditService;
        this.clock = clock;
        this.scanners = scanners;
    }

    @Transactional(readOnly = true)
    public List<DicomStudyResponse> listVerifiedStudies(UUID patientId, UUID orderId) {
        CurrentUser caller = CurrentUser.require();
        UUID effectivePatientId = patientId;
        if (caller.isPatient()) {
            effectivePatientId = caller.id();
        }

        List<DicomStudy> found;
        if (orderId != null) {
            found = studies.findByOrderIdAndPatientMatchStatusInOrderByCreatedAtDesc(orderId, VERIFIED_STATUSES);
            if (caller.isPatient()) {
                UUID selfId = caller.id();
                found = found.stream()
                        .filter(s -> s.getPatient() != null && selfId.equals(s.getPatient().getId()))
                        .toList();
            }
        } else if (effectivePatientId != null) {
            found = studies.findByPatientIdAndPatientMatchStatusInOrderByCreatedAtDesc(
                    effectivePatientId, VERIFIED_STATUSES);
        } else {
            found = studies.findByPatientMatchStatusInOrderByCreatedAtDesc(VERIFIED_STATUSES);
        }

        return found.stream().map(this::toStudyResponse).toList();
    }

    @Transactional(readOnly = true)
    public List<DicomStudyResponse> listReconciliationQueue() {
        return studies.findByPatientMatchStatusInOrderByCreatedAtDesc(QUEUE_STATUSES)
                .stream()
                .map(this::toStudyResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public DicomStudyResponse getStudy(UUID studyId) {
        DicomStudy study = requireReadableStudy(studies.findById(studyId), "DICOM study", studyId);
        return toStudyResponse(study);
    }

    @Transactional(readOnly = true)
    public DicomStudyResponse getStudyByUid(String studyUid) {
        DicomStudy study = requireReadableStudy(studies.findByStudyInstanceUid(studyUid), "DICOM study", studyUid);
        return toStudyResponse(study);
    }

    @Transactional(readOnly = true)
    public List<DicomInstanceResponse> listSeriesInstances(UUID seriesId) {
        DicomSeries series = seriesRepo.findById(seriesId)
                .orElseThrow(() -> new ResourceNotFoundException("DICOM series", seriesId));
        requireReadableStudy(Optional.of(series.getStudy()), "DICOM study", series.getStudy().getId());
        return instances.findBySeriesIdOrderBySliceLocationAscInstanceNumberAscCreatedAtAsc(seriesId)
                .stream()
                .sorted(this::compareSpatialInstances)
                .map(DicomInstanceResponse::from)
                .toList();
    }

    private int compareSpatialInstances(DicomInstance left, DicomInstance right) {
        if (left.getSliceLocation() != null && right.getSliceLocation() != null) {
            return Double.compare(left.getSliceLocation(), right.getSliceLocation());
        }

        Double leftPosition = parsePositionAlongAxis(left.getImagePositionPatient());
        Double rightPosition = parsePositionAlongAxis(right.getImagePositionPatient());
        if (leftPosition != null && rightPosition != null) {
            return Double.compare(leftPosition, rightPosition);
        }

        return Comparator
            .comparing(DicomInstance::getInstanceNumber, Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparing(DicomInstance::getCreatedAt, Comparator.nullsLast(Comparator.naturalOrder()))
            .compare(left, right);
    }

    private Double parsePositionAlongAxis(String position) {
        if (position == null || position.isBlank()) return null;
        String[] values = position.split("\\\\");
        if (values.length < 3) return null;
        try {
            double x = Double.parseDouble(values[0].trim());
            double y = Double.parseDouble(values[1].trim());
            double z = Double.parseDouble(values[2].trim());
            return x + y + z;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    @Transactional(readOnly = true)
    public Resource loadInstanceResource(UUID instanceId) {
        DicomInstance instance = instances.findById(instanceId)
                .orElseThrow(() -> new ResourceNotFoundException("DICOM instance", instanceId));
        requireReadableStudy(Optional.of(instance.getSeries().getStudy()),
                "DICOM study", instance.getSeries().getStudy().getId());
        return storage.loadAsResource(instance.getFilePath());
    }

    @Transactional
    public DicomStudyResponse reconcileStudy(UUID studyId, ReconcileStudyRequest request) {
        DicomStudy study = studies.findById(studyId)
                .orElseThrow(() -> new ResourceNotFoundException("DICOM study", studyId));
        MriOrder order = orders.findById(request.orderId())
                .orElseThrow(() -> new ResourceNotFoundException("MRI order", request.orderId()));

        CurrentUser caller = CurrentUser.require();
        Staff staff = staffRepo.findById(caller.id())
                .orElseThrow(() -> new ResourceNotFoundException("Staff", caller.id()));

        study.setOrder(order);
        study.setPatient(order.getPatient());
        study.setAccessionNumber(order.getAccessionNumber());
        study.setPatientMatchStatus(PatientMatchStatus.RECONCILED);
        study.setMismatchReason(null);
        study.setReconciledBy(staff);
        study.setReconciledAt(Instant.now(clock));
        study.setReconciliationNotes(request.notes());

        if (order.getStatus() == MriOrderStatus.ORDERED || order.getStatus() == MriOrderStatus.SCHEDULED) {
            order.setStatus(MriOrderStatus.ACQUIRED);
            orders.save(order);
        }

        study = studies.saveAndFlush(study);
        for (DicomStudy other : studies.findByOrderIdOrderByCreatedAtDesc(order.getId())) {
            if (!other.getId().equals(study.getId())) {
                other.setOrder(null);
                other.setPatient(null);
                other.setPatientMatchStatus(PatientMatchStatus.UNMATCHED);
                other.setMismatchReason("Replaced by reconciled study on order " + order.getAccessionNumber());
                studies.save(other);
            }
        }
        auditService.record(caller.actorType(), caller.id(), AuditAction.DICOM_STUDY_RECONCILED,
                "DICOM_STUDY", study.getId());

        return toStudyResponse(study);
    }

    /**
     * Sets (or clears, with null) the scanner a study was acquired on, when the DICOM header did not identify it.
     * Only this link changes: patient matching and the images are untouched.
     */
    @Transactional
    public DicomStudyResponse assignScanner(UUID studyId, UUID scannerId) {
        DicomStudy study = studies.findById(studyId)
                .orElseThrow(() -> new ResourceNotFoundException("DICOM study", studyId));
        study.setScanner(scannerId == null ? null : scanners.findById(scannerId)
                .orElseThrow(() -> new ResourceNotFoundException("Scanner", scannerId)));
        study = studies.saveAndFlush(study);
        CurrentUser caller = CurrentUser.require();
        auditService.record(caller.actorType(), caller.id(), AuditAction.DICOM_STUDY_SCANNER_ASSIGNED,
                "DICOM_STUDY", study.getId());
        return toStudyResponse(study);
    }

    private DicomStudyResponse toStudyResponse(DicomStudy study) {
        List<DicomSeriesResponse> seriesList = seriesRepo
                .findByStudyIdOrderBySeriesNumberAscCreatedAtAsc(study.getId())
                .stream()
                .map(DicomSeriesResponse::from)
                .toList();
        return DicomStudyResponse.from(study, seriesList);
    }

    private static DicomStudy requireReadableStudy(Optional<DicomStudy> found, String label, Object id) {
        CurrentUser caller = CurrentUser.require();
        if (caller.isPatient()) {
            DicomStudy study = found.orElseThrow(() -> new AccessDeniedException("Not allowed"));
            if (!VERIFIED_STATUSES.contains(study.getPatientMatchStatus()) || study.getPatient() == null) {
                throw new AccessDeniedException("Not allowed");
            }
            return PatientRecordAccess.requireReadable(
                    Optional.of(study),
                    s -> s.getPatient().getId(),
                    label,
                    id
            );
        }
        return found.orElseThrow(() -> new ResourceNotFoundException(label, id));
    }
}
