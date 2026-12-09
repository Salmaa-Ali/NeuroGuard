import { api } from '../../api/client'

export type Hl7MessageStatus = 'PENDING' | 'SENT' | 'ACKNOWLEDGED' | 'FAILED'
export type Hl7MessageType = 'ADT_A04' | 'SIU_S12' | 'ORM_O01' | 'ORU_R01'

export interface Hl7Message {
  id: string
  messageControlId: string
  messageType: Hl7MessageType
  direction: 'OUTBOUND' | 'INBOUND'
  status: Hl7MessageStatus
  ackCode: string | null
  errorCode: string | null
  errorMessage: string | null
  rawMessage: string
  retryCount: number
  nextRetryAt: string | null
  patientId: string | null
  appointmentId: string | null
  orderId: string | null
  reportId: string | null
  createdAt: string
  updatedAt: string
}

export interface PageResponse<T> {
  content: T[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}

export interface EmrPatientRecord {
  patientNumber: string
  fullName: string
  dateOfBirth: string | null
  phone: string | null
  patientClass: string
  updatedAt: string
  appointments: Array<Record<string, string | null>>
  orders: Array<Record<string, string | null>>
  reports: Array<Record<string, string | null>>
}

export async function listHl7Messages(params: {
  status?: Hl7MessageStatus | ''
  messageType?: Hl7MessageType | ''
  page?: number
  size?: number
}): Promise<PageResponse<Hl7Message>> {
  const { data } = await api.get<PageResponse<Hl7Message>>('/api/admin/hl7-messages', {
    params: {
      status: params.status || undefined,
      messageType: params.messageType || undefined,
      page: params.page ?? 0,
      size: params.size ?? 20,
    },
  })
  return data
}

export async function retryHl7Message(id: string): Promise<Hl7Message> {
  const { data } = await api.post<Hl7Message>(`/api/admin/hl7-messages/${id}/retry`)
  return data
}

export async function getEmrPatientRecord(patientNumber: string): Promise<EmrPatientRecord> {
  const { data } = await api.get<EmrPatientRecord>(
    `/api/emr/patients/${encodeURIComponent(patientNumber.trim())}`,
  )
  return data
}