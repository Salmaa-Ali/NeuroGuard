package com.neuroguard.cdss.repository;
import com.neuroguard.cdss.entity.CdssResult;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.UUID;
public interface CdssResultRepository extends JpaRepository<CdssResult, UUID> {
    List<CdssResult> findByOrderIdOrderByCreatedAtDesc(UUID orderId);
}
