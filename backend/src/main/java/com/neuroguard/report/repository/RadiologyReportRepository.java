package com.neuroguard.report.repository;

import com.neuroguard.report.entity.RadiologyReport;
import com.neuroguard.report.entity.ReportStatus;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface RadiologyReportRepository extends JpaRepository<RadiologyReport, UUID> {

    List<RadiologyReport> findAllByOrderByCreatedAtDesc();

    List<RadiologyReport> findByOrderIdOrderByCreatedAtDesc(UUID orderId);

    List<RadiologyReport> findByPatientIdOrderByCreatedAtDesc(UUID patientId);

    List<RadiologyReport> findByPatientIdAndStatusOrderByCreatedAtDesc(UUID patientId, ReportStatus status);
}
