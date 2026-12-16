import { useState } from 'react'
import { toast } from 'sonner'
import { toApiError } from '@/api/errors'
import type { ScannerDetail } from '@/api/types'
import { DataCard, TableSkeleton } from '@/components/app/DataTable'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { useIntervalSuggestion, useUpdateScanner } from './api'

/** A suggestion only: nothing changes unless the biomedical engineer applies it. */
export function IntervalCard({ scanner, canWrite }: { scanner: ScannerDetail; canWrite: boolean }) {
  const suggestion = useIntervalSuggestion(scanner.id)
  const update = useUpdateScanner(scanner.id)
  const [ignored, setIgnored] = useState(false)

  async function apply(days: number) {
    try {
      await update.mutateAsync({
        name: scanner.name,
        manufacturer: scanner.manufacturer,
        model: scanner.model,
        serialNumber: scanner.serialNumber,
        stationName: scanner.stationName ?? undefined,
        fieldStrength: scanner.fieldStrength,
        location: scanner.location ?? undefined,
        installDate: scanner.installDate ?? undefined,
        calibrationIntervalDays: days,
      })
      toast.success(`QA interval set to ${days} days`)
    } catch (err) {
      toast.error(toApiError(err).message || 'Failed to change the interval')
    }
  }

  return (
    <DataCard title="Suggested QA interval">
      {suggestion.isPending ? (
        <TableSkeleton />
      ) : suggestion.isError ? (
        <div className="p-5">
          <ErrorState error={suggestion.error} onRetry={() => suggestion.refetch()} />
        </div>
      ) : (
        <div className="space-y-3 p-5 text-sm">
          <p>
            Current: <span className="font-medium">{suggestion.data.currentDays} days</span>
            {suggestion.data.suggestedDays != null && (
              <>
                {' '}
                · Suggested:{' '}
                <span className="font-medium">{suggestion.data.suggestedDays} days</span>
              </>
            )}
          </p>
          <p className="text-muted-foreground">{suggestion.data.reason}</p>
          <p className="text-xs text-muted-foreground">
            Method: ILAC-G24:2022 staircase. The 80% acceptance band and 25% step are this project's
            choice.
          </p>
          {canWrite &&
            !ignored &&
            suggestion.data.suggestedDays != null &&
            suggestion.data.suggestedDays !== suggestion.data.currentDays && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={update.isPending}
                  onClick={() => apply(suggestion.data.suggestedDays!)}
                >
                  Apply
                </Button>
                <Button size="sm" variant="outline" onClick={() => setIgnored(true)}>
                  Ignore
                </Button>
              </div>
            )}
        </div>
      )}
    </DataCard>
  )
}
