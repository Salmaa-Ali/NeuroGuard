import type { DicomSeriesRecord, DicomStudyRecord } from '../api'

/** DICOM dates arrive as YYYYMMDD or ISO; show them as YYYY-MM-DD. */
export function formatStudyDate(value: string | null | undefined): string {
  if (!value) return 'Date unknown'
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(value)
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`
  return value.slice(0, 10)
}

function studyTime(study: DicomStudyRecord): number {
  const date = formatStudyDate(study.studyDate)
  const parsed = Date.parse(date === 'Date unknown' ? study.createdAt : date)
  return Number.isFinite(parsed) ? parsed : 0
}

/** The patient's studies, newest first. Studies of any other patient are never offered. */
export function patientStudiesNewestFirst(
  studies: DicomStudyRecord[],
  patientId: string | null | undefined,
): DicomStudyRecord[] {
  if (!patientId) return []
  return studies
    .filter((study) => study.patientId === patientId)
    .sort((a, b) => studyTime(b) - studyTime(a))
}

/** The most recent study of the same patient that is older than the given one. */
export function findPriorStudy(
  studies: DicomStudyRecord[],
  current: DicomStudyRecord,
): DicomStudyRecord | undefined {
  const currentTime = studyTime(current)
  return patientStudiesNewestFirst(studies, current.patientId).find(
    (study) => study.id !== current.id && studyTime(study) <= currentTime,
  )
}

/**
 * The series to compare against: the same sequence type as the main series when the study has
 * one (T2 with T2), otherwise the first series. The main series itself is never picked.
 */
export function pickComparisonSeries(
  candidates: DicomSeriesRecord[],
  mainSeries: DicomSeriesRecord | undefined,
): DicomSeriesRecord | undefined {
  const others = candidates.filter((series) => series.id !== mainSeries?.id)
  if (mainSeries) {
    const sameSequence = others.find((series) => series.sequenceType === mainSeries.sequenceType)
    if (sameSequence) return sameSequence
  }
  return others[0]
}
