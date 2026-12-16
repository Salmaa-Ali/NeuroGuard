package com.neuroguard.cdss.service;

import com.neuroguard.audit.AuditAction;
import com.neuroguard.audit.service.AuditService;
import com.neuroguard.cdss.client.CdssMlClient;
import com.neuroguard.cdss.dto.CdssResultResponse;
import com.neuroguard.cdss.entity.CdssResult;
import com.neuroguard.cdss.entity.CdssType;
import com.neuroguard.cdss.repository.CdssResultRepository;
import com.neuroguard.common.BadRequestException;
import com.neuroguard.common.ConflictException;
import com.neuroguard.common.ResourceNotFoundException;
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
import com.neuroguard.imaging.service.DicomStorageService;
import com.neuroguard.security.CurrentUser;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@Service
public class TumourTriageService {

    private static final int MAX_ZIP_ENTRY_BYTES = 100 * 1024 * 1024;
    private static final int MAX_SLICES_PER_SERIES_INFERENCE = 11;

    private final MriOrderRepository orders;
    private final DicomStudyRepository dicomStudies;
    private final DicomSeriesRepository dicomSeries;
    private final DicomInstanceRepository dicomInstances;
    private final DicomStorageService storage;
    private final CdssMlClient mlClient;
    private final CdssResultRepository results;
    private final AuditService audit;

    public TumourTriageService(
            MriOrderRepository orders,
            DicomStudyRepository dicomStudies,
            DicomSeriesRepository dicomSeries,
            DicomInstanceRepository dicomInstances,
            DicomStorageService storage,
            CdssMlClient mlClient,
            CdssResultRepository results,
            AuditService audit
    ) {
        this.orders = orders;
        this.dicomStudies = dicomStudies;
        this.dicomSeries = dicomSeries;
        this.dicomInstances = dicomInstances;
        this.storage = storage;
        this.mlClient = mlClient;
        this.results = results;
        this.audit = audit;
    }

    @Transactional
    public CdssResultResponse runOnOrder(UUID orderId, UUID seriesId, UUID instanceId) {
        MriOrder order = orders.findById(orderId)
                .orElseThrow(() -> new ResourceNotFoundException("MRI order", orderId));

        if (order.getStatus() != MriOrderStatus.ACQUIRED && order.getStatus() != MriOrderStatus.REPORTED) {
            throw new ConflictException("CDSS can run only after the MRI order is marked ACQUIRED.");
        }

        List<DicomStudy> verified = dicomStudies.findByOrderIdAndPatientMatchStatusInOrderByCreatedAtDesc(
                orderId, List.of(PatientMatchStatus.MATCHED, PatientMatchStatus.RECONCILED));
        if (verified.isEmpty()) {
            throw new ConflictException("No verified DICOM study is linked to this MRI order yet.");
        }
        DicomStudy study = verified.get(0);

        DicomSeries series = resolveSeriesForStudy(study.getId(), seriesId);
        Map<String, Object> mlOutput = classifyStoredSeries(series, instanceId);

        return persistTriageResult(order, series, instanceId, mlOutput);
    }

    @Transactional
    public Map<String, Object> runOnSeries(UUID seriesId, UUID instanceId) {
        DicomSeries series = dicomSeries.findById(seriesId)
                .orElseThrow(() -> new ResourceNotFoundException("DICOM series", seriesId));
        DicomStudy study = series.getStudy();
        if (study.getPatientMatchStatus() != PatientMatchStatus.MATCHED
                && study.getPatientMatchStatus() != PatientMatchStatus.RECONCILED) {
            throw new ConflictException("DICOM study must be verified or reconciled before running CDSS-B.");
        }

        Map<String, Object> mlOutput = classifyStoredSeries(series, instanceId);
        Map<String, Object> response = new LinkedHashMap<>(mlOutput);
        response.put("seriesId", series.getId().toString());
        response.put("seriesUid", series.getSeriesInstanceUid());
        response.put("sequenceType", series.getSequenceType());
        response.put("studyId", study.getId().toString());

        MriOrder order = study.getOrder();
        if (order != null && (order.getStatus() == MriOrderStatus.ACQUIRED
                || order.getStatus() == MriOrderStatus.REPORTED)) {
            CdssResultResponse saved = persistTriageResult(order, series, instanceId, mlOutput);
            response.put("orderId", order.getId().toString());
            response.put("cdssResultId", saved.id().toString());
        }
        return response;
    }

