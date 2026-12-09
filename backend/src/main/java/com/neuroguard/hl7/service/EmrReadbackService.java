package com.neuroguard.hl7.service;

import com.neuroguard.common.ResourceNotFoundException;
import com.neuroguard.hl7.dto.EmrPatientRecordResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

@Service
public class EmrReadbackService {

    private final RestClient restClient;

    public EmrReadbackService(@Value("${neuroguard.hl7.emr-api-base-url:http://127.0.0.1:8002}") String baseUrl) {
        this.restClient = RestClient.builder().baseUrl(baseUrl).build();
    }

    public EmrPatientRecordResponse getPatientRecord(String patientNumber) {
        try {
            return restClient.get()
                    .uri("/emr/patients/{patientNumber}", patientNumber)
                    .retrieve()
                    .body(EmrPatientRecordResponse.class);
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResourceNotFoundException("Patient " + patientNumber + " not found in EMR simulator");
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "EMR simulator is unavailable", e);
        }
    }
}