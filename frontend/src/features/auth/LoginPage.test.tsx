import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { clearSession } from '../../auth/session'
import { API, apiError, defaultMe, server } from '../../test/server'
import { loginResponse, renderApp } from '../../test/utils'

async function fillAndSubmit(email: string, password: string) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Email'), email)
  await user.type(screen.getByLabelText('Password'), password)
  await user.click(screen.getByRole('button', { name: 'Log in' }))
  return user
}

describe('LoginPage', () => {
  it('logs a staff member in and shows the dashboard with their name', async () => {
    server.use(
      http.post(`${API}/api/auth/login`, () => HttpResponse.json(loginResponse('ADMIN'))),
      http.get(`${API}/api/me`, () => HttpResponse.json({ ...defaultMe, name: 'Ada Admin' })),
    )
    renderApp('/login')
    await fillAndSubmit('admin@example.com', 'secret-pass')

    // the greeting uses the first name
    expect(await screen.findByRole('heading', { name: /Good \w+, Ada/ })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Main' })).toHaveTextContent('Staff management')
    // the top bar shows the name, not the email
    expect(await screen.findByRole('banner')).toHaveTextContent('Ada Admin')
    expect(screen.getByRole('banner')).not.toHaveTextContent('admin@example.com')
  })

  it('has no "staff or patient" choice on the form', () => {
    renderApp('/login')
    expect(screen.queryByText('I am a')).not.toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('logs a patient in through the same single endpoint', async () => {
    let sent: unknown
    server.use(
      http.post(`${API}/api/auth/login`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json(loginResponse('PATIENT'))
      }),
    )
    renderApp('/login')
    await fillAndSubmit('Pat@Example.com', 'secret-pass')

    expect(await screen.findByRole('heading', { name: /Good \w+/ })).toBeInTheDocument()
    expect(sent).toEqual({ email: 'pat@example.com', password: 'secret-pass' })
    expect(screen.getByRole('navigation', { name: 'Main' })).toHaveTextContent('My profile')
  })

  it('shows a server error message and stays logged out', async () => {
    server.use(
      http.post(`${API}/api/auth/login`, () => apiError(500, 'An unexpected error occurred')),
    )
    renderApp('/login')
    await fillAndSubmit('someone@example.com', 'secret-pass')

    expect(await screen.findByRole('alert')).toHaveTextContent('An unexpected error occurred')
    expect(sessionStorage.getItem('neuroguard.session')).toBeNull()
  })

  it("shows the backend's message on a 401, without treating it as an expired session", async () => {
    server.use(
      http.post(`${API}/api/auth/login`, () => apiError(401, 'Invalid email or password')),
    )
    renderApp('/login')
    await fillAndSubmit('admin@example.com', 'wrong-password')

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password')
    expect(screen.queryByText(/Session expired/)).not.toBeInTheDocument()
    expect(sessionStorage.getItem('neuroguard.session')).toBeNull()
  })

  it("shows the backend's validation message", async () => {
    server.use(http.post(`${API}/api/auth/login`, () => apiError(400, 'Validation failed')))
    renderApp('/login')
    await fillAndSubmit('someone@example.com', 'secret-pass')

    expect(await screen.findByRole('alert')).toHaveTextContent('Validation failed')
  })

  it('validates required fields before calling the backend', async () => {
    renderApp('/login')
    const user = userEvent.setup()
    // the form reports one problem at a time
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Email is required')

    await user.type(screen.getByLabelText('Email'), 'someone@example.com')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Password is required')
  })

  it('tells the user when the session expired', () => {
    clearSession('expired')
    renderApp('/login')
    expect(screen.getByRole('status')).toHaveTextContent('Session expired. Please log in again.')
  })

  it('shows a friendly message when the server cannot be reached', async () => {
    server.use(http.post(`${API}/api/auth/login`, () => HttpResponse.error()))
    renderApp('/login')
    await fillAndSubmit('admin@example.com', 'secret-pass')
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server')
  })
})
