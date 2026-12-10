package com.neuroguard.imaging.repository;

import com.neuroguard.imaging.entity.DicomStudy;
import com.neuroguard.imaging.entity.PatientMatchStatus;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface DicomStudyRepository extends JpaRepository<DicomStudy, UUID> {

    Optional<DicomStudy> findByStudyInstanceUid(String studyInstanceUid);

    List<DicomStudy> findByPatientIdAndPatientMatchStatusInOrderByCreatedAtDesc(
            UUID patientId, Collection<PatientMatchStatus> statuses);

    List<DicomStudy> findByOrderIdOrderByCreatedAtDesc(UUID orderId);

    List<DicomStudy> findByOrderIdAndPatientMatchStatusInOrderByCreatedAtDesc(
            UUID orderId, Collection<PatientMatchStatus> statuses);

    List<DicomStudy> findByPatientMatchStatusInOrderByCreatedAtDesc(Collection<PatientMatchStatus> statuses);

    List<DicomStudy> findAllByOrderByCreatedAtDesc();
}
