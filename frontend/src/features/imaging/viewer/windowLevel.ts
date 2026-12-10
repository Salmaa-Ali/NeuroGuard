export interface WindowLevelValues {
  windowWidth: number
  windowCenter: number
}

export interface VoiRange {
  lower: number
  upper: number
}

export interface WindowLevelPreset {
  id: string
  label: string
  windowWidth: number
  windowCenter: number
}

export const MRI_WINDOW_PRESETS: WindowLevelPreset[] = [
  { id: 'brain-t1', label: 'Brain T1 / Anatomical', windowWidth: 800, windowCenter: 400 },
  { id: 'brain-t2', label: 'Brain T2 / FLAIR', windowWidth: 1200, windowCenter: 600 },
  { id: 'high-contrast', label: 'High Contrast', windowWidth: 400, windowCenter: 250 },
  { id: 'soft-tissue', label: 'Soft Tissue', windowWidth: 350, windowCenter: 50 },
  { id: 'bone', label: 'Bone / Skull', windowWidth: 2000, windowCenter: 500 },
]

export function windowLevelToVoiRange(windowWidth: number, windowCenter: number): VoiRange {
  const safeWidth = Math.max(1, windowWidth)
  return {
    lower: windowCenter - safeWidth / 2,
    upper: windowCenter + safeWidth / 2,
  }
}

export function voiRangeToWindowLevel(lower: number, upper: number): WindowLevelValues {
  const windowWidth = Math.max(1, Math.round(upper - lower))
  const windowCenter = Math.round((upper + lower) / 2)
  return { windowWidth, windowCenter }
}

/**
 * Computes automatic Window/Level using the 1st and 99th intensity percentiles.
 * Does not mutate the input pixel array.
 */
export function computeAutoWindowLevel(
  pixelData: ArrayLike<number>,
  slope = 1,
  intercept = 0
): WindowLevelValues & VoiRange {
  const len = pixelData.length
  if (len === 0) {
    return { windowWidth: 400, windowCenter: 200, lower: 0, upper: 400 }
  }

  // Sample up to ~65,536 pixels for fast O(N log N) sorting on large slices
  const step = Math.max(1, Math.floor(len / 65536))
  const samples: number[] = []
  for (let i = 0; i < len; i += step) {
    const raw = pixelData[i]
    if (raw === undefined) continue
    const val = raw * slope + intercept
    if (Number.isFinite(val)) {
      samples.push(val)
    }
  }

  if (samples.length === 0) {
    return { windowWidth: 400, windowCenter: 200, lower: 0, upper: 400 }
  }

  samples.sort((a, b) => a - b)
  const p01Idx = Math.floor(0.01 * (samples.length - 1))
  const p99Idx = Math.ceil(0.99 * (samples.length - 1))

  const lower = samples[p01Idx] ?? 0
  const upper = Math.max(lower + 1, samples[p99Idx] ?? lower + 1)
  const { windowWidth, windowCenter } = voiRangeToWindowLevel(lower, upper)

  return { windowWidth, windowCenter, lower, upper }
}
