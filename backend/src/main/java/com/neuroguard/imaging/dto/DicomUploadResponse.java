package com.neuroguard.imaging.dto;

import java.util.List;

public record DicomUploadResponse(
        int totalFilesProcessed,
        int importedInstances,
        int skippedFiles,
        List<String> errors,
        List<DicomStudyResponse> studies
) {
}
