package com.neuroguard.imaging.service;

import com.neuroguard.audit.AuditAction;
import com.neuroguard.audit.service.AuditService;
import com.neuroguard.common.BadRequestException;
import com.neuroguard.common.ResourceNotFoundException;
import com.neuroguard.imaging.dto.DicomSeriesResponse;
import com.neuroguard.imaging.dto.DicomStudyResponse;
import com.neuroguard.imaging.dto.DicomUploadResponse;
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
import com.neuroguard.patient.entity.Patient;
import com.neuroguard.scanner.entity.ScannerDevice;
import com.neuroguard.scanner.repository.ScannerDeviceRepository;
import com.neuroguard.security.CurrentUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@Service
public class DicomIngestionService {

    private static final int MAX_ZIP_ENTRY_BYTES = 100 * 1024 * 1024;

    private final DicomMetadataExtractor extractor;
    private final DicomStorageService storage;
    private final DicomStudyRepository studies;
    private final DicomSeriesRepository seriesRepo;
    private final DicomInstanceRepository instances;
    private final MriOrderRepository orders;
    private final ScannerDeviceRepository scanners;
    private final AuditService auditService;

    public DicomIngestionService(
            DicomMetadataExtractor extractor,
            DicomStorageService storage,
            DicomStudyRepository studies,
            DicomSeriesRepository seriesRepo,
            DicomInstanceRepository instances,
            MriOrderRepository orders,
            ScannerDeviceRepository scanners,
            AuditService auditService
    ) {
        this.extractor = extractor;
        this.storage = storage;
        this.studies = studies;
        this.seriesRepo = seriesRepo;
        this.instances = instances;
        this.orders = orders;
        this.scanners = scanners;
        this.auditService = auditService;
    }

    private record ExtractedFile(String name, byte[] bytes) {
    }

    private record ParsedFile(DicomMetadataExtractor.ParsedDicomMetadata meta, byte[] bytes) {
    }

