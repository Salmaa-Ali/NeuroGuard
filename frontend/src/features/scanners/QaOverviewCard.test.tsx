import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { API, server } from '@/test/server'
import { loginAs, renderWithProviders } from '@/test/utils'
import { QaOverviewCard } from './QaOverviewCard'

describe('biomedical engineer home page', () => {
  it('lists unresolved quality issues with a link to the scanner', async () => {
    server.use(
      http.get(`${API}/api/scanners/qa-overview`, () =>
        HttpResponse.json({
          total: 1,
          ok: 1,
          dueSoon: 0,
          overdue: 0,
          failed: 0,
          neverCalibrated: 0,
        }),
      ),
      http.get(`${API}/api/quality-issues`, () =>
        HttpResponse.json([
          {
            id: 'q1',
            scannerId: 's1',
            scannerName: 'TEST MRI-1',
            description: 'TEST ghosting',
            status: 'OPEN',
            openedByName: 'TEST Neurologist',
            openedAt: '2026-05-01T09:00:00Z',
          },
        ]),
      ),
    )
    loginAs({ role: 'CLINICAL_STAFF', scope: 'BIOMEDICAL_ENGINEER' })
    renderWithProviders(<QaOverviewCard />)
    const link = await screen.findByRole('link', { name: /TEST ghosting/ })
    expect(link).toHaveAttribute('href', '/scanners/s1')
    expect(link).toHaveTextContent('TEST MRI-1')
  })
})
