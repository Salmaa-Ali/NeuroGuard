import { toast } from 'sonner'
import { toApiError } from '@/api/errors'
import { isAllowed, ACCESS } from '@/auth/access'
import { useAuth } from '@/auth/context'
import { useAssignScanner, useQaSummary, useScanners } from './api'
import { NO_QA_BEFORE_SCAN, formatDate, scanDate } from './qa'
import { QaStatusBadge } from './QaStatusBadge'
import { ReportQualityIssue } from './QualityIssues'
import { ScannerQaPanel } from './ScannerQaPanel'

/** The two facts about a DICOM study that decide which QA record applies to it. */
export interface ScannedStudy {
  /** Needed for the viewer's actions (link a scanner, report a problem). */
  id?: string
  scannerId: string | null
  studyDate: string | null
}

const UNVERIFIED = 'Scanner unverified: no QA information for this scan.'
const DATE_UNKNOWN = 'Scan date unknown: this is the status today.'

/** Full panel for the image viewer. Renders nothing for users who may not read scanner data. */
export function StudyQaPanel({ study }: { study: ScannedStudy }) {
  const { user } = useAuth()
  if (!isAllowed(user, ACCESS.scannersRead)) return null
  const date = scanDate(study.studyDate)
  const assign = study.id && isAllowed(user, ACCESS.assignScanner) && (
    <AssignScanner studyId={study.id} scannerId={study.scannerId} />
  )
  if (!study.scannerId) {
    return (
      <div className="shrink-0 space-y-2">
        <p className="text-muted-foreground">{UNVERIFIED}</p>
        {assign}
      </div>
    )
  }
  return (
    <div className="shrink-0 space-y-2">
      <ScannerQaPanel scannerId={study.scannerId} asOf={date} />
      {date && <TodayLine scannerId={study.scannerId} />}
      {!date && <p className="text-muted-foreground">{DATE_UNKNOWN}</p>}
      {assign}
      {isAllowed(user, ACCESS.reportQualityIssue) && (
        <ReportQualityIssue scannerId={study.scannerId} studyId={study.id} />
      )}
    </div>
  )
}

/** The panel above is as of the scan date; this says how the same scanner stands now. */
function TodayLine({ scannerId }: { scannerId: string }) {
  const summary = useQaSummary(scannerId)
  if (!summary.data) return null
  const { qaStatus, lastQaAt } = summary.data
  return (
    <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
      <span>Today:</span>
      <QaStatusBadge status={qaStatus} />
      {lastQaAt && <span>last QA {formatDate(lastQaAt)}</span>}
    </p>
  )
}

function AssignScanner({ studyId, scannerId }: { studyId: string; scannerId: string | null }) {
  const scanners = useScanners({ page: 0, size: 50 })
  const assign = useAssignScanner(studyId)

  async function onChange(value: string) {
    try {
      await assign.mutateAsync(value || null)
      toast.success(value ? 'Scanner linked to this study' : 'Scanner removed from this study')
    } catch (err) {
      toast.error(toApiError(err).message || 'Failed to link the scanner')
    }
  }

  return (
    <label className="block space-y-1">
      <span className="font-medium">Scanner used for this study</span>
      <select
        className="w-full rounded-md border border-input bg-card px-2 py-1.5"
        value={scannerId ?? ''}
        disabled={!scanners.data || assign.isPending}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Not linked</option>
        {scanners.data?.content.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} ({s.fieldStrength} T)
          </option>
        ))}
      </select>
    </label>
  )
}

/** One line for the report screens, shown next to the order the study belongs to. */
export function StudyQaLine({ study }: { study: ScannedStudy }) {
  const { user } = useAuth()
  if (!isAllowed(user, ACCESS.scannersRead)) return null
  if (!study.scannerId) return <p className="text-xs text-muted-foreground">{UNVERIFIED}</p>
  return <ScannerLine scannerId={study.scannerId} date={scanDate(study.studyDate)} />
}

function ScannerLine({ scannerId, date }: { scannerId: string; date: string | null }) {
  const summary = useQaSummary(scannerId, date)
  if (summary.isPending) return null
  if (summary.isError) {
    return <p className="text-xs text-muted-foreground">Scanner QA status could not be loaded.</p>
  }
  const { scannerName, qaStatus } = summary.data
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>
        Scanner QA {date ? `on scan date (${formatDate(date)})` : 'today (scan date unknown)'}:{' '}
        {scannerName}
      </span>
      {date && qaStatus === 'NEVER_CALIBRATED' ? (
        <span>{NO_QA_BEFORE_SCAN}</span>
      ) : (
        <QaStatusBadge status={qaStatus} />
      )}
    </p>
  )
}
