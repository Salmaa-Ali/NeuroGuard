import { describe, expect, it } from 'vitest'
import type { PermissionScope } from '../api/types'
import { getNavItems } from './nav'

const labels = (user: Parameters<typeof getNavItems>[0]) => getNavItems(user).map((i) => i.label)
const clinical = (scope: PermissionScope) => ({ role: 'CLINICAL_STAFF' as const, scope })

/** Guards the role -> menu mapping (see docs/permissions.md and the per-role menus in the brief). */
describe('role-based navigation', () => {
  it('admin', () => {
    expect(labels({ role: 'ADMIN', scope: null })).toEqual([
      'Dashboard',
      'Staff management',
      'Audit log',
      'Scanners & QA',
      'HL7 messages',
    ])
  })

  it('neurologist', () => {
    expect(labels(clinical('NEUROLOGIST'))).toEqual([
      'Dashboard',
      'Patients',
      'Appointments',
      'MRI orders',
      'MRI studies / Viewer',
      'Clinical',
      'Reports',
      'CDSS-B Tumour Triage',
      'EMR records',
    ])
  })

  it('radiologist', () => {
    expect(labels(clinical('RADIOLOGIST'))).toEqual([
      'Dashboard',
      'Patients',
      'Appointments',
      'MRI orders',
      'MRI studies / Viewer',
      'DICOM upload',
      'Reports',
      'CDSS-B Tumour Triage',
      'EMR records',
    ])
  })

  it('MRI technologist', () => {
    expect(labels(clinical('MRI_TECHNOLOGIST'))).toEqual([
      'Dashboard',
      'Appointments',
      'MRI orders',
      'MRI studies / Viewer',
      'DICOM upload',
    ])
  })

  it('biomedical engineer', () => {
    expect(labels(clinical('BIOMEDICAL_ENGINEER'))).toEqual(['Dashboard', 'Scanners & QA'])
  })

  it('billing clerk', () => {
    expect(labels(clinical('BILLING_CLERK'))).toEqual([
      'Dashboard',
      'Patients',
      'Appointments',
      'Invoices',
      'Payments',
    ])
  })

  it('patient', () => {
    expect(labels({ role: 'PATIENT', scope: null })).toEqual([
      'Dashboard',
      'My profile',
      'My appointments',
      'MRI orders',
      'My MRI studies',
      'My prescriptions',
      'My invoices',
      'My reports',
    ])
  })
})
