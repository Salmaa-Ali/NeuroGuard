-- QA tests can apply to a range of field strengths (ACR limits differ between 1.5 T and 3 T).
-- min is inclusive, max is exclusive; NULL means no bound.
ALTER TABLE qa_test
    ADD COLUMN min_field_strength DOUBLE PRECISION,
    ADD COLUMN max_field_strength DOUBLE PRECISION;

-- A clinician's report of a suspected scanner problem, resolved by the biomedical engineer.
-- It never changes a study or a report.
CREATE TABLE quality_issue (
    quality_issue_id UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    scanner_id       UUID        NOT NULL REFERENCES scanner_device (scanner_id),
    study_id         UUID        REFERENCES dicom_study (study_id),
    description      TEXT        NOT NULL,
    status           VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    confirmed_fault  BOOLEAN     NOT NULL DEFAULT FALSE,
    resolution_note  TEXT,
    opened_by        UUID        NOT NULL REFERENCES staff (staff_id),
    resolved_by      UUID        REFERENCES staff (staff_id),
    resolved_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_quality_issue_status CHECK (status IN ('OPEN', 'IN_REVIEW', 'RESOLVED'))
);
CREATE INDEX idx_quality_issue_scanner_id ON quality_issue (scanner_id);
CREATE INDEX idx_quality_issue_study_id ON quality_issue (study_id);
