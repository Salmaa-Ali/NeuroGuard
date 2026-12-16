package com.neuroguard.cdss.service;

import com.neuroguard.cdss.dto.*;
import com.neuroguard.cdss.entity.*;
import com.neuroguard.cdss.repository.*;
import com.neuroguard.imaging.entity.DicomSeries;
import com.neuroguard.imaging.entity.DicomStudy;
import com.neuroguard.imaging.entity.MriOrder;
import com.neuroguard.imaging.entity.PatientMatchStatus;
import com.neuroguard.imaging.repository.DicomSeriesRepository;
import com.neuroguard.imaging.repository.DicomStudyRepository;
import com.neuroguard.imaging.repository.MriOrderRepository;
import com.neuroguard.security.CurrentUser;
import com.neuroguard.staff.repository.StaffRepository;
import com.neuroguard.audit.AuditAction;
import com.neuroguard.audit.service.AuditService;
import com.neuroguard.common.ConflictException;
import com.neuroguard.common.ResourceNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
public class MriProtocolService {
    private static final String RULE_VERSION = "MRI_PROTOCOL_RULES_V1";
    private static final Pattern TUMOUR_PATTERN =
            Pattern.compile("\\b(?:tumours?|tumors?|mass(?:es)?|neoplasms?)\\b");
    private static final Pattern STROKE_PATTERN =
            Pattern.compile("\\b(?:strokes?|tia|isch(?:a)?emi\\w*)\\b");
    private static final Pattern MS_PATTERN =
            Pattern.compile("\\b(?:multiple\\s+sclerosis|ms|demyelinat\\w*)\\b|(?<!\\w)m\\.s\\.(?!\\w)");
    private static final Pattern EPILEPSY_PATTERN =
            Pattern.compile("\\b(?:epilep\\w*|seizures?)\\b");
    private static final Pattern T1_TOKEN_PATTERN =
            Pattern.compile("(?:^|[^A-Z0-9]|(?:3D|AX|SAG|COR))T1(?![0-9])");
    private static final Pattern T2_TOKEN_PATTERN =
            Pattern.compile("(?:^|[^A-Z0-9]|(?:3D|AX|SAG|COR))T2(?![0-9])");
    private final MriOrderRepository orders;
    private final DicomStudyRepository dicomStudies;
    private final DicomSeriesRepository dicomSeries;
    private final CdssResultRepository results;
    private final CdssReviewRepository reviews;
    private final StaffRepository staff;
    private final AuditService audit;

    public MriProtocolService(MriOrderRepository orders, DicomStudyRepository dicomStudies,
        DicomSeriesRepository dicomSeries, CdssResultRepository results,
        CdssReviewRepository reviews, StaffRepository staff, AuditService audit) {
        this.orders=orders; this.dicomStudies=dicomStudies; this.dicomSeries=dicomSeries;
        this.results=results; this.reviews=reviews; this.staff=staff; this.audit=audit;
    }

    @Transactional
    public CdssResultResponse runFromDicom(UUID orderId) {
        List<DicomStudy> verified = dicomStudies.findByOrderIdAndPatientMatchStatusInOrderByCreatedAtDesc(
                orderId, List.of(PatientMatchStatus.MATCHED, PatientMatchStatus.RECONCILED));
        if (verified.isEmpty()) {
            throw new ConflictException("No verified DICOM study is linked to this MRI order yet.");
        }
        DicomStudy study = verified.get(0);
        List<DicomSeries> seriesList = dicomSeries.findByStudyIdOrderBySeriesNumberAscCreatedAtAsc(study.getId());
        if (seriesList.isEmpty()) {
            throw new ConflictException("No DICOM series found in the linked study.");
        }
        List<String> detectedSequences = seriesList.stream()
                .map(s -> (s.getSequenceType() != null && !"OTHER".equalsIgnoreCase(s.getSequenceType()))
                        ? s.getSequenceType()
                        : (s.getSeriesDescription() != null && !s.getSeriesDescription().isBlank()
                                ? s.getSeriesDescription()
                                : "OTHER"))
                .distinct()
                .toList();
        String primarySeriesUid = seriesList.get(0).getSeriesInstanceUid();
        return run(orderId, new RunProtocolRequest(primarySeriesUid, detectedSequences));
    }

