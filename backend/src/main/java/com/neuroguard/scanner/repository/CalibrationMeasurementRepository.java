package com.neuroguard.scanner.repository;

import com.neuroguard.scanner.entity.CalibrationMeasurement;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface CalibrationMeasurementRepository extends JpaRepository<CalibrationMeasurement, UUID> {

    @EntityGraph(attributePaths = "qaTest")
    List<CalibrationMeasurement> findBySessionIdIn(Collection<UUID> sessionIds);

    @org.springframework.data.jpa.repository.Query("""
            SELECT m FROM CalibrationMeasurement m JOIN FETCH m.session s
            WHERE s.scanner.id = :scannerId AND m.qaTest.id = :qaTestId
            ORDER BY s.performedAt
            """)
    java.util.List<com.neuroguard.scanner.entity.CalibrationMeasurement> findTrend(
            @org.springframework.data.repository.query.Param("scannerId") java.util.UUID scannerId,
            @org.springframework.data.repository.query.Param("qaTestId") java.util.UUID qaTestId);
}
