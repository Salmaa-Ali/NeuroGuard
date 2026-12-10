import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/app/PageHeader'
import { DataCard, EmptyState, TableSkeleton, td, th } from '@/components/app/DataTable'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toApiError } from '@/api/errors'
import { cn } from '@/lib/utils'
import {
  listHl7Messages,
  retryHl7Message,
  type Hl7Message,
  type Hl7MessageStatus,
  type Hl7MessageType,
} from './api'

const STATUS_BADGE: Record<Hl7MessageStatus, string> = {
  ACKNOWLEDGED: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  PENDING: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  SENT: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  FAILED: 'bg-destructive/10 text-destructive',
}

const EVENT_LABEL: Record<Hl7MessageType, string> = {
  ADT_A04: 'Patient registration',
  SIU_S12: 'Appointment booked',
  ORM_O01: 'MRI order created',
  ORU_R01: 'Radiology report',
}

function parseHl7Summary(msg: Hl7Message): {
  patientNumber: string | null
  patientName: string | null
  actor: string
} {
  const segments = msg.rawMessage.split(/\r\n|\r|\n/)
  let patientNumber: string | null = null
  let patientName: string | null = null
  let clinician: string | null = null

  for (const seg of segments) {
    const fields = seg.split('|')
    if (fields[0] === 'PID') {
      patientNumber = fields[3]?.split('^')[0] || null
      const nameParts = (fields[5] || '').split('^').filter(Boolean)
      if (nameParts.length >= 2) {
        patientName = `${nameParts[1] ?? ''} ${nameParts[0] ?? ''}`.trim()
      } else if (nameParts.length === 1) {
        patientName = nameParts[0] ?? null
      }
    } else if (fields[0] === 'AIP') {
      const staffParts = (fields[3] || '').split('^').filter(Boolean)
      if (staffParts.length >= 2) {
        clinician = `Dr. ${staffParts[1]} ${staffParts[0]}`
      } else if (staffParts.length === 1) {
        clinician = `Dr. ${staffParts[0]}`
      }
    }
  }

  let actor = 'System'
  if (msg.messageType === 'ADT_A04') actor = 'Patient registration'
  else if (msg.messageType === 'SIU_S12') actor = clinician || 'Neurologist'
  else if (msg.messageType === 'ORM_O01') actor = 'Neurologist'
  else if (msg.messageType === 'ORU_R01') actor = 'Radiologist'

  return { patientNumber, patientName, actor }
}

function formatDetails(msg: Hl7Message): string {
  if (msg.status === 'ACKNOWLEDGED') return 'Delivered to EMR'
  if (msg.status === 'PENDING') return 'Queued for delivery'
  if (msg.status === 'SENT') return 'Waiting for EMR acknowledgement'
  if (msg.errorCode === 'CONNECTION_ERROR') return 'EMR service unreachable'
  if (msg.errorCode === 'EMPTY_ACK') return 'EMR closed connection without reply'
  if (msg.errorCode?.startsWith('EMR_')) {
    return msg.errorMessage ? `EMR rejected: ${msg.errorMessage}` : 'Rejected by EMR'
  }
  return msg.errorMessage || 'Delivery failed'
}

