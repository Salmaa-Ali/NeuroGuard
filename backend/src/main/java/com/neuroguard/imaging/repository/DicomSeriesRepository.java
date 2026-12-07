package com.neuroguard.imaging.repository;

import com.neuroguard.imaging.entity.DicomSeries;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface DicomSeriesRepository extends JpaRepository<DicomSeries, UUID> {

    Optional<DicomSeries> findBySeriesInstanceUid(String seriesInstanceUid);

    List<DicomSeries> findByStudyIdOrderBySeriesNumberAscCreatedAtAsc(UUID studyId);
}
