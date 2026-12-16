import { describe, expect, it } from 'vitest'

import {
  follow3dCamera,
  followCamera,
  sliceOffset,
  slicePosition,
  type CameraLike,
  type Point3,
} from './volumeLink'

const AXIAL_NORMAL: Point3 = [0, 0, 1]

function camera(focal: Point3, parallelScale = 100): CameraLike {
  return {
    focalPoint: focal,
    position: [focal[0], focal[1], focal[2] + 500],
    viewPlaneNormal: AXIAL_NORMAL,
    parallelScale,
  }
}

describe('volume camera linking', () => {
  // The prior study's volume sits 30 mm lower in its scanner coordinates.
  const mainStart = camera([0, 0, 60])
  const compareStart = camera([10, -5, 30])

  it('measures the slice offset between the two panes', () => {
    expect(slicePosition(mainStart)).toBe(60)
    expect(sliceOffset(mainStart, compareStart)).toBe(30)
  })

  it('follows slices with the stored offset', () => {
    const main = camera([0, 0, 75])
    const next = followCamera(main, mainStart, compareStart, compareStart, {
      slices: true,
      zoomPan: true,
      offsetMm: 30,
    })
    expect(next?.focalPoint).toEqual([10, -5, 45])
    // The camera keeps looking from the same side at the same distance.
    expect(next?.position).toEqual([10, -5, 545])
  })

  it('copies the pan from each pane’s own start and the relative zoom', () => {
    const main = camera([12, 4, 60], 50) // panned and zoomed 2x
    const compare = camera([10, -5, 30], 80)
    const compareOwnStart = camera([10, -5, 30], 80)
    const next = followCamera(main, mainStart, compare, compareOwnStart, {
      slices: true,
      zoomPan: true,
      offsetMm: 30,
    })
    expect(next?.focalPoint).toEqual([22, -1, 30])
    expect(next?.parallelScale).toBe(40)
  })

  it('leaves zoom and pan alone when only slices are linked', () => {
    const main = camera([12, 4, 70], 50)
    const compare = camera([3, 3, 30], 80)
    const next = followCamera(main, mainStart, compare, compareStart, {
      slices: true,
      zoomPan: false,
      offsetMm: 30,
    })
    expect(next?.focalPoint).toEqual([3, 3, 40])
    expect(next?.parallelScale).toBe(80)
  })

  it('leaves the slice alone when only zoom and pan are linked', () => {
    const main = camera([5, 0, 90])
    const next = followCamera(main, mainStart, compareStart, compareStart, {
      slices: false,
      zoomPan: true,
      offsetMm: 30,
    })
    expect(next?.focalPoint).toEqual([15, -5, 30])
  })

  it('returns null when the target is already in place, so panes do not echo', () => {
    const main = camera([0, 0, 75])
    const compare = camera([10, -5, 45])
    expect(
      followCamera(main, mainStart, compare, compareStart, {
        slices: true,
        zoomPan: true,
        offsetMm: 30,
      }),
    ).toBeNull()
    // And the reverse direction agrees.
    expect(
      followCamera(compare, compareStart, main, mainStart, {
        slices: true,
        zoomPan: true,
        offsetMm: -30,
      }),
    ).toBeNull()
  })
})

describe('3D camera linking', () => {
  const cam = (focal: Point3, position: Point3, viewUp: Point3, parallelScale = 100) => ({
    focalPoint: focal,
    position,
    viewUp,
    parallelScale,
  })
  const mainStart = cam([0, 0, 0], [0, -500, 0], [0, 0, 1])
  const otherStart = cam([10, 10, 30], [10, -390, 30], [0, 0, 1], 80)

  it('turns the other volume to the same viewing direction, keeping its own distance', () => {
    // main rotated to look from the side (+x).
    const main = cam([0, 0, 0], [500, 0, 0], [0, 0, 1])
    const next = follow3dCamera(main, mainStart, otherStart, otherStart, {
      rotation: true,
      zoomPan: true,
    })
    expect(next?.focalPoint).toEqual([10, 10, 30])
    expect(next?.position).toEqual([410, 10, 30])
    expect(next?.viewUp).toEqual([0, 0, 1])
  })

  it('copies relative zoom and pan', () => {
    const main = cam([5, 0, 0], [5, -500, 0], [0, 0, 1], 50)
    const next = follow3dCamera(main, mainStart, otherStart, otherStart, {
      rotation: true,
      zoomPan: true,
    })
    expect(next?.focalPoint).toEqual([15, 10, 30])
    expect(next?.parallelScale).toBe(40)
  })

  it('does nothing when only zoom/pan is linked and the source only rotated', () => {
    const main = cam([0, 0, 0], [500, 0, 0], [0, 0, 1])
    expect(
      follow3dCamera(main, mainStart, otherStart, otherStart, { rotation: false, zoomPan: true }),
    ).toBeNull()
  })

  it('returns null when the other pane already matches', () => {
    expect(
      follow3dCamera(mainStart, mainStart, otherStart, otherStart, {
        rotation: true,
        zoomPan: true,
      }),
    ).toBeNull()
  })
})
