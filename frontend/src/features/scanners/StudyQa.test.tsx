import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { API, server } from '@/test/server'
import { loginAs, renderApp, renderWithProviders } from '@/test/utils'
import { scanDate } from './qa'
import { StudyQaPanel } from './StudyQa'

const SCANNER_ID = '33333333-3333-4333-8333-333333333333'

const flagged = (status: string) => status === 'OVERDUE' || status === 'FAILED'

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
        flaggedForReview: flagged(qaStatus),
        lastQaAt: null,
        lastQaResult: null,
        nextDueDate: null,
        emNumber: 13,
        historyFactor: -2,
        failureHistory: 'Insignificant',
        openAlerts: flagged(qaStatus) ? ['QA overdue'] : [],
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
    // the panel asks for the scan date, the line under it for today
    expect(await screen.findByText('Today:')).toBeInTheDocument()
    expect(asked).toHaveLength(2)
    expect(asked).toEqual(expect.arrayContaining(['2026-11-12', null]))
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

  const scannerList = () =>
    http.get(`${API}/api/scanners`, () =>
      HttpResponse.json({
        content: [{ id: SCANNER_ID, name: 'TEST MRI-1', fieldStrength: 1.5 }],
        page: 0,
        size: 50,
        totalElements: 1,
        totalPages: 1,
      }),
    )

  it('lets a technologist link a scanner by hand', async () => {
    let sent: unknown
    server.use(
      scannerList(),
      http.put(`${API}/api/dicom/studies/st1/scanner`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({})
      }),
    )
    loginAs({ role: 'CLINICAL_STAFF', scope: 'MRI_TECHNOLOGIST' })
    renderWithProviders(<StudyQaPanel study={{ id: 'st1', scannerId: null, studyDate: null }} />)
    await screen.findByRole('option', { name: 'TEST MRI-1 (1.5 T)' })
    await userEvent.selectOptions(screen.getByLabelText('Scanner used for this study'), SCANNER_ID)
    await waitFor(() => expect(sent).toEqual({ scannerId: SCANNER_ID }))
    expect(screen.queryByRole('button', { name: /Report quality issue/ })).not.toBeInTheDocument()
  })

  it('lets a neurologist report a quality issue but not link a scanner', async () => {
    mockQa('OK')
    let sent: unknown
    server.use(
      http.post(`${API}/api/quality-issues`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({}, { status: 201 })
      }),
    )
    loginAs({ role: 'CLINICAL_STAFF', scope: 'NEUROLOGIST' })
    renderWithProviders(
      <StudyQaPanel study={{ id: 'st1', scannerId: SCANNER_ID, studyDate: null }} />,
    )
    expect(screen.queryByLabelText('Scanner used for this study')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Report quality issue/ }))
    await userEvent.type(screen.getByLabelText('What did you see?'), 'TEST ghosting')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() =>
      expect(sent).toEqual({ scannerId: SCANNER_ID, studyId: 'st1', description: 'TEST ghosting' }),
    )
  })

  it('shows nothing to a patient', () => {
    loginAs({ role: 'PATIENT' })
    renderWithProviders(<StudyQaPanel study={{ scannerId: SCANNER_ID, studyDate: '20261112' }} />)
    expect(screen.queryByText(/Scanner/)).not.toBeInTheDocument()
  })

  it('appears on the report without disabling signing', async () => {
    mockQa('FAILED')
    const report = {
      id: 'r1',
      orderId: 'o1',
      accessionNumber: 'ACC-2026-001000',
      indication: null,
      patientId: 'p1',
      patientNumber: 'NG-09999',
      patientName: 'TEST Patient',
      radiologistId: 'u1',
      radiologistName: 'TEST Radiologist',
      status: 'DRAFT',
      findings: 'TEST findings',
      impression: null,
      icd10Code: null,
      signedAt: null,
      createdAt: '2026-11-12T10:00:00Z',
      updatedAt: '2026-11-12T10:00:00Z',
    }
    server.use(
      http.get(`${API}/api/reports`, () => HttpResponse.json([report])),
      http.get(`${API}/api/mri-orders`, () =>
        HttpResponse.json({ content: [], page: 0, size: 50, totalElements: 0, totalPages: 0 }),
      ),
      http.get(`${API}/api/dicom/studies`, () =>
        HttpResponse.json([
          { id: 's1', orderId: 'o1', scannerId: SCANNER_ID, studyDate: '20261112' },
        ]),
      ),
    )
    radiologist()
    renderApp('/reports')
    expect(await screen.findByText(/Flagged for review/)).toBeInTheDocument()
    expect(screen.getByText(/Scanner QA on scan date/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sign & send/ })).toBeEnabled()
  })
})
