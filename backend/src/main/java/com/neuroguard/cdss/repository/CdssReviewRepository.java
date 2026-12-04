package com.neuroguard.cdss.repository;
import com.neuroguard.cdss.entity.CdssReview;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.UUID;
public interface CdssReviewRepository extends JpaRepository<CdssReview, UUID> {
    List<CdssReview> findByResultIdOrderByCreatedAtDesc(UUID resultId);
}
