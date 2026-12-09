import { useEffect, useRef, useState } from 'react'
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
  CrosshairsTool,
  PanTool,
  StackScrollTool,
  ToolGroupManager,
  TrackballRotateTool,
  ZoomTool,
  Enums as toolEnums,
} from '@cornerstonejs/tools'
import { ensureCornerstoneInitialized } from './cornerstoneInit'
import { computeAutoWindowLevel } from './windowLevel'

interface AdvancedViewerPanelProps {
  imageIds: string[]
}

type AdvancedMode = 'mpr' | '3d'
type ColourPreset = 'Grayscale' | 'Hot Iron' | 'Blue-Red'
type Point3 = [number, number, number]

const MPR_VIEWPORT_IDS = ['ng-axial', 'ng-sagittal', 'ng-coronal'] as const
const VOLUME_3D_VIEWPORT_ID = 'ng-volume-3d'
const MIN_SLICES_FOR_VOLUME = 3

const DEFAULTS = {
  opacity: 0.8,
  threshold: 15,
  rotation: 0,
  colour: 'Grayscale' as ColourPreset,
}

/** The parts of vtk.js' volume property this panel changes (typed locally to avoid a vtk.js type import). */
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

interface IntensityRange {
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
    | { getProperty?: () => VolumePropertyLike }
    | undefined
  return actor?.getProperty?.() ?? null
}

