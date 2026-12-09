-- NeuroGuard V11: HL7 v2.5.1 Messaging Log & Retry Tracking

CREATE TABLE hl7_message (
    message_id         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    message_control_id VARCHAR(64)  NOT NULL,
    message_type       VARCHAR(20)  NOT NULL,
    direction          VARCHAR(16)  NOT NULL DEFAULT 'OUTBOUND',
    status             VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
    ack_code           VARCHAR(8),
    error_code         VARCHAR(64),
    error_message      TEXT,
    raw_message        TEXT         NOT NULL,
    retry_count        INTEGER      NOT NULL DEFAULT 0,
    next_retry_at      TIMESTAMPTZ,
    patient_id         UUID         REFERENCES patient (patient_id),
    appointment_id     UUID         REFERENCES appointment (appointment_id),
    order_id           UUID         REFERENCES mri_order (order_id),
    report_id          UUID,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_hl7_message_control_id UNIQUE (message_control_id),
    CONSTRAINT ck_hl7_message_type CHECK (
        message_type IN ('ADT_A04', 'SIU_S12', 'ORM_O01', 'ORU_R01')
    ),
    CONSTRAINT ck_hl7_direction CHECK (
        direction IN ('OUTBOUND', 'INBOUND')
    ),
    CONSTRAINT ck_hl7_message_status CHECK (
        status IN ('PENDING', 'SENT', 'ACKNOWLEDGED', 'FAILED')
    ),
    CONSTRAINT ck_hl7_retry_count CHECK (retry_count >= 0)
);

CREATE INDEX idx_hl7_message_status ON hl7_message (status);
CREATE INDEX idx_hl7_message_type ON hl7_message (message_type);
CREATE INDEX idx_hl7_message_retry ON hl7_message (status, retry_count, next_retry_at);
CREATE INDEX idx_hl7_message_patient_id ON hl7_message (patient_id);
CREATE INDEX idx_hl7_message_order_id ON hl7_message (order_id);