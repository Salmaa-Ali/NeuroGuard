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
    private final Hl7DispatchService hl7DispatchService;

    public EmrReadbackService(
            @Value("${neuroguard.hl7.emr-api-base-url:http://127.0.0.1:8002}") String baseUrl,
            Hl7DispatchService hl7DispatchService
    ) {
        this.restClient = RestClient.builder().baseUrl(baseUrl).build();
        this.hl7DispatchService = hl7DispatchService;
    }

    public EmrPatientRecordResponse getPatientRecord(String patientNumber) {
        try {
            return fetchFromEmr(patientNumber);
        } catch (HttpClientErrorException.NotFound e) {
            if (hl7DispatchService.syncPatientToEmr(patientNumber)) {
                try {
                    return fetchFromEmr(patientNumber);
                } catch (HttpClientErrorException.NotFound ignored) {
                    // Fall through to ResourceNotFoundException
                } catch (Exception ex) {
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "EMR simulator is unavailable", ex);
                }
            }
            throw new ResourceNotFoundException("Patient " + patientNumber + " not found in EMR simulator");
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "EMR simulator is unavailable", e);
        }
    }

    public EmrPatientRecordResponse fetchIfPresent(String patientNumber) {
        try {
            return fetchFromEmr(patientNumber);
        } catch (HttpClientErrorException.NotFound e) {
            return null;
        } catch (Exception e) {
            return null;
        }
    }

    public boolean isEmrHealthy() {
        try {
            restClient.get()
                    .uri("/health")
                    .retrieve()
                    .toBodilessEntity();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private EmrPatientRecordResponse fetchFromEmr(String patientNumber) {
        return restClient.get()
                .uri("/emr/patients/{patientNumber}", patientNumber)
                .retrieve()
                .body(EmrPatientRecordResponse.class);
    }
}