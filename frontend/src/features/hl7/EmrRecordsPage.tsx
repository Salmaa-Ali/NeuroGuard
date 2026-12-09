import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { PageHeader } from '@/components/app/PageHeader'
import { DataCard, EmptyState, TableSkeleton, td, th } from '@/components/app/DataTable'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toApiError } from '@/api/errors'
import { usePatients } from '@/features/patients/api'
import { cn } from '@/lib/utils'
import { getEmrPatientRecord } from './api'

function formatHl7Time(raw: string | null | undefined): string {
  if (!raw) return '—'
  if (/^\d{14}$/.test(raw)) {
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)} ${raw.slice(8, 10)}:${raw.slice(10, 12)}`
  }
  if (/^\d{8}$/.test(raw)) {
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`
  }
  return raw
}

export function EmrRecordsPage() {
  const [patientFilter, setPatientFilter] = useState('')
  const [selectedPatientNumber, setSelectedPatientNumber] = useState('')

  const patientsQuery = usePatients(patientFilter, 0, 100)

  const emrQuery = useQuery({
    queryKey: ['emr-patient', selectedPatientNumber],
    queryFn: () => getEmrPatientRecord(selectedPatientNumber),
    enabled: Boolean(selectedPatientNumber),
    retry: false,
  })

  return (
    <>
      <PageHeader
        eyebrow="Interoperability"
        title="EMR records"
        description="View a patient's synced demographics, appointments, and MRI orders from the external hospital EMR."
        actions={
          selectedPatientNumber ? (
            <Button
              variant="outline"
              onClick={() => emrQuery.refetch()}
              disabled={emrQuery.isFetching}
            >
              <RefreshCw className="h-4 w-4" />
              Refresh EMR
            </Button>
          ) : null
        }
      />

      <div className="mb-6 rounded-2xl border border-border bg-card p-5 shadow-card">
        <div className="grid gap-3 sm:grid-cols-[240px_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="emr-pfilter">Filter patients</Label>
            <Input
              id="emr-pfilter"
              placeholder="Search patient # or name…"
              value={patientFilter}
              onChange={(e) => setPatientFilter(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="emr-pselect">Select patient (by patient number)</Label>
            <select
              id="emr-pselect"
              value={selectedPatientNumber}
              onChange={(e) => setSelectedPatientNumber(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="">
                {patientsQuery.isLoading ? 'Loading patients…' : 'Choose a patient…'}
              </option>
              {(patientsQuery.data?.content ?? []).map((p) => (
                <option key={p.id} value={p.patientNumber}>
                  {p.patientNumber} — {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {emrQuery.data && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">{emrQuery.data.fullName}</span>
              <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
                {emrQuery.data.patientNumber}
              </span>
              <span className="text-xs text-muted-foreground">
                DOB: {formatHl7Time(emrQuery.data.dateOfBirth)}
              </span>
              <span className="text-xs text-muted-foreground">
                Phone: {emrQuery.data.phone ?? '—'}
              </span>
              <span className="text-xs text-muted-foreground">
                Class: {emrQuery.data.patientClass} (Outpatient)
              </span>
            </div>
            <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              Synced via HL7 v2.5.1
            </span>
          </div>
        )}
      </div>

      {!selectedPatientNumber ? (
        <DataCard title="EMR patient record">
          <EmptyState text="Select a patient above to load their synced record from the EMR simulator." />
        </DataCard>
      ) : emrQuery.isLoading ? (
        <DataCard title="EMR patient record">
          <TableSkeleton />
        </DataCard>
      ) : emrQuery.error ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {toApiError(emrQuery.error).message ||
            'No HL7 record found in the EMR for this patient yet.'}
        </div>
      ) : emrQuery.data ? (
        <div className="space-y-6">
          <DataCard title={`Appointments (${emrQuery.data.appointments.length})`}>
            {emrQuery.data.appointments.length === 0 ? (
              <EmptyState text="No appointments synced to the EMR for this patient yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-muted/40">
                    <tr>
                      <th className={th}>Reason</th>
                      <th className={th}>Scheduled time</th>
                      <th className={th}>Duration</th>
                      <th className={th}>Clinician</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {emrQuery.data.appointments.map((a, idx) => (
                      <tr key={idx} className="transition-colors hover:bg-muted/30">
                        <td className={cn(td, 'font-medium')}>{a.reason || 'Visit'}</td>
                        <td className={td}>{formatHl7Time(a.scheduled_time)}</td>
                        <td className={td}>{a.duration_minutes ? `${a.duration_minutes} min` : '—'}</td>
                        <td className={td}>{a.staff_name || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </DataCard>

          <DataCard title={`MRI orders (${emrQuery.data.orders.length})`}>
            {emrQuery.data.orders.length === 0 ? (
              <EmptyState text="No MRI orders synced to the EMR for this patient yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-muted/40">
                    <tr>
                      <th className={th}>Accession #</th>
                      <th className={th}>Procedure</th>
                      <th className={th}>Clinical indication</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {emrQuery.data.orders.map((o, idx) => (
                      <tr key={idx} className="transition-colors hover:bg-muted/30">
                        <td className={cn(td, 'font-mono text-xs font-semibold text-primary')}>
                          {o.accession_number || '—'}
                        </td>
                        <td className={cn(td, 'font-mono text-xs text-muted-foreground')}>
                          {o.procedure_code || 'MRI_BRAIN'}
                        </td>
                        <td className={td}>{o.indication || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </DataCard>

          <DataCard title={`Radiology reports (${emrQuery.data.reports.length})`}>
            {emrQuery.data.reports.length === 0 ? (
              <EmptyState text="No radiology reports synced to the EMR for this patient yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-muted/40">
                    <tr>
                      <th className={th}>Accession #</th>
                      <th className={th}>Radiologist</th>
                      <th className={th}>ICD-10</th>
                      <th className={th}>Findings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {emrQuery.data.reports.map((r, idx) => (
                      <tr key={idx} className="transition-colors hover:bg-muted/30">
                        <td className={cn(td, 'font-mono text-xs font-semibold text-primary')}>
                          {r.accession_number || '—'}
                        </td>
                        <td className={td}>{r.radiologist || '—'}</td>
                        <td className={cn(td, 'font-mono text-xs text-muted-foreground')}>
                          {r.icd10_code || '—'}
                        </td>
                        <td className={cn(td, 'whitespace-pre-wrap')}>{r.findings || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </DataCard>
        </div>
      ) : null}
    </>
  )
}