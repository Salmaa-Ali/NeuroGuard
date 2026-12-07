package com.neuroguard.imaging.entity;

import com.neuroguard.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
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

import java.util.UUID;

@Entity
@Table(name = "dicom_series")
@Getter
@Setter
@NoArgsConstructor
public class DicomSeries extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "series_id")
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "study_id", nullable = false)
    private DicomStudy study;

    @Column(name = "series_instance_uid", nullable = false, unique = true, length = 128)
    private String seriesInstanceUid;

    @Column(name = "series_number")
    private Integer seriesNumber;

    @Column(length = 32)
    private String modality;

    @Column(name = "series_description")
    private String seriesDescription;

    @Column(name = "sequence_type", nullable = false, length = 32)
    private String sequenceType = "OTHER";

    @Column(name = "slice_thickness")
    private Double sliceThickness;

    @Column(name = "repetition_time")
    private Double repetitionTime;

    @Column(name = "echo_time")
    private Double echoTime;

    @Column(name = "magnetic_field_strength")
    private Double magneticFieldStrength;

    @Column
    private Integer rows;

    @Column
    private Integer columns;

    @Column(name = "slice_count", nullable = false)
    private int sliceCount = 0;
}
