package com.neuroguard.security;

/**
 * Shared @PreAuthorize expressions. One place so the permission matrix (docs/permissions.md)
 * is not copy-pasted across controllers. Add new expressions here as modules are built.
 */
public final class Authz {

    private Authz() {
    }

    /** Staff accounts: Admin RW. */
    public static final String ADMIN_ONLY = "hasRole('ADMIN')";

    /** Any staff member (Admin or any clinical scope), never patients. Used for reference data such as ICD-10. */
    public static final String ANY_STAFF = "hasAnyRole('ADMIN','CLINICAL_STAFF')";

    /** Diagnoses, treatment plans, prescriptions, write: Neurologist only. */
    public static final String CLINICAL_WRITE =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST')";

    /** Clinical records of one patient (path variable patientId): Neurologist, Radiologist, or the patient (own). */
    public static final String CLINICAL_READ_BY_PATIENT =
            "(hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST','RADIOLOGIST'))"
                    + " or @access.isSelf(#patientId)";

    /**
     * One clinical record loaded by its own id: Neurologist, Radiologist, or a patient. The patient part is
     * only a gate: the service must check the record belongs to them (PatientRecordAccess).
     */
    public static final String CLINICAL_READ_BY_RECORD =
            "(hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST','RADIOLOGIST'))"
                    + " or hasRole('PATIENT')";

    /** Billing writes (service catalogue, invoices): Billing clerk only. */
    public static final String BILLING_WRITE =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('BILLING_CLERK')";

    /** All invoices (and payments), read: Billing clerk or Admin. */
    public static final String INVOICE_READ_ALL =
            "hasRole('ADMIN') or (hasRole('CLINICAL_STAFF') and @access.hasAnyScope('BILLING_CLERK'))";

    /** Invoices of one patient (path variable patientId): Billing clerk, Admin, or the patient (own). */
    public static final String INVOICE_READ_BY_PATIENT = INVOICE_READ_ALL + " or @access.isSelf(#patientId)";

    /**
     * One invoice by its own id: Billing clerk, Admin, or a patient. The patient part is only a gate: the
     * service must check the invoice belongs to them (PatientRecordAccess).
     */
    public static final String INVOICE_READ_BY_RECORD = INVOICE_READ_ALL + " or hasRole('PATIENT')";

    /**
     * Simulated payment of an invoice: Billing clerk, or a patient. The patient part is only a gate: the
     * service must check the invoice belongs to them (PatientRecordAccess).
     */
    public static final String INVOICE_PAY =
            "(hasRole('CLINICAL_STAFF') and @access.hasAnyScope('BILLING_CLERK')) or hasRole('PATIENT')";

    /** Dashboard clinical sections (PROPOSED, confirm with team): Admin or Neurologist. Aggregates only. */
    public static final String DASHBOARD_CLINICAL =
            "hasRole('ADMIN') or (hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST'))";

    /** Dashboard finance section (PROPOSED, confirm with team): Admin or Billing clerk. */
    public static final String DASHBOARD_FINANCE =
            "hasRole('ADMIN') or (hasRole('CLINICAL_STAFF') and @access.hasAnyScope('BILLING_CLERK'))";

    /** Patient profile & history, read: Neurologist, Radiologist, MRI tech, Billing clerk, or the patient (own). */
    public static final String PATIENT_PROFILE_READ =
            "(hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST','RADIOLOGIST','MRI_TECHNOLOGIST','BILLING_CLERK'))"
                    + " or @access.isSelf(#patientId)";

    /** A patient may update only their own demographic profile through the restricted profile DTO. */
    public static final String PATIENT_PROFILE_WRITE_SELF =
            "hasRole('PATIENT') and @access.isSelf(#patientId)";

    /** Neurologist-only write access to the clinician-managed neurology history field. */
    public static final String PATIENT_HISTORY_WRITE =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST')";

    /** Patient list & lookup by patient_number: clinical staff scopes allowed to read patient profiles. */
    public static final String PATIENT_LIST =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST','RADIOLOGIST','MRI_TECHNOLOGIST','BILLING_CLERK')";

    public static final String APPOINTMENT_READ_ALL =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST','RADIOLOGIST','MRI_TECHNOLOGIST','BILLING_CLERK')";
    public static final String APPOINTMENT_WRITE =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST')";
    public static final String MRI_ORDER_READ_ALL =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST','RADIOLOGIST','MRI_TECHNOLOGIST')";
    public static final String MRI_ORDER_WRITE = APPOINTMENT_WRITE;
    public static final String MRI_ORDER_STATUS_WRITE =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('MRI_TECHNOLOGIST')";

    /** Scanners & calibration, read: Admin, Neurologist, Radiologist, MRI tech, Biomedical engineer. Billing clerk and patients none. */
    public static final String SCANNER_READ =
            "hasRole('ADMIN') or (hasRole('CLINICAL_STAFF') and "
                    + "@access.hasAnyScope('NEUROLOGIST','RADIOLOGIST','MRI_TECHNOLOGIST','BIOMEDICAL_ENGINEER'))";

    /** Scanners, accessories, QA tests and calibration sessions, write: Biomedical engineer only. */
    public static final String SCANNER_WRITE =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('BIOMEDICAL_ENGINEER')";
    public static final String CDSS_RUN =
    "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('RADIOLOGIST','NEUROLOGIST')";

    public static final String CDSS_READ = CDSS_RUN;

    public static final String CDSS_REVIEW = CDSS_RUN;

    /** DICOM upload & reconciliation: MRI technologist or Radiologist. */
    public static final String DICOM_UPLOAD =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('MRI_TECHNOLOGIST','RADIOLOGIST')";

    public static final String DICOM_RECONCILE = DICOM_UPLOAD;

    /** DICOM studies/series/instances read: Radiologist, Neurologist, MRI tech, or Patient (own verified studies). */
    public static final String DICOM_READ =
            "(hasRole('CLINICAL_STAFF') and @access.hasAnyScope('RADIOLOGIST','NEUROLOGIST','MRI_TECHNOLOGIST')) or hasRole('PATIENT')";

    /** EMR read-back screen: Neurologist or Radiologist. */
    public static final String EMR_READ =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('NEUROLOGIST','RADIOLOGIST')";

    /** Radiology reports: Radiologist writes/signs; Radiologist and Neurologist read all; Patient reads own signed. */
    public static final String REPORT_WRITE =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('RADIOLOGIST')";

    public static final String REPORT_READ_ALL =
            "hasRole('CLINICAL_STAFF') and @access.hasAnyScope('RADIOLOGIST','NEUROLOGIST')";

    public static final String REPORT_READ_BY_PATIENT =
            REPORT_READ_ALL + " or @access.isSelf(#patientId)";

    public static final String REPORT_READ_BY_RECORD =
            REPORT_READ_ALL + " or hasRole('PATIENT')";
}