    public Map<String, Object> classifyUploadedImage(byte[] imageBytes, String filename, String contentType) {
        return mlClient.classifyImage(imageBytes, filename, contentType);
    }

    public Map<String, Object> classifyUploadedDicom(List<MultipartFile> files) {
        if (files == null || files.isEmpty()) {
            throw new BadRequestException("At least one DICOM or ZIP file is required.", "files");
        }

        List<byte[]> dicomBytes = new ArrayList<>();
        List<String> filenames = new ArrayList<>();

        for (MultipartFile file : files) {
            if (file == null || file.isEmpty()) {
                continue;
            }
            String filename = file.getOriginalFilename() == null ? "slice.dcm" : file.getOriginalFilename();
            try {
                byte[] bytes = file.getBytes();
                if (isZipFile(filename, bytes)) {
                    extractZipEntries(bytes, dicomBytes, filenames);
                } else {
                    dicomBytes.add(bytes);
                    filenames.add(filename);
                }
            } catch (IOException ex) {
                throw new BadRequestException("Failed to read uploaded DICOM file: " + filename, "files");
            }
        }

        if (dicomBytes.isEmpty()) {
            throw new BadRequestException("No DICOM files were found in the upload.", "files");
        }

        // Sample central slices if a large archive was uploaded
        if (dicomBytes.size() > MAX_SLICES_PER_SERIES_INFERENCE) {
            List<Integer> indices = selectRepresentativeIndices(dicomBytes.size(), MAX_SLICES_PER_SERIES_INFERENCE);
            List<byte[]> sampledBytes = new ArrayList<>(indices.size());
            List<String> sampledNames = new ArrayList<>(indices.size());
            for (int idx : indices) {
                sampledBytes.add(dicomBytes.get(idx));
                sampledNames.add(filenames.get(idx));
            }
            return mlClient.classifyDicom(sampledBytes, sampledNames);
        }

        return mlClient.classifyDicom(dicomBytes, filenames);
    }

