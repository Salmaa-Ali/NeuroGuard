
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { classifyDemoImage } from './api'
import { toApiError } from '@/api/errors'
import { PageHeader } from '@/components/app/PageHeader'
import { DataCard } from '@/components/app/DataTable'
import { Button } from '@/components/ui/button'

export function TumourTriagePage() {
  const [file, setFile] = useState<File | null>(null)

  const mutation = useMutation({
    mutationFn: classifyDemoImage
  })

  function submit(e: React.FormEvent) {
    e.preventDefault()

    if (!file) return

    mutation.mutate(file)
  }

  const result = mutation.data

  return (
    <>
      <PageHeader
        eyebrow="Clinical decision support"
        title="CDSS-B Tumour Triage"
        description="Research prototype for brain MRI image classification."
      />

      <DataCard title="Test image classification">
        <form className="space-y-4 p-5" onSubmit={submit}>
          <label className="block space-y-2 text-sm">
            Upload a public research MRI image (PNG/JPEG)

            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={e => {
                setFile(e.target.files?.[0] ?? null)
                mutation.reset()
              }}
              className="block w-full text-sm"
            />
          </label>

          <Button
            type="submit"
            disabled={!file || mutation.isPending}
          >
            {mutation.isPending
              ? 'Processing...'
              : 'Run CDSS-B demo'}
          </Button>

          {mutation.error && (
            <p role="alert" className="text-sm text-destructive">
              {toApiError(mutation.error).message}
            </p>
          )}

          {result && (
            <div className="space-y-3 rounded-lg border p-4">
              <h3 className="font-semibold">
                Experimental model output
              </h3>

              <p>
                Predicted class: <strong>{result.predictedClass}</strong>
              </p>

              <p>
                Model confidence: {(result.confidence * 100).toFixed(2)}%
              </p>

              <p>Model: {result.modelVersion}</p>

              <h4 className="font-medium">Class probabilities</h4>

              {Object.entries(result.classProbabilities).map(
                ([name, value]) => (
                  <div key={name} className="flex justify-between text-sm">
                    <span>{name}</span>
                    <span>{(value * 100).toFixed(2)}%</span>
                  </div>
                )
              )}

              <p className="text-sm text-amber-700">
                Research output only. This is not a diagnosis and
                must not be used for patient-care decisions.
              </p>
            </div>
          )}
        </form>
      </DataCard>
    </>
  )
}
