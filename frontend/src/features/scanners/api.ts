import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api/client'
import type {
  Accessory,
  AccessoryInput,
  CalibrationDetail,
  CalibrationPage,
  IntervalSuggestion,
  QualityIssue,
  QualityIssueStatus,
  TrendPoint,
  QaOverview,
  QaStatus,
  QaSummary,
  QaTest,
  QaTestInput,
  RecordCalibrationInput,
  ScannerDetail,
  ScannerInput,
  ScannerPage,
  ScannerStatus,
} from '@/api/types'

export interface ScannerQuery {
  page: number
  size: number
  status?: ScannerStatus
  qaStatus?: QaStatus
}

const KEY = ['scanners'] as const

// ---- reads ----

export function useScanners(query: ScannerQuery) {
  return useQuery({
    queryKey: [...KEY, 'list', query],
    queryFn: async () => (await api.get<ScannerPage>('/api/scanners', { params: query })).data,
    placeholderData: keepPreviousData,
    retry: false,
  })
}

export function useScanner(id: string) {
  return useQuery({
    queryKey: [...KEY, 'detail', id],
    queryFn: async () => (await api.get<ScannerDetail>(`/api/scanners/${id}`)).data,
    retry: false,
  })
}

export function useCalibrationHistory(scannerId: string, page: number, size = 20) {
  return useQuery({
    queryKey: [...KEY, 'history', scannerId, page, size],
    queryFn: async () =>
      (
        await api.get<CalibrationPage>(`/api/scanners/${scannerId}/calibrations`, {
          params: { page, size },
        })
      ).data,
    placeholderData: keepPreviousData,
    retry: false,
  })
}

export function useCalibration(sessionId: string | null) {
  return useQuery({
    queryKey: [...KEY, 'session', sessionId],
    queryFn: async () => (await api.get<CalibrationDetail>(`/api/calibrations/${sessionId}`)).data,
    enabled: sessionId !== null,
    retry: false,
  })
}

/** Compact read-only status used by <ScannerQaPanel> (and the Phase 3 viewer). */
export function useQaSummary(scannerId: string, asOf?: string | null) {
  return useQuery({
    queryKey: [...KEY, 'qa-summary', scannerId, asOf ?? 'today'],
    queryFn: async () =>
      (
        await api.get<QaSummary>(`/api/scanners/${scannerId}/qa-summary`, {
          params: asOf ? { asOf } : undefined,
        })
      ).data,
    retry: false,
  })
}

export function useQaOverview() {
  return useQuery({
    queryKey: [...KEY, 'overview'],
    queryFn: async () => (await api.get<QaOverview>('/api/scanners/qa-overview')).data,
    retry: false,
  })
}

export function useQaTests(activeOnly = false) {
  return useQuery({
    queryKey: ['qa-tests', activeOnly],
    queryFn: async () =>
      (await api.get<QaTest[]>('/api/qa-tests', { params: { activeOnly } })).data,
    retry: false,
  })
}

export function useTrend(scannerId: string, qaTestId: string) {
  return useQuery({
    queryKey: [...KEY, 'trend', scannerId, qaTestId],
    queryFn: async () =>
      (await api.get<TrendPoint[]>(`/api/scanners/${scannerId}/trend`, { params: { qaTestId } }))
        .data,
    enabled: qaTestId !== '',
    retry: false,
  })
}

export function useIntervalSuggestion(scannerId: string) {
  return useQuery({
    queryKey: [...KEY, 'suggestion', scannerId],
    queryFn: async () =>
      (await api.get<IntervalSuggestion>(`/api/scanners/${scannerId}/interval-suggestion`)).data,
    retry: false,
  })
}

export function useQualityIssues(scannerId: string) {
  return useQuery({
    queryKey: [...KEY, 'issues', scannerId],
    queryFn: async () =>
      (await api.get<QualityIssue[]>('/api/quality-issues', { params: { scannerId } })).data,
    retry: false,
  })
}

/** Every unresolved issue, across all scanners. */
export function useOpenIssues() {
  return useQuery({
    queryKey: [...KEY, 'issues', 'unresolved'],
    queryFn: async () => (await api.get<QualityIssue[]>('/api/quality-issues')).data,
    retry: false,
  })
}

export function useOpenQualityIssue() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: async (input: { scannerId: string; studyId?: string; description: string }) =>
      (await api.post<QualityIssue>('/api/quality-issues', input)).data,
    onSuccess: invalidate,
  })
}

export function useUpdateQualityIssue() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: async ({
      id,
      ...input
    }: {
      id: string
      status: QualityIssueStatus
      resolutionNote?: string
      confirmedFault?: boolean
    }) => (await api.patch<QualityIssue>(`/api/quality-issues/${id}`, input)).data,
    onSuccess: invalidate,
  })
}

/** Manual link between a DICOM study and a scanner (MRI technologist or radiologist). */
export function useAssignScanner(studyId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (scannerId: string | null) => {
      await api.put(`/api/dicom/studies/${studyId}/scanner`, { scannerId })
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dicom-study-uid'] }),
        queryClient.invalidateQueries({ queryKey: ['dicom-studies'] }),
      ]),
  })
}

// ---- writes (biomedical engineer) ----

function useInvalidate() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: KEY })
}

export function useCreateScanner() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: async (input: ScannerInput) =>
      (await api.post<ScannerDetail>('/api/scanners', input)).data,
    onSuccess: invalidate,
  })
}

export function useUpdateScanner(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: async (input: ScannerInput) =>
      (await api.put<ScannerDetail>(`/api/scanners/${id}`, input)).data,
    onSuccess: invalidate,
  })
}

export function useChangeScannerStatus(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: async (status: ScannerStatus) =>
      (await api.patch<ScannerDetail>(`/api/scanners/${id}/status`, { status })).data,
    onSuccess: invalidate,
  })
}

export function useSaveAccessory(scannerId: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: AccessoryInput }) =>
      id
        ? (await api.put<Accessory>(`/api/scanners/${scannerId}/accessories/${id}`, input)).data
        : (await api.post<Accessory>(`/api/scanners/${scannerId}/accessories`, input)).data,
    onSuccess: invalidate,
  })
}

export function useDeleteAccessory(scannerId: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/api/scanners/${scannerId}/accessories/${id}`)
    },
    onSuccess: invalidate,
  })
}

export function useRecordCalibration(scannerId: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: async (input: RecordCalibrationInput) =>
      (await api.post<CalibrationDetail>(`/api/scanners/${scannerId}/calibrations`, input)).data,
    onSuccess: invalidate,
  })
}

export function useSaveQaTest() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: QaTestInput }) =>
      id
        ? (await api.put<QaTest>(`/api/qa-tests/${id}`, input)).data
        : (await api.post<QaTest>('/api/qa-tests', input)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['qa-tests'] }),
  })
}
