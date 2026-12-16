import { useEffect, useId, useRef, useState } from 'react'
import {
  Enums,
  RenderingEngine,
  cache,
  imageLoader,
  setVolumesForViewports,
  volumeLoader,
  type Types,
  type VolumeViewport,
} from '@cornerstonejs/core'
import {
  PanTool,
  StackScrollTool,
  SynchronizerManager,
  ToolGroupManager,
  TrackballRotateTool,
  WindowLevelTool,
  ZoomTool,
  Enums as toolEnums,
  synchronizers,
} from '@cornerstonejs/tools'

import { ensureCornerstoneInitialized } from './cornerstoneInit'
import {
  applyVolumeAppearance,
  intensityRange,
  rotateAroundAxis,
  type ColourPreset,
  type IntensityRange,
} from './volumeAppearance'
import { follow3dCamera, followCamera, sliceOffset, type Point3 } from './volumeLink'
import { computeAutoWindowLevel } from './windowLevel'

export type ComparePlane = 'axial' | 'sagittal' | 'coronal'
export type CompareMode = 'mpr' | '3d'

const ORIENTATION: Record<ComparePlane, Enums.OrientationAxis> = {
  axial: Enums.OrientationAxis.AXIAL,
  sagittal: Enums.OrientationAxis.SAGITTAL,
  coronal: Enums.OrientationAxis.CORONAL,
}
const MIN_SLICES_FOR_VOLUME = 3
type Pane = 'main' | 'compare'
const PANES: Pane[] = ['main', 'compare']

interface AdvancedComparePanelProps {
  mode: CompareMode
  mainImageIds: string[]
  compareImageIds: string[]
  mainLabel: string
  compareLabel: string
  /** MPR: the plane both studies are shown in. */
  plane: ComparePlane
  /** MPR: scroll through slices together. 3D: rotate together. */
  linkSlices: boolean
  linkZoomPan: boolean
  /** MPR only. */
  linkWindowLevel: boolean
  /** Series of one study share a coordinate system: start with real positions matched. */
  sameStudy: boolean
  /** The user re-linked by hand: keep what is on screen instead of the default alignment. */
  keepCurrentAlignment: boolean
  resetToken: number
  /** 3D appearance and rotation slider, applied to both volumes. */
  opacity: number
  threshold: number
  rotation: number
  colourPreset: ColourPreset
}

interface PaneCamera {
  focalPoint: Point3
  position: Point3
  viewPlaneNormal: Point3
  viewUp: Point3
  parallelScale: number
}

function readCamera(viewport: VolumeViewport): PaneCamera | null {
  const { focalPoint, position, viewPlaneNormal, viewUp, parallelScale } = viewport.getCamera()
  if (
    !focalPoint ||
    !position ||
    !viewPlaneNormal ||
    !viewUp ||
    typeof parallelScale !== 'number'
  ) {
    return null
  }
  return {
    focalPoint: [...focalPoint] as Point3,
    position: [...position] as Point3,
    viewPlaneNormal: [...viewPlaneNormal] as Point3,
    viewUp: [...viewUp] as Point3,
    parallelScale,
  }
}

/**
 * Two studies (or two series) side by side as volumes: either both in the same chosen plane
 * (MPR, with linked slice, zoom/pan and optionally window/level) or both rendered in 3D (with
 * linked rotation and zoom/pan, and the same colour/opacity/threshold on both).
 */
