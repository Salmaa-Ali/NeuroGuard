import type { VolumeViewport } from '@cornerstonejs/core'

/** Shared 3D look (colour, opacity, threshold) for the single and side-by-side 3D views. */

export type ColourPreset = 'Grayscale' | 'Hot Iron' | 'Blue-Red'
export type Point3 = [number, number, number]

/** The parts of vtk.js' volume property this viewer changes (typed locally to avoid a vtk.js type import). */
interface OpacityFunction {
  removeAllPoints(): void
  addPoint(x: number, y: number): number
}
interface ColourFunction {
  removeAllPoints(): void
  addRGBPoint(x: number, r: number, g: number, b: number): number
}
interface VolumePropertyLike {
  getScalarOpacity(index: number): OpacityFunction
  getRGBTransferFunction(index: number): ColourFunction
  setShade(shade: boolean): boolean
  setAmbient(value: number): boolean
  setDiffuse(value: number): boolean
  setSpecular(value: number): boolean
}

export interface IntensityRange {
  min: number
  max: number
}

/** Colour stops as (fraction of visible range, r, g, b). */
const COLOUR_STOPS: Record<ColourPreset, [number, number, number, number][]> = {
  Grayscale: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
  ],
  'Hot Iron': [
    [0, 0, 0, 0],
    [0.35, 0.75, 0.05, 0],
    [0.7, 1, 0.6, 0],
    [1, 1, 1, 0.85],
  ],
  'Blue-Red': [
    [0, 0.1, 0.2, 1],
    [0.5, 0.95, 0.95, 0.95],
    [1, 1, 0.15, 0.1],
  ],
}

function getVolumeProperty(viewport: VolumeViewport | undefined): VolumePropertyLike | null {
  const actor = viewport?.getDefaultActor()?.actor as unknown as
    { getProperty?: () => VolumePropertyLike } | undefined
  return actor?.getProperty?.() ?? null
}

/** Applies colour, opacity and threshold straight to a 3D viewport's transfer functions. */
export function applyVolumeAppearance(
  viewport: VolumeViewport | undefined,
  range: IntensityRange | null,
  opacity: number,
  threshold: number,
  colourPreset: ColourPreset,
): void {
  const property = getVolumeProperty(viewport)
  if (!viewport || !property || !range) return

  const span = range.max - range.min
  const start = range.min + (span * threshold) / 100
  const visibleSpan = Math.max(range.max - start, span * 0.01, 1)
  const end = start + visibleSpan

  const opacityFunction = property.getScalarOpacity(0)
  opacityFunction.removeAllPoints()
  opacityFunction.addPoint(range.min, 0)
  if (start > range.min) opacityFunction.addPoint(start, 0)
  opacityFunction.addPoint(start + visibleSpan * 0.15, opacity * 0.35)
  opacityFunction.addPoint(start + visibleSpan * 0.5, opacity * 0.75)
  opacityFunction.addPoint(end, opacity)

  const colourFunction = property.getRGBTransferFunction(0)
  colourFunction.removeAllPoints()
  for (const [fraction, r, g, b] of COLOUR_STOPS[colourPreset]) {
    colourFunction.addRGBPoint(start + visibleSpan * fraction, r, g, b)
  }

  property.setShade(true)
  property.setAmbient(0.25)
  property.setDiffuse(0.8)
  property.setSpecular(0.2)
  viewport.render()
}

/** Rotates vector v around a unit axis by `degrees` (Rodrigues' rotation formula). */
export function rotateAroundAxis(v: Point3, axis: Point3, degrees: number): Point3 {
  const length = Math.hypot(axis[0], axis[1], axis[2]) || 1
  const k: Point3 = [axis[0] / length, axis[1] / length, axis[2] / length]
  const theta = (degrees * Math.PI) / 180
  const cos = Math.cos(theta)
  const sin = Math.sin(theta)
  const dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2]
  const cross: Point3 = [
    k[1] * v[2] - k[2] * v[1],
    k[2] * v[0] - k[0] * v[2],
    k[0] * v[1] - k[1] * v[0],
  ]
  return [
    v[0] * cos + cross[0] * sin + k[0] * dot * (1 - cos),
    v[1] * cos + cross[1] * sin + k[1] * dot * (1 - cos),
    v[2] * cos + cross[2] * sin + k[2] * dot * (1 - cos),
  ]
}

/** The intensity range of a set of loaded images (falls back to 0–1000). */
export function intensityRange(
  images: { minPixelValue: number; maxPixelValue: number; slope?: number; intercept?: number }[],
): IntensityRange {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const image of images) {
    const slope = typeof image.slope === 'number' ? image.slope : 1
    const intercept = typeof image.intercept === 'number' ? image.intercept : 0
    min = Math.min(min, image.minPixelValue * slope + intercept)
    max = Math.max(max, image.maxPixelValue * slope + intercept)
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return { min: 0, max: 1000 }
  return { min, max }
}
