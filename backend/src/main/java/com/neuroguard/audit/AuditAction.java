package com.neuroguard.audit;

/** Values for audit_log.action. */
public final class AuditAction {

    private AuditAction() {
    }

    public static final String LOGIN_SUCCESS = "LOGIN_SUCCESS";
    public static final String LOGIN_FAILED = "LOGIN_FAILED";
    public static final String PATIENT_REGISTERED = "PATIENT_REGISTERED";
    public static final String PATIENT_PROFILE_UPDATED = "PATIENT_PROFILE_UPDATED";
    public static final String PATIENT_HISTORY_UPDATED = "PATIENT_HISTORY_UPDATED";
    public static final String STAFF_CREATED = "STAFF_CREATED";
    public static final String STAFF_ROLE_CHANGED = "STAFF_ROLE_CHANGED";
    public static final String DIAGNOSIS_CREATED = "DIAGNOSIS_CREATED";
    public static final String TREATMENT_PLAN_CREATED = "TREATMENT_PLAN_CREATED";
    public static final String PRESCRIPTION_CREATED = "PRESCRIPTION_CREATED";
    public static final String SERVICE_CREATED = "SERVICE_CREATED";
    public static final String SERVICE_UPDATED = "SERVICE_UPDATED";
    public static final String INVOICE_CREATED = "INVOICE_CREATED";
    public static final String INVOICE_CANCELLED = "INVOICE_CANCELLED";
    public static final String PAYMENT_COMPLETED = "PAYMENT_COMPLETED";
    public static final String SCANNER_CREATED = "SCANNER_CREATED";
    public static final String SCANNER_UPDATED = "SCANNER_UPDATED";
    public static final String SCANNER_STATUS_CHANGED = "SCANNER_STATUS_CHANGED";
    public static final String CALIBRATION_RECORDED = "CALIBRATION_RECORDED";
    public static final String QA_TEST_CHANGED = "QA_TEST_CHANGED";
    public static final String MRI_ORDER_CREATED = "MRI_ORDER_CREATED";
    public static final String MRI_ORDER_STATUS_CHANGED = "MRI_ORDER_STATUS_CHANGED";
    public static final String CDSS_EXECUTED = "CDSS_EXECUTED";
    public static final String CDSS_REVIEWED = "CDSS_REVIEWED";
    public static final String DICOM_UPLOADED = "DICOM_UPLOADED";
    public static final String DICOM_STUDY_RECONCILED = "DICOM_STUDY_RECONCILED";
    public static final String DICOM_STUDY_SCANNER_ASSIGNED = "DICOM_STUDY_SCANNER_ASSIGNED";
    public static final String QUALITY_ISSUE_OPENED = "QUALITY_ISSUE_OPENED";
    public static final String QUALITY_ISSUE_UPDATED = "QUALITY_ISSUE_UPDATED";
    public static final String HL7_MESSAGE_RETRIED = "HL7_MESSAGE_RETRIED";
    public static final String REPORT_CREATED = "REPORT_CREATED";
    public static final String REPORT_SIGNED = "REPORT_SIGNED";
}
