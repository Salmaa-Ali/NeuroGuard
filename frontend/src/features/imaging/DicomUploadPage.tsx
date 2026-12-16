import { useState } from 'react'
import { Link } from 'react-router-dom'

import { toApiError } from '@/api/errors'
import { DataCard, EmptyState } from '@/components/app/DataTable'
import { PageHeader } from '@/components/app/PageHeader'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

import {
  useMriOrders,
  useReconcileDicomStudy,
  useReconciliationQueue,
  useUploadDicom,
  type DicomStudyRecord,
  type PatientMatchStatus,
} from './api'

function matchStatusBadge(status: PatientMatchStatus) {
  switch (status) {
    case 'MATCHED':
      return 'bg-emerald-100 text-emerald-800'
    case 'RECONCILED':
      return 'bg-sky-100 text-sky-800'
    case 'MISMATCHED':
      return 'bg-red-100 text-red-800'
    case 'UNMATCHED':
      return 'bg-amber-100 text-amber-800'
  }
}

function ReconciliationCard({
  study,
  orders,
  onReconciled,
}: {
  study: DicomStudyRecord
  orders: { id: string; accessionNumber: string; patientName: string; indication: string | null; status: string }[]
  onReconciled: (studyId: string) => void
}) {
  const [selectedOrderId, setSelectedOrderId] = useState(study.orderId ?? '')
  const [notes, setNotes] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const reconcile = useReconcileDicomStudy()

  async function handleReconcile(e: React.FormEvent) {
    e.preventDefault()
    setErrorMsg('')
    if (!selectedOrderId) {
      setErrorMsg('Select the target MRI order to link this study.')
      return
    }
    try {
      await reconcile.mutateAsync({
        studyId: study.id,
        input: {
          orderId: selectedOrderId,
          notes: notes.trim() || undefined,
        },
      })
      onReconciled(study.id)
    } catch (err) {
      setErrorMsg(toApiError(err).message)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">
            {study.studyDescription || 'MRI Study'} ({study.modality || 'MR'})
          </p>
          <p className="text-xs text-muted-foreground">
            Study UID: {study.studyInstanceUid}
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${matchStatusBadge(study.patientMatchStatus)}`}
        >
          {study.patientMatchStatus}
        </span>
      </div>

      <div className="grid gap-2 text-sm sm:grid-cols-3">
        <div>
          <span className="text-xs text-muted-foreground">DICOM Patient ID</span>
          <p className="font-medium">{study.dicomPatientId || '—'}</p>
        </div>
        <div>
          <span className="text-xs text-muted-foreground">DICOM Patient Name</span>
          <p className="font-medium">{study.dicomPatientName || '—'}</p>
        </div>
        <div>
          <span className="text-xs text-muted-foreground">DICOM Accession #</span>
          <p className="font-medium">{study.accessionNumber || '—'}</p>
        </div>
      </div>

      {study.mismatchReason && (
        <p className="rounded-md bg-amber-50 p-2.5 text-sm text-amber-900">
          {study.mismatchReason}
        </p>
      )}

      <form onSubmit={handleReconcile} className="space-y-3 border-t pt-3">
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Link to MRI order & patient</span>
          <select
            value={selectedOrderId}
            onChange={(e) => setSelectedOrderId(e.target.value)}
            className="h-10 w-full rounded-md border bg-background px-3 text-sm"
          >
            <option value="">Select MRI order...</option>
            {orders.map((order) => (
              <option key={order.id} value={order.id}>
                {order.accessionNumber} — {order.patientName} ({order.status})
                {order.indication ? ` · ${order.indication}` : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1 text-sm">
          <span className="font-medium">Reconciliation notes (optional)</span>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Reason for manual link / verification..."
            rows={2}
          />
        </label>

        {errorMsg && (
          <p role="alert" className="text-sm text-destructive">
            {errorMsg}
          </p>
        )}

        <Button type="submit" disabled={reconcile.isPending}>
          {reconcile.isPending ? 'Reconciling...' : 'Approve & link study'}
        </Button>
      </form>
    </div>
  )
}

export function DicomUploadPage() {
  const [files, setFiles] = useState<File[]>([])
  const [selectedOrderId, setSelectedOrderId] = useState('')
  const [formError, setFormError] = useState('')
  const [reconciledStudyIds, setReconciledStudyIds] = useState<Set<string>>(() => new Set())

  const ordersQuery = useMriOrders()
  const queueQuery = useReconciliationQueue()
  const uploadMutation = useUploadDicom()

  const activeOrders = (ordersQuery.data ?? []).filter((o) => o.status !== 'CANCELLED')

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')

    if (files.length === 0) {
      setFormError('Select one or more .dcm files or a .zip archive.')
      return
    }

    try {
      await uploadMutation.mutateAsync({
        files,
        orderId: selectedOrderId || undefined,
      })
      setFiles([])
    } catch (err) {
      setFormError(toApiError(err).message)
    }
  }

  const uploadResult = uploadMutation.data

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Imaging ingestion"
        title="DICOM upload & reconciliation"
        description="Upload .dcm files or ZIP archives, verify patient identity against MRI orders, and resolve mismatches."
      />

      <DataCard title="Upload DICOM files or ZIP archive">
        <form onSubmit={handleUpload} className="space-y-4 p-5">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">MRI order (optional — auto-matched by Accession Number if omitted)</span>
            <select
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
            >
              <option value="">Auto-detect from DICOM Accession Number</option>
              {activeOrders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.accessionNumber} — {order.patientName} ({order.status})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Select DICOM (.dcm) or ZIP (.zip) files</span>
            <input
              type="file"
              multiple
              accept=".dcm,.zip,application/dicom,application/zip"
              onChange={(e) => {
                setFiles(Array.from(e.target.files ?? []))
                uploadMutation.reset()
                setFormError('')
              }}
              className="block w-full rounded-md border border-dashed p-4 text-sm"
            />
            {files.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {files.length} file(s) selected: {files.map((f) => f.name).join(', ')}
              </p>
            )}
          </label>

          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}

          <div className="flex items-center gap-3">
            <Button type="submit" disabled={uploadMutation.isPending || files.length === 0}>
              {uploadMutation.isPending ? 'Uploading & parsing...' : 'Upload DICOM'}
            </Button>
            <Link
              to="/studies"
              className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent"
            >
              Open Series Browser
            </Link>
          </div>

          {uploadResult && (
            <div className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
              <div className="flex flex-wrap gap-4 font-medium">
                <span>Processed: {uploadResult.totalFilesProcessed}</span>
                <span className="text-emerald-700">Imported instances: {uploadResult.importedInstances}</span>
                {uploadResult.skippedFiles > 0 && (
                  <span className="text-amber-700">Skipped: {uploadResult.skippedFiles}</span>
                )}
              </div>

              {uploadResult.studies.map((st) => {
                const status = reconciledStudyIds.has(st.id) ? 'RECONCILED' : st.patientMatchStatus
                return (
                <div key={st.id} className="rounded-md border bg-background p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        {st.studyDescription || 'MRI Study'} · {st.series.length} series
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Accession: {st.accessionNumber || '—'} · Scanner:{' '}
                        {st.scannerName || 'Scanner unverified'}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${matchStatusBadge(status)}`}
                    >
                      {status}
                    </span>
                  </div>
                  {st.mismatchReason && status !== 'RECONCILED' && (
                    <div className="mt-2 space-y-1 text-xs text-amber-800">
                      <p>{st.mismatchReason}</p>
                      <p className="font-semibold">
                        Action required: scroll down to &ldquo;Patient verification &amp; reconciliation queue&rdquo; and click &ldquo;Approve &amp; link study&rdquo; before opening it in the viewer.
                      </p>
                    </div>
                  )}
                </div>
                )
              })}

              {uploadResult.errors.length > 0 && (
                <div className="space-y-1 text-xs text-destructive">
                  <p className="font-semibold">Warnings / skipped files:</p>
                  {uploadResult.errors.slice(0, 5).map((err, i) => (
                    <p key={i}>{err}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>
      </DataCard>

      <DataCard title="Patient verification & reconciliation queue">
        {queueQuery.isPending ? (
          <p className="p-5 text-sm">Loading reconciliation queue...</p>
        ) : queueQuery.isError ? (
          <EmptyState text={toApiError(queueQuery.error).message} />
        ) : !queueQuery.data?.length ? (
          <EmptyState text="No mismatched or unmatched studies in the reconciliation queue." />
        ) : (
          <div className="space-y-4 p-5">
            {queueQuery.data.map((study) => (
              <ReconciliationCard
                key={study.id}
                study={study}
                orders={activeOrders}
                onReconciled={(studyId) => setReconciledStudyIds((current) => new Set(current).add(studyId))}
              />
            ))}
          </div>
        )}
      </DataCard>
    </div>
  )
}
