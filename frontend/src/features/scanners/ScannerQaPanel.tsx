import { ErrorState } from '@/components/ErrorState'
import { Skeleton } from '@/components/ui/skeleton'
import { useQaSummary } from './api'
import { FLAGGED_TEXT, NO_QA_BEFORE_SCAN, QA_STATUS_META, formatDate } from './qa'
import { QaStatusBadge, ResultBadge, EmNumber } from './QaStatusBadge'

/**
 * Read-only QA panel for one scanner (calls GET /api/scanners/{id}/qa-summary).
 * With {@code asOf} (a scan date) it shows the status on that day, otherwise today's. A flagged status is a
 * prompt for review only: it never blocks, invalidates or changes any study or report.
 */
export function ScannerQaPanel({ scannerId, asOf }: { scannerId: string; asOf?: string | null }) {
  const summary = useQaSummary(scannerId, asOf)

  return (
    <section
      aria-label="Scanner QA status"
      className="shrink-0 rounded-2xl border border-border bg-card p-4 shadow-card"
    >
      <h2 className="text-sm font-semibold">
        {asOf ? `Scanner QA on scan date (${formatDate(asOf)})` : 'Scanner QA today'}
      </h2>
      {summary.isPending ? (
        <div className="mt-3 space-y-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-5 w-56" />
        </div>
      ) : summary.isError ? (
        <div className="mt-3">
          <ErrorState error={summary.error} onRetry={() => summary.refetch()} />
        </div>
      ) : (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Scanner</dt>
          <dd className="font-medium">
            {summary.data.scannerName} · {summary.data.fieldStrength} T
          </dd>
          <dt className="text-muted-foreground">QA status</dt>
          <dd>
            {asOf && summary.data.qaStatus === 'NEVER_CALIBRATED' ? (
              NO_QA_BEFORE_SCAN
            ) : (
              <QaStatusBadge status={summary.data.qaStatus} />
            )}
          </dd>
          <dt className="text-muted-foreground">Last QA</dt>
          <dd className="flex items-center gap-2">
            {formatDate(summary.data.lastQaAt)} <ResultBadge result={summary.data.lastQaResult} />
          </dd>
          <dt className="text-muted-foreground">Next due</dt>
          <dd>{formatDate(summary.data.nextDueDate)}</dd>
          <dt className="text-muted-foreground">EM number</dt>
          <dd>
            <EmNumber value={summary.data.emNumber} history={summary.data.failureHistory} />
          </dd>
        </dl>
      )}
      {summary.data && !!summary.data.openAlerts?.length && (
        <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 p-2">
          <h3 className="text-xs font-semibold text-destructive">Open alerts</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
            {summary.data.openAlerts.map((alert) => (
              <li key={alert} className="break-words">
                {alert}
              </li>
            ))}
          </ul>
        </div>
      )}
      {summary.data && QA_STATUS_META[summary.data.qaStatus].flagged && (
        <p className="mt-3 text-xs text-muted-foreground">
          {FLAGGED_TEXT}: QA needs attention. This does not affect any study or report.
        </p>
      )}
    </section>
  )
}
