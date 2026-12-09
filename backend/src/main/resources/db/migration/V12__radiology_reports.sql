CREATE TABLE radiology_report (
    report_id      UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id       UUID         NOT NULL REFERENCES mri_order (order_id) ON DELETE CASCADE,
    patient_id     UUID         NOT NULL REFERENCES patient (patient_id),
    radiologist_id UUID         NOT NULL REFERENCES staff (staff_id),
    status         VARCHAR(20)  NOT NULL DEFAULT 'DRAFT',
    findings       TEXT         NOT NULL,
    impression     TEXT,
    icd10_code     VARCHAR(10),
    signed_at      TIMESTAMPTZ,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_radiology_report_status CHECK (status IN ('DRAFT', 'SIGNED'))
);

CREATE INDEX idx_radiology_report_order_id ON radiology_report (order_id);
CREATE INDEX idx_radiology_report_patient_id ON radiology_report (patient_id);
CREATE INDEX idx_radiology_report_status ON radiology_report (status);
