import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api/client'

export type ReportStatus = 'DRAFT' | 'SIGNED'

export interface RadiologyReport {
  id: string
  orderId: string
  accessionNumber: string
  indication: string | null
  patientId: string
  patientNumber: string
  patientName: string
  radiologistId: string
  radiologistName: string
  status: ReportStatus
  findings: string
  impression: string | null
  icd10Code: string | null
  signedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateReportInput {
  orderId: string
  findings: string
  impression?: string
  icd10Code?: string
}

export interface UpdateReportInput {
  findings: string
  impression?: string
  icd10Code?: string
}

export async function fetchReports(orderId?: string): Promise<RadiologyReport[]> {
  const { data } = await api.get<RadiologyReport[]>('/api/reports', {
    params: orderId ? { orderId } : undefined,
  })
  return data
}

export async function fetchPatientReports(patientId: string): Promise<RadiologyReport[]> {
  const { data } = await api.get<RadiologyReport[]>(
    `/api/patients/${encodeURIComponent(patientId)}/reports`,
  )
  return data
}

export async function createReport(input: CreateReportInput): Promise<RadiologyReport> {
  const { data } = await api.post<RadiologyReport>('/api/reports', input)
  return data
}

export async function updateReport(id: string, input: UpdateReportInput): Promise<RadiologyReport> {
  const { data } = await api.put<RadiologyReport>(`/api/reports/${encodeURIComponent(id)}`, input)
  return data
}

export async function signReport(id: string): Promise<RadiologyReport> {
  const { data } = await api.post<RadiologyReport>(`/api/reports/${encodeURIComponent(id)}/sign`)
  return data
}

export function useReports(orderId?: string) {
  return useQuery({
    queryKey: ['reports', orderId ?? null],
    queryFn: () => fetchReports(orderId),
  })
}

export function usePatientReports(patientId: string | undefined) {
  return useQuery({
    queryKey: ['patient-reports', patientId ?? null],
    queryFn: () => fetchPatientReports(patientId!),
    enabled: Boolean(patientId),
  })
}

export function useCreateReport() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: createReport,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['reports'] })
      void qc.invalidateQueries({ queryKey: ['mri-orders'] })
    },
  })
}

export function useUpdateReport() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateReportInput }) => updateReport(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['reports'] })
    },
  })
}

export function useSignReport() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: signReport,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['reports'] })
      void qc.invalidateQueries({ queryKey: ['mri-orders'] })
      void qc.invalidateQueries({ queryKey: ['emr-patient'] })
    },
  })
}
