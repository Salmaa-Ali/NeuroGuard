
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { PageHeader } from '@/components/app/PageHeader'
import {
  DataCard,
  EmptyState,
} from '@/components/app/DataTable'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

import { toApiError } from '@/api/errors'
import { ACCESS, isAllowed } from '@/auth/access'
import { useAuth } from '@/auth/context'

import {
  useCdssResults,
  useRunCdssFromDicom,
  useRunTumourTriageOnOrder,
  useReviewCdss,
  type CdssResult,
  type ClinicianDecision,
} from './api'
import { useDicomStudies } from '../imaging/api'

// =====================================================
// CLINICIAN REVIEW
// =====================================================

function ReviewSection({
  result,
  orderId,
}: {
  result: CdssResult
  orderId: string
}) {
  const [decision, setDecision] =
    useState<ClinicianDecision>('ACCEPT')

  const [notes, setNotes] = useState('')
  const [message, setMessage] = useState('')

  const review = useReviewCdss(orderId)

  async function submitReview() {
    setMessage('')

    try {
      await review.mutateAsync({
        resultId: result.id,
        request: {
          decision,
          notes: notes.trim() || undefined,
        },
      })

      setNotes('')
      setMessage('Review saved successfully.')
    } catch (error) {
      setMessage(toApiError(error).message)
    }
  }

  return (
    <div className="space-y-4 border-t pt-4">

      <h3 className="font-semibold">
        Clinician review
      </h3>

      <label className="block space-y-2 text-sm">
        Decision

        <select
          value={decision}
          onChange={e =>
            setDecision(
              e.target.value as ClinicianDecision
            )
          }
          className="h-10 w-full rounded-md border bg-background px-3"
        >
          <option value="ACCEPT">Accept</option>
          <option value="MODIFY">Modify</option>
          <option value="REJECT">Reject</option>
        </select>
      </label>

      <label className="block space-y-2 text-sm">
        Documentation notes

        <Textarea
          value={notes}
          onChange={e => setNotes(e.target.value)}
          placeholder="Enter clinician review notes..."
        />
      </label>

      <Button
        onClick={() => void submitReview()}
        disabled={review.isPending}
      >
        {review.isPending
          ? 'Saving...'
          : 'Submit review'}
      </Button>

      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}

      <div className="space-y-2">
        <h4 className="text-sm font-semibold">
          Previous reviews
        </h4>

        {result.reviews.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No reviews submitted yet.
          </p>
        ) : (
          result.reviews.map(item => (
            <div
              key={item.id}
              className="rounded-lg border p-3 text-sm"
            >
              <div className="flex justify-between gap-2">
                <strong>{item.decision}</strong>

                <span className="text-xs text-muted-foreground">
                  {new Date(item.createdAt).toLocaleString()}
                </span>
              </div>

              <p className="mt-2 text-muted-foreground">
                {item.notes || 'No notes provided.'}
              </p>
            </div>
          ))
        )}
      </div>

    </div>
  )
}

// =====================================================
// CDSS RESULT CARD
// =====================================================

