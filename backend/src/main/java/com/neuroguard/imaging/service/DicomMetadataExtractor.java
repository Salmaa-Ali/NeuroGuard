package com.neuroguard.imaging.service;

import org.dcm4che3.data.Attributes;
import org.dcm4che3.data.Tag;
import org.dcm4che3.io.DicomInputStream;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.io.IOException;

/**
 * Extracts and validates required DICOM metadata from raw DICOM Part-10 bytes using dcm4che.
 */
@Component
public class DicomMetadataExtractor {

    public record ParsedDicomMetadata(
            String studyInstanceUid,
            String seriesInstanceUid,
            String sopInstanceUid,
            String modality,
            String accessionNumber,
            String dicomPatientId,
            String dicomPatientName,
            String studyDescription,
            String studyDate,
            String institutionName,
            String manufacturer,
            String manufacturerModelName,
            String stationName,
            String deviceSerialNumber,
            Integer seriesNumber,
            String seriesDescription,
            String sequenceType,
            Double sliceThickness,
            Double repetitionTime,
            Double echoTime,
            Double magneticFieldStrength,
            Integer rows,
            Integer columns,
            Integer instanceNumber,
            Double sliceLocation,
            String imagePositionPatient,
            String imageOrientationPatient,
            String pixelSpacing,
            String transferSyntaxUid
    ) {
    }

    public ParsedDicomMetadata extract(byte[] bytes) throws IOException {
        if (bytes == null || bytes.length == 0) {
            throw new IllegalArgumentException("Empty DICOM file");
        }

        Attributes fmi;
        Attributes attrs;
        try (DicomInputStream dis = new DicomInputStream(new ByteArrayInputStream(bytes))) {
            fmi = dis.readFileMetaInformation();
            attrs = dis.readDataset();
        }

        if (attrs == null) {
            throw new IllegalArgumentException("Unreadable DICOM dataset");
        }

        String studyUid = trimToNull(attrs.getString(Tag.StudyInstanceUID));
        String seriesUid = trimToNull(attrs.getString(Tag.SeriesInstanceUID));
        String sopUid = trimToNull(attrs.getString(Tag.SOPInstanceUID));
        String modality = trimToNull(attrs.getString(Tag.Modality));

        if (studyUid == null || seriesUid == null || sopUid == null || modality == null) {
            throw new IllegalArgumentException(
                    "Missing required DICOM UIDs or Modality (StudyInstanceUID, SeriesInstanceUID, SOPInstanceUID, Modality)");
        }

        String seriesDesc = trimToNull(attrs.getString(Tag.SeriesDescription));
        String seqName = trimToNull(attrs.getString(Tag.SequenceName));
        String scanSeq = joinStrings(attrs.getStrings(Tag.ScanningSequence));
        String scanOpts = joinStrings(attrs.getStrings(Tag.ScanOptions));
        String contrastAgent = trimToNull(attrs.getString(Tag.ContrastBolusAgent));
        Double tr = getDoubleOrNull(attrs, Tag.RepetitionTime);
        Double te = getDoubleOrNull(attrs, Tag.EchoTime);

        String sequenceType = DicomSequenceClassifier.classify(
                seriesDesc, seqName, scanSeq, scanOpts, contrastAgent, tr, te
        );

        String transferSyntax = fmi != null ? trimToNull(fmi.getString(Tag.TransferSyntaxUID)) : null;

        return new ParsedDicomMetadata(
                studyUid,
                seriesUid,
                sopUid,
                modality,
                trimToNull(attrs.getString(Tag.AccessionNumber)),
                trimToNull(attrs.getString(Tag.PatientID)),
                trimToNull(attrs.getString(Tag.PatientName)),
                trimToNull(attrs.getString(Tag.StudyDescription)),
                trimToNull(attrs.getString(Tag.StudyDate)),
                trimToNull(attrs.getString(Tag.InstitutionName)),
                trimToNull(attrs.getString(Tag.Manufacturer)),
                trimToNull(attrs.getString(Tag.ManufacturerModelName)),
                trimToNull(attrs.getString(Tag.StationName)),
                trimToNull(attrs.getString(Tag.DeviceSerialNumber)),
                getIntOrNull(attrs, Tag.SeriesNumber),
                seriesDesc,
                sequenceType,
                getDoubleOrNull(attrs, Tag.SliceThickness),
                tr,
                te,
                getDoubleOrNull(attrs, Tag.MagneticFieldStrength),
                getIntOrNull(attrs, Tag.Rows),
                getIntOrNull(attrs, Tag.Columns),
                getIntOrNull(attrs, Tag.InstanceNumber),
                getDoubleOrNull(attrs, Tag.SliceLocation),
                joinStrings(attrs.getStrings(Tag.ImagePositionPatient)),
                joinStrings(attrs.getStrings(Tag.ImageOrientationPatient)),
                joinStrings(attrs.getStrings(Tag.PixelSpacing)),
                transferSyntax
        );
    }

    private static String trimToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static String joinStrings(String[] values) {
        if (values == null || values.length == 0) return null;
        return String.join("\\", values);
    }

    private static Integer getIntOrNull(Attributes attrs, int tag) {
        if (!attrs.containsValue(tag)) return null;
        try {
            return attrs.getInt(tag, Integer.MIN_VALUE) == Integer.MIN_VALUE ? null : attrs.getInt(tag, 0);
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static Double getDoubleOrNull(Attributes attrs, int tag) {
        if (!attrs.containsValue(tag)) return null;
        try {
            double val = attrs.getDouble(tag, Double.NaN);
            return Double.isNaN(val) ? null : val;
        } catch (NumberFormatException ex) {
            return null;
        }
    }
}
