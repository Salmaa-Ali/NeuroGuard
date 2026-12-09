import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'

import {
  classifyDemoImage,
  classifyDicomFiles,
  classifyDicomSeries,
  type TumourDemoResult,
} from './api'
import { useDicomStudies } from '../imaging/api'
import { toApiError } from '@/api/errors'
import { PageHeader } from '@/components/app/PageHeader'
import { DataCard } from '@/components/app/DataTable'
import { Button } from '@/components/ui/button'

function isImageFile(file: File): boolean {
  const lower = file.name.toLowerCase()
  return (
    file.type === 'image/png' ||
    file.type === 'image/jpeg' ||
    file.type === 'image/jpg' ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg')
  )
}

function TriageResultCard({ result }: { result: TumourDemoResult }) {
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">CDSS-B Tumour Triage output</h3>
        {result.inputMode && (
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
            {result.inputMode}
          </span>
        )}
      </div>

      <p>
        Predicted class: <strong>{result.predictedClass}</strong>
      </p>

      <p>Model confidence: {(result.confidence * 100).toFixed(2)}%</p>

      <p className="text-sm text-muted-foreground">Model: {result.modelVersion}</p>

      {result.slicesEvaluated != null && (
        <p className="text-sm text-muted-foreground">
          Slices evaluated: {result.slicesEvaluated} / {result.totalSlices ?? result.slicesEvaluated}
          {result.bestSlice?.instanceNumber != null
            ? ` (peak slice #${result.bestSlice.instanceNumber}: ${result.bestSlice.predictedClass} at ${((result.bestSlice.confidence ?? 0) * 100).toFixed(1)}%)`
            : ''}
        </p>
      )}

      <h4 className="font-medium">Class probabilities</h4>

      {Object.entries(result.classProbabilities).map(([name, value]) => (
        <div key={name} className="flex justify-between text-sm">
          <span>{name}</span>
          <span>{(value * 100).toFixed(2)}%</span>
        </div>
      ))}

      {result.orderId && (
        <div className="pt-1">
          <Link
            to={`/mri-orders/${encodeURIComponent(result.orderId)}/cdss`}
            className="text-sm font-medium text-primary underline"
          >
            View & review saved result on MRI Order CDSS page
          </Link>
        </div>
      )}

      <p className="text-sm text-amber-700">
        Assistive output only. This is not a diagnosis and must not be used for patient-care
        decisions without clinician review.
      </p>
    </div>
  )
}

export function TumourTriagePage() {
  const [files, setFiles] = useState<File[]>([])
  const [selectedStudyId, setSelectedStudyId] = useState('')
  const [selectedSeriesId, setSelectedSeriesId] = useState('')

  const studiesQuery = useDicomStudies()
  const studies = studiesQuery.data ?? []

  useEffect(() => {
    if (!selectedStudyId && studies.length > 0) {
      setSelectedStudyId(studies[0].id)
      setSelectedSeriesId(studies[0].series[0]?.id ?? '')
    }
  }, [studies, selectedStudyId])

  const activeStudy = studies.find((s) => s.id === selectedStudyId) ?? studies[0]
  const activeSeriesList = activeStudy?.series ?? []

  useEffect(() => {
    if (activeSeriesList.length > 0 && !activeSeriesList.some((s) => s.id === selectedSeriesId)) {
      setSelectedSeriesId(activeSeriesList[0].id)
    }
  }, [activeSeriesList, selectedSeriesId])

  const seriesMutation = useMutation({
    mutationFn: (seriesId: string) => classifyDicomSeries(seriesId),
  })

  const uploadMutation = useMutation({
    mutationFn: async (selectedFiles: File[]) => {
      if (selectedFiles.length === 1 && isImageFile(selectedFiles[0])) {
        return classifyDemoImage(selectedFiles[0])
      }
      return classifyDicomFiles(selectedFiles)
    },
  })

  function submitSeries(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedSeriesId) return
    uploadMutation.reset()
    seriesMutation.mutate(selectedSeriesId)
  }

  function submitFiles(e: React.FormEvent) {
    e.preventDefault()
    if (files.length === 0) return
    seriesMutation.reset()
    uploadMutation.mutate(files)
  }

  const activeResult = seriesMutation.data ?? uploadMutation.data
  const activeError = seriesMutation.error ?? uploadMutation.error

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Clinical decision support"
        title="CDSS-B Tumour Triage"
        description="Run ResNet50 brain MRI tumour classification on stored DICOM studies or uploaded DICOM / 2D MRI files."
      />

      <DataCard title="Run CDSS-B on verified DICOM study">
        <form className="space-y-4 p-5" onSubmit={submitSeries}>
          {studiesQuery.isPending ? (
            <p className="text-sm text-muted-foreground">Loading verified DICOM studies...</p>
          ) : studies.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <p className="text-muted-foreground">
                No verified DICOM studies found yet. Upload a DICOM study first or upload DICOM files below.
              </p>
              <Link
                to="/dicom-upload"
                className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                Upload DICOM
              </Link>
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium">DICOM study</span>
                  <select
                    value={activeStudy?.id ?? ''}
                    onChange={(e) => {
                      const nextStudy = studies.find((s) => s.id === e.target.value)
                      setSelectedStudyId(e.target.value)
                      setSelectedSeriesId(nextStudy?.series[0]?.id ?? '')
                      seriesMutation.reset()
                    }}
                    className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    {studies.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.patientName || 'Unknown'} ({st.accessionNumber || st.studyDate || 'No accession'}) —{' '}
                        {st.studyDescription || 'Brain MRI'}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium">MRI series</span>
                  <select
                    value={selectedSeriesId}
                    onChange={(e) => {
                      setSelectedSeriesId(e.target.value)
                      seriesMutation.reset()
                    }}
                    className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    {activeSeriesList.map((sr) => (
                      <option key={sr.id} value={sr.id}>
                        #{sr.seriesNumber ?? '—'} · {sr.sequenceType} · {sr.seriesDescription || 'Untitled'} (
                        {sr.sliceCount} slices)
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <Button type="submit" disabled={!selectedSeriesId || seriesMutation.isPending}>
                {seriesMutation.isPending ? 'Analyzing DICOM series...' : 'Run CDSS-B on DICOM series'}
              </Button>
            </>
          )}
        </form>
      </DataCard>

      <DataCard title="Or upload DICOM (.dcm / .zip) or 2D MRI image (PNG/JPEG)">
        <form className="space-y-4 p-5" onSubmit={submitFiles}>
          <label className="block space-y-2 text-sm">
            Upload DICOM slices (.dcm / .zip) or a 2D MRI image (PNG/JPEG)
            <input
              type="file"
              multiple
              accept=".dcm,.zip,application/dicom,application/zip,image/png,image/jpeg"
              onChange={(e) => {
                setFiles(Array.from(e.target.files ?? []))
                uploadMutation.reset()
              }}
              className="block w-full text-sm"
            />
          </label>

          <Button type="submit" disabled={files.length === 0 || uploadMutation.isPending}>
            {uploadMutation.isPending ? 'Processing...' : 'Run CDSS-B demo'}
          </Button>
        </form>
      </DataCard>

      {activeError && (
        <p role="alert" className="text-sm text-destructive">
          {toApiError(activeError).message}
        </p>
      )}

      {activeResult && <TriageResultCard result={activeResult} />}
    </div>
  )
}
