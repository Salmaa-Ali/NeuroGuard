import { act, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { API, server } from '@/test/server'
import { loginAs, renderApp } from '@/test/utils'
import { clearSession } from './session'

describe('where the next login goes', () => {
  it('keeps the address of a link opened while logged out', async () => {
    const { router } = renderApp('/scanners')
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    expect(router.state.location.state).toEqual({ from: '/scanners' })
  })

  it.each(['logout', 'expired'] as const)(
    'forgets the last page after %s, so the next person starts at the dashboard',
    async (reason) => {
      server.use(
        http.get(`${API}/api/me`, () =>
          HttpResponse.json({ name: 'TEST', email: 't@example.com' }),
        ),
        http.get(`${API}/api/scanners`, () =>
          HttpResponse.json({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }),
        ),
      )
      loginAs({ role: 'CLINICAL_STAFF', scope: 'NEUROLOGIST' })
      const { router } = renderApp('/scanners')
      expect(await screen.findByText('No scanners yet.')).toBeInTheDocument()
      act(() => clearSession(reason))
      expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
      expect(router.state.location.state).toBeNull()
    },
  )
})
