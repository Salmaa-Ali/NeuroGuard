import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { API, server } from '@/test/server'
import { loginAs, renderApp } from '@/test/utils'

describe('Radiology Reports pages', () => {
  it('allows radiologist to draft and sign a report', async () => {
    let reportsList: unknown[] = []
    server.use(
      http.get(`${API}/api/mri-orders`, () =>
        HttpResponse.json({
          content: [
            {
              id: 'order-1',
              appointmentId: 'appt-1',
              patientId: 'pat-1',
              patientName: 'Test Patient',
              accessionNumber: 'ACC-2026-000100',
              indication: 'Rule out glioma',
              status: 'ACQUIRED',
            },
          ],
          totalElements: 1,
          totalPages: 1,
          number: 0,
          size: 20,
        }),
      ),
      http.get(`${API}/api/reports`, () => HttpResponse.json(reportsList)),
      http.post(`${API}/api/reports`, async () => {
        const created = {
          id: 'rep-1',
          orderId: 'order-1',
          accessionNumber: 'ACC-2026-000100',
          indication: 'Rule out glioma',
          patientId: 'pat-1',
          patientNumber: 'NG-00001',
          patientName: 'Test Patient',
          radiologistId: 'rad-1',
          radiologistName: 'Dr. Rad',
          status: 'DRAFT',
          findings: 'Left frontal lesion',
          impression: 'Glioma',
          icd10Code: 'C71.1',
          signedAt: null,
          createdAt: '2026-12-09T12:00:00Z',
          updatedAt: '2026-12-09T12:00:00Z',
        }
        reportsList = [created]
        return HttpResponse.json(created, { status: 201 })
      }),
      http.post(`${API}/api/reports/rep-1/sign`, async () => {
        const signed = {
          ...(reportsList[0] as Record<string, unknown>),
          status: 'SIGNED',
          signedAt: '2026-12-09T12:05:00Z',
        }
        reportsList = [signed]
        return HttpResponse.json(signed)
      }),
    )

    loginAs({ role: 'CLINICAL_STAFF', scope: 'RADIOLOGIST' })
    renderApp('/reports')
    const user = userEvent.setup()

    const select = await screen.findByRole('combobox')
    await screen.findByRole('option', { name: /ACC-2026-000100/ }) // the orders load after the page
    await user.selectOptions(select, 'order-1')
    await user.type(screen.getByPlaceholderText('Describe MRI findings...'), 'Left frontal lesion')
    await user.click(screen.getByRole('button', { name: 'Create draft report' }))

    expect(await screen.findByText('Left frontal lesion')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sign & send to EMR' }))
    expect(await screen.findByText('SIGNED')).toBeInTheDocument()
  })

  it('shows signed reports on patient My Reports page', async () => {
    server.use(
      http.get(`${API}/api/patients/pat-1/reports`, () =>
        HttpResponse.json([
          {
            id: 'rep-1',
            orderId: 'order-1',
            accessionNumber: 'ACC-2026-000100',
            indication: 'Rule out glioma',
            patientId: 'pat-1',
            patientNumber: 'NG-00001',
            patientName: 'Test Patient',
            radiologistId: 'rad-1',
            radiologistName: 'Dr. Rad',
            status: 'SIGNED',
            findings: 'Normal brain MRI',
            impression: 'No acute abnormality',
            icd10Code: null,
            signedAt: '2026-12-09T12:05:00Z',
            createdAt: '2026-12-09T12:00:00Z',
            updatedAt: '2026-12-09T12:05:00Z',
          },
        ]),
      ),
    )

    loginAs({ id: 'pat-1', role: 'PATIENT', scope: null })
    renderApp('/my/reports')

    expect(await screen.findByText('Normal brain MRI')).toBeInTheDocument()
    expect(screen.getByText('No acute abnormality')).toBeInTheDocument()
  })
})
