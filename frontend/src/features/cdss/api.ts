
import {
    useMutation,
    useQuery,
    useQueryClient,
  } from '@tanstack/react-query'
  
  import { api } from '@/api/client'
  
  // =====================================================
  // TYPES
  // =====================================================
  
  export type ClinicianDecision =
    | 'ACCEPT'
    | 'MODIFY'
    | 'REJECT'
  
  export interface CdssReview {
    id: string
    resultId: string
    staffId: string
    decision: ClinicianDecision
    notes: string | null
    createdAt: string
  }
  
  export interface TumourBestSlice {
    instanceNumber?: number
    sliceIndex?: number
    predictedClass?: string
    confidence?: number
  }

  export interface CdssOutput {
    indicationCategory?: string
    mandatorySequences?: string[]
    recommendedSequences?: string[]
    availableSequences?: string[]
    missingRecommendedSequences?: string[]
    warning?: string
    assistiveOnly?: boolean
    requiresClinicianReview?: boolean
    predictedClass?: string
    confidence?: number
    classProbabilities?: Record<string, number>
    inputMode?: string
    slicesEvaluated?: number
    totalSlices?: number
    bestSlice?: TumourBestSlice
    sequenceType?: string
    seriesDescription?: string
  
    [key: string]: unknown
  }
  
  export interface CdssResult {
    id: string
    orderId: string
    seriesUid: string
    type: string
    modelVersion: string
    protocolVerified: boolean
    missingSequences: string[]
    output: CdssOutput
    createdAt: string
    reviews: CdssReview[]
  }
  
  export interface RunCdssRequest {
    seriesUid: string
    availableSequences: string[]
  }
  
  export interface ReviewRequest {
    decision: ClinicianDecision
    notes?: string
  }
  
  // =====================================================
  // CDSS-A: MRI PROTOCOL VERIFICATION
  // =====================================================
  
  async function fetchCdssResults(
    orderId: string
  ): Promise<CdssResult[]> {
    const response = await api.get<CdssResult[]>(
      `/api/mri-orders/${encodeURIComponent(orderId)}/cdss`
    )
  
    return response.data.map(result => ({
      ...result,
      reviews: result.reviews ?? [],
      missingSequences: result.missingSequences ?? [],
      output: result.output ?? {},
    }))
  }
  
  export function useCdssResults(orderId: string) {
    return useQuery({
      queryKey: ['cdss-results', orderId],
      queryFn: () => fetchCdssResults(orderId),
      enabled: Boolean(orderId),
    })
  }
  
  async function runCdss(
    orderId: string,
    request: RunCdssRequest
  ): Promise<CdssResult> {
    const response = await api.post<CdssResult>(
      `/api/mri-orders/${encodeURIComponent(orderId)}/cdss/run`,
      request
    )
  
    return {
      ...response.data,
      reviews: response.data.reviews ?? [],
      missingSequences: response.data.missingSequences ?? [],
      output: response.data.output ?? {},
    }
  }
  
  export function useRunCdss(orderId: string) {
    const queryClient = useQueryClient()
  
    return useMutation({
      mutationFn: (request: RunCdssRequest) =>
        runCdss(orderId, request),
  
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: ['cdss-results', orderId],
        })
      },
    })
  }

  async function runCdssFromDicom(orderId: string): Promise<CdssResult> {
    const response = await api.post<CdssResult>(
      `/api/mri-orders/${encodeURIComponent(orderId)}/cdss/run-from-dicom`
    )
    return {
      ...response.data,
      reviews: response.data.reviews ?? [],
      missingSequences: response.data.missingSequences ?? [],
      output: response.data.output ?? {},
    }
  }

  export function useRunCdssFromDicom(orderId: string) {
    const queryClient = useQueryClient()
    return useMutation({
      mutationFn: () => runCdssFromDicom(orderId),
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: ['cdss-results', orderId],
        })
      },
    })
  }

  async function runTumourTriageOnOrder(
    orderId: string,
    params?: { seriesId?: string; instanceId?: string }
  ): Promise<CdssResult> {
    const response = await api.post<CdssResult>(
      `/api/mri-orders/${encodeURIComponent(orderId)}/cdss/tumour-triage`,
      null,
      { params }
    )
    return {
      ...response.data,
      reviews: response.data.reviews ?? [],
      missingSequences: response.data.missingSequences ?? [],
      output: response.data.output ?? {},
    }
  }

  export function useRunTumourTriageOnOrder(orderId: string) {
    const queryClient = useQueryClient()
    return useMutation({
      mutationFn: (params?: { seriesId?: string; instanceId?: string }) =>
        runTumourTriageOnOrder(orderId, params),
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: ['cdss-results', orderId],
        })
      },
    })
  }
  
  // =====================================================
  // CDSS-A: CLINICIAN REVIEW
  // =====================================================
  
  async function reviewCdss(
    resultId: string,
    request: ReviewRequest
  ): Promise<CdssReview> {
    const response = await api.post<CdssReview>(
      `/api/cdss/results/${encodeURIComponent(resultId)}/review`,
      request
    )
  
    return response.data
  }
  
  export function useReviewCdss(orderId: string) {
    const queryClient = useQueryClient()
  
    return useMutation({
      mutationFn: ({
        resultId,
        request,
      }: {
        resultId: string
        request: ReviewRequest
      }) => reviewCdss(resultId, request),
  
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: ['cdss-results', orderId],
        })
      },
    })
  }
  
  // =====================================================
  // CDSS-B: IMAGE CLASSIFICATION
  // =====================================================
  
  export interface TumourDemoResult {
    predictedClass: string
    confidence: number
    classProbabilities: Record<string, number>
    modelVersion: string
    assistiveOnly: boolean
    requiresClinicianReview: boolean
    inputMode?: string
    slicesEvaluated?: number
    totalSlices?: number
    bestSlice?: TumourBestSlice
    seriesId?: string
    sequenceType?: string
    orderId?: string
    cdssResultId?: string
  }
  
  export async function classifyDemoImage(
    file: File
  ): Promise<TumourDemoResult> {
    const formData = new FormData()
    formData.append('file', file, file.name)
  
    const response = await api.post<TumourDemoResult>(
      '/api/cdss/demo/classify',
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    )
  
    return response.data
  }

  export async function classifyDicomFiles(
    files: File[]
  ): Promise<TumourDemoResult> {
    const formData = new FormData()
    for (const file of files) {
      formData.append('files', file, file.name)
    }

    const response = await api.post<TumourDemoResult>(
      '/api/cdss/demo/classify-dicom',
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    )

    return response.data
  }

  export async function classifyDicomSeries(
    seriesId: string,
    instanceId?: string
  ): Promise<TumourDemoResult> {
    const response = await api.post<TumourDemoResult>(
      `/api/dicom/series/${encodeURIComponent(seriesId)}/cdss/tumour-triage`,
      null,
      {
        params: instanceId ? { instanceId } : undefined,
      }
    )
    return response.data
  }
  