    @Transactional
    public CdssResultResponse run(UUID orderId, RunProtocolRequest request) {
        MriOrder order = orders.findById(orderId)
            .orElseThrow(() -> new ResourceNotFoundException("MRI order", orderId));

        // This project currently has no DICOM study entity. ACQUIRED is the available workflow gate.
        if (order.getStatus() != com.neuroguard.imaging.entity.MriOrderStatus.ACQUIRED
                && order.getStatus() != com.neuroguard.imaging.entity.MriOrderStatus.REPORTED) {
            throw new ConflictException("CDSS can run only after the MRI order is marked ACQUIRED.");
        }

        String indication = order.getIndication() == null ? "" : order.getIndication().toLowerCase(Locale.ROOT);
        Set<String> available = request.availableSequences().stream()
            .map(MriProtocolService::normalize)
            .collect(Collectors.toSet());

        String category;
        List<String> mandatory;
        List<String> recommended;
        if (TUMOUR_PATTERN.matcher(indication).find()) {
            category="BRAIN_TUMOUR_MASS"; mandatory=List.of("T1","T2","FLAIR","T1+C"); recommended=List.of("DWI");
        } else if (STROKE_PATTERN.matcher(indication).find()) {
            category="ACUTE_STROKE_TIA"; mandatory=List.of("DWI","FLAIR","T2*/SWI"); recommended=List.of("MRA");
        } else if (MS_PATTERN.matcher(indication).find()) {
            category="MULTIPLE_SCLEROSIS"; mandatory=List.of("T2","FLAIR","T1+C"); recommended=List.of("T1");
        } else if (EPILEPSY_PATTERN.matcher(indication).find()) {
            category="EPILEPSY_SEIZURE"; mandatory=List.of("T1 (3D)","T2","FLAIR"); recommended=List.of("SWI");
        } else {
            category="HEADACHE_ROUTINE"; mandatory=List.of("T1","T2","FLAIR"); recommended=List.of("DWI");
        }

        List<String> missing = mandatory.stream().filter(s -> !hasSequence(available, s)).toList();
        List<String> missingRecommended = recommended.stream().filter(s -> !hasSequence(available, s)).toList();
        boolean verified = missing.isEmpty();

        Map<String,Object> output = new LinkedHashMap<>();
        output.put("indicationCategory", category);
        output.put("mandatorySequences", mandatory);
        output.put("recommendedSequences", recommended);
        output.put("availableSequences", request.availableSequences());
        output.put("missingRecommendedSequences", missingRecommended);
        output.put("warning", verified
            ? "Mandatory sequences are present. Recommended sequences should still be considered."
            : "One or more mandatory MRI sequences are missing. Radiologist review is required.");
        output.put("assistiveOnly", true);
        output.put("requiresClinicianReview", true);

        CdssResult result = new CdssResult();
        result.setOrder(order); result.setSeriesUid(request.seriesUid());
        result.setType(CdssType.PROTOCOL_CHECK); result.setModelVersion(RULE_VERSION);
        result.setProtocolVerified(verified); result.setMissingSequences(missing); result.setOutput(output);
        result = results.saveAndFlush(result);

        CurrentUser user=CurrentUser.require();
        audit.record(user.actorType(), user.id(), AuditAction.CDSS_EXECUTED, "CDSS_RESULT", result.getId());
        return CdssResultResponse.from(result);
    }

    
    @Transactional(readOnly = true)
    public List<CdssResultResponse> list(UUID orderId) {

        if (!orders.existsById(orderId)) {
            throw new ResourceNotFoundException("MRI order", orderId);
        }

        return results.findByOrderIdOrderByCreatedAtDesc(orderId)
            .stream()
            .map(result -> {

                List<CdssReviewResponse> history =
                   reviews.findByResultIdOrderByCreatedAtDesc(result.getId())
                      .stream()
                      .map(CdssReviewResponse::from)
                      .toList();

                return CdssResultResponse.from(result, history);
        })
            .toList();
}


    @Transactional
    public CdssReviewResponse review(UUID resultId, ReviewRequest request) {
        CdssResult result=results.findById(resultId)
            .orElseThrow(() -> new ResourceNotFoundException("CDSS result", resultId));
        CurrentUser user=CurrentUser.require();
        var reviewer=staff.findById(user.id())
            .orElseThrow(() -> new ResourceNotFoundException("Staff", user.id()));
        CdssReview review=new CdssReview();
        review.setResult(result); review.setStaff(reviewer);
        review.setDecision(request.decision()); review.setNotes(request.notes());
        review=reviews.saveAndFlush(review);
        audit.record(user.actorType(), user.id(), AuditAction.CDSS_REVIEWED, "CDSS_RESULT", resultId);
        return CdssReviewResponse.from(review);
    }

    private static String normalize(String s) {
        String spaced = s.toUpperCase(Locale.ROOT).replace("_", " ").replace("-", " ");
        String v = spaced.replace(" ", "");
        if (v.contains("FLAIR")) return "FLAIR";
        if (v.contains("SWI") || v.contains("T2STAR") || v.contains("T2*")) return "T2*/SWI";
        if (v.contains("DWI") || v.contains("DIFFUSION")) return "DWI";
        if (v.contains("MRA") || v.contains("ANGIO")) return "MRA";
        if (T1_TOKEN_PATTERN.matcher(spaced).find()) {
            if (v.contains("POST") || v.contains("CONTRAST") || v.contains("+C") || v.contains("C+")
                    || v.equals("T1C") || v.contains("T1CE") || v.contains("GAD")) return "T1+C";
            if (v.contains("3D") || v.contains("MPRAGE")) return "T1(3D)";
            return "T1";
        }
        if (T2_TOKEN_PATTERN.matcher(spaced).find()) return "T2";
        return v;
    }
    private static boolean hasSequence(Set<String> available, String required) {
        String r=normalize(required);
        if (r.equals("T1(3D)")) return available.contains(r) || available.contains("T1");
        if (r.equals("T2*/SWI")) return available.contains(r);
        return available.contains(r);
    }
}
