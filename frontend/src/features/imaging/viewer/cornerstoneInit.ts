import { init as cornerstoneInit } from '@cornerstonejs/core'
import { init as dicomImageLoaderInit } from '@cornerstonejs/dicom-image-loader'
import {
  addTool,
  init as cornerstoneToolsInit,
  PanTool,
  PlanarRotateTool,
  StackScrollTool,
  WindowLevelTool,
  ZoomTool,
} from '@cornerstonejs/tools'
import { getSession } from '@/auth/session'

let initPromise: Promise<void> | null = null

export function ensureCornerstoneInitialized(): Promise<void> {
  if (initPromise) return initPromise

  initPromise = (async () => {
    await cornerstoneInit()
    cornerstoneToolsInit()

    dicomImageLoaderInit({
      maxWebWorkers: Math.min(navigator.hardwareConcurrency || 2, 4),
      useLegacyMetadataProvider: true,
      beforeSend: (xhr) => {
        const session = getSession()
        if (session?.token) {
          xhr.setRequestHeader('Authorization', `Bearer ${session.token}`)
        }
      },
    })

    addTool(WindowLevelTool)
    addTool(PanTool)
    addTool(ZoomTool)
    addTool(StackScrollTool)
    addTool(PlanarRotateTool)
  })()

  return initPromise
}
