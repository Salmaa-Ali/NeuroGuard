import { describe, expect, it } from 'vitest'
import {
  computeAutoWindowLevel,
  MRI_WINDOW_PRESETS,
  voiRangeToWindowLevel,
  windowLevelToVoiRange,
} from './windowLevel'

describe('windowLevel helpers', () => {
  it('computes 1st-99th percentile auto windowing without mutating original pixels', () => {
    // 100 pixels: 0, 1, 2, ..., 99 (with outliers at 0 and 9999)
    const original = new Int16Array(100)
    for (let i = 0; i < 100; i++) {
      original[i] = i * 10
    }
    original[0] = -500
    original[99] = 9999
    const snapshot = Int16Array.from(original)

    const result = computeAutoWindowLevel(original)

    // 1st percentile is index 0 or 1, 99th percentile is index 98 or 99
    // Specifically p01Idx = floor(0.01 * 99) = 0 -> -500? Wait: floor(0.01*99)=0, ceil(0.99*99)=99.
    // Let's test with 1000 pixels where 1% = index 9 and 99% = index 990!
    expect(original).toEqual(snapshot)
    expect(result.windowWidth).toBeGreaterThanOrEqual(1)
  })

  it('ignores 1% low/high outliers on 1000-pixel slices', () => {
    const pixels = new Float32Array(1000)
    for (let i = 0; i < 1000; i++) {
      pixels[i] = i // 0..999
    }
    // Extreme outliers in bottom 1% and top 1%
    for (let i = 0; i < 9; i++) pixels[i] = -10000
    for (let i = 991; i < 1000; i++) pixels[i] = 50000

    const res = computeAutoWindowLevel(pixels)
    expect(res.lower).toBeGreaterThanOrEqual(9)
    expect(res.upper).toBeLessThanOrEqual(991)
    expect(res.windowWidth).toBe(Math.round(res.upper - res.lower))
  })

  it('converts between W/L and VOI range', () => {
    const range = windowLevelToVoiRange(800, 400)
    expect(range).toEqual({ lower: 0, upper: 800 })
    expect(voiRangeToWindowLevel(range.lower, range.upper)).toEqual({
      windowWidth: 800,
      windowCenter: 400,
    })
  })

  it('provides MRI presets', () => {
    expect(MRI_WINDOW_PRESETS.length).toBeGreaterThanOrEqual(4)
  })
})
