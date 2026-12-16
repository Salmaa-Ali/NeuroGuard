/**
 * Camera linking for the side-by-side MPR comparison (two studies shown in the same plane).
 *
 * Each study is a volume in its own scanner coordinates, so cameras are not copied as they are:
 * - slice: the position along the viewing direction is matched with a stored offset, so the slices
 *   that were side by side when the panes were linked stay side by side;
 * - pan: the in-plane shift from each pane's own starting view is copied;
 * - zoom: the zoom factor relative to each pane's own starting view is copied.
 */

export type Point3 = [number, number, number]

export interface CameraLike {
  focalPoint: Point3
  position: Point3
  viewPlaneNormal: Point3
  parallelScale: number
}

export interface LinkOptions {
  slices: boolean
  zoomPan: boolean
  /** Source slice position minus target slice position (mm) for slices shown together. */
  offsetMm: number
}

const add = (a: Point3, b: Point3): Point3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (a: Point3, s: number): Point3 => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a: Point3, b: Point3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function unit(v: Point3): Point3 {
  const length = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / length, v[1] / length, v[2] / length]
}

/** Removes the part of v along the unit normal n. */
function inPlane(v: Point3, n: Point3): Point3 {
  return sub(v, scale(n, dot(v, n)))
}

/** Position of the camera's slice along the viewing direction (mm). */
export function slicePosition(camera: CameraLike): number {
  return dot(camera.focalPoint, unit(camera.viewPlaneNormal))
}

/** The offset that keeps the two slices currently on screen together. */
export function sliceOffset(source: CameraLike, target: CameraLike): number {
  return slicePosition(source) - dot(target.focalPoint, unit(source.viewPlaneNormal))
}

/**
 * The camera the target pane should move to so it follows the source pane, or null when it is
 * already there (which also stops the two panes from echoing each other's changes forever).
 */
export function followCamera(
  source: CameraLike,
  sourceStart: CameraLike,
  target: CameraLike,
  targetStart: CameraLike,
  options: LinkOptions,
): Pick<CameraLike, 'focalPoint' | 'position' | 'parallelScale'> | null {
  const n = unit(source.viewPlaneNormal)

  const panShift = options.zoomPan
    ? inPlane(sub(source.focalPoint, sourceStart.focalPoint), n)
    : inPlane(sub(target.focalPoint, targetStart.focalPoint), n)
  const along = options.slices
    ? slicePosition(source) - options.offsetMm
    : dot(target.focalPoint, n)
  const focalPoint = add(add(inPlane(targetStart.focalPoint, n), panShift), scale(n, along))

  const parallelScale =
    options.zoomPan && sourceStart.parallelScale > 0
      ? targetStart.parallelScale * (source.parallelScale / sourceStart.parallelScale)
      : target.parallelScale

  const moved = Math.hypot(...sub(focalPoint, target.focalPoint))
  const zoomed = Math.abs(parallelScale - target.parallelScale)
  if (moved < 0.01 && zoomed < 1e-3) return null

  return {
    focalPoint,
    position: add(focalPoint, sub(target.position, target.focalPoint)),
    parallelScale,
  }
}

export interface Camera3dLike {
  focalPoint: Point3
  position: Point3
  viewUp: Point3
  parallelScale: number
}

/**
 * 3D comparison: the target pane looks at its own volume from the same direction as the source
 * (rotation), and optionally with the same relative zoom and pan. Each pane keeps its own viewing
 * distance. Null when the target already matches, so the panes do not echo each other.
 */
export function follow3dCamera(
  source: Camera3dLike,
  sourceStart: Camera3dLike,
  target: Camera3dLike,
  targetStart: Camera3dLike,
  options: { rotation: boolean; zoomPan: boolean },
): Camera3dLike | null {
  const focalPoint = options.zoomPan
    ? add(targetStart.focalPoint, sub(source.focalPoint, sourceStart.focalPoint))
    : target.focalPoint
  const direction = options.rotation
    ? unit(sub(source.position, source.focalPoint))
    : unit(sub(target.position, target.focalPoint))
  const distance = Math.hypot(...sub(target.position, target.focalPoint))
  const position = add(focalPoint, scale(direction, distance))
  const viewUp = options.rotation ? unit(source.viewUp) : target.viewUp
  const parallelScale =
    options.zoomPan && sourceStart.parallelScale > 0
      ? targetStart.parallelScale * (source.parallelScale / sourceStart.parallelScale)
      : target.parallelScale

  const moved =
    Math.hypot(...sub(position, target.position)) +
    Math.hypot(...sub(focalPoint, target.focalPoint))
  const turned = Math.hypot(...sub(viewUp, unit(target.viewUp)))
  if (moved < 0.01 && turned < 1e-4 && Math.abs(parallelScale - target.parallelScale) < 1e-3)
    return null
  return { focalPoint, position, viewUp, parallelScale }
}
