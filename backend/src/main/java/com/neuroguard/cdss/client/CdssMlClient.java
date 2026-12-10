
package com.neuroguard.cdss.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.neuroguard.common.BadRequestException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

@Component
public class CdssMlClient {

    private final RestClient client;
    private final ObjectMapper objectMapper;

    public CdssMlClient(
        RestClient.Builder builder,
        ObjectMapper objectMapper,
        @Value("${neuroguard.ml.base-url}") String baseUrl
    ) {
        this.client = builder
            .baseUrl(baseUrl)
            .build();
        this.objectMapper = objectMapper;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> classifyImage(
        byte[] imageBytes,
        String filename,
        String contentType
    ) {
        String safeFilename = (filename == null || filename.isBlank())
            ? ("image/png".equals(contentType) ? "image.png" : "image.jpg")
            : filename;

        ByteArrayResource resource =
            new ByteArrayResource(imageBytes) {
                @Override
                public String getFilename() {
                    return safeFilename;
                }
            };

        HttpHeaders partHeaders = new HttpHeaders();
        partHeaders.setContentType(MediaType.parseMediaType(contentType));
        partHeaders.setContentDispositionFormData("file", safeFilename);

        HttpEntity<ByteArrayResource> fileEntity =
            new HttpEntity<>(resource, partHeaders);

        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("file", fileEntity);

        try {
            return client.post()
                .uri("/internal/cdss/classify-image")
                .contentType(MediaType.MULTIPART_FORM_DATA)
                .body(body)
                .retrieve()
                .body(Map.class);
        } catch (RestClientResponseException ex) {
            String detail = extractDetail(ex.getResponseBodyAsString());
            if (ex.getStatusCode().is4xxClientError()) {
                throw new BadRequestException(detail != null ? detail : "Invalid image for CDSS-B classification.", "file");
            }
            throw new ResponseStatusException(
                HttpStatus.BAD_GATEWAY,
                detail != null ? detail : "CDSS-B ML service returned an error."
            );
        } catch (RestClientException ex) {
            throw new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "CDSS-B ML service is unavailable. Ensure the ML service is running."
            );
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> classifyDicom(
        List<byte[]> dicomFiles,
        List<String> filenames
    ) {
        if (dicomFiles == null || dicomFiles.isEmpty()) {
            throw new BadRequestException("At least one DICOM file is required for CDSS-B classification.", "files");
        }

        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        for (int i = 0; i < dicomFiles.size(); i++) {
            byte[] bytes = dicomFiles.get(i);
            String rawName = (filenames != null && i < filenames.size()) ? filenames.get(i) : null;
            String safeFilename = (rawName == null || rawName.isBlank()) ? "slice_" + i + ".dcm" : rawName;

            ByteArrayResource resource = new ByteArrayResource(bytes) {
                @Override
                public String getFilename() {
                    return safeFilename;
                }
            };

            HttpHeaders partHeaders = new HttpHeaders();
            partHeaders.setContentType(MediaType.parseMediaType("application/dicom"));
            partHeaders.setContentDispositionFormData("files", safeFilename);
            body.add("files", new HttpEntity<>(resource, partHeaders));
        }

        try {
            return client.post()
                .uri("/internal/cdss/classify-dicom")
                .contentType(MediaType.MULTIPART_FORM_DATA)
                .body(body)
                .retrieve()
                .body(Map.class);
        } catch (RestClientResponseException ex) {
            String detail = extractDetail(ex.getResponseBodyAsString());
            if (ex.getStatusCode().is4xxClientError()) {
                throw new BadRequestException(detail != null ? detail : "Invalid DICOM for CDSS-B classification.", "files");
            }
            throw new ResponseStatusException(
                HttpStatus.BAD_GATEWAY,
                detail != null ? detail : "CDSS-B ML service returned an error."
            );
        } catch (RestClientException ex) {
            throw new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "CDSS-B ML service is unavailable. Ensure the ML service is running."
            );
        }
    }

    public byte[] enhanceDicom(
        byte[] dicomBytes,
        String filename,
        String filter,
        double strength
    ) {
        ByteArrayResource resource =
            new ByteArrayResource(dicomBytes) {
                @Override
                public String getFilename() {
                    return filename == null || filename.isBlank() ? "instance.dcm" : filename;
                }
            };

        HttpHeaders partHeaders = new HttpHeaders();
        partHeaders.setContentType(MediaType.parseMediaType("application/dicom"));
        partHeaders.setContentDispositionFormData("file", resource.getFilename());

        HttpEntity<ByteArrayResource> fileEntity = new HttpEntity<>(resource, partHeaders);
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("file", fileEntity);
        body.add("filter", filter);
        body.add("strength", String.valueOf(strength));

        try {
            return client.post()
                .uri("/internal/dicom/enhance")
                .contentType(MediaType.MULTIPART_FORM_DATA)
                .body(body)
                .retrieve()
                .body(byte[].class);
        } catch (RestClientResponseException ex) {
            String detail = extractDetail(ex.getResponseBodyAsString());
            if (ex.getStatusCode().is4xxClientError()) {
                throw new BadRequestException(detail != null ? detail : "Invalid DICOM enhancement request.", "filter");
            }
            throw new ResponseStatusException(
                HttpStatus.BAD_GATEWAY,
                detail != null ? detail : "CDSS-B ML service returned an enhancement error."
            );
        } catch (RestClientException ex) {
            throw new ResponseStatusException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "CDSS-B ML service is unavailable. Ensure the ML service is running."
            );
        }
    }

    private String extractDetail(String body) {
        if (body == null || body.isBlank()) {
            return null;
        }
        try {
            JsonNode node = objectMapper.readTree(body);
            if (node.hasNonNull("detail")) {
                return node.get("detail").asText();
            }
            if (node.hasNonNull("message")) {
                return node.get("message").asText();
            }
        } catch (Exception ignored) {
            // Non-JSON response body
        }
        return null;
    }
}