function ResultCard({
  result,
  orderId,
}: {
  result: CdssResult
  orderId: string
}) {
  const output = result.output

  if (result.type === 'TUMOUR_TRIAGE') {
    const confidencePct =
      typeof output.confidence === 'number'
        ? `${(output.confidence * 100).toFixed(2)}%`
        : '—'
    return (
      <div className="space-y-4 rounded-xl border p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold">
              CDSS-B Tumour Triage: {output.predictedClass || 'Result'}
            </h3>
            <p className="text-xs text-muted-foreground">
              {result.type} · {result.modelVersion}
              {output.sequenceType ? ` · Sequence: ${output.sequenceType}` : ''}
            </p>
          </div>
          <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-800">
            Confidence: {confidencePct}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-muted p-3">
            <p className="text-xs text-muted-foreground">Predicted class</p>
            <p className="mt-1 text-sm font-semibold">{output.predictedClass || '—'}</p>
          </div>
          <div className="rounded-lg bg-muted p-3">
            <p className="text-xs text-muted-foreground">Slices evaluated</p>
            <p className="mt-1 text-sm">
              {output.slicesEvaluated ?? 1} / {output.totalSlices ?? 1}
              {output.bestSlice?.instanceNumber != null
                ? ` (peak slice #${output.bestSlice.instanceNumber})`
                : ''}
            </p>
          </div>
        </div>

        {output.classProbabilities && (
          <div className="space-y-1 rounded-lg border p-3">
            <p className="text-xs font-semibold text-muted-foreground">Class probabilities</p>
            {Object.entries(output.classProbabilities).map(([name, value]) => (
              <div key={name} className="flex justify-between text-sm">
                <span>{name}</span>
                <span>{(Number(value) * 100).toFixed(2)}%</span>
              </div>
            ))}
          </div>
        )}

        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Assistive decision support only. Clinician review is required.
        </div>

        <p className="text-xs text-muted-foreground">Series UID: {result.seriesUid}</p>

        <ReviewSection result={result} orderId={orderId} />
      </div>
    )
  }

  return (
    <div className="space-y-4 rounded-xl border p-5">

      <div className="flex flex-wrap items-center justify-between gap-3">

        <div>
          <h3 className="font-semibold">
            {output.indicationCategory?.replaceAll('_', ' ') || 'MRI Protocol'}
          </h3>

          <p className="text-xs text-muted-foreground">
            {result.type} · {result.modelVersion}
          </p>
        </div>

        <span
          className={
            result.protocolVerified
              ? 'rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-800'
              : 'rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800'
          }
        >
          {result.protocolVerified
            ? 'Mandatory sequences present'
            : 'Missing mandatory sequences'}
        </span>

      </div>

      <div className="grid gap-3 sm:grid-cols-2">

        <div className="rounded-lg bg-muted p-3">
          <p className="text-xs text-muted-foreground">
            Mandatory sequences
          </p>

          <p className="mt-2 text-sm">
            {output.mandatorySequences?.join(', ') || '—'}
          </p>
        </div>

        <div className="rounded-lg bg-muted p-3">
          <p className="text-xs text-muted-foreground">
            Available sequences
          </p>

          <p className="mt-2 text-sm">
            {output.availableSequences?.join(', ') || '—'}
          </p>
        </div>

        <div className="rounded-lg bg-muted p-3">
          <p className="text-xs text-muted-foreground">
            Missing mandatory sequences
          </p>

          <p className="mt-2 text-sm">
            {result.missingSequences.join(', ') || 'None'}
          </p>
        </div>

        <div className="rounded-lg bg-muted p-3">
          <p className="text-xs text-muted-foreground">
            Recommended sequences
          </p>

          <p className="mt-2 text-sm">
            {output.recommendedSequences?.join(', ') || '—'}
          </p>
        </div>

      </div>

      <div className="rounded-lg border p-3">
        <p className="text-sm font-semibold">
          Additional recommendations missing
        </p>

        <p className="mt-1 text-sm text-muted-foreground">
          {output.missingRecommendedSequences?.join(', ') || 'None'}
        </p>
      </div>

      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
        {output.warning}

        <p className="mt-2 font-semibold">
          Assistive decision support only. Clinician review is required.
        </p>
      </div>

      <p className="text-xs text-muted-foreground">
        Series UID: {result.seriesUid}
      </p>

      <ReviewSection
        result={result}
        orderId={orderId}
      />

    </div>
  )
}

// =====================================================
// MAIN CDSS PAGE
// =====================================================

