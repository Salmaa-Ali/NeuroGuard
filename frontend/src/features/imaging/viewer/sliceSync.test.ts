import { describe, expect, it } from 'vitest'

import {
  createSliceLink,
  mapSliceIndex,
  parseDicomVector,
  proportionalIndex,
  reverseSliceLink,
  type SliceGeometry,
} from './sliceSync'

const AXIAL = '1\\0\\0\\0\\1\\0'
const SAGITTAL = '0\\1\\0\\0\\0\\-1'

function axialStack(count: number, startZ: number, spacing: number): SliceGeometry[] {
  return Array.from({ length: count }, (_, i) => ({
    imagePositionPatient: `-120\\-120\\${startZ + i * spacing}`,
    imageOrientationPatient: AXIAL,
  }))
}

describe('parseDicomVector', () => {
  it('parses backslash-separated values', () => {
    expect(parseDicomVector('1\\2.5\\-3', 3)).toEqual([1, 2.5, -3])
  })

  it('rejects missing, short or non-numeric values', () => {
    expect(parseDicomVector(null, 3)).toBeNull()
    expect(parseDicomVector('1\\2', 3)).toBeNull()
    expect(parseDicomVector('1\\x\\3', 3)).toBeNull()
  })
})

describe('proportionalIndex', () => {
  it('maps the same fraction of each stack', () => {
    expect(proportionalIndex(0, 20, 30)).toBe(0)
    expect(proportionalIndex(19, 20, 30)).toBe(29)
    expect(proportionalIndex(10, 21, 11)).toBe(5)
  })

  it('handles empty and single-slice stacks', () => {
    expect(proportionalIndex(3, 10, 0)).toBe(0)
    expect(proportionalIndex(0, 1, 10)).toBe(0)
  })
})

describe('slice linking by position', () => {
  it('matches slices at the same position when the stacks share a coordinate system', () => {
    const main = axialStack(20, 0, 5) // z = 0..95 mm
    const compare = axialStack(40, 0, 2.5) // z = 0..97.5 mm, thinner slices
    const link = createSliceLink(main, compare, 0, 0)
    expect(link.byPosition).toBe(true)
    expect(link.offsetMm).toBe(0)
    expect(mapSliceIndex(link, 10, 20, 40)).toBe(20) // z = 50 mm
  })

  it('keeps the slices that were side by side aligned when the patient moved between studies', () => {
    const today = axialStack(20, 30, 5) // z = 30..125 mm
    const prior = axialStack(15, 0, 5) // same anatomy, but the patient lay 30 mm lower: z = 0..70 mm
    // The user lined up today's slice 6 with the prior's slice 6 (same anatomy) before linking.
    const link = createSliceLink(today, prior, 6, 6)
    expect(link.offsetMm).toBe(30)
    expect(mapSliceIndex(link, 6, 20, 15)).toBe(6)
    expect(mapSliceIndex(link, 9, 20, 15)).toBe(9)
    // Past the end of the prior stack it stays on the closest slice.
    expect(mapSliceIndex(link, 19, 20, 15)).toBe(14)
  })

  it('works in both directions', () => {
    const today = axialStack(20, 30, 5)
    const prior = axialStack(15, 0, 5)
    const back = reverseSliceLink(createSliceLink(today, prior, 6, 6))
    expect(mapSliceIndex(back, 9, 15, 20)).toBe(9)
  })

  it('falls back to relative position for series cut in different planes', () => {
    const axial = axialStack(20, 0, 5)
    const sagittal = Array.from({ length: 10 }, (_, i) => ({
      imagePositionPatient: `${i * 5}\\-120\\120`,
      imageOrientationPatient: SAGITTAL,
    }))
    const link = createSliceLink(axial, sagittal, 0, 0)
    expect(link.byPosition).toBe(false)
    expect(mapSliceIndex(link, 19, 20, 10)).toBe(9)
  })

  it('falls back to relative position when geometry is missing', () => {
    const noGeometry = Array.from({ length: 10 }, () => ({
      imagePositionPatient: null,
      imageOrientationPatient: null,
    }))
    const link = createSliceLink(axialStack(20, 0, 5), noGeometry, 0, 0)
    expect(link.byPosition).toBe(false)
    expect(mapSliceIndex(link, 10, 20, 10)).toBe(proportionalIndex(10, 20, 10))
  })
})
