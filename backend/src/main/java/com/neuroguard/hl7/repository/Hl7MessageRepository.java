package com.neuroguard.hl7.repository;

import com.neuroguard.hl7.entity.Hl7Message;
import com.neuroguard.hl7.entity.Hl7MessageStatus;
import com.neuroguard.hl7.entity.Hl7MessageType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface Hl7MessageRepository extends JpaRepository<Hl7Message, UUID> {

    Optional<Hl7Message> findByMessageControlId(String messageControlId);

    @Query("""
        SELECT m FROM Hl7Message m
        WHERE (:status IS NULL OR m.status = :status)
          AND (:messageType IS NULL OR m.messageType = :messageType)
        ORDER BY m.createdAt DESC
        """)
    Page<Hl7Message> findFiltered(
            @Param("status") Hl7MessageStatus status,
            @Param("messageType") Hl7MessageType messageType,
            Pageable pageable
    );

    List<Hl7Message> findByStatusAndRetryCountLessThanAndNextRetryAtLessThanEqual(
            Hl7MessageStatus status,
            int maxRetries,
            Instant now
    );
}