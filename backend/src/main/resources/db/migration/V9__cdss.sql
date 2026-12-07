CREATE TABLE cdss_result (
    result_id UUID PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES mri_order(order_id) ON DELETE CASCADE,
    series_uid VARCHAR(128) NOT NULL,
    type VARCHAR(30) NOT NULL,
    model_version VARCHAR(80) NOT NULL,
    protocol_verified BOOLEAN NOT NULL,
    missing_sequences JSONB NOT NULL DEFAULT '[]'::jsonb,
    output JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_cdss_result_order ON cdss_result(order_id, created_at DESC);

CREATE TABLE cdss_review (
    review_id UUID PRIMARY KEY,
    result_id UUID NOT NULL REFERENCES cdss_result(result_id) ON DELETE CASCADE,
    staff_id UUID NOT NULL REFERENCES staff(staff_id),
    clinician_decision VARCHAR(10) NOT NULL,
    documented_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_cdss_review_decision CHECK (clinician_decision IN ('ACCEPT','MODIFY','REJECT'))
);
CREATE INDEX idx_cdss_review_result ON cdss_review(result_id, created_at DESC);
