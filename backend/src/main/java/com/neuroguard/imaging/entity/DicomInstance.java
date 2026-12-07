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
@Table(name = "dicom_instance")
@Getter
@Setter
@NoArgsConstructor
public class DicomInstance extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "instance_id")
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "series_id", nullable = false)
    private DicomSeries series;

    @Column(name = "sop_instance_uid", nullable = false, unique = true, length = 128)
    private String sopInstanceUid;

    @Column(name = "instance_number")
    private Integer instanceNumber;

    @Column(name = "slice_location")
    private Double sliceLocation;

    @Column(name = "image_position_patient", length = 128)
    private String imagePositionPatient;

    @Column(name = "image_orientation_patient")
    private String imageOrientationPatient;

    @Column(name = "pixel_spacing", length = 64)
    private String pixelSpacing;

    @Column(name = "file_path", nullable = false, length = 1024)
    private String filePath;

    @Column(name = "file_size_bytes", nullable = false)
    private long fileSizeBytes;

    @Column(name = "transfer_syntax_uid", length = 128)
    private String transferSyntaxUid;
}
