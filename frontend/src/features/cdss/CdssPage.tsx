
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { PageHeader } from '@/components/app/PageHeader'
import {
  DataCard,
  EmptyState,
} from '@/components/app/DataTable'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { toApiError } from '@/api/errors'

import {
  useCdssResults,
  useRunCdss,
  useRunCdssFromDicom,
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

  const [seriesUid, setSeriesUid] = useState('')
  const [sequences, setSequences] = useState('')
  const [formError, setFormError] = useState('')

  const results = useCdssResults(orderId)
  const run = useRunCdss(orderId)
  const runFromDicom = useRunCdssFromDicom(orderId)
  const dicomStudies = useDicomStudies({ orderId }, Boolean(orderId))
  const linkedStudy = dicomStudies.data?.[0]

  async function handleRunFromDicom() {
    setFormError('')
    try {
      await runFromDicom.mutateAsync()
    } catch (error) {
      setFormError(toApiError(error).message)
    }
  }

  async function handleRun(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')

    const availableSequences = sequences
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)

    if (!seriesUid.trim()) {
      setFormError('Enter a series UID.')
      return
    }

    if (availableSequences.length === 0) {
      setFormError('Enter at least one sequence.')
      return
    }

    try {
      await run.mutateAsync({
        seriesUid: seriesUid.trim(),
        availableSequences,
      })

      setSequences('')
    } catch (error) {
      setFormError(toApiError(error).message)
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

      {linkedStudy && (
        <DataCard title="Linked DICOM study (auto-detected sequences)">
          <div className="space-y-3 p-5 text-sm">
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
            {runFromDicom.isError && (
              <p role="alert" className="text-sm text-destructive">
                {toApiError(runFromDicom.error).message}
              </p>
            )}
          </div>
        </DataCard>
      )}

      <DataCard title="Run MRI protocol verification">

        <form
          onSubmit={handleRun}
          className="space-y-4 p-5"
        >

          <label className="block space-y-2 text-sm">
            Series Instance UID

            <Input
              value={seriesUid}
              onChange={e => setSeriesUid(e.target.value)}
              placeholder="Enter series UID"
              maxLength={128}
            />
          </label>

          <label className="block space-y-2 text-sm">
            Available MRI sequences

            <Textarea
              value={sequences}
              onChange={e => setSequences(e.target.value)}
              placeholder="Example: T1, T2, FLAIR, DWI"
            />
          </label>

          <p className="text-xs text-muted-foreground">
            Temporary manual input until automatic DICOM
            sequence extraction is integrated.
          </p>

          {(formError || run.isError) && (
            <p role="alert" className="text-sm text-destructive">
              {formError || toApiError(run.error).message}
            </p>
          )}

          <Button
            type="submit"
            disabled={run.isPending}
          >
            {run.isPending
              ? 'Checking protocol...'
              : 'Run CDSS-A'}
          </Button>

        </form>

      </DataCard>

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
