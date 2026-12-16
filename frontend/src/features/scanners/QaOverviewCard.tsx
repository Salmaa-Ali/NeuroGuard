import { Link } from 'react-router-dom'
import { ACCESS, isAllowed } from '@/auth/access'
import { useAuth } from '@/auth/context'
import { ErrorState } from '@/components/ErrorState'
import { Skeleton } from '@/components/ui/skeleton'
import { useOpenIssues, useQaOverview } from './api'
import { formatDate } from './qa'

/** Scanner QA counts for the home page; shown to the biomedical engineer and admin. */
export function QaOverviewCard() {
  const { user } = useAuth()
  return isAllowed(user, ACCESS.scanners) ? (
    <>
      <Counts />
      <OpenIssues />
    </>
  ) : null
}

function Counts() {
  const overview = useQaOverview()
  return (
    <section aria-label="Scanner QA overview" className="mb-8">
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        Scanner QA today
      </h2>
      {overview.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
      ) : (
        <Link
          to="/scanners"
          className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-card p-4 shadow-card transition-colors hover:border-primary/40 sm:grid-cols-3 lg:grid-cols-6"
        >
          {(
            [
              ['Scanners', overview.data.total],
              ['OK', overview.data.ok],
              ['Due soon', overview.data.dueSoon],
              ['Overdue', overview.data.overdue],
              ['Failed', overview.data.failed],
              ['Never calibrated', overview.data.neverCalibrated],
            ] as const
          ).map(([label, count]) => (
            <div key={label}>
              <p className="text-2xl font-semibold tabular-nums">{count}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </div>
          ))}
        </Link>
      )}
    </section>
  )
}

function OpenIssues() {
  const issues = useOpenIssues()
  return (
    <section aria-label="Open quality issues" className="mb-8">
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        Open quality issues
      </h2>
      {issues.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : issues.isError ? (
        <ErrorState error={issues.error} onRetry={() => issues.refetch()} />
      ) : issues.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No quality issues waiting.</p>
      ) : (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card shadow-card">
          {issues.data.map((i) => (
            <li key={i.id}>
              <Link
                to={`/scanners/${i.scannerId}`}
                className="block px-4 py-3 text-sm transition-colors hover:bg-muted/30"
              >
                <span className="font-medium">{i.scannerName}</span>
                <span className="ml-2 break-words">{i.description}</span>
                <span className="block text-xs text-muted-foreground">
                  {i.status === 'IN_REVIEW' ? 'In review' : 'Open'} · reported by {i.openedByName}{' '}
                  on {formatDate(i.openedAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
