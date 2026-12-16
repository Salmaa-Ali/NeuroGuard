/**
 * Slice linking for the side-by-side comparison viewer.
 *
 * Two series are linked by where each slice sits in the patient: the slice position along the
 * stack normal (taken from DICOM Image Position / Orientation (Patient)). When two studies were
 * acquired on different days the patient lies differently in the scanner, so an offset between
 * the two stacks is stored when the panes are linked: whatever the user sees side by side at that
 * moment stays aligned while scrolling. When geometry is missing, or the two series are cut in
 * different planes (axial vs sagittal), the slices are matched by their relative position instead.
 */

export interface SliceGeometry {
  imagePositionPatient: string | null
  imageOrientationPatient: string | null
}

type Vec3 = [number, number, number]

/** Parses a DICOM multi-value string such as "1\\0\\0" into numbers. */
export function parseDicomVector(
  value: string | null | undefined,
  expectedLength: number,
): number[] | null {
  if (!value) return null
  const parts = value.split('\\').map((part) => Number(part.trim()))
  if (parts.length !== expectedLength || parts.some((part) => !Number.isFinite(part))) return null
  return parts
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function normalize(v: Vec3): Vec3 | null {
  const length = Math.hypot(v[0], v[1], v[2])
  return length > 1e-6 ? [v[0] / length, v[1] / length, v[2] / length] : null
}

/** The direction a stack advances in: the cross product of the row and column directions. */
export function stackNormal(slices: SliceGeometry[]): Vec3 | null {
  for (const slice of slices) {
    const orientation = parseDicomVector(slice.imageOrientationPatient, 6)
    if (!orientation) continue
    const normal = normalize(
      cross(orientation.slice(0, 3) as Vec3, orientation.slice(3, 6) as Vec3),
    )
    if (normal) return normal
  }
  return null
}

/** Position of every slice along the normal (mm), or null when any slice has no position. */
export function slicePositions(slices: SliceGeometry[], normal: Vec3): number[] | null {
  const positions: number[] = []
  for (const slice of slices) {
    const position = parseDicomVector(slice.imagePositionPatient, 3)
    if (!position) return null
    positions.push(dot(position as Vec3, normal))
  }
  return positions
}

export interface SliceLink {
  /** True when slices are matched by position in the patient, false when by relative position. */
  byPosition: boolean
  /** Source position minus target position (mm) for slices that should be shown together. */
  offsetMm: number
  sourcePositions: number[] | null
  targetPositions: number[] | null
}

/**
 * Builds the link between two stacks so that the two slices currently on screen stay together.
 * The two stacks must be cut in the same plane (normals within ~18°) to be linked by position.
 */
export function createSliceLink(
  source: SliceGeometry[],
  target: SliceGeometry[],
  sourceIndex: number,
  targetIndex: number,
): SliceLink {
  const sourceNormal = stackNormal(source)
  const targetNormal = stackNormal(target)
  if (!sourceNormal || !targetNormal || Math.abs(dot(sourceNormal, targetNormal)) < 0.95) {
    return { byPosition: false, offsetMm: 0, sourcePositions: null, targetPositions: null }
  }
  const sourcePositions = slicePositions(source, sourceNormal)
  // Measure the target along the SOURCE normal, so both stacks use the same axis and sign.
  const targetPositions = slicePositions(target, sourceNormal)
  const sourceAt = sourcePositions?.[sourceIndex]
  const targetAt = targetPositions?.[targetIndex]
  if (sourceAt === undefined || targetAt === undefined) {
    return { byPosition: false, offsetMm: 0, sourcePositions: null, targetPositions: null }
  }
  return { byPosition: true, offsetMm: sourceAt - targetAt, sourcePositions, targetPositions }
}

/** Relative mapping: the same fraction of the way through each stack. */
export function proportionalIndex(
  sourceIndex: number,
  sourceCount: number,
  targetCount: number,
): number {
  if (targetCount <= 0) return 0
  if (sourceCount <= 1) return 0
  const fraction = Math.min(1, Math.max(0, sourceIndex / (sourceCount - 1)))
  return Math.round(fraction * (targetCount - 1))
}

/** The target slice to show for a source slice. */
export function mapSliceIndex(
  link: SliceLink,
  sourceIndex: number,
  sourceCount: number,
  targetCount: number,
): number {
  const sourceAt = link.sourcePositions?.[sourceIndex]
  if (
    !link.byPosition ||
    sourceAt === undefined ||
    !link.targetPositions ||
    link.targetPositions.length === 0
  ) {
    return proportionalIndex(sourceIndex, sourceCount, targetCount)
  }
  const wanted = sourceAt - link.offsetMm
  let best = 0
  let bestDistance = Infinity
  link.targetPositions.forEach((position, index) => {
    const distance = Math.abs(position - wanted)
    if (distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

/** The same link seen from the other side (target becomes source). */
export function reverseSliceLink(link: SliceLink): SliceLink {
  return {
    byPosition: link.byPosition,
    offsetMm: -link.offsetMm,
    sourcePositions: link.targetPositions,
    targetPositions: link.sourcePositions,
  }
}
