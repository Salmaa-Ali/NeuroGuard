package com.neuroguard.scanner.repository;

import com.neuroguard.scanner.entity.QualityIssue;
import com.neuroguard.scanner.entity.QualityIssueStatus;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface QualityIssueRepository extends JpaRepository<QualityIssue, UUID> {

    List<QualityIssue> findByScannerIdOrderByCreatedAtDesc(UUID scannerId);

    List<QualityIssue> findByScannerIdAndStatusNotOrderByCreatedAtDesc(UUID scannerId, QualityIssueStatus status);

    List<QualityIssue> findByStatusNotOrderByCreatedAtDesc(QualityIssueStatus status);

    long countByScannerIdAndConfirmedFaultTrueAndCreatedAtGreaterThanEqualAndCreatedAtBefore(
            UUID scannerId, Instant from, Instant before);
}
