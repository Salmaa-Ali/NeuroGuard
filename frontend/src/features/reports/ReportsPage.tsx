import { useState } from 'react'

import { toApiError } from '@/api/errors'
import { useAuth } from '@/auth/context'
import { DataCard, EmptyState, TableSkeleton } from '@/components/app/DataTable'
import { PageHeader } from '@/components/app/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useDicomStudies, useMriOrders, type DicomStudyRecord } from '@/features/imaging/api'
import { StudyQaLine } from '@/features/scanners'
import { scanDate } from '@/features/scanners/qa'

import {
  useCreateReport,
  useReports,
  useSignReport,
  useUpdateReport,
  type RadiologyReport,
} from './api'

function statusBadge(status: RadiologyReport['status']) {
  return status === 'SIGNED'
    ? 'bg-emerald-100 text-emerald-800'
    : 'bg-amber-100 text-amber-800'
}

/** The order's studies, one line per scanner and scan date. QA status only informs; it blocks nothing. */
function OrderScanQa({ studies, orderId }: { studies: DicomStudyRecord[]; orderId: string }) {
  const unique = new Map(
    studies
      .filter((s) => s.orderId === orderId)
      .map((s) => [`${s.scannerId}|${scanDate(s.studyDate)}`, s]),
  )
  return [...unique.entries()].map(([key, study]) => <StudyQaLine key={key} study={study} />)
}

