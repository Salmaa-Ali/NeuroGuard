import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Enums, RenderingEngine, type StackViewport } from '@cornerstonejs/core'
import {
  Enums as csToolsEnums,
  PanTool,
  PlanarRotateTool,
  StackScrollTool,
  ToolGroupManager,
  WindowLevelTool,
  ZoomTool,
} from '@cornerstonejs/tools'
import { API_BASE_URL } from '@/api/client'
import { useAuth } from '@/auth/context'
import { toApiError } from '@/api/errors'
import { classifyDicomSeries, type TumourDemoResult } from '@/features/cdss/api'
import { enhanceDicomInstance, useDicomStudyByUid, useSeriesInstances } from '../api'
import { AdvancedViewerPanel } from './AdvancedViewerPanel'
import { ensureCornerstoneInitialized } from './cornerstoneInit'
import {
  computeAutoWindowLevel,
  MRI_WINDOW_PRESETS,
  voiRangeToWindowLevel,
  windowLevelToVoiRange,
} from './windowLevel'

type ActiveToolName = 'WindowLevel' | 'Pan' | 'Zoom' | 'StackScroll' | 'PlanarRotate'

const TOOL_MAP: Record<ActiveToolName, string> = {
  WindowLevel: WindowLevelTool.toolName,
  Pan: PanTool.toolName,
  Zoom: ZoomTool.toolName,
  StackScroll: StackScrollTool.toolName,
  PlanarRotate: PlanarRotateTool.toolName,
}

/**
 * Mouse buttons a tool keeps even when it is not the left-click tool, so the wheel always scrolls,
 * middle-drag always pans and right-drag always zooms.
 */
const DEFAULT_BINDINGS: Partial<Record<ActiveToolName, csToolsEnums.MouseBindings>> = {
  StackScroll: csToolsEnums.MouseBindings.Wheel,
  Pan: csToolsEnums.MouseBindings.Auxiliary,
  Zoom: csToolsEnums.MouseBindings.Secondary,
}

