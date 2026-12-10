import { ACCESS } from '../../auth/access'
import type { Feature } from '../types'
import { EmrRecordsPage } from './EmrRecordsPage'
import { Hl7MessagesPage } from './Hl7MessagesPage'

export const hl7: Feature = {
  id: 'hl7',
  routes: [
    {
      path: '/hl7-messages',
      element: <Hl7MessagesPage />,
      access: ACCESS.hl7Messages,
      navLabel: 'HL7 messages',
    },
    {
      path: '/emr-records',
      element: <EmrRecordsPage />,
      access: ACCESS.emrRecords,
      navLabel: 'EMR records',
    },
  ],
}