    @Transactional
    public DicomUploadResponse ingest(List<MultipartFile> files, UUID explicitOrderId) {
        if (files == null || files.isEmpty()) {
            throw new BadRequestException("At least one DICOM or ZIP file is required.", "files");
        }

        MriOrder explicitOrder = null;
        if (explicitOrderId != null) {
            explicitOrder = orders.findById(explicitOrderId)
                    .orElseThrow(() -> new ResourceNotFoundException("MRI order", explicitOrderId));
        }

        List<ExtractedFile> candidates = new ArrayList<>();
        List<String> errors = new ArrayList<>();

        for (MultipartFile file : files) {
            if (file == null || file.isEmpty()) {
                continue;
            }
            String filename = file.getOriginalFilename() == null ? "upload.dcm" : file.getOriginalFilename();
            try {
                byte[] bytes = file.getBytes();
                if (isZipFile(filename, bytes)) {
                    extractZipEntries(filename, bytes, candidates, errors);
                } else {
                    candidates.add(new ExtractedFile(filename, bytes));
                }
            } catch (IOException ex) {
                errors.add(filename + ": failed to read upload (" + ex.getMessage() + ")");
            }
        }

        // Group valid DICOM files by StudyInstanceUID -> SeriesInstanceUID
        Map<String, Map<String, List<ParsedFile>>> grouped = new LinkedHashMap<>();
        int skipped = 0;

        for (ExtractedFile candidate : candidates) {
            try {
                var meta = extractor.extract(candidate.bytes());
                grouped.computeIfAbsent(meta.studyInstanceUid(), k -> new LinkedHashMap<>())
                        .computeIfAbsent(meta.seriesInstanceUid(), k -> new ArrayList<>())
                        .add(new ParsedFile(meta, candidate.bytes()));
            } catch (Exception ex) {
                skipped++;
                errors.add(candidate.name() + ": " + ex.getMessage());
            }
        }

        if (grouped.isEmpty()) {
            String detail = errors.isEmpty() ? "No valid DICOM files were found." : errors.get(0);
            throw new BadRequestException("No valid DICOM files were imported: " + detail, "files");
        }

        int importedCount = 0;
        List<DicomStudyResponse> importedStudies = new ArrayList<>();
        CurrentUser actor = CurrentUser.require();

        for (var studyEntry : grouped.entrySet()) {
            String studyUid = studyEntry.getKey();
            Map<String, List<ParsedFile>> seriesMap = studyEntry.getValue();
            ParsedFile firstFile = seriesMap.values().iterator().next().get(0);
            var studyMeta = firstFile.meta();

            DicomStudy study = studies.findByStudyInstanceUid(studyUid).orElseGet(DicomStudy::new);
            study.setStudyInstanceUid(studyUid);
            if (study.getAccessionNumber() == null) {
                study.setAccessionNumber(studyMeta.accessionNumber());
            }
            if (studyMeta.dicomPatientId() != null) {
                study.setDicomPatientId(studyMeta.dicomPatientId());
            }
            if (studyMeta.dicomPatientName() != null) {
                study.setDicomPatientName(studyMeta.dicomPatientName());
            }
            if (studyMeta.studyDescription() != null) {
                study.setStudyDescription(studyMeta.studyDescription());
            }
            if (studyMeta.studyDate() != null) {
                study.setStudyDate(studyMeta.studyDate());
            }
            if (studyMeta.modality() != null) {
                study.setModality(studyMeta.modality());
            }
            if (studyMeta.institutionName() != null) {
                study.setInstitutionName(studyMeta.institutionName());
            }
            if (studyMeta.manufacturer() != null) {
                study.setManufacturer(studyMeta.manufacturer());
            }
            if (studyMeta.manufacturerModelName() != null) {
                study.setManufacturerModelName(studyMeta.manufacturerModelName());
            }
            if (studyMeta.stationName() != null) {
                study.setStationName(studyMeta.stationName());
            }
            if (studyMeta.deviceSerialNumber() != null) {
                study.setDeviceSerialNumber(studyMeta.deviceSerialNumber());
            }

            if (study.getScanner() == null) {
                matchScanner(studyMeta.deviceSerialNumber(), studyMeta.stationName())
                        .ifPresent(study::setScanner);
            }

            // Order resolution and Patient verification
            MriOrder resolvedOrder = explicitOrder != null ? explicitOrder : study.getOrder();
            if (resolvedOrder == null && study.getAccessionNumber() != null) {
                resolvedOrder = orders.findByAccessionNumber(study.getAccessionNumber()).orElse(null);
            }

            boolean explicitOrderChanged = explicitOrder != null
                    && (study.getOrder() == null || !study.getOrder().getId().equals(explicitOrder.getId()));
            if (study.getPatientMatchStatus() != PatientMatchStatus.RECONCILED || explicitOrderChanged) {
                if (explicitOrderChanged) {
                    study.setAccessionNumber(explicitOrder.getAccessionNumber());
                }
                verifyAndLinkOrder(study, resolvedOrder);
            }

            study = studies.saveAndFlush(study);
            if (study.getPatientMatchStatus() == PatientMatchStatus.MATCHED && study.getOrder() != null) {
                unlinkOtherStudiesFromOrder(study.getOrder().getId(), study.getId());
            }

            for (var seriesEntry : seriesMap.entrySet()) {
                String seriesUid = seriesEntry.getKey();
                List<ParsedFile> sliceFiles = seriesEntry.getValue();
                var seriesMeta = sliceFiles.get(0).meta();

                DicomSeries series = seriesRepo.findBySeriesInstanceUid(seriesUid).orElseGet(DicomSeries::new);
                series.setStudy(study);
                series.setSeriesInstanceUid(seriesUid);
                series.setSeriesNumber(seriesMeta.seriesNumber());
                series.setModality(seriesMeta.modality());
                series.setSeriesDescription(seriesMeta.seriesDescription());
                series.setSequenceType(seriesMeta.sequenceType());
                series.setSliceThickness(seriesMeta.sliceThickness());
                series.setRepetitionTime(seriesMeta.repetitionTime());
                series.setEchoTime(seriesMeta.echoTime());
                series.setMagneticFieldStrength(seriesMeta.magneticFieldStrength());
                series.setRows(seriesMeta.rows());
                series.setColumns(seriesMeta.columns());
                series = seriesRepo.saveAndFlush(series);

                for (ParsedFile pf : sliceFiles) {
                    var m = pf.meta();
                    String path;
                    try {
                        path = storage.store(studyUid, seriesUid, m.sopInstanceUid(), pf.bytes());
                    } catch (IOException ex) {
                        throw new IllegalStateException("Failed to store DICOM file on disk", ex);
                    }

                    DicomInstance inst = instances.findBySopInstanceUid(m.sopInstanceUid())
                            .orElseGet(DicomInstance::new);
                    inst.setSeries(series);
                    inst.setSopInstanceUid(m.sopInstanceUid());
                    inst.setInstanceNumber(m.instanceNumber());
                    inst.setSliceLocation(m.sliceLocation());
                    inst.setImagePositionPatient(m.imagePositionPatient());
                    inst.setImageOrientationPatient(m.imageOrientationPatient());
                    inst.setPixelSpacing(m.pixelSpacing());
                    inst.setFilePath(path);
                    inst.setFileSizeBytes(pf.bytes().length);
                    inst.setTransferSyntaxUid(m.transferSyntaxUid());
                    instances.save(inst);
                    importedCount++;
                }

                instances.flush();
                series.setSliceCount(instances.countBySeriesId(series.getId()));
                seriesRepo.saveAndFlush(series);
            }

            auditService.record(actor.actorType(), actor.id(), AuditAction.DICOM_UPLOADED,
                    "DICOM_STUDY", study.getId());

            List<DicomSeriesResponse> seriesResponses = seriesRepo
                    .findByStudyIdOrderBySeriesNumberAscCreatedAtAsc(study.getId())
                    .stream()
                    .map(DicomSeriesResponse::from)
                    .toList();
            importedStudies.add(DicomStudyResponse.from(study, seriesResponses));
        }

        return new DicomUploadResponse(
                candidates.size(),
                importedCount,
                skipped,
                errors,
                importedStudies
        );
    }

