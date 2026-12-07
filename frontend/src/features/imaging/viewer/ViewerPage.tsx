import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useDicomStudyByUid, useSeriesInstances } from '../api'

export function ViewerPage() {
  const { studyUid = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const studyQuery = useDicomStudyByUid(studyUid)

  const selectedSeriesId =
    searchParams.get('seriesId') ?? studyQuery.data?.series[0]?.id ?? ''
  const instancesQuery = useSeriesInstances(selectedSeriesId)

  const selectedSeries = studyQuery.data?.series.find((s) => s.id === selectedSeriesId)

  return (
    <div id="viewer-root" data-testid="viewer-container" className="flex h-[calc(100vh-8rem)] flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 text-sm">
        <div>
          <p className="font-semibold">
            {studyQuery.data
              ? `${studyQuery.data.patientName ?? 'Patient'} (${studyQuery.data.accessionNumber ?? 'No accession'}) — ${studyQuery.data.studyDescription ?? 'MRI Study'}`
              : `Study ${studyUid}`}
          </p>
          {selectedSeries && (
            <p className="text-xs text-muted-foreground">
              Series #{selectedSeries.seriesNumber ?? '—'}: {selectedSeries.seriesDescription || 'Untitled'} ({selectedSeries.sequenceType}) · {selectedSeries.sliceCount} slices
              {selectedSeries.sliceThickness != null ? ` · ${selectedSeries.sliceThickness} mm` : ''}
              {selectedSeries.repetitionTime != null ? ` · TR ${selectedSeries.repetitionTime} ms` : ''}
              {selectedSeries.echoTime != null ? ` · TE ${selectedSeries.echoTime} ms` : ''}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {studyQuery.data && studyQuery.data.series.length > 0 && (
            <select
              value={selectedSeriesId}
              onChange={(e) => setSearchParams({ seriesId: e.target.value })}
              className="h-9 rounded-md border bg-background px-2.5 text-xs"
            >
              {studyQuery.data.series.map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.seriesNumber ?? '—'} {s.sequenceType} — {s.seriesDescription || 'Series'} ({s.sliceCount} slices)
                </option>
              ))}
            </select>
          )}
          <Link
            to="/studies"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
          >
            Back to Series Browser
          </Link>
        </div>
      </div>

      <div className="flex-1 rounded-lg border bg-black/95 p-4 text-sm text-slate-300">
        {instancesQuery.data && instancesQuery.data.length > 0 ? (
          <p>
            Loaded {instancesQuery.data.length} DICOM instance(s) ready for Cornerstone3D rendering (Tasks 5–8).
          </p>
        ) : (
          <p>Cornerstone3D viewport container ready for study {studyUid}.</p>
        )}
      </div>
    </div>
  )
}
