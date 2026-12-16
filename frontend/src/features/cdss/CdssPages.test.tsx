import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { getNavItems } from '@/layout/nav'
import { API, server } from '@/test/server'
import { loginAs, renderApp } from '@/test/utils'

describe('CDSS-A and CDSS-B pages', () => {
  it('does not put parameterized /mri-orders/:orderId/cdss link in sidebar, while exposing CDSS-B', () => {
    const nav = getNavItems({ role: 'CLINICAL_STAFF', scope: 'RADIOLOGIST' })
    expect(nav.some((item) => item.to.includes(':orderId'))).toBe(false)
    expect(nav.some((item) => item.to === '/cdss/tumour-triage')).toBe(true)
  })

  it('runs CDSS-A protocol check on linked DICOM study and submits clinician review', async () => {
    let resultsList: unknown[] = []
    server.use(
      http.get(`${API}/api/mri-orders/order-1/cdss`, () => HttpResponse.json(resultsList)),
      http.get(`${API}/api/dicom/studies`, () =>
        HttpResponse.json([
          {
            id: 'study-1',
            studyInstanceUid: '1.2.3',
            orderId: 'order-1',
            patientId: 'pat-1',
            patientNumber: 'P-001',
            patientName: 'Test Patient',
            scannerId: null,
            scannerName: null,
            accessionNumber: 'ACC-2026-0001',
            dicomPatientId: 'P-001',
            dicomPatientName: 'Test Patient',
            studyDescription: 'Brain MRI',
            studyDate: '20261201',
            modality: 'MR',
            institutionName: null,
            manufacturer: null,
            manufacturerModelName: null,
            stationName: null,
            deviceSerialNumber: null,
            patientMatchStatus: 'MATCHED',
            mismatchReason: null,
            reconciledByName: null,
            reconciledAt: null,
            reconciliationNotes: null,
            createdAt: '2026-12-01T10:00:00Z',
            series: [
              {
                id: 'series-1',
                studyId: 'study-1',
                seriesInstanceUid: '1.2.3.4',
                seriesNumber: 1,
                modality: 'MR',
                seriesDescription: 'AX T1',
                sequenceType: 'T1',
                sliceThickness: 1.0,
                repetitionTime: 500,
                echoTime: 10,
                magneticFieldStrength: 3.0,
                rows: 256,
                columns: 256,
                sliceCount: 20,
              },
            ],
          },
        ]),
      ),
      http.post(`${API}/api/mri-orders/order-1/cdss/run-from-dicom`, async () => {
        const created = {
          id: 'res-1',
          orderId: 'order-1',
          seriesUid: '1.2.3.4',
          type: 'PROTOCOL_CHECK',
          modelVersion: 'MRI_PROTOCOL_RULES_V1',
          protocolVerified: false,
          missingSequences: ['T1+C'],
          output: {
            indicationCategory: 'BRAIN_TUMOUR_MASS',
            mandatorySequences: ['T1', 'T2', 'FLAIR', 'T1+C'],
            recommendedSequences: ['DWI'],
            availableSequences: ['T1', 'T2', 'FLAIR'],
            missingRecommendedSequences: ['DWI'],
            warning: 'One or more mandatory MRI sequences are missing.',
            assistiveOnly: true,
            requiresClinicianReview: true,
          },
          createdAt: '2026-12-04T07:00:00Z',
          reviews: [],
        }
        resultsList = [created]
        return HttpResponse.json(created)
      }),
      http.post(`${API}/api/cdss/results/res-1/review`, async () => {
        return HttpResponse.json({
          id: 'rev-1',
          resultId: 'res-1',
          staffId: 'staff-1',
          decision: 'ACCEPT',
          notes: 'Confirmed missing T1+C',
          createdAt: '2026-12-04T07:01:00Z',
        })
      }),
    )

    loginAs({ role: 'CLINICAL_STAFF', scope: 'RADIOLOGIST' })
    renderApp('/mri-orders/order-1/cdss')
    const user = userEvent.setup()

    expect(await screen.findByText('No CDSS results available for this MRI order.')).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Run CDSS-A on DICOM study' }))

    expect(await screen.findByText('BRAIN TUMOUR MASS')).toBeInTheDocument()
    expect(screen.getAllByText('Missing mandatory sequences').length).toBeGreaterThan(0)

    await user.type(screen.getByPlaceholderText('Enter clinician review notes...'), 'Confirmed missing T1+C')
    await user.click(screen.getByRole('button', { name: 'Submit review' }))

    expect(await screen.findByText('Review saved successfully.')).toBeInTheDocument()
  })

  it('runs CDSS-B tumour triage demo and renders server ApiError message on failure', async () => {
    server.use(
      http.get(`${API}/api/dicom/studies`, () => HttpResponse.json([])),
      http.post(`${API}/api/cdss/demo/classify`, () =>
        HttpResponse.json({
          predictedClass: 'GLIOMA',
          confidence: 0.9123,
          classProbabilities: { GLIOMA: 0.9123, MENINGIOMA: 0.04, NOTUMOR: 0.03, PITUITARY: 0.0177 },
          modelVersion: 'resnet50-brain-mri-v1',
          assistiveOnly: true,
          requiresClinicianReview: true,
        }),
      ),
    )

    loginAs({ role: 'CLINICAL_STAFF', scope: 'NEUROLOGIST' })
    renderApp('/cdss/tumour-triage')
    const user = userEvent.setup()

    const file = new File(['dummy'], 'brain.png', { type: 'image/png' })
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, file)
    await user.click(screen.getByRole('button', { name: 'Run CDSS-B demo' }))

    expect((await screen.findAllByText('GLIOMA')).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/91\.23%/).length).toBeGreaterThan(0)

    server.use(
      http.post(`${API}/api/cdss/demo/classify`, () =>
        HttpResponse.json(
          { status: 503, error: 'Service Unavailable', message: 'CDSS-B ML service is unavailable.' },
          { status: 503 },
        ),
      ),
    )

    await user.click(screen.getByRole('button', { name: 'Run CDSS-B demo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('CDSS-B ML service is unavailable.')
  })

  it('runs CDSS-B on a verified DICOM series from stored studies', async () => {
    server.use(
      http.get(`${API}/api/dicom/studies`, () =>
        HttpResponse.json([
          {
            id: 'study-1',
            studyInstanceUid: '1.2.3',
            orderId: 'order-1',
            patientId: 'pat-1',
            patientNumber: 'P-001',
            patientName: 'Test Patient',
            scannerId: null,
            scannerName: null,
            accessionNumber: 'ACC-2026-0001',
            dicomPatientId: 'P-001',
            dicomPatientName: 'Test Patient',
            studyDescription: 'Brain MRI',
            studyDate: '20261201',
            modality: 'MR',
            institutionName: null,
            manufacturer: null,
            manufacturerModelName: null,
            stationName: null,
            deviceSerialNumber: null,
            patientMatchStatus: 'MATCHED',
            mismatchReason: null,
            reconciledByName: null,
            reconciledAt: null,
            reconciliationNotes: null,
            createdAt: '2026-12-01T10:00:00Z',
            series: [
              {
                id: 'series-1',
                studyId: 'study-1',
                seriesInstanceUid: '1.2.3.4',
                seriesNumber: 1,
                modality: 'MR',
                seriesDescription: 'AX T1 POST',
                sequenceType: 'T1+C',
                sliceThickness: 1.0,
                repetitionTime: 500,
                echoTime: 10,
                magneticFieldStrength: 3.0,
                rows: 256,
                columns: 256,
                sliceCount: 24,
              },
            ],
          },
        ]),
      ),
      http.post(`${API}/api/dicom/series/series-1/cdss/tumour-triage`, () =>
        HttpResponse.json({
          predictedClass: 'MENINGIOMA',
          confidence: 0.885,
          classProbabilities: { GLIOMA: 0.05, MENINGIOMA: 0.885, NOTUMOR: 0.04, PITUITARY: 0.025 },
          modelVersion: 'resnet50-brain-mri-v1',
          assistiveOnly: true,
          requiresClinicianReview: true,
          inputMode: 'DICOM_SERIES',
          slicesEvaluated: 5,
          totalSlices: 24,
          orderId: 'order-1',
        }),
      ),
    )

    loginAs({ role: 'CLINICAL_STAFF', scope: 'RADIOLOGIST' })
    renderApp('/cdss/tumour-triage')
    const user = userEvent.setup()

    const runBtn = await screen.findByRole('button', { name: 'Run CDSS-B on DICOM series' })
    await user.click(runBtn)

    expect((await screen.findAllByText('MENINGIOMA')).length).toBeGreaterThan(0)
    expect(screen.getByText(/Model confidence: 88\.50%/)).toBeInTheDocument()
    expect(screen.getByText(/Slices evaluated: 5 \/ 24/)).toBeInTheDocument()
  })
})