    private DicomSeries resolveSeriesForStudy(UUID studyId, UUID requestedSeriesId) {
        List<DicomSeries> seriesList = dicomSeries.findByStudyIdOrderBySeriesNumberAscCreatedAtAsc(studyId);
        if (seriesList.isEmpty()) {
            throw new ConflictException("No DICOM series found in the linked study.");
        }
        if (requestedSeriesId != null) {
            return seriesList.stream()
                    .filter(s -> s.getId().equals(requestedSeriesId))
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("DICOM series", requestedSeriesId));
        }
        // Prefer structural brain sequences (T1+C, FLAIR, T2, T1) if available
        for (String preferred : List.of("T1+C", "FLAIR", "T2", "T1", "T1(3D)")) {
            for (DicomSeries s : seriesList) {
                if (preferred.equalsIgnoreCase(s.getSequenceType())) {
                    return s;
                }
            }
        }
        return seriesList.get(0);
    }

    private Map<String, Object> classifyStoredSeries(DicomSeries series, UUID instanceId) {
        List<DicomInstance> selectedInstances;
        int totalSeriesSlices;
        if (instanceId != null) {
            DicomInstance inst = dicomInstances.findById(instanceId)
                    .orElseThrow(() -> new ResourceNotFoundException("DICOM instance", instanceId));
            if (!inst.getSeries().getId().equals(series.getId())) {
                throw new BadRequestException("DICOM instance does not belong to the selected series.", "instanceId");
            }
            selectedInstances = List.of(inst);
            totalSeriesSlices = 1;
        } else {
            List<DicomInstance> all = dicomInstances
                    .findBySeriesIdOrderBySliceLocationAscInstanceNumberAscCreatedAtAsc(series.getId());
            if (all.isEmpty()) {
                throw new ConflictException("No DICOM instances found in the selected series.");
            }
            totalSeriesSlices = all.size();
            List<Integer> indices = selectRepresentativeIndices(all.size(), MAX_SLICES_PER_SERIES_INFERENCE);
            selectedInstances = indices.stream().map(all::get).toList();
        }

        List<byte[]> dicomBytes = new ArrayList<>(selectedInstances.size());
        List<String> filenames = new ArrayList<>(selectedInstances.size());
        for (DicomInstance inst : selectedInstances) {
            Resource resource = storage.loadAsResource(inst.getFilePath());
            try (InputStream is = resource.getInputStream()) {
                dicomBytes.add(is.readAllBytes());
                filenames.add(inst.getId() + ".dcm");
            } catch (IOException ex) {
                throw new IllegalStateException("Failed to read stored DICOM instance " + inst.getId(), ex);
            }
        }
        Map<String, Object> mlOutput = new LinkedHashMap<>(mlClient.classifyDicom(dicomBytes, filenames));
        if (instanceId == null) {
            mlOutput.put("totalSlices", totalSeriesSlices);
        }
        return mlOutput;
    }

    private CdssResultResponse persistTriageResult(
            MriOrder order,
            DicomSeries series,
            UUID instanceId,
            Map<String, Object> mlOutput
    ) {
        Map<String, Object> output = new LinkedHashMap<>(mlOutput);
        output.put("seriesId", series.getId().toString());
        output.put("sequenceType", series.getSequenceType());
        if (series.getSeriesDescription() != null) {
            output.put("seriesDescription", series.getSeriesDescription());
        }
        if (instanceId != null) {
            output.put("instanceId", instanceId.toString());
        }

        CdssResult result = new CdssResult();
        result.setOrder(order);
        result.setSeriesUid(series.getSeriesInstanceUid());
        result.setType(CdssType.TUMOUR_TRIAGE);
        result.setModelVersion(String.valueOf(mlOutput.getOrDefault("modelVersion", "resnet50-brain-mri-v1")));
        result.setProtocolVerified(true);
        result.setMissingSequences(List.of());
        result.setOutput(output);
        result = results.saveAndFlush(result);

        CurrentUser user = CurrentUser.require();
        audit.record(user.actorType(), user.id(), AuditAction.CDSS_EXECUTED, "CDSS_RESULT", result.getId());
        return CdssResultResponse.from(result);
    }

    private static List<Integer> selectRepresentativeIndices(int total, int maxCount) {
        if (total <= maxCount) {
            List<Integer> all = new ArrayList<>(total);
            for (int i = 0; i < total; i++) {
                all.add(i);
            }
            return all;
        }
        int start = Math.max(0, (int) Math.floor(total * 0.20));
        int end = Math.min(total - 1, (int) Math.floor(total * 0.80));
        if (end <= start) {
            start = 0;
            end = total - 1;
        }
        Set<Integer> indices = new TreeSet<>();
        int count = Math.min(maxCount, end - start + 1);
        for (int i = 0; i < count; i++) {
            int idx = (int) Math.round(start + (double) i * (end - start) / Math.max(1, count - 1));
            indices.add(idx);
        }
        return new ArrayList<>(indices);
    }

    private static boolean isZipFile(String filename, byte[] bytes) {
        if (filename != null && filename.toLowerCase(Locale.ROOT).endsWith(".zip")) {
            return true;
        }
        return bytes.length >= 4 && bytes[0] == 0x50 && bytes[1] == 0x4B;
    }

    private static void extractZipEntries(byte[] zipBytes, List<byte[]> outBytes, List<String> outNames)
            throws IOException {
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                if (entry.isDirectory()) {
                    continue;
                }
                String name = entry.getName();
                if (name.startsWith("__MACOSX") || name.endsWith(".DS_Store")) {
                    continue;
                }
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int read;
                int total = 0;
                while ((read = zis.read(buffer)) != -1) {
                    total += read;
                    if (total > MAX_ZIP_ENTRY_BYTES) {
                        throw new BadRequestException("ZIP entry exceeds maximum allowed size: " + name, "files");
                    }
                    baos.write(buffer, 0, read);
                }
                outBytes.add(baos.toByteArray());
                outNames.add(name);
            }
        }
    }
}
