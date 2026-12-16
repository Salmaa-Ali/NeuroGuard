import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { toApiError } from '@/api/errors'
import { ACCESS, isAllowed } from '@/auth/access'
import { useAuth } from '@/auth/context'
import { DataCard, EmptyState } from '@/components/app/DataTable'
import { PageHeader } from '@/components/app/PageHeader'
import { Input } from '@/components/ui/input'

import { useDicomStudies, type DicomSeriesRecord, type DicomStudyRecord } from './api'
import { findPriorStudy, formatStudyDate } from './viewer/compareStudy'

function sequenceBadgeClass(seq: string) {
  switch (seq) {
    case 'T1':
    case 'T1(3D)':
      return 'bg-blue-100 text-blue-800'
    case 'T1+C':
      return 'bg-purple-100 text-purple-800'
    case 'T2':
      return 'bg-emerald-100 text-emerald-800'
    case 'FLAIR':
      return 'bg-amber-100 text-amber-800'
    case 'DWI':
      return 'bg-rose-100 text-rose-800'
    default:
      return 'bg-slate-100 text-slate-800'
  }
}

function SeriesTable({
  study,
  series,
  allowViewer,
}: {
  study: DicomStudyRecord
  series: DicomSeriesRecord[]
  allowViewer: boolean
}) {
  if (series.length === 0) {
    return <p className="text-sm text-muted-foreground">No series found in this study.</p>
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-3 py-2">#</th>
            <th className="px-3 py-2">Sequence</th>
            <th className="px-3 py-2">Series description</th>
            <th className="px-3 py-2">Slices</th>
            <th className="px-3 py-2">Thickness</th>
            <th className="px-3 py-2">TR / TE (ms)</th>
            {allowViewer && <th className="px-3 py-2 text-right">Action</th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {series.map((s) => (
            <tr key={s.id} className="hover:bg-muted/30">
              <td className="px-3 py-2 font-mono text-xs">{s.seriesNumber ?? '—'}</td>
              <td className="px-3 py-2">
                <span
                  className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${sequenceBadgeClass(s.sequenceType)}`}
                >
                  {s.sequenceType}
                </span>
              </td>
              <td className="px-3 py-2 font-medium">{s.seriesDescription || 'Untitled series'}</td>
              <td className="px-3 py-2">{s.sliceCount}</td>
              <td className="px-3 py-2">
                {s.sliceThickness != null ? `${s.sliceThickness} mm` : '—'}
              </td>
              <td className="px-3 py-2">
                {s.repetitionTime != null || s.echoTime != null
                  ? `${s.repetitionTime ?? '—'} / ${s.echoTime ?? '—'}`
                  : '—'}
              </td>
              {allowViewer && (
                <td className="px-3 py-2 text-right">
                  <Link
                    to={`/studies/${encodeURIComponent(study.studyInstanceUid)}/viewer?seriesId=${encodeURIComponent(s.id)}`}
                    className="inline-flex items-center justify-center rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
                  >
                    Open in viewer
                  </Link>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function StudiesPage({ patientMode = false }: { patientMode?: boolean }) {
  const { user } = useAuth()
  const canRunCdss = isAllowed(user, ACCESS.cdss)
  const [search, setSearch] = useState('')
  const studiesQuery = useDicomStudies(
    patientMode && user?.id ? { patientId: user.id } : undefined,
  )

  const filteredStudies = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = studiesQuery.data ?? []
    if (!q) return list
    return list.filter(
      (st) =>
        (st.patientName ?? '').toLowerCase().includes(q) ||
        (st.patientNumber ?? '').toLowerCase().includes(q) ||
        (st.accessionNumber ?? '').toLowerCase().includes(q) ||
        (st.studyDescription ?? '').toLowerCase().includes(q) ||
        st.series.some((s) => s.sequenceType.toLowerCase().includes(q))
    )
  }, [studiesQuery.data, search])

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Imaging"
        title={patientMode ? 'My MRI studies' : 'DICOM series browser'}
        description={
          patientMode
            ? 'View your verified MRI studies and open an image series.'
            : 'Browse verified MRI studies, inspect detected sequences (T1, T2, FLAIR, T1+C) and acquisition parameters, and open series in the viewer.'
        }
      />

      {!patientMode && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by patient name, patient #, accession #, or sequence..."
            className="max-w-md"
          />
        </div>
      )}

      <DataCard title={patientMode ? 'Your verified studies' : 'Available MRI studies'}>
        {studiesQuery.isPending ? (
          <p className="p-5 text-sm">Loading MRI studies...</p>
        ) : studiesQuery.isError ? (
          <EmptyState text={toApiError(studiesQuery.error).message} />
        ) : filteredStudies.length === 0 ? (
          <EmptyState text="No verified MRI studies match your filter." />
        ) : (
          <div className="space-y-5 p-5">
            {filteredStudies.map((study) => {
              // Search the full list, so a filter does not hide the patient's earlier study.
              const prior = patientMode ? undefined : findPriorStudy(studiesQuery.data ?? [], study)
              const firstSeries = study.series[0]
              return (
              <div key={study.id} className="space-y-4 rounded-xl border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    {!patientMode && (
                      <h3 className="text-base font-semibold">
                        {study.patientName || 'Unknown patient'}{' '}
                        {study.patientNumber ? (
                          <span className="text-sm font-normal text-muted-foreground">
                            ({study.patientNumber})
                          </span>
                        ) : null}
                      </h3>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Accession: {study.accessionNumber || '—'} · Study:{' '}
                      {study.studyDescription || 'Brain MRI'} · Date: {study.studyDate || '—'} ·{' '}
                      Scanner: {study.scannerName || 'Scanner unverified'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                      {study.patientMatchStatus}
                    </span>
                    {study.orderId && canRunCdss && (
                      <Link
                        to={`/mri-orders/${encodeURIComponent(study.orderId)}/cdss`}
                        className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
                      >
                        Run CDSS-A
                      </Link>
                    )}
                    {prior && firstSeries && (
                      <Link
                        to={`/studies/${encodeURIComponent(study.studyInstanceUid)}/viewer?seriesId=${encodeURIComponent(firstSeries.id)}&compare=1&compareStudy=${encodeURIComponent(prior.studyInstanceUid)}`}
                        title={`Open side by side with the study of ${formatStudyDate(prior.studyDate)}`}
                        className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
                      >
                        Compare with prior ({formatStudyDate(prior.studyDate)})
                      </Link>
                    )}
                  </div>
                </div>

                <SeriesTable study={study} series={study.series} allowViewer={!patientMode} />
              </div>
              )
            })}
          </div>
        )}
      </DataCard>
    </div>
  )
}