export function ViewerPage() {
  const { studyUid = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const studyQuery = useDicomStudyByUid(studyUid)

  const selectedSeriesId =
    searchParams.get('seriesId') ?? studyQuery.data?.series[0]?.id ?? ''
  const instancesQuery = useSeriesInstances(selectedSeriesId)
  const selectedSeries = studyQuery.data?.series.find((s) => s.id === selectedSeriesId)

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const renderingEngineRef = useRef<RenderingEngine | null>(null)
  const viewportIdRef = useRef(`ng-viewport-${Math.random().toString(36).slice(2)}`)
  const renderingEngineIdRef = useRef(`ng-engine-${Math.random().toString(36).slice(2)}`)
  const toolGroupIdRef = useRef(`ng-tools-${Math.random().toString(36).slice(2)}`)

  const [activeTool, setActiveTool] = useState<ActiveToolName>('WindowLevel')
  const [sliceIndex, setSliceIndex] = useState(0)
  const [windowWidth, setWindowWidth] = useState(800)
  const [windowCenter, setWindowCenter] = useState(400)
  const [selectedPreset, setSelectedPreset] = useState('')
  const [inverted, setInverted] = useState(false)
  const [flipH, setFlipH] = useState(false)
  const [flipV, setFlipV] = useState(false)
  const [rotationDeg, setRotationDeg] = useState(0)
  const [viewerError, setViewerError] = useState<string | null>(null)
  const [isReady, setIsReady] = useState(false)
  const [viewerMode, setViewerMode] = useState<'stack' | 'advanced'>('stack')
  const [enhancementFilter, setEnhancementFilter] = useState<'gaussian' | 'median' | 'unsharp'>('gaussian')
  const [enhancementStrength, setEnhancementStrength] = useState(0.5)
  const [enhancedImageUrl, setEnhancedImageUrl] = useState<string | null>(null)
  const { user } = useAuth()
  const canRunCdss = user?.scope === 'NEUROLOGIST' || user?.scope === 'RADIOLOGIST'
  const [enhancementError, setEnhancementError] = useState<string | null>(null)
  const [enhancementBusy, setEnhancementBusy] = useState(false)
  const [triageBusy, setTriageBusy] = useState(false)
  const [triageError, setTriageError] = useState<string | null>(null)
  const [triageResult, setTriageResult] = useState<TumourDemoResult | null>(null)

  const imageIds = useMemo(() => {
    const list = instancesQuery.data ?? []
    return list.map((inst) => `wadouri:${API_BASE_URL}/api/dicom/instances/${inst.id}/file`)
  }, [instancesQuery.data])

  const getViewport = useCallback((): StackViewport | null => {
    const engine = renderingEngineRef.current
    if (!engine) return null
    return (engine.getViewport(viewportIdRef.current) as StackViewport | undefined) ?? null
  }, [])

  // Initialize Cornerstone3D RenderingEngine & ToolGroup when instances are available
  useEffect(() => {
    const element = viewportRef.current
    if (!element || imageIds.length === 0) {
      return
    }

    let cancelled = false
    let resizeObserver: ResizeObserver | null = null
    const renderingEngineId = renderingEngineIdRef.current
    const viewportId = viewportIdRef.current
    const toolGroupId = toolGroupIdRef.current

    async function setup() {
      try {
        setViewerError(null)
        await ensureCornerstoneInitialized()
        if (cancelled || !viewportRef.current) return

        const engine = new RenderingEngine(renderingEngineId)
        renderingEngineRef.current = engine

        engine.enableElement({
          viewportId,
          type: Enums.ViewportType.STACK,
          element: viewportRef.current,
          defaultOptions: {
            background: [0, 0, 0],
          },
        })

        let toolGroup = ToolGroupManager.getToolGroup(toolGroupId)
        if (!toolGroup) {
          toolGroup = ToolGroupManager.createToolGroup(toolGroupId)
        }
        if (toolGroup) {
          toolGroup.addTool(WindowLevelTool.toolName)
          toolGroup.addTool(PanTool.toolName)
          toolGroup.addTool(ZoomTool.toolName)
          toolGroup.addTool(StackScrollTool.toolName)
          toolGroup.addTool(PlanarRotateTool.toolName)
          toolGroup.addViewport(viewportId, renderingEngineId)

          toolGroup.setToolActive(WindowLevelTool.toolName, {
            bindings: [{ mouseButton: csToolsEnums.MouseBindings.Primary }],
          })
          toolGroup.setToolActive(PanTool.toolName, {
            bindings: [{ mouseButton: csToolsEnums.MouseBindings.Auxiliary }],
          })
          toolGroup.setToolActive(ZoomTool.toolName, {
            bindings: [{ mouseButton: csToolsEnums.MouseBindings.Secondary }],
          })
          toolGroup.setToolActive(StackScrollTool.toolName, {
            bindings: [{ mouseButton: csToolsEnums.MouseBindings.Wheel }],
          })
        }

        const vp = engine.getViewport(viewportId) as StackViewport
        await vp.setStack(imageIds, 0)
        if (cancelled) return

        // A new series starts from a clean view: the buttons must match the viewport.
        setSliceIndex(0)
        setActiveTool('WindowLevel')
        setInverted(false)
        setFlipH(false)
        setFlipV(false)
        setRotationDeg(0)
        setSelectedPreset('')
        setIsReady(true)

        // Keep the canvas the same size as its panel (window resize, sidebar, etc.).
        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => {
            try {
              renderingEngineRef.current?.resize(true, true)
            } catch {
              /* engine destroyed */
            }
          })
          if (viewportRef.current) resizeObserver.observe(viewportRef.current)
        }

        if (!applyAutoWindowLevel(vp)) {
          const props = vp.getProperties()
          if (props.voiRange) {
            const wl = voiRangeToWindowLevel(props.voiRange.lower, props.voiRange.upper)
            setWindowWidth(wl.windowWidth)
            setWindowCenter(wl.windowCenter)
          }
        }
        vp.render()
      } catch (err) {
        if (!cancelled) {
          setViewerError(err instanceof Error ? err.message : 'Failed to initialize DICOM viewer')
        }
      }
    }

    void setup()

    const onNewImage = (evt: Event) => {
      const detail = (evt as CustomEvent<{ imageIdIndex?: number }>).detail
      if (typeof detail?.imageIdIndex === 'number') {
        setSliceIndex(detail.imageIdIndex)
      }
    }

    const onVoiModified = (evt: Event) => {
      const detail = (evt as CustomEvent<{ range?: { lower: number; upper: number } }>).detail
      if (detail?.range) {
        const wl = voiRangeToWindowLevel(detail.range.lower, detail.range.upper)
        setWindowWidth(wl.windowWidth)
        setWindowCenter(wl.windowCenter)
      }
    }

    element.addEventListener(Enums.Events.STACK_NEW_IMAGE, onNewImage)
    element.addEventListener(Enums.Events.VOI_MODIFIED, onVoiModified)

    return () => {
      cancelled = true
      setIsReady(false)
      resizeObserver?.disconnect()
      element.removeEventListener(Enums.Events.STACK_NEW_IMAGE, onNewImage)
      element.removeEventListener(Enums.Events.VOI_MODIFIED, onVoiModified)
      ToolGroupManager.destroyToolGroup(toolGroupId)
      renderingEngineRef.current?.destroy()
      renderingEngineRef.current = null
    }
  }, [imageIds])

  // Switch active left-click tool
  function handleSelectTool(tool: ActiveToolName) {
    setActiveTool(tool)
    const toolGroup = ToolGroupManager.getToolGroup(toolGroupIdRef.current)
    if (!toolGroup) return

    // First release every tool, then give the chosen tool the left button plus its default
    // button, and give the other tools back their default buttons. (Previously choosing
    // "Scroll" removed the mouse-wheel binding, and bindings could pile up between clicks.)
    for (const csName of Object.values(TOOL_MAP)) {
      toolGroup.setToolPassive(csName, { removeAllBindings: true })
    }
    for (const [key, csName] of Object.entries(TOOL_MAP) as [ActiveToolName, string][]) {
      const defaultBinding = DEFAULT_BINDINGS[key]
      const bindings: { mouseButton: csToolsEnums.MouseBindings }[] = []
      if (key === tool) bindings.push({ mouseButton: csToolsEnums.MouseBindings.Primary })
      if (defaultBinding !== undefined) bindings.push({ mouseButton: defaultBinding })
      if (bindings.length > 0) toolGroup.setToolActive(csName, { bindings })
    }
  }

  function handleSliceChange(nextIndex: number) {
    const clamped = Math.max(0, Math.min(imageIds.length - 1, nextIndex))
    setSliceIndex(clamped)
    // A processed image belongs to one slice: moving to another slice shows the original again.
    if (enhancedImageUrl) handleReturnToOriginal()
    const vp = getViewport()
    if (vp) {
      void vp.setImageIdIndex(clamped)
    }
  }

  function applyWindowLevel(nextWidth: number, nextCenter: number) {
    const safeWidth = Math.max(1, nextWidth)
    setWindowWidth(safeWidth)
    setWindowCenter(nextCenter)
    const vp = getViewport()
    if (vp) {
      vp.setProperties({ voiRange: windowLevelToVoiRange(safeWidth, nextCenter) })
      vp.render()
    }
  }

  function applyAutoWindowLevel(vp: StackViewport): boolean {
    const csImage = vp.getCornerstoneImage()
    const pixelData = csImage?.getPixelData?.()
    if (!pixelData) return false

    const slope = typeof csImage.slope === 'number' ? csImage.slope : 1
    const intercept = typeof csImage.intercept === 'number' ? csImage.intercept : 0
    const auto = computeAutoWindowLevel(pixelData, slope, intercept)
    setSelectedPreset('')
    setWindowWidth(auto.windowWidth)
    setWindowCenter(auto.windowCenter)
    vp.setProperties({ voiRange: { lower: auto.lower, upper: auto.upper } })
    vp.render()
    return true
  }

  function handlePresetChange(presetId: string) {
    setSelectedPreset(presetId)
    const preset = MRI_WINDOW_PRESETS.find((p) => p.id === presetId)
    if (preset) {
      applyWindowLevel(preset.windowWidth, preset.windowCenter)
    }
  }

  function handleAutoWindowLevel() {
    const vp = getViewport()
    if (!vp) return
    applyAutoWindowLevel(vp)
  }

  function handleRotate90() {
    const vp = getViewport()
    // Start from the viewport's real rotation, so "Rotate Drag" and "Rotate 90°" combine correctly.
    const current = vp?.getViewPresentation()?.rotation ?? rotationDeg
    const next = (((Math.round(current / 90) * 90 + 90) % 360) + 360) % 360
    setRotationDeg(next)
    if (vp) {
      vp.setViewPresentation({ rotation: next })
      vp.render()
    }
  }

  function handleFlipHorizontal() {
    const next = !flipH
    setFlipH(next)
    const vp = getViewport()
    if (vp) {
      vp.setCamera({ flipHorizontal: next })
      vp.render()
    }
  }

  function handleFlipVertical() {
    const next = !flipV
    setFlipV(next)
    const vp = getViewport()
    if (vp) {
      vp.setCamera({ flipVertical: next })
      vp.render()
    }
  }

  function handleToggleInvert() {
    const next = !inverted
    setInverted(next)
    const vp = getViewport()
    if (vp) {
      vp.setProperties({ invert: next })
      vp.render()
    }
  }

  async function handleEnhance() {
    const instanceId = instancesQuery.data?.[sliceIndex]?.id
    if (!instanceId) return

    setEnhancementBusy(true)
    setEnhancementError(null)
    try {
      const blob = await enhanceDicomInstance(instanceId, enhancementFilter, enhancementStrength)
      if (enhancedImageUrl) URL.revokeObjectURL(enhancedImageUrl)
      setEnhancedImageUrl(URL.createObjectURL(blob))
    } catch (error) {
      setEnhancedImageUrl(null)
      setEnhancementError(error instanceof Error ? error.message : 'Image enhancement failed')
    } finally {
      setEnhancementBusy(false)
    }
  }

  function handleReturnToOriginal() {
    if (enhancedImageUrl) URL.revokeObjectURL(enhancedImageUrl)
    setEnhancedImageUrl(null)
    setEnhancementError(null)
  }

  async function handleRunSliceTriage() {
    const activeInstance = instancesQuery.data?.[sliceIndex]
    if (!selectedSeriesId || !activeInstance) return
    setTriageBusy(true)
    setTriageError(null)
    try {
      const res = await classifyDicomSeries(selectedSeriesId, activeInstance.id)
      setTriageResult(res)
    } catch (err) {
      setTriageError(toApiError(err).message)
    } finally {
      setTriageBusy(false)
    }
  }

  function handleReset() {
    setInverted(false)
    setFlipH(false)
    setFlipV(false)
    setRotationDeg(0)
    setSelectedPreset('')
    const vp = getViewport()
    if (vp) {
      vp.resetProperties()
      vp.setCamera({ flipHorizontal: false, flipVertical: false })
      vp.setViewPresentation({ rotation: 0 })
      vp.resetCamera()
      if (!applyAutoWindowLevel(vp)) {
        const props = vp.getProperties()
        if (props.voiRange) {
          const wl = voiRangeToWindowLevel(props.voiRange.lower, props.voiRange.upper)
          setWindowWidth(wl.windowWidth)
          setWindowCenter(wl.windowCenter)
        }
      }
      vp.render()
    }
  }

  return (
    <div className="flex h-[calc(100vh-8rem)] flex-col gap-3">
      {/* Study & Series Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-sm">
        <div>
          <p className="font-semibold">
            {studyQuery.data
              ? `${studyQuery.data.patientName ?? 'Patient'} (${studyQuery.data.accessionNumber ?? 'No accession'}) — ${studyQuery.data.studyDescription ?? 'MRI Study'}`
              : `Study ${studyUid}`}
          </p>
          {selectedSeries && (
            <p className="text-xs text-muted-foreground">
              Series #{selectedSeries.seriesNumber ?? '—'}:{' '}
              {selectedSeries.seriesDescription || 'Untitled'} ({selectedSeries.sequenceType}) ·{' '}
              {selectedSeries.sliceCount} slices
              {selectedSeries.sliceThickness != null ? ` · ${selectedSeries.sliceThickness} mm` : ''}
              {selectedSeries.repetitionTime != null ? ` · TR ${selectedSeries.repetitionTime} ms` : ''}
              {selectedSeries.echoTime != null ? ` · TE ${selectedSeries.echoTime} ms` : ''}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {studyQuery.data && studyQuery.data.series.length > 0 && (
            <select
              aria-label="Select DICOM series"
              value={selectedSeriesId}
              onChange={(e) => {
                handleReturnToOriginal()
                setSearchParams({ seriesId: e.target.value })
              }}
              className="h-9 rounded-md border bg-background px-2.5 text-xs"
            >
              {studyQuery.data.series.map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.seriesNumber ?? '—'} {s.sequenceType} — {s.seriesDescription || 'Series'} (
                  {s.sliceCount} slices)
                </option>
              ))}
            </select>
          )}
          <Link
            to="/studies"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent"
          >
            Back to Series Browser
          </Link>
        </div>
      </div>

      {/* Interactive Viewer & W/L Toolbar (slice viewer only; the advanced panel has its own controls) */}
      <div className={`flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs ${viewerMode === 'advanced' ? 'hidden' : ''}`}>
        <div className="flex items-center gap-1 border-r pr-2">
          {(
            [
              ['WindowLevel', 'W/L Drag'],
              ['Pan', 'Pan'],
              ['Zoom', 'Zoom'],
              ['StackScroll', 'Scroll'],
              ['PlanarRotate', 'Rotate Drag'],
            ] as [ActiveToolName, string][]
          ).map(([toolKey, label]) => (
            <button
              key={toolKey}
              type="button"
              onClick={() => handleSelectTool(toolKey)}
              className={`rounded px-2.5 py-1 font-medium transition-colors ${
                activeTool === toolKey
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-foreground hover:bg-muted/80'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 border-r pr-2">
          <button
            type="button"
            onClick={handleRotate90}
            className="rounded bg-muted px-2.5 py-1 font-medium hover:bg-muted/80"
          >
            Rotate 90°
          </button>
          <button
            type="button"
            onClick={handleFlipHorizontal}
            className={`rounded px-2.5 py-1 font-medium ${
              flipH ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-muted/80'
            }`}
          >
            Flip H
          </button>
          <button
            type="button"
            onClick={handleFlipVertical}
            className={`rounded px-2.5 py-1 font-medium ${
              flipV ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-muted/80'
            }`}
          >
            Flip V
          </button>
          <button
            type="button"
            onClick={handleToggleInvert}
            className={`rounded px-2.5 py-1 font-medium ${
              inverted ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-muted/80'
            }`}
          >
            Invert
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="rounded border border-input bg-background px-2.5 py-1 font-medium hover:bg-accent"
          >
            Reset
          </button>
        </div>

        {/* Window & Level Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Window/Level preset"
            value={selectedPreset}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="h-7 rounded border bg-background px-2 text-xs"
          >
            <option value="">W/L Preset...</option>
            {MRI_WINDOW_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleAutoWindowLevel}
            className="rounded bg-amber-100 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-200"
          >
            Auto W/L (1st–99th %)
          </button>

          <label className="flex items-center gap-1">
            <span className="text-muted-foreground">W:</span>
            <input
              type="number"
              aria-label="Window width"
              value={windowWidth}
              min={1}
              onChange={(e) => {
                // Ignore the empty/partial value while typing instead of forcing it to 1.
                const next = Number(e.target.value)
                if (e.target.value === '' || !Number.isFinite(next)) return
                setSelectedPreset('')
                applyWindowLevel(next, windowCenter)
              }}
              className="h-7 w-16 rounded border bg-background px-1.5 text-xs"
            />
          </label>

          <label className="flex items-center gap-1">
            <span className="text-muted-foreground">L:</span>
            <input
              type="number"
              aria-label="Window level"
              value={windowCenter}
              onChange={(e) => {
                const next = Number(e.target.value)
                if (e.target.value === '' || e.target.value === '-' || !Number.isFinite(next)) return
                setSelectedPreset('')
                applyWindowLevel(windowWidth, next)
              }}
              className="h-7 w-16 rounded border bg-background px-1.5 text-xs"
            />
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
        <div className="flex rounded border p-0.5">
          <button type="button" onClick={() => setViewerMode('stack')} className={`rounded px-2 py-1 ${viewerMode === 'stack' ? 'bg-primary text-primary-foreground' : ''}`}>Slice Viewer</button>
          <button type="button" onClick={() => setViewerMode('advanced')} className={`rounded px-2 py-1 ${viewerMode === 'advanced' ? 'bg-primary text-primary-foreground' : ''}`}>Advanced (MPR / 3D)</button>
        </div>

        {viewerMode === 'stack' && (<>
        <select aria-label="Enhancement filter" value={enhancementFilter} onChange={(event) => setEnhancementFilter(event.target.value as 'gaussian' | 'median' | 'unsharp')} className="h-8 rounded border bg-background px-2">
          <option value="gaussian">Gaussian smoothing</option>
          <option value="median">Median filtering</option>
          <option value="unsharp">Unsharp masking</option>
        </select>
        <label className="flex items-center gap-2">Strength
          <input aria-label="Enhancement strength" type="range" min={0} max={1} step={0.05} value={enhancementStrength} onChange={(event) => setEnhancementStrength(Number(event.target.value))} />
          <span className="w-8 font-mono">{enhancementStrength.toFixed(2)}</span>
        </label>
        <button type="button" onClick={handleEnhance} disabled={enhancementBusy || !instancesQuery.data?.[sliceIndex]} className="rounded bg-muted px-2.5 py-1.5 font-medium disabled:opacity-40">
          {enhancementBusy ? 'Processing...' : 'Apply processed view'}
        </button>
        {enhancedImageUrl && (
          <>
            <span className="rounded bg-amber-100 px-2 py-1 font-semibold text-amber-900">PROCESSED</span>
            <button type="button" onClick={handleReturnToOriginal} className="rounded border px-2.5 py-1.5">Return to original</button>
          </>
        )}
        {canRunCdss && (
          <button
            type="button"
            onClick={() => void handleRunSliceTriage()}
            disabled={triageBusy || !instancesQuery.data?.[sliceIndex]}
            className="ml-auto rounded bg-primary px-2.5 py-1.5 font-medium text-primary-foreground disabled:opacity-40"
          >
            {triageBusy ? 'Running CDSS-B...' : 'Run CDSS-B on slice'}
          </button>
        )}
        </>)}
      </div>

      {triageError && <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">{triageError}</div>}

      {triageResult && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold">
              CDSS-B (Slice #{sliceIndex + 1}): {triageResult.predictedClass} ({(triageResult.confidence * 100).toFixed(1)}%)
            </span>
            <span className="text-muted-foreground">
              {Object.entries(triageResult.classProbabilities)
                .map(([k, v]) => `${k}: ${(v * 100).toFixed(1)}%`)
                .join(' · ')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTriageResult(null)}
            className="rounded border px-2 py-0.5 text-xs hover:bg-accent"
          >
            Dismiss
          </button>
        </div>
      )}

      {enhancementError && <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">{enhancementError}</div>}

      {viewerError && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
          {viewerError}
        </div>
      )}

      {/*
        Cornerstone3D viewport container. The slice viewport element stays mounted at all times:
        the processed image and the advanced panel are drawn ON TOP of it. Previously they replaced
        it, so after "Advanced" or "Apply processed view" the stack viewport was attached to a
        removed element and the slice viewer came back black.
      */}
      <div className="relative min-h-[320px] flex-1 overflow-hidden rounded-lg border bg-black">
        <div
          id="viewer-root"
          data-testid="viewer-container"
          ref={viewportRef}
          className="h-full w-full"
          onContextMenu={(event) => event.preventDefault()}
        />

        {viewerMode === 'stack' && enhancedImageUrl && (
          <div className="absolute inset-0 bg-black">
            <img src={enhancedImageUrl} alt="Processed MRI DICOM slice" className="h-full w-full object-contain" />
            <span className="absolute left-3 top-3 rounded bg-amber-500 px-2 py-1 text-xs font-semibold text-black">PROCESSED IMAGE</span>
          </div>
        )}

        {viewerMode === 'advanced' && (
          <div className="absolute inset-0 overflow-auto bg-black p-2">
            <AdvancedViewerPanel imageIds={imageIds} />
          </div>
        )}
      </div>

      {/* Slice Navigation Footer */}
      {imageIds.length > 0 && viewerMode === 'stack' && (
        <div className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2 text-xs">
          <button
            type="button"
            onClick={() => handleSliceChange(sliceIndex - 1)}
            disabled={sliceIndex <= 0}
            className="rounded border px-2 py-1 disabled:opacity-40"
          >
            Prev
          </button>
          <input
            type="range"
            aria-label="Slice index"
            min={0}
            max={Math.max(0, imageIds.length - 1)}
            value={sliceIndex}
            onChange={(e) => handleSliceChange(Number(e.target.value))}
            className="flex-1"
          />
          <button
            type="button"
            onClick={() => handleSliceChange(sliceIndex + 1)}
            disabled={sliceIndex >= imageIds.length - 1}
            className="rounded border px-2 py-1 disabled:opacity-40"
          >
            Next
          </button>
          <span className="min-w-24 text-right font-mono">
            Slice {sliceIndex + 1} / {imageIds.length}
            {!isReady ? ' (loading...)' : ''}
          </span>
        </div>
      )}
    </div>
  )
}