export function AdvancedComparePanel({
  mode,
  mainImageIds,
  compareImageIds,
  mainLabel,
  compareLabel,
  plane,
  linkSlices,
  linkZoomPan,
  linkWindowLevel,
  sameStudy,
  keepCurrentAlignment,
  resetToken,
  opacity,
  threshold,
  rotation,
  colourPreset,
}: AdvancedComparePanelProps) {
  const [error, setError] = useState<string | null>(null)
  const [loadingText, setLoadingText] = useState<string | null>(null)
  const [readyToken, setReadyToken] = useState(0)

  const engineRef = useRef<RenderingEngine | null>(null)
  const uid = useId()
  const engineId = `ng-vol-compare-engine-${uid}`
  const viewportIds: Record<Pane, string> = {
    main: `ng-vol-compare-main-${uid}`,
    compare: `ng-vol-compare-other-${uid}`,
  }
  const elements = useRef<Record<Pane, HTMLDivElement | null>>({ main: null, compare: null })
  const containerRef = useRef<HTMLDivElement | null>(null)
  // Each pane's own starting view: pan, zoom and the 3D rotation slider work relative to it.
  const startCameras = useRef<Record<Pane, PaneCamera | null>>({ main: null, compare: null })
  const ranges = useRef<Record<Pane, IntensityRange | null>>({ main: null, compare: null })

  const tooFewSlices =
    (mainImageIds.length > 0 && mainImageIds.length < MIN_SLICES_FOR_VOLUME) ||
    (compareImageIds.length > 0 && compareImageIds.length < MIN_SLICES_FOR_VOLUME)

  function getViewport(pane: Pane): VolumeViewport | null {
    const engine = engineRef.current
    if (!engine || engine.hasBeenDestroyed) return null
    return (engine.getViewport(viewportIds[pane]) as VolumeViewport | undefined) ?? null
  }

  function resetBoth() {
    for (const pane of PANES) {
      const viewport = getViewport(pane)
      if (!viewport) continue
      viewport.resetCamera()
      startCameras.current[pane] = readCamera(viewport)
      viewport.render()
    }
  }

  // Load both series as volumes and show them in one rendering engine.
  useEffect(() => {
    if (
      mainImageIds.length < MIN_SLICES_FOR_VOLUME ||
      compareImageIds.length < MIN_SLICES_FOR_VOLUME
    )
      return
    let cancelled = false
    let resizeObserver: ResizeObserver | null = null
    const toolGroupId = `ng-vol-compare-tools-${Math.random().toString(36).slice(2)}`
    const volumeIds: Record<Pane, string> = {
      main: `cornerstoneStreamingImageVolume:ng-cmp-main-${Math.random().toString(36).slice(2)}`,
      compare: `cornerstoneStreamingImageVolume:ng-cmp-other-${Math.random().toString(36).slice(2)}`,
    }
    const imageIdsFor: Record<Pane, string[]> = { main: mainImageIds, compare: compareImageIds }

    async function setup() {
      try {
        setError(null)
        await ensureCornerstoneInitialized()
        if (cancelled) return

        // With wadouri the position/orientation metadata only exists once each file is loaded.
        const total = mainImageIds.length + compareImageIds.length
        let loaded = 0
        setLoadingText(`Loading slices 0 / ${total}…`)
        const images = await Promise.all(
          PANES.map((pane) =>
            Promise.all(
              imageIdsFor[pane].map((imageId) =>
                imageLoader.loadAndCacheImage(imageId).then((image) => {
                  loaded += 1
                  if (!cancelled) setLoadingText(`Loading slices ${loaded} / ${total}…`)
                  return image
                }),
              ),
            ),
          ),
        )
        if (cancelled) return
        PANES.forEach((pane, index) => {
          ranges.current[pane] = intensityRange(images[index] ?? [])
        })

        setLoadingText('Building volumes…')
        for (const pane of PANES) {
          const volume = await volumeLoader.createAndCacheVolume(volumeIds[pane], {
            imageIds: imageIdsFor[pane],
          })
          if (cancelled) return
          if ('load' in volume && typeof volume.load === 'function') volume.load()
        }

        const engine = new RenderingEngine(engineId)
        engineRef.current = engine
        for (const pane of PANES) {
          const element = elements.current[pane]
          if (!element) throw new Error('Comparison panes were not ready')
          engine.enableElement(
            mode === '3d'
              ? {
                  viewportId: viewportIds[pane],
                  type: Enums.ViewportType.VOLUME_3D,
                  element,
                  defaultOptions: { background: [0, 0, 0] },
                }
              : {
                  viewportId: viewportIds[pane],
                  type: Enums.ViewportType.ORTHOGRAPHIC,
                  element,
                  defaultOptions: { background: [0, 0, 0], orientation: ORIENTATION.axial },
                },
          )
        }
        await Promise.all(
          PANES.map((pane) =>
            setVolumesForViewports(engine, [{ volumeId: volumeIds[pane] }], [viewportIds[pane]]),
          ),
        )
        if (cancelled) return

        const toolGroup = ToolGroupManager.createToolGroup(toolGroupId)
        if (!toolGroup) throw new Error('Could not create the viewer tool group')
        const leftDragTool = mode === '3d' ? TrackballRotateTool.toolName : WindowLevelTool.toolName
        const tools = [leftDragTool, PanTool.toolName, ZoomTool.toolName]
        if (mode === 'mpr') tools.push(StackScrollTool.toolName)
        for (const name of tools) toolGroup.addTool(name)
        toolGroup.setToolActive(leftDragTool, {
          bindings: [{ mouseButton: toolEnums.MouseBindings.Primary }],
        })
        toolGroup.setToolActive(PanTool.toolName, {
          bindings: [{ mouseButton: toolEnums.MouseBindings.Auxiliary }],
        })
        toolGroup.setToolActive(ZoomTool.toolName, {
          bindings: [{ mouseButton: toolEnums.MouseBindings.Secondary }],
        })
        if (mode === 'mpr') {
          toolGroup.setToolActive(StackScrollTool.toolName, {
            bindings: [{ mouseButton: toolEnums.MouseBindings.Wheel }],
          })
        }

        PANES.forEach((pane, index) => {
          const viewport = getViewport(pane)
          if (!viewport) return
          toolGroup.addViewport(viewportIds[pane], engineId)
          if (mode === '3d') {
            // MR preset for lighting/shading; colour and opacity follow from the appearance effect.
            viewport.setProperties({ preset: 'MR-Default' })
            return
          }
          // Automatic contrast per study, from its middle slice (1st–99th percentile).
          const paneImages = images[index] ?? []
          const middle = paneImages[Math.floor(paneImages.length / 2)]
          const pixels = middle?.getPixelData?.()
          if (middle && pixels) {
            const auto = computeAutoWindowLevel(
              pixels,
              typeof middle.slope === 'number' ? middle.slope : 1,
              typeof middle.intercept === 'number' ? middle.intercept : 0,
            )
            viewport.setProperties({ voiRange: { lower: auto.lower, upper: auto.upper } })
          }
        })
        resetBoth()

        if (containerRef.current && typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => {
            try {
              engineRef.current?.resize(true, true)
            } catch {
              /* engine destroyed */
            }
          })
          resizeObserver.observe(containerRef.current)
        }

        setLoadingText(null)
        setReadyToken((token) => token + 1)
      } catch (caught) {
        if (!cancelled) {
          setLoadingText(null)
          const message = caught instanceof Error ? caught.message : String(caught)
          setError(
            `These series could not be compared in ${mode === '3d' ? '3D' : 'MPR'}: ${message}. ` +
              'Each must be one volumetric series whose slices share the same orientation and spacing.',
          )
        }
      }
    }

    void setup()

    return () => {
      cancelled = true
      resizeObserver?.disconnect()
      try {
        ToolGroupManager.destroyToolGroup(toolGroupId)
      } catch {
        /* never created */
      }
      try {
        engineRef.current?.destroy()
      } catch {
        /* already destroyed */
      }
      engineRef.current = null
      startCameras.current = { main: null, compare: null }
      for (const volumeId of Object.values(volumeIds)) {
        if (cache.getVolume(volumeId)) {
          try {
            cache.removeVolumeLoadObject(volumeId)
          } catch {
            /* already removed */
          }
        }
      }
    }
    // getViewport and resetBoth only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainImageIds, compareImageIds, mode])

  // MPR: changing the plane turns both volumes without reloading them.
  useEffect(() => {
    if (readyToken === 0 || mode !== 'mpr') return
    for (const pane of PANES) getViewport(pane)?.setOrientation(ORIENTATION[plane])
    resetBoth()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plane, readyToken, mode])

  useEffect(() => {
    if (resetToken > 0) resetBoth()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken])

  // 3D: the same colour, opacity and threshold on both volumes (each from its own intensity range).
  useEffect(() => {
    if (readyToken === 0 || mode !== '3d') return
    for (const pane of PANES) {
      applyVolumeAppearance(
        getViewport(pane) ?? undefined,
        ranges.current[pane],
        opacity,
        threshold,
        colourPreset,
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyToken, mode, opacity, threshold, colourPreset])

  // 3D: the rotation slider turns both volumes around their own vertical axis.
  useEffect(() => {
    if (readyToken === 0 || mode !== '3d') return
    for (const pane of PANES) {
      const viewport = getViewport(pane)
      const start = startCameras.current[pane]
      if (!viewport || !start) continue
      const offset: Point3 = [
        start.position[0] - start.focalPoint[0],
        start.position[1] - start.focalPoint[1],
        start.position[2] - start.focalPoint[2],
      ]
      const rotated = rotateAroundAxis(offset, start.viewUp, rotation)
      viewport.setCamera({
        focalPoint: start.focalPoint as Types.Point3,
        position: [
          start.focalPoint[0] + rotated[0],
          start.focalPoint[1] + rotated[1],
          start.focalPoint[2] + rotated[2],
        ],
        viewUp: start.viewUp as Types.Point3,
      })
      viewport.render()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyToken, mode, rotation])

  // Linked cameras, in both directions: MPR slice + zoom/pan, or 3D rotation + zoom/pan.
  useEffect(() => {
    const main = getViewport('main')
    const compare = getViewport('compare')
    const mainElement = elements.current.main
    const compareElement = elements.current.compare
    if (readyToken === 0 || !main || !compare || !mainElement || !compareElement) return
    if (!linkSlices && !linkZoomPan) return

    const mainCamera = readCamera(main)
    const compareCamera = readCamera(compare)
    if (!mainCamera || !compareCamera) return
    // Same study: one coordinate system, so the same position is the same anatomy. Otherwise keep
    // what is side by side now (both start at their volume centre, or the user lined them up).
    const offsetMm = sameStudy && !keepCurrentAlignment ? 0 : sliceOffset(mainCamera, compareCamera)
    const viewportOf: Record<Pane, VolumeViewport> = { main, compare }

    function follow(sourcePane: Pane) {
      const targetPane: Pane = sourcePane === 'main' ? 'compare' : 'main'
      const source = readCamera(viewportOf[sourcePane])
      const target = readCamera(viewportOf[targetPane])
      const sourceStart = startCameras.current[sourcePane]
      const targetStart = startCameras.current[targetPane]
      if (!source || !target || !sourceStart || !targetStart) return
      const next =
        mode === '3d'
          ? follow3dCamera(source, sourceStart, target, targetStart, {
              rotation: linkSlices,
              zoomPan: linkZoomPan,
            })
          : followCamera(source, sourceStart, target, targetStart, {
              slices: linkSlices,
              zoomPan: linkZoomPan,
              offsetMm: sourcePane === 'main' ? offsetMm : -offsetMm,
            })
      if (!next) return
      viewportOf[targetPane].setCamera({
        focalPoint: next.focalPoint as Types.Point3,
        position: next.position as Types.Point3,
        parallelScale: next.parallelScale,
        ...('viewUp' in next ? { viewUp: next.viewUp as Types.Point3 } : {}),
      })
      viewportOf[targetPane].render()
    }

    const onMainCamera = () => follow('main')
    const onCompareCamera = () => follow('compare')
    mainElement.addEventListener(Enums.Events.CAMERA_MODIFIED, onMainCamera)
    compareElement.addEventListener(Enums.Events.CAMERA_MODIFIED, onCompareCamera)
    follow('main')
    return () => {
      mainElement.removeEventListener(Enums.Events.CAMERA_MODIFIED, onMainCamera)
      compareElement.removeEventListener(Enums.Events.CAMERA_MODIFIED, onCompareCamera)
    }
    // getViewport only reads refs. plane and resetToken are included so the offset is measured
    // again after the panes were turned or reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    readyToken,
    mode,
    plane,
    resetToken,
    linkSlices,
    linkZoomPan,
    sameStudy,
    keepCurrentAlignment,
  ])

  // MPR: linked window/level and invert.
  useEffect(() => {
    if (readyToken === 0 || mode !== 'mpr' || !linkWindowLevel) return
    const main = getViewport('main')
    const compare = getViewport('compare')
    if (!main || !compare) return
    const id = `ng-mpr-voi-sync-${Math.random().toString(36).slice(2)}`
    const synchronizer = synchronizers.createVOISynchronizer(id, {
      syncInvertState: true,
      syncColormap: false,
    })
    for (const pane of PANES)
      synchronizer.add({
        renderingEngineId: engineId,
        viewportId: viewportIds[pane],
      })
    const voiRange = (main.getProperties() as { voiRange?: Types.VOIRange } | undefined)?.voiRange
    if (voiRange) {
      compare.setProperties({ voiRange })
      compare.render()
    }
    return () => SynchronizerManager.destroySynchronizer(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyToken, mode, linkWindowLevel])

  const viewLabel = mode === '3d' ? '3D' : plane[0]!.toUpperCase() + plane.slice(1)

  return (
    <div ref={containerRef} className="flex h-full min-h-[420px] flex-col gap-2">
      <p className="text-[11px] text-muted-foreground">
        {mode === '3d'
          ? 'Left-drag: rotate · Right-drag: zoom · Middle-drag: pan · Raise Threshold to hide background noise'
          : 'Left-drag: window/level · Wheel: scroll slices · Right-drag: zoom · Middle-drag: pan'}
      </p>

      {error && (
        <div
          role="alert"
          className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive"
        >
          {error}
        </div>
      )}
      {tooFewSlices && (
        <div
          role="alert"
          className="rounded border border-amber-400/50 bg-amber-50 p-2 text-xs text-amber-900"
        >
          Not suitable for {mode === '3d' ? '3D' : 'MPR'}: both series need at least{' '}
          {MIN_SLICES_FOR_VOLUME} slices.
        </div>
      )}

      <div
        className="relative grid min-h-[360px] flex-1 grid-cols-2 gap-2"
        aria-label={mode === '3d' ? '3D comparison' : 'MPR comparison'}
      >
        {PANES.map((pane) => (
          <div key={pane} className="relative overflow-hidden rounded border bg-black">
            <div
              ref={(element) => {
                elements.current[pane] = element
              }}
              data-testid={pane === 'main' ? 'mpr-compare-main' : 'mpr-compare-other'}
              className="h-full w-full"
              onContextMenu={(event) => event.preventDefault()}
            />
            <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-2 py-1 text-xs font-medium text-white">
              {viewLabel} · {pane === 'main' ? mainLabel : compareLabel}
            </span>
          </div>
        ))}

        {loadingText && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded bg-black/75 px-3 py-2 text-xs font-medium text-white">
              {loadingText}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
