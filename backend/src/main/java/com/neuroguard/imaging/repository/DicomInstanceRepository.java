package com.neuroguard.imaging.repository;

import com.neuroguard.imaging.entity.DicomInstance;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface DicomInstanceRepository extends JpaRepository<DicomInstance, UUID> {

    Optional<DicomInstance> findBySopInstanceUid(String sopInstanceUid);

    List<DicomInstance> findBySeriesIdOrderByInstanceNumberAscSliceLocationAscCreatedAtAsc(UUID seriesId);

    int countBySeriesId(UUID seriesId);
}
