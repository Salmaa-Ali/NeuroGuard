package com.neuroguard.imaging.dto;

import com.neuroguard.imaging.entity.DicomInstance;

import java.util.UUID;

public record DicomInstanceResponse(
        UUID id,
        UUID seriesId,
        String sopInstanceUid,
        Integer instanceNumber,
        Double sliceLocation,
        String imagePositionPatient,
        String imageOrientationPatient,
        String pixelSpacing,
        long fileSizeBytes,
        String transferSyntaxUid
) {
    public static DicomInstanceResponse from(DicomInstance i) {
        return new DicomInstanceResponse(
                i.getId(),
                i.getSeries().getId(),
                i.getSopInstanceUid(),
                i.getInstanceNumber(),
                i.getSliceLocation(),
                i.getImagePositionPatient(),
                i.getImageOrientationPatient(),
                i.getPixelSpacing(),
                i.getFileSizeBytes(),
                i.getTransferSyntaxUid()
        );
    }
}
