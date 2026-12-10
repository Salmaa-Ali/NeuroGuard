-- NeuroGuard V10: DICOM Studies, Series, Instances, and Patient Reconciliation

CREATE TABLE dicom_study (
    study_id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    study_instance_uid      VARCHAR(128) NOT NULL,
    order_id                UUID         REFERENCES mri_order (order_id),
    patient_id              UUID         REFERENCES patient (patient_id),
    scanner_id              UUID         REFERENCES scanner_device (scanner_id),
    accession_number        VARCHAR(64),
    dicom_patient_id        VARCHAR(128),
    dicom_patient_name      VARCHAR(255),
    study_description       VARCHAR(255),
    study_date              VARCHAR(16),
    modality                VARCHAR(32),
    institution_name        VARCHAR(255),
    manufacturer            VARCHAR(255),
    manufacturer_model_name VARCHAR(255),
    station_name            VARCHAR(255),
    device_serial_number    VARCHAR(100),
    patient_match_status    VARCHAR(30)  NOT NULL DEFAULT 'UNMATCHED',
    mismatch_reason         TEXT,
    reconciled_by           UUID         REFERENCES staff (staff_id),
    reconciled_at           TIMESTAMPTZ,
    reconciliation_notes    TEXT,
    created_at              TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_dicom_study_uid UNIQUE (study_instance_uid),
    CONSTRAINT ck_dicom_study_match_status CHECK (
        patient_match_status IN ('MATCHED', 'MISMATCHED', 'UNMATCHED', 'RECONCILED')
    )
);

CREATE INDEX idx_dicom_study_order_id ON dicom_study (order_id);
CREATE INDEX idx_dicom_study_patient_id ON dicom_study (patient_id);
CREATE INDEX idx_dicom_study_match_status ON dicom_study (patient_match_status);
CREATE INDEX idx_dicom_study_accession ON dicom_study (accession_number);

CREATE TABLE dicom_series (
    series_id               UUID             PRIMARY KEY DEFAULT gen_random_uuid(),
    study_id                UUID             NOT NULL REFERENCES dicom_study (study_id) ON DELETE CASCADE,
    series_instance_uid     VARCHAR(128)     NOT NULL,
    series_number           INTEGER,
    modality                VARCHAR(32),
    series_description      VARCHAR(255),
    sequence_type           VARCHAR(32)      NOT NULL DEFAULT 'OTHER',
    slice_thickness         DOUBLE PRECISION,
    repetition_time         DOUBLE PRECISION,
    echo_time               DOUBLE PRECISION,
    magnetic_field_strength DOUBLE PRECISION,
    rows                    INTEGER,
    columns                 INTEGER,
    slice_count             INTEGER          NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ      NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ      NOT NULL DEFAULT now(),
    CONSTRAINT uq_dicom_series_uid UNIQUE (series_instance_uid)
);

CREATE INDEX idx_dicom_series_study_id ON dicom_series (study_id);

CREATE TABLE dicom_instance (
    instance_id               UUID             PRIMARY KEY DEFAULT gen_random_uuid(),
    series_id                 UUID             NOT NULL REFERENCES dicom_series (series_id) ON DELETE CASCADE,
    sop_instance_uid          VARCHAR(128)     NOT NULL,
    instance_number           INTEGER,
    slice_location            DOUBLE PRECISION,
    image_position_patient    VARCHAR(128),
    image_orientation_patient VARCHAR(255),
    pixel_spacing             VARCHAR(64),
    file_path                 VARCHAR(1024)    NOT NULL,
    file_size_bytes           BIGINT           NOT NULL,
    transfer_syntax_uid       VARCHAR(128),
    created_at                TIMESTAMPTZ      NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ      NOT NULL DEFAULT now(),
    CONSTRAINT uq_dicom_instance_uid UNIQUE (sop_instance_uid)
);

CREATE INDEX idx_dicom_instance_series_order ON dicom_instance (series_id, instance_number);
