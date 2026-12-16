import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Flag } from 'lucide-react'
import { toApiError } from '@/api/errors'
import type { QualityIssue } from '@/api/types'
import { DataCard, EmptyState, TableSkeleton } from '@/components/app/DataTable'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useOpenQualityIssue, useQualityIssues, useUpdateQualityIssue } from './api'

const STATUS_LABEL = { OPEN: 'Open', IN_REVIEW: 'In review', RESOLVED: 'Resolved' } as const

const textarea = 'w-full rounded-md border border-input bg-card px-3 py-2 text-sm'

/** Neurologist or radiologist, from a study: tells the biomedical engineer something looks wrong. */
export function ReportQualityIssue({
  scannerId,
  studyId,
}: {
  scannerId: string
  studyId?: string
}) {
  const [open, setOpen] = useState(false)
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const report = useOpenQualityIssue()

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!description.trim()) {
      setError('Describe the problem')
      return
    }
    try {
      await report.mutateAsync({ scannerId, studyId, description })
      toast.success('Sent to the biomedical engineer')
      setDescription('')
      setError(null)
      setOpen(false)
    } catch (err) {
      setError(toApiError(err).message)
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" className="w-full" onClick={() => setOpen(true)}>
        <Flag className="h-3.5 w-3.5" />
        Report quality issue
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report image quality issue</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} noValidate className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="font-medium">What did you see?</span>
              <textarea
                className={textarea}
                rows={4}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="text-red-600">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={report.isPending}>
                Send
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Issues reported against one scanner; the biomedical engineer moves them to In review and Resolved. */
export function QualityIssueList({
  scannerId,
  canWrite,
}: {
  scannerId: string
  canWrite: boolean
}) {
  const issues = useQualityIssues(scannerId)
  const update = useUpdateQualityIssue()
  const [resolving, setResolving] = useState<QualityIssue | null>(null)

  async function startReview(issue: QualityIssue) {
    try {
      await update.mutateAsync({ id: issue.id, status: 'IN_REVIEW' })
      toast.success('Marked as in review')
    } catch (err) {
      toast.error(toApiError(err).message || 'Failed to update')
    }
  }

  return (
    <DataCard title="Quality issues">
      {issues.isPending ? (
        <TableSkeleton />
      ) : issues.isError ? (
        <div className="p-5">
          <ErrorState error={issues.error} onRetry={() => issues.refetch()} />
        </div>
      ) : issues.data.length === 0 ? (
        <EmptyState text="No quality issues reported for this scanner." />
      ) : (
        <ul className="divide-y divide-border">
          {issues.data.map((i) => (
            <li
              key={i.id}
              className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium">{i.description}</p>
                <p className="text-xs text-muted-foreground">
                  {STATUS_LABEL[i.status]} · reported by {i.openedByName} on{' '}
                  {new Date(i.openedAt).toLocaleDateString()}
                </p>
                {i.status === 'RESOLVED' && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {i.confirmedFault ? 'Confirmed scanner fault' : 'Not a scanner fault'} ·{' '}
                    {i.resolutionNote} ({i.resolvedByName})
                  </p>
                )}
              </div>
              {canWrite && i.status !== 'RESOLVED' && (
                <div className="flex gap-2">
                  {i.status === 'OPEN' && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={update.isPending}
                      onClick={() => startReview(i)}
                    >
                      Start review
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setResolving(i)}>
                    Resolve
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={resolving !== null} onOpenChange={(o) => !o && setResolving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolve quality issue</DialogTitle>
          </DialogHeader>
          {resolving && <ResolveForm issue={resolving} onDone={() => setResolving(null)} />}
        </DialogContent>
      </Dialog>
    </DataCard>
  )
}

function ResolveForm({ issue, onDone }: { issue: QualityIssue; onDone: () => void }) {
  const update = useUpdateQualityIssue()
  const [note, setNote] = useState('')
  const [fault, setFault] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!note.trim()) {
      setError('A resolution note is required')
      return
    }
    try {
      await update.mutateAsync({
        id: issue.id,
        status: 'RESOLVED',
        resolutionNote: note,
        confirmedFault: fault,
      })
      toast.success('Quality issue resolved')
      onDone()
    } catch (err) {
      setError(toApiError(err).message)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3 text-sm">
      <p className="text-muted-foreground">{issue.description}</p>
      <label className="block space-y-1">
        <span className="font-medium">Resolution note</span>
        <textarea
          className={textarea}
          rows={3}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={fault} onChange={(e) => setFault(e.target.checked)} />
        Confirmed scanner fault (counts in the failure history of the EM number)
      </label>
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={update.isPending}>
          Resolve
        </Button>
      </div>
    </form>
  )
}
