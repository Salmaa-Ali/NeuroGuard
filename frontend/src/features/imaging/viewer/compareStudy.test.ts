import { describe, expect, it } from 'vitest'

import type { DicomSeriesRecord, DicomStudyRecord } from '../api'
import {
  findPriorStudy,
  formatStudyDate,
  patientStudiesNewestFirst,
  pickComparisonSeries,
} from './compareStudy'

function series(id: string, sequenceType: string): DicomSeriesRecord {
  return {
    id,
    studyId: 's',
    seriesInstanceUid: id,
    seriesNumber: 1,
    modality: 'MR',
    seriesDescription: null,
    sequenceType,
    sliceThickness: null,
    repetitionTime: null,
    echoTime: null,
    magneticFieldStrength: null,
    rows: null,
    columns: null,
    sliceCount: 10,
  }
}

function study(id: string, patientId: string | null, studyDate: string | null): DicomStudyRecord {
  return {
    id,
    studyInstanceUid: `uid-${id}`,
    orderId: null,
    patientId,
    patientNumber: null,
    patientName: null,
    scannerId: null,
    scannerName: null,
    accessionNumber: null,
    dicomPatientId: null,
    dicomPatientName: null,
    studyDescription: null,
    studyDate,
    modality: 'MR',
    institutionName: null,
    manufacturer: null,
    manufacturerModelName: null,
    stationName: null,
    deviceSerialNumber: null,
    patientMatchStatus: 'MATCHED',
    mismatchReason: null,
    reconciledByName: null,
    reconciledAt: null,
    reconciliationNotes: null,
    createdAt: '2026-01-01T00:00:00Z',
    series: [],
  }
}

describe('formatStudyDate', () => {
  it('formats DICOM and ISO dates', () => {
    expect(formatStudyDate('20260304')).toBe('2026-03-04')
    expect(formatStudyDate('2026-03-04')).toBe('2026-03-04')
    expect(formatStudyDate(null)).toBe('Date unknown')
  })
})

describe('patient studies', () => {
  const studies = [
    study('a', 'p1', '20260101'),
    study('b', 'p1', '20261201'),
    study('c', 'p2', '20261101'),
    study('d', 'p1', '20260601'),
  ]

  it('lists only the same patient, newest first', () => {
    expect(patientStudiesNewestFirst(studies, 'p1').map((s) => s.id)).toEqual(['b', 'd', 'a'])
    expect(patientStudiesNewestFirst(studies, null)).toEqual([])
  })

  it('finds the most recent earlier study of the same patient', () => {
    expect(findPriorStudy(studies, studies[1]!)?.id).toBe('d')
    expect(findPriorStudy(studies, studies[0]!)).toBeUndefined()
    expect(findPriorStudy(studies, studies[2]!)).toBeUndefined()
  })
})

describe('pickComparisonSeries', () => {
  it('prefers the same sequence type and never the main series', () => {
    const main = series('m', 'T2')
    expect(pickComparisonSeries([main, series('x', 'T1'), series('y', 'T2')], main)?.id).toBe('y')
    expect(pickComparisonSeries([main, series('x', 'T1')], main)?.id).toBe('x')
    expect(pickComparisonSeries([main], main)).toBeUndefined()
  })
})
