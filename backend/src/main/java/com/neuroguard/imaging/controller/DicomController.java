package com.neuroguard.imaging.controller;

import com.neuroguard.imaging.dto.DicomInstanceResponse;
import com.neuroguard.imaging.dto.DicomStudyResponse;
import com.neuroguard.imaging.dto.DicomUploadResponse;
import com.neuroguard.imaging.dto.ReconcileStudyRequest;
import com.neuroguard.cdss.client.CdssMlClient;
import com.neuroguard.imaging.service.DicomIngestionService;
import com.neuroguard.imaging.service.DicomStudyService;
import com.neuroguard.security.Authz;
import jakarta.validation.Valid;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/dicom")
public class DicomController {

    private static final MediaType APPLICATION_DICOM = MediaType.parseMediaType("application/dicom");

    private final DicomIngestionService ingestionService;
    private final DicomStudyService studyService;
    private final CdssMlClient mlClient;

    public DicomController(DicomIngestionService ingestionService, DicomStudyService studyService, CdssMlClient mlClient) {
        this.ingestionService = ingestionService;
        this.studyService = studyService;
        this.mlClient = mlClient;
    }

    @PostMapping(value = "/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize(Authz.DICOM_UPLOAD)
    public DicomUploadResponse upload(
            @RequestParam("files") List<MultipartFile> files,
            @RequestParam(value = "orderId", required = false) UUID orderId
    ) {
        return ingestionService.ingest(files, orderId);
    }

    @GetMapping("/studies")
    @PreAuthorize(Authz.DICOM_READ)
    public List<DicomStudyResponse> listStudies(
            @RequestParam(value = "patientId", required = false) UUID patientId,
            @RequestParam(value = "orderId", required = false) UUID orderId
    ) {
        return studyService.listVerifiedStudies(patientId, orderId);
    }

    @GetMapping("/studies/{studyId}")
    @PreAuthorize(Authz.DICOM_READ)
    public DicomStudyResponse getStudy(@PathVariable UUID studyId) {
        return studyService.getStudy(studyId);
    }

    @GetMapping("/studies/by-uid/{studyUid}")
    @PreAuthorize(Authz.DICOM_READ)
    public DicomStudyResponse getStudyByUid(@PathVariable String studyUid) {
        return studyService.getStudyByUid(studyUid);
    }

    @GetMapping("/series/{seriesId}/instances")
    @PreAuthorize(Authz.DICOM_READ)
    public List<DicomInstanceResponse> listSeriesInstances(@PathVariable UUID seriesId) {
        return studyService.listSeriesInstances(seriesId);
    }

    @GetMapping("/instances/{instanceId}/file")
    @PreAuthorize(Authz.DICOM_READ)
    public ResponseEntity<Resource> downloadInstanceFile(@PathVariable UUID instanceId) {
        Resource resource = studyService.loadInstanceResource(instanceId);
        return ResponseEntity.ok()
                .contentType(APPLICATION_DICOM)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + instanceId + ".dcm\"")
                .body(resource);
    }

    @PostMapping("/instances/{instanceId}/enhance")
    @PreAuthorize(Authz.DICOM_READ)
    public ResponseEntity<byte[]> enhanceInstance(
            @PathVariable UUID instanceId,
            @RequestParam(defaultValue = "gaussian") String filter,
            @RequestParam(defaultValue = "0.5") double strength
    ) throws IOException {
        Resource resource = studyService.loadInstanceResource(instanceId);
        try (InputStream input = resource.getInputStream()) {
            byte[] png = mlClient.enhanceDicom(
                input.readAllBytes(),
                instanceId + ".dcm",
                filter,
                strength
            );
            return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_PNG)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + instanceId + "-" + filter + ".png\"")
                .body(png);
        }
    }

    @GetMapping("/reconciliation")
    @PreAuthorize(Authz.DICOM_RECONCILE)
    public List<DicomStudyResponse> listReconciliationQueue() {
        return studyService.listReconciliationQueue();
    }

    @PostMapping("/studies/{studyId}/reconcile")
    @PreAuthorize(Authz.DICOM_RECONCILE)
    public DicomStudyResponse reconcileStudy(
            @PathVariable UUID studyId,
            @Valid @RequestBody ReconcileStudyRequest request
    ) {
        return studyService.reconcileStudy(studyId, request);
    }

    public record AssignScannerRequest(UUID scannerId) {
    }

    @PutMapping("/studies/{studyId}/scanner")
    @PreAuthorize(Authz.DICOM_RECONCILE)
    public DicomStudyResponse assignScanner(@PathVariable UUID studyId, @RequestBody AssignScannerRequest request) {
        return studyService.assignScanner(studyId, request.scannerId());
    }
}