export function CdssPage() {
  const { orderId = '' } = useParams()
  const { user } = useAuth()
  const canUploadDicom = isAllowed(user, ACCESS.dicomUpload)

  const [selectedTriageSeriesId, setSelectedTriageSeriesId] = useState('')

  const results = useCdssResults(orderId)
  const runFromDicom = useRunCdssFromDicom(orderId)
  const runTumourTriage = useRunTumourTriageOnOrder(orderId)
  const dicomStudies = useDicomStudies({ orderId }, Boolean(orderId))
  const linkedStudy = dicomStudies.data?.[0]

  async function handleRunFromDicom() {
    try {
      await runFromDicom.mutateAsync()
    } catch {
      // Displayed via runFromDicom.error
    }
  }

  async function handleRunTumourTriage() {
    try {
      await runTumourTriage.mutateAsync({
        seriesId: selectedTriageSeriesId || linkedStudy?.series[0]?.id,
      })
    } catch {
      // Displayed via runTumourTriage.error
    }
  }

  return (
    <div className="space-y-6">

      <PageHeader
        eyebrow="Clinical decision support"
        title="CDSS"
        description="MRI protocol verification and clinician review."
      />

      {/* CDSS-B NAVIGATION BUTTON */}

      <div className="flex flex-wrap items-center gap-3">
        <Link
          to="/cdss/tumour-triage"
          className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
        >
          Open CDSS-B: Brain Tumour Triage
        </Link>
        <Link
          to="/mri-orders"
          className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
        >
          Back to MRI orders
        </Link>
      </div>

      {/* CDSS-A PROTOCOL VERIFICATION */}

      {linkedStudy ? (
        <DataCard title="Linked DICOM study (auto-detected sequences)">
          <div className="space-y-4 p-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">
                  {linkedStudy.studyDescription || 'MRI Study'} ({linkedStudy.accessionNumber || '—'})
                </p>
                <p className="text-xs text-muted-foreground">
                  {linkedStudy.series.length} series detected:{' '}
                  {linkedStudy.series.map(s => s.sequenceType).join(', ')}
                </p>
              </div>
              <Button
                type="button"
                onClick={() => void handleRunFromDicom()}
                disabled={runFromDicom.isPending}
              >
                {runFromDicom.isPending ? 'Checking protocol...' : 'Run CDSS-A on DICOM study'}
              </Button>
            </div>

            {linkedStudy.series.length > 0 && (
              <div className="flex flex-wrap items-end justify-between gap-3 border-t pt-3">
                <label className="block flex-1 space-y-1 text-xs">
                  <span className="font-medium text-muted-foreground">
                    Select DICOM series for CDSS-B (Tumour Triage)
                  </span>
                  <select
                    value={selectedTriageSeriesId || linkedStudy.series[0]?.id || ''}
                    onChange={e => setSelectedTriageSeriesId(e.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    {linkedStudy.series.map(s => (
                      <option key={s.id} value={s.id}>
                        #{s.seriesNumber ?? '—'} · {s.sequenceType} · {s.seriesDescription || 'Untitled'} ({s.sliceCount} slices)
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleRunTumourTriage()}
                  disabled={runTumourTriage.isPending}
                >
                  {runTumourTriage.isPending ? 'Running CDSS-B...' : 'Run CDSS-B on DICOM series'}
                </Button>
              </div>
            )}

            {(runFromDicom.isError || runTumourTriage.isError) && (
              <p role="alert" className="text-sm text-destructive">
                {toApiError(runFromDicom.error || runTumourTriage.error).message}
              </p>
            )}
          </div>
        </DataCard>
      ) : (
        <DataCard title="DICOM study integration">
          <div className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
            <p className="text-muted-foreground">
              No verified DICOM study is linked to this MRI order yet.{' '}
              {canUploadDicom
                ? 'Upload or reconcile a DICOM study to run CDSS-A and CDSS-B directly on DICOM data.'
                : 'An MRI Technologist must upload and reconcile the DICOM study before CDSS-A and CDSS-B can run.'}
            </p>
            {canUploadDicom && (
              <Link
                to="/dicom-upload"
                className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                Upload DICOM
              </Link>
            )}
          </div>
        </DataCard>
      )}

      {/* PREVIOUS RESULTS */}

      <DataCard title="Previous CDSS results">

        {results.isPending ? (
          <p className="p-5 text-sm">
            Loading results...
          </p>
        ) : results.isError ? (
          <EmptyState
            text={toApiError(results.error).message}
          />
        ) : !results.data?.length ? (
          <EmptyState
            text="No CDSS results available for this MRI order."
          />
        ) : (
          <div className="space-y-4 p-5">

            {results.data.map(result => (
              <ResultCard
                key={result.id}
                result={result}
                orderId={orderId}
              />
            ))}

          </div>
        )}

      </DataCard>

    </div>
  )
}
