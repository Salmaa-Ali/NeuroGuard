package com.neuroguard.imaging.entity;

import com.neuroguard.common.BaseEntity;
import com.neuroguard.patient.entity.Patient;
import com.neuroguard.scanner.entity.ScannerDevice;
import com.neuroguard.staff.entity.Staff;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "dicom_study")
@Getter
@Setter
@NoArgsConstructor
public class DicomStudy extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "study_id")
    private UUID id;

    @Column(name = "study_instance_uid", nullable = false, unique = true, length = 128)
    private String studyInstanceUid;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "order_id")
    private MriOrder order;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "patient_id")
    private Patient patient;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "scanner_id")
    private ScannerDevice scanner;

    @Column(name = "accession_number", length = 64)
    private String accessionNumber;

    @Column(name = "dicom_patient_id", length = 128)
    private String dicomPatientId;

    @Column(name = "dicom_patient_name")
    private String dicomPatientName;

    @Column(name = "study_description")
    private String studyDescription;

    @Column(name = "study_date", length = 16)
    private String studyDate;

    @Column(length = 32)
    private String modality;

    @Column(name = "institution_name")
    private String institutionName;

    @Column
    private String manufacturer;

    @Column(name = "manufacturer_model_name")
    private String manufacturerModelName;

    @Column(name = "station_name")
    private String stationName;

    @Column(name = "device_serial_number", length = 100)
    private String deviceSerialNumber;

    @Enumerated(EnumType.STRING)
    @Column(name = "patient_match_status", nullable = false, length = 30)
    private PatientMatchStatus patientMatchStatus = PatientMatchStatus.UNMATCHED;

    @Column(name = "mismatch_reason", columnDefinition = "text")
    private String mismatchReason;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "reconciled_by")
    private Staff reconciledBy;

    @Column(name = "reconciled_at")
    private Instant reconciledAt;

    @Column(name = "reconciliation_notes", columnDefinition = "text")
    private String reconciliationNotes;
}
