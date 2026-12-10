import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { usePatient, useUpdateClinicalHistory, useUpdatePatientProfile } from '@/features/patients/api'
import type { PatientSummary } from '@/api/types'
import { isNotFound } from '@/api/errors'

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="px-4 py-3 sm:grid sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 whitespace-pre-line text-sm sm:col-span-2 sm:mt-0">{value || '—'}</dd>
    </div>
  )
}

function OwnProfileEditor({ patient }: { patient: PatientSummary }) {
  const [name, setName] = useState(patient.name)
  const [dateOfBirth, setDateOfBirth] = useState(patient.dateOfBirth)
  const [phone, setPhone] = useState(patient.phone ?? '')
  const [message, setMessage] = useState('')
  const update = useUpdatePatientProfile()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    try {
      await update.mutateAsync({
        patientId: patient.id,
        input: { name: name.trim(), dateOfBirth, phone: phone.trim() || null },
      })
      setMessage('Profile updated.')
    } catch {
      setMessage('Could not update your profile. Please review the details and try again.')
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-lg border border-border bg-card p-4">
      <h3 className="font-semibold">Edit personal details</h3>
      <label className="block space-y-1 text-sm">
        Name
        <Input required maxLength={255} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="block space-y-1 text-sm">
        Date of birth
        <Input
          required
          type="date"
          max={new Date().toISOString().slice(0, 10)}
          value={dateOfBirth}
          onChange={(event) => setDateOfBirth(event.target.value)}
        />
      </label>
      <label className="block space-y-1 text-sm">
        Phone
        <Input maxLength={50} value={phone} onChange={(event) => setPhone(event.target.value)} />
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? 'Saving...' : 'Save personal details'}
        </Button>
        {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      </div>
      <p className="text-xs text-muted-foreground">Email and patient number are managed by the clinic.</p>
    </form>
  )
}

function ClinicalHistoryEditor({ patient }: { patient: PatientSummary }) {
  const [history, setHistory] = useState(patient.neurologyHistory ?? '')
  const [message, setMessage] = useState('')
  const update = useUpdateClinicalHistory()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    try {
      await update.mutateAsync({
        patientId: patient.id,
        neurologyHistory: history.trim() || null,
      })
      setMessage('Clinical history updated.')
    } catch {
      setMessage('Could not update clinical history. Please try again.')
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-lg border border-border bg-card p-4">
      <h3 className="font-semibold">Update neurology history</h3>
      <Textarea
        rows={5}
        maxLength={5000}
        value={history}
        onChange={(event) => setHistory(event.target.value)}
        placeholder="Document relevant clinical history..."
      />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? 'Saving...' : 'Save clinical history'}
        </Button>
        {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      </div>
    </form>
  )
}

/** One patient. Database rules return the row only to the patient themself or allowed staff. */
export function PatientDetails({
  patientId,
  canEditOwnProfile = false,
  canEditClinicalHistory = false,
}: {
  patientId: string
  canEditOwnProfile?: boolean
  canEditClinicalHistory?: boolean
}) {
  const { data, isPending, error, refetch } = usePatient(patientId)

  if (isPending) return <p className="text-sm text-muted-foreground">Loading patient…</p>
  if (error) {
    if (isNotFound(error)) {
      return <p className="rounded-lg border border-border bg-card p-4 text-sm">Patient not found.</p>
    }
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
        {error instanceof Error ? error.message : 'Something went wrong.'}{' '}
        <button className="underline" onClick={() => void refetch()}>
          Retry
        </button>
      </div>
    )
  }
  if (!data) return <p className="rounded-lg border border-border bg-card p-4 text-sm">Patient not found.</p>

  return (
    <div>
      <dl className="divide-y divide-border rounded-lg border border-border bg-card shadow-card">
        <Field label="Name" value={data.name} />
        <Field label="Patient number" value={data.patientNumber} />
        <Field label="Email" value={data.email} />
        <Field label="Date of birth" value={data.dateOfBirth} />
        <Field label="Phone" value={data.phone} />
        <Field label="Neurology history" value={data.neurologyHistory} />
      </dl>
      {canEditOwnProfile && <OwnProfileEditor patient={data} />}
      {canEditClinicalHistory && <ClinicalHistoryEditor patient={data} />}
    </div>
  )
}
