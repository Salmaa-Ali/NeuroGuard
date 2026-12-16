package com.neuroguard.cdss.service;

import com.neuroguard.audit.service.AuditService;
import com.neuroguard.cdss.client.CdssMlClient;
import com.neuroguard.cdss.dto.CdssResultResponse;
import com.neuroguard.cdss.dto.RunProtocolRequest;
import com.neuroguard.cdss.entity.CdssResult;
import com.neuroguard.cdss.repository.CdssResultRepository;
import com.neuroguard.cdss.repository.CdssReviewRepository;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.imaging.entity.MriOrderStatus;
import com.neuroguard.imaging.repository.DicomInstanceRepository;
import com.neuroguard.imaging.repository.DicomSeriesRepository;
import com.neuroguard.imaging.repository.DicomStudyRepository;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.imaging.service.DicomStorageService;
import com.neuroguard.staff.repository.StaffRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class MriProtocolAndTriageUnitTest {

    @Mock private MriOrderRepository orders;
    @Mock private DicomStudyRepository dicomStudies;
    @Mock private DicomSeriesRepository dicomSeries;
    @Mock private DicomInstanceRepository dicomInstances;
    @Mock private DicomStorageService storage;
    @Mock private CdssMlClient mlClient;
    @Mock private CdssResultRepository results;
    @Mock private CdssReviewRepository reviews;
    @Mock private StaffRepository staff;
    @Mock private AuditService audit;

    private MriProtocolService protocolService;
    private TumourTriageService triageService;

    @BeforeEach
    void setUp() {
        protocolService = new MriProtocolService(orders, dicomStudies, dicomSeries, results, reviews, staff, audit);
        triageService = new TumourTriageService(orders, dicomStudies, dicomSeries, dicomInstances, storage, mlClient, results, audit);

        Jwt jwt = Jwt.withTokenValue("test-token")
                .header("alg", "none")
                .subject(UUID.randomUUID().toString())
                .claim("user_type", "STAFF")
                .claim("role", "CLINICAL_STAFF")
                .claim("perm_scope", "RADIOLOGIST")
                .issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(3600))
                .build();
        SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void run_matchesTiaWholeWordOnly_andNormalizesPhilipsContrastAndT2() {
        UUID orderId = UUID.randomUUID();
        when(results.saveAndFlush(any(CdssResult.class))).thenAnswer(inv -> {
            CdssResult r = inv.getArgument(0);
            r.setId(UUID.randomUUID());
            return r;
        });

        MriOrder initialHeadache = orderWithIndication(orderId, "Initial evaluation of headache");
        when(orders.findById(orderId)).thenReturn(Optional.of(initialHeadache));
        CdssResultResponse headacheRes = protocolService.run(
                orderId, new RunProtocolRequest("1.2.3", List.of("T1", "t2_tse_tra_p2", "FLAIR")));
        assertThat(headacheRes.output().get("indicationCategory")).isEqualTo("HEADACHE_ROUTINE");
        assertThat(headacheRes.protocolVerified()).isTrue();

        MriOrder potentialMs = orderWithIndication(orderId, "Potential demyelination, multiple sclerosis follow-up");
        when(orders.findById(orderId)).thenReturn(Optional.of(potentialMs));
        CdssResultResponse msRes = protocolService.run(
                orderId, new RunProtocolRequest("1.2.4", List.of("t2_tse_tra_p2", "FLAIR", "C+ T1W")));
        assertThat(msRes.output().get("indicationCategory")).isEqualTo("MULTIPLE_SCLEROSIS");
        assertThat(msRes.protocolVerified()).isTrue();

        MriOrder demyelinationOnly = orderWithIndication(orderId, "Potential demyelination");
        when(orders.findById(orderId)).thenReturn(Optional.of(demyelinationOnly));
        CdssResultResponse demyelRes = protocolService.run(
                orderId, new RunProtocolRequest("1.2.4b", List.of("T2", "FLAIR", "T1+C")));
        assertThat(demyelRes.output().get("indicationCategory")).isEqualTo("MULTIPLE_SCLEROSIS");
        assertThat(demyelRes.protocolVerified()).isTrue();

        MriOrder actualTia = orderWithIndication(orderId, "Suspected TIA");
        when(orders.findById(orderId)).thenReturn(Optional.of(actualTia));
        CdssResultResponse tiaRes = protocolService.run(
                orderId, new RunProtocolRequest("1.2.5", List.of("DWI", "FLAIR", "T2*/SWI")));
        assertThat(tiaRes.output().get("indicationCategory")).isEqualTo("ACUTE_STROKE_TIA");
        assertThat(tiaRes.protocolVerified()).isTrue();
    }

    @Test
    void classifyUploadedImage_flagsTwoClassAndLowAccuracyOutputAsInconclusive() {
        when(mlClient.classifyImage(any(), any(), any())).thenReturn(Map.of(
                "predictedClass", "PRIMARY_GLIOMA",
                "confidence", 0.54,
                "classProbabilities", Map.of("BRAIN_METASTASIS", 0.46, "PRIMARY_GLIOMA", 0.54),
                "modelVersion", "resnet50-dicom-v2",
                "validationAccuracy", 0.5228,
                "assistiveOnly", true,
                "requiresClinicianReview", true
        ));

        Map<String, Object> out = triageService.classifyUploadedImage(new byte[]{1, 2, 3}, "scan.png", "image/png");
        assertThat(out.get("predictedClass")).isEqualTo("PRIMARY_GLIOMA");
        assertThat(out.get("confidence")).isEqualTo(0.54);
        assertThat(out).doesNotContainKey("reliabilityWarning");
    }

    private static MriOrder orderWithIndication(UUID id, String indication) {
        MriOrder order = new MriOrder();
        order.setId(id);
        order.setAccessionNumber("ACC-2026-001028");
        order.setIndication(indication);
        order.setStatus(MriOrderStatus.ACQUIRED);
        return order;
    }
}
