package com.neuroguard.imaging.service;

import com.neuroguard.common.ResourceNotFoundException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Stores and retrieves original DICOM files on local disk organized by Study/Series/SOP UID.
 */
@Service
public class DicomStorageService {

    private final Path rootDir;

    public DicomStorageService(@Value("${neuroguard.dicom.storage-dir:./data/dicom}") String storageDir) {
        this.rootDir = Path.of(storageDir).toAbsolutePath().normalize();
    }

    public String store(String studyUid, String seriesUid, String sopUid, byte[] bytes) throws IOException {
        String safeStudy = sanitizeSegment(studyUid);
        String safeSeries = sanitizeSegment(seriesUid);
        String safeSop = sanitizeSegment(sopUid);

        Path relative = Path.of(safeStudy, safeSeries, safeSop + ".dcm");
        Path target = rootDir.resolve(relative).normalize();
        if (!target.startsWith(rootDir)) {
            throw new SecurityException("Invalid DICOM storage path");
        }

        Files.createDirectories(target.getParent());
        Files.write(target, bytes);
        return relative.toString().replace('\\', '/');
    }

    public Resource loadAsResource(String relativePath) {
        Path resolved = rootDir.resolve(relativePath).normalize();
        if (!resolved.startsWith(rootDir)) {
            throw new SecurityException("Invalid DICOM file path");
        }
        if (!Files.isRegularFile(resolved)) {
            throw new ResourceNotFoundException(
                    "DICOM file is not available in this backend's local storage. Re-upload the study on this machine.");
        }
        return new FileSystemResource(resolved);
    }

    private static String sanitizeSegment(String uid) {
        if (uid == null || uid.isBlank()) {
            throw new IllegalArgumentException("UID cannot be blank");
        }
        return uid.replaceAll("[^a-zA-Z0-9._-]", "_");
    }
}
