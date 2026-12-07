package com.neuroguard.imaging.dto;

import com.neuroguard.imaging.entity.DicomStudy;
import com.neuroguard.imaging.entity.PatientMatchStatus;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record DicomStudyResponse(
        UUID id,
        String studyInstanceUid,
        UUID orderId,
        UUID patientId,
        String patientNumber,
        String patientName,
        UUID scannerId,
        String scannerName,
        String accessionNumber,
        String dicomPatientId,
        String dicomPatientName,
        String studyDescription,
        String studyDate,
        String modality,
        String institutionName,
        String manufacturer,
        String manufacturerModelName,
        String stationName,
        String deviceSerialNumber,
        PatientMatchStatus patientMatchStatus,
        String mismatchReason,
        String reconciledByName,
        Instant reconciledAt,
        String reconciliationNotes,
        Instant createdAt,
        List<DicomSeriesResponse> series
) {
    public static DicomStudyResponse from(DicomStudy st, List<DicomSeriesResponse> seriesList) {
        return new DicomStudyResponse(
                st.getId(),
                st.getStudyInstanceUid(),
                st.getOrder() != null ? st.getOrder().getId() : null,
                st.getPatient() != null ? st.getPatient().getId() : null,
                st.getPatient() != null ? st.getPatient().getPatientNumber() : null,
                st.getPatient() != null ? st.getPatient().getName() : null,
                st.getScanner() != null ? st.getScanner().getId() : null,
                st.getScanner() != null ? st.getScanner().getName() : null,
                st.getAccessionNumber(),
                st.getDicomPatientId(),
                st.getDicomPatientName(),
                st.getStudyDescription(),
                st.getStudyDate(),
                st.getModality(),
                st.getInstitutionName(),
                st.getManufacturer(),
                st.getManufacturerModelName(),
                st.getStationName(),
                st.getDeviceSerialNumber(),
                st.getPatientMatchStatus(),
                st.getMismatchReason(),
                st.getReconciledBy() != null ? st.getReconciledBy().getName() : null,
                st.getReconciledAt(),
                st.getReconciliationNotes(),
                st.getCreatedAt(),
                seriesList
        );
    }
}