/** Rotates vector v around a unit axis by `degrees` (Rodrigues' rotation formula). */
function rotateAroundAxis(v: Point3, axis: Point3, degrees: number): Point3 {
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

export function AdvancedViewerPanel({ imageIds }: AdvancedViewerPanelProps) {
  const [mode, setMode] = useState<AdvancedMode>('mpr')
  const [error, setError] = useState<string | null>(null)
  const [loadingText, setLoadingText] = useState<string | null>(null)
  const [readyToken, setReadyToken] = useState(0)
  const [opacity, setOpacity] = useState(DEFAULTS.opacity)
  const [threshold, setThreshold] = useState(DEFAULTS.threshold)
  const [rotation, setRotation] = useState(DEFAULTS.rotation)
  const [colourPreset, setColourPreset] = useState<ColourPreset>(DEFAULTS.colour)

  const engineRef = useRef<RenderingEngine | null>(null)
  const rangeRef = useRef<IntensityRange | null>(null)
  const baseCameraRef = useRef<{ position: Point3; focalPoint: Point3; viewUp: Point3 } | null>(null)
  const refs = useRef<(HTMLDivElement | null)[]>([])
  const containerRef = useRef<HTMLDivElement | null>(null)

  const notEnoughSlices = imageIds.length > 0 && imageIds.length < MIN_SLICES_FOR_VOLUME

  // Build the rendering engine, load every slice, create the volume and attach it to the viewports.
  useEffect(() => {
    if (imageIds.length < MIN_SLICES_FOR_VOLUME) return

    let cancelled = false
    let engine: RenderingEngine | null = null
    let toolGroupId: string | null = null
    let resizeObserver: ResizeObserver | null = null
    const volumeId = `cornerstoneStreamingImageVolume:ng-advanced-${Math.random().toString(36).slice(2)}`

    function teardown() {
      resizeObserver?.disconnect()
      resizeObserver = null
      if (toolGroupId) {
        try {
          ToolGroupManager.destroyToolGroup(toolGroupId)
        } catch {
          /* already gone */
        }
        toolGroupId = null
      }
      try {
        engine?.destroy()
      } catch {
        /* already destroyed */
      }
      engine = null
      // The volume may still be loading (or never created) when the panel closes.
      if (cache.getVolume(volumeId)) {
        try {
          cache.removeVolumeLoadObject(volumeId)
        } catch {
          /* already removed */
        }
      }
    }

    async function setup() {
      try {
        setError(null)
        setLoadingText('Preparing viewer…')
        await ensureCornerstoneInitialized()
        if (cancelled) return

        // 1. Load every slice first. With wadouri the DICOM metadata (position, orientation,
        //    spacing) only exists once a file is loaded, and the volume loader needs it.
        let loaded = 0
        setLoadingText(`Loading slices 0 / ${imageIds.length}…`)
        const images = await Promise.all(
          imageIds.map((imageId) =>
            imageLoader.loadAndCacheImage(imageId).then((image) => {
              loaded += 1
              if (!cancelled) setLoadingText(`Loading slices ${loaded} / ${imageIds.length}…`)
              return image
            }),
          ),
        )
        if (cancelled) return

        let min = Number.POSITIVE_INFINITY
        let max = Number.NEGATIVE_INFINITY
        for (const image of images) {
          const slope = typeof image.slope === 'number' ? image.slope : 1
          const intercept = typeof image.intercept === 'number' ? image.intercept : 0
          min = Math.min(min, image.minPixelValue * slope + intercept)
          max = Math.max(max, image.maxPixelValue * slope + intercept)
        }
        if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
          min = 0
          max = 1000
        }
        rangeRef.current = { min, max }

        // Automatic contrast for the MPR panels from the middle slice (1st–99th percentile).
        const middle = images[Math.floor(images.length / 2)]
        const middlePixels = middle?.getPixelData?.()
        const autoVoi = middlePixels
          ? computeAutoWindowLevel(
              middlePixels,
              typeof middle?.slope === 'number' ? middle.slope : 1,
              typeof middle?.intercept === 'number' ? middle.intercept : 0,
            )
          : { lower: min, upper: max }

        // 2. Create the volume AND load it. createAndCacheVolume only allocates an empty
        //    volume; without load() the voxels stay zero and every view renders black.
        setLoadingText('Building volume…')
        const volume = await volumeLoader.createAndCacheVolume(volumeId, { imageIds })
        if (cancelled) {
          teardown()
          return
        }
        if ('load' in volume && typeof volume.load === 'function') {
          volume.load()
        }

        const engineId = `ng-advanced-engine-${Math.random().toString(36).slice(2)}`
        engine = new RenderingEngine(engineId)
        engineRef.current = engine

        toolGroupId = `ng-advanced-tools-${Math.random().toString(36).slice(2)}`
        const toolGroup = ToolGroupManager.createToolGroup(toolGroupId)
        if (!toolGroup) throw new Error('Could not create the viewer tool group')

        if (mode === 'mpr') {
          const orientations = [
            Enums.OrientationAxis.AXIAL,
            Enums.OrientationAxis.SAGITTAL,
            Enums.OrientationAxis.CORONAL,
          ]
          MPR_VIEWPORT_IDS.forEach((viewportId, index) => {
            const element = refs.current[index]
            if (!element || !engine) throw new Error('MPR viewports were not ready')
            engine.enableElement({
              viewportId,
              type: Enums.ViewportType.ORTHOGRAPHIC,
              element,
              defaultOptions: { background: [0, 0, 0], orientation: orientations[index] },
            })
          })

          await setVolumesForViewports(engine, [{ volumeId }], [...MPR_VIEWPORT_IDS])
          if (cancelled || !engine) return

          for (const viewportId of MPR_VIEWPORT_IDS) {
            const viewport = engine.getViewport(viewportId) as VolumeViewport | undefined
            viewport?.setProperties({ voiRange: { lower: autoVoi.lower, upper: autoVoi.upper } })
            toolGroup.addViewport(viewportId, engineId)
          }

          toolGroup.addTool(CrosshairsTool.toolName)
          toolGroup.addTool(PanTool.toolName)
          toolGroup.addTool(ZoomTool.toolName)
          toolGroup.addTool(StackScrollTool.toolName)
          toolGroup.setToolActive(CrosshairsTool.toolName, {
            bindings: [{ mouseButton: toolEnums.MouseBindings.Primary }],
          })
          toolGroup.setToolActive(PanTool.toolName, {
            bindings: [{ mouseButton: toolEnums.MouseBindings.Auxiliary }],
          })
          toolGroup.setToolActive(ZoomTool.toolName, {
            bindings: [{ mouseButton: toolEnums.MouseBindings.Secondary }],
          })
          toolGroup.setToolActive(StackScrollTool.toolName, {
            bindings: [{ mouseButton: toolEnums.MouseBindings.Wheel }],
          })

          engine.renderViewports([...MPR_VIEWPORT_IDS])
        } else {
          const element = refs.current[3]
          if (!element) throw new Error('3D viewport was not ready')

          engine.enableElement({
            viewportId: VOLUME_3D_VIEWPORT_ID,
            type: Enums.ViewportType.VOLUME_3D,
            element,
            defaultOptions: { background: [0, 0, 0] },
          })

          await setVolumesForViewports(engine, [{ volumeId }], [VOLUME_3D_VIEWPORT_ID])
          if (cancelled || !engine) return

          const viewport = engine.getViewport(VOLUME_3D_VIEWPORT_ID) as VolumeViewport
          // MR preset for lighting/shading; opacity and colour are then set from the data range
          // by the appearance effect below (the old CT-Bone preset hid almost all MRI intensities).
          viewport.setProperties({ preset: 'MR-Default' })
          viewport.resetCamera()
          const camera = viewport.getCamera()
          if (camera.position && camera.focalPoint && camera.viewUp) {
            baseCameraRef.current = {
              position: [...camera.position] as Point3,
              focalPoint: [...camera.focalPoint] as Point3,
              viewUp: [...camera.viewUp] as Point3,
            }
          }

          toolGroup.addViewport(VOLUME_3D_VIEWPORT_ID, engineId)
          toolGroup.addTool(TrackballRotateTool.toolName)
          toolGroup.addTool(PanTool.toolName)
          toolGroup.addTool(ZoomTool.toolName)
          toolGroup.setToolActive(TrackballRotateTool.toolName, {
            bindings: [{ mouseButton: toolEnums.MouseBindings.Primary }],
          })
          toolGroup.setToolActive(PanTool.toolName, {
            bindings: [{ mouseButton: toolEnums.MouseBindings.Auxiliary }],
          })
          toolGroup.setToolActive(ZoomTool.toolName, {
            bindings: [{ mouseButton: toolEnums.MouseBindings.Secondary }],
          })
          viewport.render()
        }

        // Keep the canvases sized to their panels.
        if (containerRef.current && typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => {
            try {
              engine?.resize(true, true)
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
            `This series could not be shown in ${mode === 'mpr' ? 'MPR' : '3D'}: ${message}. ` +
              'MPR and 3D need one volumetric series whose slices share the same orientation and spacing.',
          )
        }
      }
    }

    void setup()

    return () => {
      cancelled = true
      teardown()
      engineRef.current = null
      baseCameraRef.current = null
    }
  }, [imageIds, mode])

  // 3D appearance: colour, opacity and threshold, applied straight to the volume's transfer functions.
  useEffect(() => {
    if (mode !== '3d' || readyToken === 0) return
    const viewport = engineRef.current?.getViewport(VOLUME_3D_VIEWPORT_ID) as VolumeViewport | undefined
    const property = getVolumeProperty(viewport)
    const range = rangeRef.current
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
  }, [mode, readyToken, opacity, threshold, colourPreset])

  // 3D rotation slider: turns the camera around the volume's vertical axis.
  useEffect(() => {
    if (mode !== '3d' || readyToken === 0) return
    const viewport = engineRef.current?.getViewport(VOLUME_3D_VIEWPORT_ID) as VolumeViewport | undefined
    const base = baseCameraRef.current
    if (!viewport || !base) return

    const offset: Point3 = [
      base.position[0] - base.focalPoint[0],
      base.position[1] - base.focalPoint[1],
      base.position[2] - base.focalPoint[2],
    ]
    const rotated = rotateAroundAxis(offset, base.viewUp, rotation)
    const position: Types.Point3 = [
      base.focalPoint[0] + rotated[0],
      base.focalPoint[1] + rotated[1],
      base.focalPoint[2] + rotated[2],
    ]
    viewport.setCamera({ position, focalPoint: base.focalPoint, viewUp: base.viewUp })
    viewport.render()
  }, [mode, readyToken, rotation])

  function resetAdvancedView() {
    setOpacity(DEFAULTS.opacity)
    setThreshold(DEFAULTS.threshold)
    setColourPreset(DEFAULTS.colour)
    setRotation(DEFAULTS.rotation)

    const engine = engineRef.current
    if (!engine) return
    if (mode === '3d') {
      const viewport = engine.getViewport(VOLUME_3D_VIEWPORT_ID) as VolumeViewport | undefined
      if (viewport) {
        viewport.resetCamera()
        const camera = viewport.getCamera()
        if (camera.position && camera.focalPoint && camera.viewUp) {
          baseCameraRef.current = {
            position: [...camera.position] as Point3,
            focalPoint: [...camera.focalPoint] as Point3,
            viewUp: [...camera.viewUp] as Point3,
          }
        }
        viewport.render()
      }
    } else {
      for (const viewportId of MPR_VIEWPORT_IDS) {
        const viewport = engine.getViewport(viewportId) as VolumeViewport | undefined
        viewport?.resetCamera()
        viewport?.render()
      }
    }
  }

  return (
    <div ref={containerRef} className="flex h-full min-h-[420px] flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 rounded-md border bg-card p-2 text-xs">
        <div className="flex rounded border p-0.5">
          <button type="button" onClick={() => setMode('mpr')} className={`rounded px-2 py-1 ${mode === 'mpr' ? 'bg-primary text-primary-foreground' : ''}`}>MPR</button>
          <button type="button" onClick={() => setMode('3d')} className={`rounded px-2 py-1 ${mode === '3d' ? 'bg-primary text-primary-foreground' : ''}`}>3D Volume</button>
        </div>

        {mode === '3d' && (
          <>
            <label className="flex items-center gap-1">Colour
              <select value={colourPreset} onChange={(event) => setColourPreset(event.target.value as ColourPreset)} className="h-7 rounded border bg-background px-2">
                <option>Grayscale</option>
                <option>Hot Iron</option>
                <option>Blue-Red</option>
              </select>
            </label>
            <label className="flex items-center gap-1">Opacity {opacity.toFixed(2)}
              <input type="range" min={0.05} max={1} step={0.05} value={opacity} onChange={(event) => setOpacity(Number(event.target.value))} />
            </label>
            <label className="flex items-center gap-1">Threshold {threshold}%
              <input type="range" min={0} max={90} step={1} value={threshold} onChange={(event) => setThreshold(Number(event.target.value))} />
            </label>
            <label className="flex items-center gap-1">Rotation {rotation}°
              <input type="range" min={0} max={360} step={1} value={rotation} onChange={(event) => setRotation(Number(event.target.value))} />
            </label>
          </>
        )}

        <button type="button" onClick={resetAdvancedView} className="ml-auto rounded border px-2 py-1">Reset advanced view</button>
      </div>

      <p className="text-[11px] text-muted-foreground">
        {mode === 'mpr'
          ? 'Left-drag: crosshairs (moves all three planes) · Wheel: scroll slices · Right-drag: zoom · Middle-drag: pan'
          : 'Left-drag: rotate · Right-drag: zoom · Middle-drag: pan · Raise Threshold to hide background noise'}
      </p>

      {error && <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">{error}</div>}
      {notEnoughSlices && (
        <div role="alert" className="rounded border border-amber-400/50 bg-amber-50 p-2 text-xs text-amber-900">
          Not suitable for MPR / 3D: this series has only {imageIds.length} slice(s). Choose a volumetric series with at least {MIN_SLICES_FOR_VOLUME} slices.
        </div>
      )}

      <div className="relative flex min-h-[360px] flex-1">
        {mode === 'mpr' ? (
          <div className="grid flex-1 grid-cols-3 gap-2">
            {['Axial', 'Sagittal', 'Coronal'].map((label, index) => (
              <div key={label} className="relative overflow-hidden rounded border bg-black">
                <div ref={(element) => { refs.current[index] = element }} className="h-full w-full" onContextMenu={(event) => event.preventDefault()} />
                <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-2 py-1 text-xs font-medium text-white">{label}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="relative flex-1 overflow-hidden rounded border bg-black">
            <div ref={(element) => { refs.current[3] = element }} className="h-full w-full" onContextMenu={(event) => event.preventDefault()} />
            <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-2 py-1 text-xs font-medium text-white">Volume 3D</span>
          </div>
        )}

        {loadingText && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded bg-black/75 px-3 py-2 text-xs font-medium text-white">{loadingText}</span>
          </div>
        )}
      </div>

      {!imageIds.length && <div className="text-xs text-muted-foreground">This series has no loaded instances.</div>}
    </div>
  )
}