function ReportCard({
  report,
  canWrite,
  studies,
}: {
  report: RadiologyReport
  canWrite: boolean
  studies: DicomStudyRecord[]
}) {
  const [editing, setEditing] = useState(false)
  const [findings, setFindings] = useState(report.findings)
  const [impression, setImpression] = useState(report.impression ?? '')
  const [icd10Code, setIcd10Code] = useState(report.icd10Code ?? '')
  const [feedback, setFeedback] = useState('')

  const update = useUpdateReport()
  const sign = useSignReport()

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setFeedback('')
    try {
      await update.mutateAsync({
        id: report.id,
        input: {
          findings,
          impression: impression.trim() || undefined,
          icd10Code: icd10Code.trim() || undefined,
        },
      })
      setEditing(false)
      setFeedback('Draft updated.')
    } catch (err) {
      setFeedback(toApiError(err).message)
    }
  }

  async function handleSign() {
    setFeedback('')
    try {
      await sign.mutateAsync(report.id)
      setEditing(false)
      setFeedback('Report signed and queued for HL7 ORU^R01 EMR sync.')
    } catch (err) {
      setFeedback(toApiError(err).message)
    }
  }

  return (
    <div className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">
            {report.patientName} ({report.patientNumber}) — {report.accessionNumber}
          </p>
          <p className="text-xs text-muted-foreground">
            Radiologist: {report.radiologistName}
            {report.indication ? ` · Indication: ${report.indication}` : ''}
            {report.icd10Code ? ` · ICD-10: ${report.icd10Code}` : ''}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadge(report.status)}`}>
          {report.status}
        </span>
      </div>

      <OrderScanQa studies={studies} orderId={report.orderId} />

      {editing ? (
        <form onSubmit={handleSave} className="space-y-3 border-t pt-3">
          <label className="block space-y-1 text-sm">
            Findings
            <Textarea
              required
              value={findings}
              onChange={(e) => setFindings(e.target.value)}
              rows={3}
            />
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block space-y-1 text-sm">
              Impression (optional)
              <Input
                value={impression}
                onChange={(e) => setImpression(e.target.value)}
                placeholder="Summary / diagnostic impression"
              />
            </label>
            <label className="block space-y-1 text-sm">
              ICD-10 code (optional)
              <Input
                value={icd10Code}
                onChange={(e) => setIcd10Code(e.target.value)}
                placeholder="e.g. C71.9"
                maxLength={10}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? 'Saving...' : 'Save draft'}
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-2 text-sm">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Findings</p>
            <p className="whitespace-pre-wrap">{report.findings}</p>
          </div>
          {report.impression && (
            <div>
              <p className="text-xs font-medium text-muted-foreground">Impression</p>
              <p>{report.impression}</p>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {report.signedAt
              ? `Signed at ${new Date(report.signedAt).toLocaleString()}`
              : `Draft created ${new Date(report.createdAt).toLocaleString()}`}
          </p>
        </div>
      )}

      {canWrite && report.status === 'DRAFT' && !editing && (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Button type="button" variant="outline" onClick={() => setEditing(true)}>
            Edit draft
          </Button>
          <Button type="button" onClick={() => void handleSign()} disabled={sign.isPending}>
            {sign.isPending ? 'Signing...' : 'Sign & send to EMR'}
          </Button>
        </div>
      )}

      {feedback && (
        <p role="status" className="text-sm text-muted-foreground">
          {feedback}
        </p>
      )}
    </div>
  )
}

export function ReportsPage() {
  const { user } = useAuth()
  const canWrite = user?.scope === 'RADIOLOGIST'

  const reportsQuery = useReports()
  const ordersQuery = useMriOrders()
  const studiesQuery = useDicomStudies()
  const studies = studiesQuery.data ?? []
  const create = useCreateReport()

  const [orderId, setOrderId] = useState('')
  const [findings, setFindings] = useState('')
  const [impression, setImpression] = useState('')
  const [icd10Code, setIcd10Code] = useState('')
  const [message, setMessage] = useState('')

  const reportableOrders = (ordersQuery.data ?? []).filter(
    (o) => o.status === 'ACQUIRED' || o.status === 'REPORTED',
  )

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setMessage('')
    try {
      await create.mutateAsync({
        orderId,
        findings,
        impression: impression.trim() || undefined,
        icd10Code: icd10Code.trim() || undefined,
      })
      setOrderId('')
      setFindings('')
      setImpression('')
      setIcd10Code('')
      setMessage('Draft radiology report created.')
    } catch (err) {
      setMessage(toApiError(err).message)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Imaging"
        title="Radiology reports"
        description="Draft, sign, and transmit radiology reports to the external EMR via HL7 ORU^R01."
      />

      {canWrite && (
        <DataCard title="Create radiology report">
          <form onSubmit={handleCreate} className="space-y-4 p-5">
            <label className="block space-y-1 text-sm">
              MRI order (ACQUIRED or REPORTED)
              <select
                required
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              >
                <option value="">Select MRI order...</option>
                {reportableOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.accessionNumber} — {o.patientName} ({o.status})
                    {o.indication ? ` · ${o.indication}` : ''}
                  </option>
                ))}
              </select>
            </label>

            {orderId && <OrderScanQa studies={studies} orderId={orderId} />}

            <label className="block space-y-1 text-sm">
              Findings
              <Textarea
                required
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
                placeholder="Describe MRI findings..."
                rows={4}
              />
            </label>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block space-y-1 text-sm">
                Impression (optional)
                <Input
                  value={impression}
                  onChange={(e) => setImpression(e.target.value)}
                  placeholder="Diagnostic impression"
                />
              </label>

              <label className="block space-y-1 text-sm">
                ICD-10 code (optional)
                <Input
                  value={icd10Code}
                  onChange={(e) => setIcd10Code(e.target.value)}
                  placeholder="e.g. C71.9"
                  maxLength={10}
                />
              </label>
            </div>

            {message && (
              <p role="status" className="text-sm">
                {message}
              </p>
            )}

            <Button type="submit" disabled={create.isPending || !orderId || !findings.trim()}>
              {create.isPending ? 'Saving...' : 'Create draft report'}
            </Button>
          </form>
        </DataCard>
      )}

      <DataCard title="All radiology reports">
        {reportsQuery.isPending ? (
          <TableSkeleton />
        ) : reportsQuery.isError ? (
          <EmptyState text={toApiError(reportsQuery.error).message} />
        ) : !reportsQuery.data?.length ? (
          <EmptyState text="No radiology reports have been created yet." />
        ) : (
          <div className="space-y-4 p-5">
            {reportsQuery.data.map((report) => (
              <ReportCard key={report.id} report={report} canWrite={canWrite} studies={studies} />
            ))}
          </div>
        )}
      </DataCard>
    </div>
  )
}
