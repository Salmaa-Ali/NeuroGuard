import { isAllowed, ACCESS } from '@/auth/access'
import { useAuth } from '@/auth/context'
import { useQaSummary } from './api'
import { NO_QA_BEFORE_SCAN, formatDate, scanDate } from './qa'
import { QaStatusBadge } from './QaStatusBadge'
import { ScannerQaPanel } from './ScannerQaPanel'

/** The two facts about a DICOM study that decide which QA record applies to it. */
export interface ScannedStudy {
  scannerId: string | null
  studyDate: string | null
}

const UNVERIFIED = 'Scanner unverified: no QA information for this scan.'
const DATE_UNKNOWN = 'Scan date unknown: this is the status today.'

/** Full panel for the image viewer. Renders nothing for users who may not read scanner data. */
export function StudyQaPanel({ study }: { study: ScannedStudy }) {
  const { user } = useAuth()
  if (!isAllowed(user, ACCESS.scannersRead)) return null
  if (!study.scannerId) {
    return <p className="shrink-0 text-muted-foreground">{UNVERIFIED}</p>
  }
  const date = scanDate(study.studyDate)
  return (
    <div className="shrink-0 space-y-1">
      <ScannerQaPanel scannerId={study.scannerId} asOf={date} />
      {!date && <p className="text-muted-foreground">{DATE_UNKNOWN}</p>}
    </div>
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
