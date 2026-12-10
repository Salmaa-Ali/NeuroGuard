import { init as cornerstoneInit } from '@cornerstonejs/core'
import { init as dicomImageLoaderInit } from '@cornerstonejs/dicom-image-loader'
import {
  addTool,
  init as cornerstoneToolsInit,
  PanTool,
  PlanarRotateTool,
  StackScrollTool,
  CrosshairsTool,
  TrackballRotateTool,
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
    addTool(CrosshairsTool)
    // Mouse rotation in the 3D volume view
    addTool(TrackballRotateTool)
  })()

  // If initialisation fails (e.g. WebGL unavailable), allow a later retry instead of
  // returning the same rejected promise forever.
  initPromise.catch(() => {
    initPromise = null
  })

  return initPromise
}
