package com.neuroguard.imaging.dto;

import com.neuroguard.imaging.entity.DicomSeries;

import java.util.UUID;

public record DicomSeriesResponse(
        UUID id,
        UUID studyId,
        String seriesInstanceUid,
        Integer seriesNumber,
        String modality,
        String seriesDescription,
        String sequenceType,
        Double sliceThickness,
        Double repetitionTime,
        Double echoTime,
        Double magneticFieldStrength,
        Integer rows,
        Integer columns,
        int sliceCount
) {
    public static DicomSeriesResponse from(DicomSeries s) {
        return new DicomSeriesResponse(
                s.getId(),
                s.getStudy().getId(),
                s.getSeriesInstanceUid(),
                s.getSeriesNumber(),
                s.getModality(),
                s.getSeriesDescription(),
                s.getSequenceType(),
                s.getSliceThickness(),
                s.getRepetitionTime(),
                s.getEchoTime(),
                s.getMagneticFieldStrength(),
                s.getRows(),
                s.getColumns(),
                s.getSliceCount()
        );
    }
}
