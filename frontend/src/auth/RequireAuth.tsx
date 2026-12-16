import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './context'
import { getLogoutReason } from './session'

/**
 * Layout route: anyone not logged in is sent to /login. Someone who opened a link is taken there after
 * logging in; once a session has ended (logout or expiry) the next login starts at the dashboard, because
 * it may be a different person.
 */
export function RequireAuth() {
  const { user } = useAuth()
  const location = useLocation()
  if (!user) return <Navigate to="/login" replace state={getLogoutReason() ? undefined : { from: location.pathname }} />
  return <Outlet />
}