    private void unlinkOtherStudiesFromOrder(UUID orderId, UUID keepStudyId) {
        for (DicomStudy other : studies.findByOrderIdOrderByCreatedAtDesc(orderId)) {
            if (!other.getId().equals(keepStudyId)) {
                other.setOrder(null);
                other.setPatient(null);
                other.setPatientMatchStatus(PatientMatchStatus.UNMATCHED);
                other.setMismatchReason("Replaced by newer uploaded study.");
                studies.save(other);
            }
        }
    }

    private void verifyAndLinkOrder(DicomStudy study, MriOrder order) {
        if (order == null) {
            study.setOrder(null);
            study.setPatient(null);
            study.setPatientMatchStatus(PatientMatchStatus.UNMATCHED);
            study.setMismatchReason(study.getAccessionNumber() != null
                    ? "No matching MRI order found for Accession Number '" + study.getAccessionNumber() + "'."
                    : "No Accession Number present in DICOM metadata and no MRI order was selected.");
            return;
        }

        study.setOrder(order);
        if (study.getAccessionNumber() == null) {
            study.setAccessionNumber(order.getAccessionNumber());
        }

        Patient expectedPatient = order.getPatient();
        String dicomPid = study.getDicomPatientId();

        if (dicomPid != null && dicomPid.trim().equalsIgnoreCase(expectedPatient.getPatientNumber())) {
            study.setPatient(expectedPatient);
            study.setPatientMatchStatus(PatientMatchStatus.MATCHED);
            study.setMismatchReason(null);
            if (order.getStatus() == MriOrderStatus.ORDERED || order.getStatus() == MriOrderStatus.SCHEDULED) {
                order.setStatus(MriOrderStatus.ACQUIRED);
                orders.save(order);
            }
        } else {
            // Safety rule: do NOT link patient_id until reconciled by authorized staff
            study.setPatient(null);
            study.setPatientMatchStatus(PatientMatchStatus.MISMATCHED);
            String actualPid = dicomPid == null ? "(missing)" : "'" + dicomPid + "'";
            study.setMismatchReason("DICOM PatientID " + actualPid
                    + " does not match order patient '" + expectedPatient.getPatientNumber()
                    + "' (" + expectedPatient.getName() + ").");
        }
    }

    private Optional<ScannerDevice> matchScanner(String serialNumber, String stationName) {
        if (serialNumber != null && !serialNumber.isBlank()) {
            Optional<ScannerDevice> bySerial = scanners.findBySerialNumberIgnoreCase(serialNumber.trim());
            if (bySerial.isPresent()) {
                return bySerial;
            }
        }
        if (stationName != null && !stationName.isBlank()) {
            return scanners.findFirstByStationNameIgnoreCase(stationName.trim());
        }
        return Optional.empty();
    }

    private static boolean isZipFile(String filename, byte[] bytes) {
        if (filename.toLowerCase(Locale.ROOT).endsWith(".zip")) {
            return true;
        }
        return bytes.length >= 4 && bytes[0] == 'P' && bytes[1] == 'K' && bytes[2] == 3 && bytes[3] == 4;
    }

    private static void extractZipEntries(
            String zipName,
            byte[] zipBytes,
            List<ExtractedFile> out,
            List<String> errors
    ) throws IOException {
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                if (entry.isDirectory()) {
                    continue;
                }
                String entryName = entry.getName();
                if (entryName.startsWith("__MACOSX/") || entryName.contains("..")) {
                    continue;
                }
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int read;
                int total = 0;
                while ((read = zis.read(buffer)) != -1) {
                    total += read;
                    if (total > MAX_ZIP_ENTRY_BYTES) {
                        errors.add(zipName + " -> " + entryName + ": entry exceeds max allowed size");
                        baos = null;
                        break;
                    }
                    baos.write(buffer, 0, read);
                }
                if (baos != null && baos.size() > 0) {
                    out.add(new ExtractedFile(entryName, baos.toByteArray()));
                }
            }
        }
    }
}
