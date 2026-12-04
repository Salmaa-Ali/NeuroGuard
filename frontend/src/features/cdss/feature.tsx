
import type { Feature } from '../types'
import { ACCESS } from '../../auth/access'

import { CdssPage } from './CdssPage'
import { TumourTriagePage } from './TumourTriagePage'

export const cdss: Feature = {
  id: 'cdss',
  routes: [
    {
      path: '/mri-orders/:orderId/cdss',
      element: <CdssPage />,
      access: ACCESS.cdss,
    },
    {
      path: '/cdss/tumour-triage',
      element: <TumourTriagePage />,
      access: ACCESS.cdss,
      navLabel: 'CDSS-B Tumour Triage',
    },
  ],
}