export function Hl7MessagesPage() {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<Hl7MessageStatus | ''>('')
  const [messageType, setMessageType] = useState<Hl7MessageType | ''>('')
  const [page, setPage] = useState(0)
  const [selectedMsg, setSelectedMsg] = useState<Hl7Message | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['hl7-messages', status, messageType, page],
    queryFn: () => listHl7Messages({ status, messageType, page, size: 20 }),
  })

  const retryMutation = useMutation({
    mutationFn: retryHl7Message,
    onSuccess: (msg) => {
      toast.success(`Message ${msg.messageControlId}: ${msg.status}`)
      queryClient.invalidateQueries({ queryKey: ['hl7-messages'] })
    },
    onError: (err) => {
      toast.error(toApiError(err).message || 'Failed to retry HL7 message')
    },
  })

  return (
    <>
      <PageHeader
        eyebrow="Interoperability"
        title="HL7 messages"
        description="Outbound HL7 v2.5.1 messages sent to the external hospital EMR simulator over MLLP."
      />

      <DataCard
        title={`Messages${data ? ` (${data.totalElements})` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as Hl7MessageStatus | '')
                setPage(0)
              }}
              className="h-9 rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="">All statuses</option>
              <option value="ACKNOWLEDGED">Acknowledged</option>
              <option value="PENDING">Pending</option>
              <option value="SENT">Sent</option>
              <option value="FAILED">Failed</option>
            </select>

            <select
              aria-label="Filter by message type"
              value={messageType}
              onChange={(e) => {
                setMessageType(e.target.value as Hl7MessageType | '')
                setPage(0)
              }}
              className="h-9 rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="">All events</option>
              <option value="ADT_A04">Patient registration (ADT^A04)</option>
              <option value="SIU_S12">Appointment booked (SIU^S12)</option>
              <option value="ORM_O01">MRI order created (ORM^O01)</option>
              <option value="ORU_R01">Radiology report (ORU^R01)</option>
            </select>
          </div>
        }
      >
        {isLoading ? (
          <TableSkeleton />
        ) : error ? (
          <EmptyState text={toApiError(error).message || "Couldn't load HL7 messages."} />
        ) : (data?.content ?? []).length === 0 ? (
          <EmptyState text="No HL7 messages match the selected filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-muted/40">
                <tr>
                  <th className={th}>Event</th>
                  <th className={th}>Patient / Source</th>
                  <th className={th}>Status</th>
                  <th className={th}>Details</th>
                  <th className={th}>Retries</th>
                  <th className={th}>Created</th>
                  <th className={cn(th, 'text-right')}>Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data?.content ?? []).map((msg) => {
                  const info = parseHl7Summary(msg)
                  return (
                    <tr key={msg.id} className="transition-colors hover:bg-muted/30">
                      <td className={td}>
                        <p className="font-medium">{EVENT_LABEL[msg.messageType]}</p>
                        <p className="font-mono text-xs text-primary">
                          {msg.messageType.replace('_', '^')} · {msg.messageControlId}
                        </p>
                      </td>
                      <td className={td}>
                        <p className="font-medium">
                          {info.patientName || '—'}
                          {info.patientNumber && (
                            <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                              {info.patientNumber}
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">{info.actor}</p>
                      </td>
                      <td className={td}>
                        <span
                          className={cn(
                            'inline-flex rounded-md px-2 py-0.5 text-xs font-medium',
                            STATUS_BADGE[msg.status],
                          )}
                        >
                          {msg.status}
                        </span>
                      </td>
                      <td className={cn(td, 'text-xs text-muted-foreground')}>
                        {formatDetails(msg)}
                      </td>
                      <td className={td}>{msg.retryCount}</td>
                      <td className={cn(td, 'text-xs text-muted-foreground')}>
                        {new Date(msg.createdAt).toLocaleString()}
                      </td>
                      <td className={cn(td, 'text-right')}>
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setSelectedMsg(msg)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </Button>
                          {msg.status === 'FAILED' && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={retryMutation.isPending}
                              onClick={() => retryMutation.mutate(msg.id)}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Retry
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </DataCard>

      {data && data.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Page {data.page + 1} of {data.totalPages} ({data.totalElements} total)
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page + 1 >= data.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      <Dialog open={selectedMsg !== null} onOpenChange={(o) => !o && setSelectedMsg(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {selectedMsg ? EVENT_LABEL[selectedMsg.messageType] : 'HL7 message'}
            </DialogTitle>
            <DialogDescription>
              {selectedMsg
                ? `${selectedMsg.messageType.replace('_', '^')} · Control ID: ${selectedMsg.messageControlId}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {selectedMsg && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-muted-foreground">Status</p>
                  <p className="mt-0.5 font-medium">{selectedMsg.status}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Details</p>
                  <p className="mt-0.5">{formatDetails(selectedMsg)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">ACK code</p>
                  <p className="mt-0.5 font-mono">{selectedMsg.ackCode ?? '—'}</p>
                </div>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Raw HL7 v2.5.1 payload</p>
                <pre className="mt-1 max-h-64 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap break-all">
                  {selectedMsg.rawMessage.replace(/\r/g, '\n')}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
