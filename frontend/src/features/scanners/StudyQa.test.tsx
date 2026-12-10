import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { API, server } from '@/test/server'
import { loginAs, renderApp, renderWithProviders } from '@/test/utils'
import { scanDate } from './qa'
import { StudyQaPanel } from './StudyQa'

const SCANNER_ID = '33333333-3333-4333-8333-333333333333'

/** Records the asOf values the UI asks for. */
function mockQa(qaStatus: string, asked: (string | null)[] = []) {
  server.use(
    http.get(`${API}/api/scanners/${SCANNER_ID}/qa-summary`, ({ request }) => {
      asked.push(new URL(request.url).searchParams.get('asOf'))
      return HttpResponse.json({
        scannerId: SCANNER_ID,
        scannerName: 'TEST MRI-1',
        fieldStrength: 1.5,
        qaStatus,
        flaggedForReview: qaStatus === 'OVERDUE' || qaStatus === 'FAILED',
        lastQaAt: null,
        lastQaResult: null,
        nextDueDate: null,
        riskScore: null,
      })
    }),
  )
  return asked
}

describe('scanDate', () => {
  it('reads a DICOM date and rejects anything else', () => {
    expect(scanDate('20261112')).toBe('2026-11-12')
    for (const bad of [null, '', '2026-11-12', '20261340', '20260230']) {
      expect(scanDate(bad)).toBeNull()
    }
  })
})

describe('scanner QA next to a study', () => {
  const radiologist = () => loginAs({ role: 'CLINICAL_STAFF', scope: 'RADIOLOGIST' })

  it('asks for the status on the scan date and flags it for review', async () => {
    const asked = mockQa('OVERDUE')
    radiologist()
    renderWithProviders(<StudyQaPanel study={{ scannerId: SCANNER_ID, studyDate: '20261112' }} />)
    expect(await screen.findByText(/TEST MRI-1/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /on scan date/ })).toBeInTheDocument()
    expect(screen.getByText(/This does not affect any study or report/)).toBeInTheDocument()
    expect(asked).toEqual(['2026-11-12'])
  })

  it('says so when no QA existed yet on the scan date', async () => {
    mockQa('NEVER_CALIBRATED')
    radiologist()
    renderWithProviders(<StudyQaPanel study={{ scannerId: SCANNER_ID, studyDate: '20200101' }} />)
    expect(await screen.findByText('No QA recorded on or before the scan date')).toBeInTheDocument()
  })

  it('says the scanner is unverified when the study matched none', () => {
    radiologist()
    renderWithProviders(<StudyQaPanel study={{ scannerId: null, studyDate: '20261112' }} />)
    expect(screen.getByText(/Scanner unverified/)).toBeInTheDocument()
  })

  it('shows nothing to a patient', () => {
    loginAs({ role: 'PATIENT' })
    renderWithProviders(<StudyQaPanel study={{ scannerId: SCANNER_ID, studyDate: '20261112' }} />)
    expect(screen.queryByText(/Scanner/)).not.toBeInTheDocument()
  })

  it('appears on the report without disabling signing', async () => {
    mockQa('FAILED')
    const report = {
      id: 'r1', orderId: 'o1', accessionNumber: 'ACC-2026-001000', indication: null, patientId: 'p1',
      patientNumber: 'NG-09999', patientName: 'TEST Patient', radiologistId: 'u1',
      radiologistName: 'TEST Radiologist', status: 'DRAFT', findings: 'TEST findings', impression: null,
      icd10Code: null, signedAt: null, createdAt: '2026-11-12T10:00:00Z', updatedAt: '2026-11-12T10:00:00Z',
    }
    server.use(
      http.get(`${API}/api/reports`, () => HttpResponse.json([report])),
      http.get(`${API}/api/mri-orders`, () =>
        HttpResponse.json({ content: [], page: 0, size: 50, totalElements: 0, totalPages: 0 }),
      ),
      http.get(`${API}/api/dicom/studies`, () =>
        HttpResponse.json([{ id: 's1', orderId: 'o1', scannerId: SCANNER_ID, studyDate: '20261112' }]),
      ),
    )
    radiologist()
    renderApp('/reports')
    expect(await screen.findByText(/Flagged for review/)).toBeInTheDocument()
    expect(screen.getByText(/Scanner QA on scan date/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sign & send/ })).toBeEnabled()
  })
})
