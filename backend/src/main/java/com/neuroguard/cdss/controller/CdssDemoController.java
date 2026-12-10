
package com.neuroguard.cdss.controller;

import com.neuroguard.cdss.client.CdssMlClient;
import com.neuroguard.cdss.service.TumourTriageService;
import com.neuroguard.common.BadRequestException;
import com.neuroguard.security.Authz;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@RestController
@RequestMapping("/api/cdss/demo")
public class CdssDemoController {

    private final CdssMlClient mlClient;
    private final TumourTriageService tumourTriageService;

    public CdssDemoController(CdssMlClient mlClient, TumourTriageService tumourTriageService) {
        this.mlClient = mlClient;
        this.tumourTriageService = tumourTriageService;
    }

    @PostMapping(
        value = "/classify",
        consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    @PreAuthorize(Authz.CDSS_RUN)
    public Map<String, Object> classify(
        @RequestParam("file") MultipartFile file
    ) throws IOException {

        if (file.isEmpty() || file.getSize() > 10 * 1024 * 1024) {
            throw new BadRequestException("Invalid image file.", "file");
        }

        String contentType = resolveImageContentType(file.getContentType(), file.getOriginalFilename());
        if (contentType == null) {
            throw new BadRequestException("Only JPEG and PNG files are accepted.", "file");
        }

        return mlClient.classifyImage(
            file.getBytes(),
            file.getOriginalFilename(),
            contentType
        );
    }

    @PostMapping(
        value = "/classify-dicom",
        consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    @PreAuthorize(Authz.CDSS_RUN)
    public Map<String, Object> classifyDicom(
        @RequestParam("files") List<MultipartFile> files
    ) {
        return tumourTriageService.classifyUploadedDicom(files);
    }

    private static String resolveImageContentType(String contentType, String filename) {
        if ("image/jpeg".equalsIgnoreCase(contentType) || "image/jpg".equalsIgnoreCase(contentType)) {
            return "image/jpeg";
        }
        if ("image/png".equalsIgnoreCase(contentType)) {
            return "image/png";
        }
        if ((contentType == null || MediaType.APPLICATION_OCTET_STREAM_VALUE.equalsIgnoreCase(contentType))
                && filename != null) {
            String lower = filename.toLowerCase(Locale.ROOT);
            if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
                return "image/jpeg";
            }
            if (lower.endsWith(".png")) {
                return "image/png";
            }
        }
        return null;
    }
}
