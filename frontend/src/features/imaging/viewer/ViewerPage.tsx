import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Enums, RenderingEngine, eventTarget, type StackViewport } from '@cornerstonejs/core'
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
import { StudyQaPanel } from '@/features/scanners'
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
type AdvancedMode = 'mpr' | '3d'
type ColourPreset = 'Grayscale' | 'Hot Iron' | 'Blue-Red'
type ViewerAnnotation = { id: string; kind: 'point' | 'measurement' | 'roi' | 'arrow' | 'note'; x: number; y: number; x2?: number; y2?: number; text?: string }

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

function extractCornerstoneError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object') {
    const obj = err as { error?: unknown; message?: unknown; status?: unknown; request?: XMLHttpRequest }
    if (obj.error) return extractCornerstoneError(obj.error)
    if (typeof obj.message === 'string' && obj.message) return obj.message
    const req = obj.request
    if (req) {
      if (req.responseText) {
        try {
          const parsed = JSON.parse(req.responseText) as { message?: string; error?: string }
          if (parsed.message) return parsed.message
          if (parsed.error) return parsed.error
        } catch {
          /* non-JSON response */
        }
      }
      if (req.status === 404) {
        return "DICOM file is not available in this backend's local storage. Re-upload the study on this machine."
      }
      if (req.status) {
        return `Failed to fetch DICOM file (HTTP ${req.status})`
      }
    }
    if (obj.status === 404) {
      return "DICOM file is not available in this backend's local storage. Re-upload the study on this machine."
    }
  }
  return 'Failed to initialize DICOM viewer'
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
  const compareViewportRef = useRef<HTMLDivElement | null>(null)
  const renderingEngineRef = useRef<RenderingEngine | null>(null)
  const compareEngineRef = useRef<RenderingEngine | null>(null)
  const viewportIdRef = useRef(`ng-viewport-${Math.random().toString(36).slice(2)}`)
  const renderingEngineIdRef = useRef(`ng-engine-${Math.random().toString(36).slice(2)}`)
  const compareViewportIdRef = useRef(`ng-compare-viewport-${Math.random().toString(36).slice(2)}`)
  const compareEngineIdRef = useRef(`ng-compare-engine-${Math.random().toString(36).slice(2)}`)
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
  const [advancedMode, setAdvancedMode] = useState<AdvancedMode>('mpr')
  const [volumeOpacity, setVolumeOpacity] = useState(0.8)
  const [volumeThreshold, setVolumeThreshold] = useState(15)
  const [volumeRotation, setVolumeRotation] = useState(0)
  const [volumeColour, setVolumeColour] = useState<ColourPreset>('Grayscale')
  const [advancedResetToken, setAdvancedResetToken] = useState(0)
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
  const [annotationMode, setAnnotationMode] = useState<'off' | 'length' | 'roi' | 'arrow' | 'note'>('off')
  const annotationKey = `neuroguard:dicom-annotations:${studyQuery.data?.patientId ?? studyUid}:${selectedSeriesId}`
  const [annotationsByKey, setAnnotationsByKey] = useState<Record<string, ViewerAnnotation[]>>(() => {
    try { return JSON.parse(localStorage.getItem('neuroguard:dicom-annotations:v1') ?? '{}') as Record<string, ViewerAnnotation[]> }
    catch { return {} }
  })
  const annotations = annotationsByKey[annotationKey] ?? []
  const [annotationStart, setAnnotationStart] = useState<{x:number;y:number}|null>(null)
  const [compareEnabled, setCompareEnabled] = useState(false)
  const [compareSeriesId, setCompareSeriesId] = useState('')
  const sliceIndexRef = useRef(sliceIndex)
  sliceIndexRef.current = sliceIndex

  useEffect(() => {
    try { localStorage.setItem('neuroguard:dicom-annotations:v1', JSON.stringify(annotationsByKey)) }
    catch { /* Storage may be unavailable in private browsing; annotations still work for this session. */ }
  }, [annotationsByKey])
  function updateAnnotations(update: ViewerAnnotation[] | ((items: ViewerAnnotation[]) => ViewerAnnotation[])) {
    setAnnotationsByKey((current) => ({
      ...current,
      [annotationKey]: typeof update === 'function' ? update(current[annotationKey] ?? []) : update,
    }))
  }
  const compareSeries = studyQuery.data?.series.find((series) => series.id === compareSeriesId)
  const compareInstancesQuery = useSeriesInstances(compareEnabled ? compareSeriesId : '')
  const compareImageIds = useMemo(() => (compareInstancesQuery.data ?? []).map((instance) => `wadouri:${API_BASE_URL}/api/dicom/instances/${instance.id}/file`), [compareInstancesQuery.data])
  const mainSliceCount = instancesQuery.data?.length ?? 0
  const comparisonSliceIndex = Math.round((sliceIndex / Math.max(1, mainSliceCount - 1)) * Math.max(0, compareImageIds.length - 1))

  function placeAnnotation(event: MouseEvent<HTMLDivElement>) {
    if (annotationMode === 'off' || viewerMode !== 'stack' || enhancedImageUrl) return
    const rect = event.currentTarget.getBoundingClientRect()
    const point = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
    if (annotationMode === 'length' || annotationMode === 'arrow' || annotationMode === 'roi') {
      if (!annotationStart) { setAnnotationStart(point); return }
      const id = crypto.randomUUID()
      updateAnnotations((items) => [...items, { id, kind: annotationMode === 'length' ? 'measurement' : annotationMode, ...annotationStart, x2: point.x, y2: point.y }])
      setAnnotationStart(null)
      return
    }
    const text = annotationMode === 'note' ? window.prompt('Annotation note') : undefined
    if (annotationMode !== 'note' || text?.trim()) {
    updateAnnotations((items) => [...items, { id: crypto.randomUUID(), kind: 'note', ...point, text: text?.trim() }])
    }
  }

  const imageIds = useMemo(() => {
    const list = instancesQuery.data ?? []
    return list.map((inst) => `wadouri:${API_BASE_URL}/api/dicom/instances/${inst.id}/file`)
  }, [instancesQuery.data])

  const getViewport = useCallback((): StackViewport | null => {
    const engine = renderingEngineRef.current
    if (!engine) return null
    return (engine.getViewport(viewportIdRef.current) as StackViewport | undefined) ?? null
  }, [])

  // Render the comparison series as DICOM in its own Cornerstone viewport. Browsers
  // cannot display the raw DICOM response in an <img> element.
  useEffect(() => {
    const element = compareViewportRef.current
    if (!compareEnabled || viewerMode !== 'stack' || !element || compareImageIds.length === 0) return
    let cancelled = false
    const engineId = compareEngineIdRef.current
    const viewportId = compareViewportIdRef.current
    void (async () => {
      try {
        await ensureCornerstoneInitialized()
        if (cancelled || !compareViewportRef.current) return
        const engine = new RenderingEngine(engineId)
        compareEngineRef.current = engine
        engine.enableElement({ viewportId, type: Enums.ViewportType.STACK, element: compareViewportRef.current, defaultOptions: { background: [0, 0, 0] } })
        const viewport = engine.getViewport(viewportId) as StackViewport
        await viewport.setStack(compareImageIds, 0)
        const mappedIndex = Math.round((sliceIndexRef.current / Math.max(1, imageIds.length - 1)) * Math.max(0, compareImageIds.length - 1))
        await viewport.setImageIdIndex(mappedIndex)
        if (cancelled) return
        viewport.resetCamera()
        viewport.render()
      } catch (error) {
        if (!cancelled) setViewerError(error instanceof Error ? `Comparison viewer: ${error.message}` : 'Failed to load comparison series')
      }
    })()
    return () => {
      cancelled = true
      compareEngineRef.current?.destroy()
      compareEngineRef.current = null
    }
  }, [compareEnabled, viewerMode, compareImageIds, imageIds.length])

  useEffect(() => {
    const viewport = compareEngineRef.current?.getViewport(compareViewportIdRef.current) as StackViewport | undefined
    if (!viewport || compareImageIds.length === 0 || imageIds.length === 0) return
    void viewport.setImageIdIndex(comparisonSliceIndex).then(() => viewport.render())
  }, [comparisonSliceIndex, imageIds.length, compareImageIds.length])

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

        engine.resize(true, true)
        vp.resetCamera()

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
          setViewerError(extractCornerstoneError(err))
        }
      }
    }

    void setup()

    const imageIdSet = new Set(imageIds)
    const onImageLoadError = (evt: Event) => {
      const detail = (evt as CustomEvent<{ imageId?: string; error?: unknown }>).detail
      if (detail?.imageId && !imageIdSet.has(detail.imageId)) return
      if (!cancelled) {
        setViewerError(extractCornerstoneError(detail?.error ?? detail))
      }
    }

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

    eventTarget.addEventListener(Enums.Events.IMAGE_LOAD_ERROR, onImageLoadError)
    eventTarget.addEventListener(Enums.Events.IMAGE_LOAD_FAILED, onImageLoadError)
    element.addEventListener(Enums.Events.STACK_NEW_IMAGE, onNewImage)
    element.addEventListener(Enums.Events.VOI_MODIFIED, onVoiModified)

    return () => {
      cancelled = true
      setIsReady(false)
      resizeObserver?.disconnect()
      eventTarget.removeEventListener(Enums.Events.IMAGE_LOAD_ERROR, onImageLoadError)
      eventTarget.removeEventListener(Enums.Events.IMAGE_LOAD_FAILED, onImageLoadError)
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

      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row-reverse">
      <aside className="flex max-h-[42vh] w-full shrink-0 flex-col gap-3 overflow-y-auto rounded-lg border bg-card p-3 text-xs lg:max-h-none lg:w-72" aria-label="Viewer controls">
        {studyQuery.data && <StudyQaPanel study={studyQuery.data} />}
        <h2 className="text-sm font-semibold">Viewer controls</h2>
      {/* Interactive Viewer & W/L Toolbar (slice viewer only; the advanced panel has its own controls) */}
      <div className={`flex flex-col items-stretch gap-3 ${viewerMode === 'advanced' ? 'hidden' : ''}`}>
        <div className="flex flex-wrap items-center gap-1">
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

        <div className="flex flex-wrap items-center gap-1 border-t pt-2">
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
        <div className="flex flex-wrap items-center gap-2 border-t pt-2">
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

          <div className="flex basis-full items-center gap-2">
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
      </div>

      <div className="flex flex-col items-stretch gap-3 border-t pt-3 text-xs">
        <div className="flex rounded border p-0.5">
          <button type="button" onClick={() => setViewerMode('stack')} className={`rounded px-2 py-1 ${viewerMode === 'stack' ? 'bg-primary text-primary-foreground' : ''}`}>Slice Viewer</button>
          <button type="button" onClick={() => setViewerMode('advanced')} className={`rounded px-2 py-1 ${viewerMode === 'advanced' ? 'bg-primary text-primary-foreground' : ''}`}>Advanced (MPR / 3D)</button>
        </div>

        {viewerMode === 'stack' && (<>
        <button type="button" onClick={() => setCompareEnabled((value) => !value)} className={`rounded border px-2.5 py-1.5 text-left font-medium ${compareEnabled ? 'bg-primary text-primary-foreground' : ''}`}>{compareEnabled ? 'Turn comparison off' : 'Compare series'}</button>
        {compareEnabled && studyQuery.data && <>
          <select aria-label="Comparison series" value={compareSeriesId} onChange={(event) => setCompareSeriesId(event.target.value)} className="h-8 rounded border bg-background px-2">
            <option value="">Choose comparison series</option>
            {studyQuery.data.series.filter((series) => series.id !== selectedSeriesId).map((series) => <option key={series.id} value={series.id}>{series.sequenceType} · {series.seriesDescription || 'Series'}</option>)}
          </select>
          <span className="text-muted-foreground">Slices follow the main viewer.</span>
        </>}
        <div className="flex flex-col gap-2 border-t pt-3">
        <h3 className="font-semibold">Annotations</h3>
        <select aria-label="Annotation tool" value={annotationMode} onChange={(event) => { setAnnotationMode(event.target.value as typeof annotationMode); setAnnotationStart(null) }} className="h-8 rounded border bg-background px-2">
          <option value="off">Annotations off</option><option value="length">Length (2 clicks)</option><option value="roi">ROI (2 clicks)</option><option value="arrow">Arrow (2 clicks)</option><option value="note">Text note</option>
        </select>
        {annotations.length > 0 && <><span className="text-muted-foreground">{annotations.length} saved for this patient</span><button type="button" onClick={() => updateAnnotations([])} className="rounded border px-2 py-1">Clear annotations</button></>}
        </div>
        <div className="flex flex-col gap-2 border-t pt-3">
        <h3 className="font-semibold">Image enhancement</h3>
        <select aria-label="Enhancement filter" value={enhancementFilter} onChange={(event) => setEnhancementFilter(event.target.value as 'gaussian' | 'median' | 'unsharp')} className="h-8 rounded border bg-background px-2">
          <option value="gaussian">Gaussian smoothing</option>
          <option value="median">Median filtering</option>
          <option value="unsharp">Unsharp masking</option>
        </select>
        <label className="flex items-center gap-2">Strength
          <input aria-label="Enhancement strength" type="range" min={0} max={1} step={0.05} value={enhancementStrength} onChange={(event) => setEnhancementStrength(Number(event.target.value))} />
          <span className="w-8 font-mono">{enhancementStrength.toFixed(2)}</span>
        </label>
        <span className="max-w-64 text-muted-foreground" title="Creates a temporary preview of the current slice. Stored DICOM pixels are unchanged.">
          {enhancementFilter === 'gaussian' ? 'Smooths fine noise; higher strength blurs more.' : enhancementFilter === 'median' ? 'Reduces isolated noise while preserving edges.' : 'Sharpens edges by adding image detail.'} Preview only; original file stays unchanged.
        </span>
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
        </div>
        </>)}
        {viewerMode === 'advanced' && <div className="flex flex-col gap-2 border-t pt-3">
          <h3 className="font-semibold">MPR / 3D controls</h3>
          <div className="flex rounded border p-0.5">
            <button type="button" onClick={() => setAdvancedMode('mpr')} className={`flex-1 rounded px-2 py-1 ${advancedMode === 'mpr' ? 'bg-primary text-primary-foreground' : ''}`}>MPR</button>
            <button type="button" onClick={() => setAdvancedMode('3d')} className={`flex-1 rounded px-2 py-1 ${advancedMode === '3d' ? 'bg-primary text-primary-foreground' : ''}`}>3D Volume</button>
          </div>
          {advancedMode === '3d' && <>
            <label className="flex flex-col gap-1">Colour preset
              <select value={volumeColour} onChange={(event) => setVolumeColour(event.target.value as ColourPreset)} className="h-8 rounded border bg-background px-2"><option>Grayscale</option><option>Hot Iron</option><option>Blue-Red</option></select>
            </label>
            <label className="flex flex-col gap-1">Opacity: {volumeOpacity.toFixed(2)}<input aria-label="3D opacity" type="range" min={0.05} max={1} step={0.05} value={volumeOpacity} onChange={(event) => setVolumeOpacity(Number(event.target.value))} /></label>
            <label className="flex flex-col gap-1">Threshold: {volumeThreshold}%<input aria-label="3D threshold" type="range" min={0} max={90} step={1} value={volumeThreshold} onChange={(event) => setVolumeThreshold(Number(event.target.value))} /></label>
            <label className="flex flex-col gap-1">Rotation: {volumeRotation}°<input aria-label="3D rotation" type="range" min={0} max={360} step={1} value={volumeRotation} onChange={(event) => setVolumeRotation(Number(event.target.value))} /></label>
          </>}
          <button type="button" onClick={() => { setVolumeOpacity(0.8); setVolumeThreshold(15); setVolumeRotation(0); setVolumeColour('Grayscale'); setAdvancedResetToken((token) => token + 1) }} className="rounded border px-2 py-1.5">Reset advanced view</button>
        </div>}
      </div>

      </aside>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">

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

      {(viewerError || studyQuery.isError || instancesQuery.isError) && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
          {viewerError || toApiError(studyQuery.error || instancesQuery.error).message}
        </div>
      )}

      {!viewerError && !studyQuery.isError && !instancesQuery.isError && selectedSeriesId && !instancesQuery.isLoading && imageIds.length === 0 && (
        <div role="status" className="rounded-md border border-amber-400/50 bg-amber-50 p-2 text-xs text-amber-950">
          No DICOM slices were found for this series. Re-upload the study on this machine if needed.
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
          className={`h-full ${compareEnabled && viewerMode === 'stack' ? 'absolute inset-y-0 left-0 w-1/2 border-r border-slate-600' : 'w-full'}`}
          onContextMenu={(event) => event.preventDefault()}
        />

        {viewerMode === 'stack' && enhancedImageUrl && (
          <div className="absolute inset-0 bg-black">
            <img src={enhancedImageUrl} alt="Processed MRI DICOM slice" className="h-full w-full object-contain" />
            <span className="absolute left-3 top-3 rounded bg-amber-500 px-2 py-1 text-xs font-semibold text-black">PROCESSED IMAGE</span>
          </div>
        )}

        {viewerMode === 'stack' && compareEnabled && <span className="pointer-events-none absolute left-3 top-3 z-10 rounded bg-slate-800/90 px-2 py-1 text-xs text-white">
          {selectedSeries?.sequenceType ?? 'Main'} · {selectedSeries?.seriesDescription || `Series #${selectedSeries?.seriesNumber ?? '—'}`} · slice {sliceIndex + 1}/{imageIds.length}
        </span>}

        {viewerMode === 'stack' && annotationMode !== 'off' && !enhancedImageUrl && <div className="absolute inset-0" onClick={placeAnnotation} style={{ cursor: 'crosshair' }} />}
        {viewerMode === 'stack' && annotations.length > 0 && <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-label="Saved annotations">
          {annotations.map((item) => {
            const x = item.x * 1000, y = item.y * 1000, x2 = (item.x2 ?? item.x) * 1000, y2 = (item.y2 ?? item.y) * 1000
            const spacing = instancesQuery.data?.[sliceIndex]?.pixelSpacing?.split('\\').map(Number)
            const mm = spacing?.length === 2 && spacing.every(Number.isFinite) ? Math.hypot((x2-x)*spacing[1]!/1000*(viewportRef.current?.clientWidth ?? 0), (y2-y)*spacing[0]!/1000*(viewportRef.current?.clientHeight ?? 0)) : null
            return <g key={item.id} stroke="#38bdf8" fill="#38bdf8" strokeWidth="3">{item.kind === 'roi' ? <rect x={Math.min(x,x2)} y={Math.min(y,y2)} width={Math.abs(x2-x)} height={Math.abs(y2-y)} fill="rgba(56,189,248,.12)" /> : <line x1={x} y1={y} x2={x2} y2={y2} />}{(item.kind === 'point' || item.kind === 'measurement' || item.kind === 'arrow') && <circle cx={x} cy={y} r="7" />}{item.kind !== 'point' && item.kind !== 'note' && <text x={x2+8} y={y2-8} stroke="none" fontSize="24" fill="white">{item.kind === 'measurement' ? `${mm === null ? 'scale unavailable' : `${mm.toFixed(1)} mm`}` : item.kind === 'arrow' ? '→' : 'ROI'}</text>}{item.text && <text x={x+10} y={y-10} stroke="none" fontSize="24" fill="white">{item.text}</text>}</g>
          })}
        </svg>}

        {compareEnabled && viewerMode === 'stack' && <div className="absolute inset-y-0 right-0 w-1/2 border-l border-slate-600 bg-black" aria-label="Comparison image pane">
          <div ref={compareViewportRef} className="h-full w-full" onContextMenu={(event) => event.preventDefault()} />
          {compareImageIds.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-300">{compareInstancesQuery.isLoading ? 'Loading comparison…' : compareSeriesId ? 'No images found in this series' : 'Choose another series to compare'}</div>}
          <span className="pointer-events-none absolute left-3 top-3 rounded bg-slate-800/90 px-2 py-1 text-xs text-white">{compareSeries?.sequenceType ?? 'Comparison'} · {compareSeries?.seriesDescription || `Series #${compareSeries?.seriesNumber ?? '—'}`} · slice {compareImageIds.length ? comparisonSliceIndex + 1 : 0}/{compareImageIds.length}</span>
        </div>}

        {viewerMode === 'advanced' && (
          <div className="absolute inset-0 overflow-auto bg-black p-2">
            <AdvancedViewerPanel
              imageIds={imageIds}
              mode={advancedMode}
              opacity={volumeOpacity}
              threshold={volumeThreshold}
              rotation={volumeRotation}
              colourPreset={volumeColour}
              resetToken={advancedResetToken}
            />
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
      </main>
      </div>
    </div>
  )
}
