import { toApiError } from '@/api/errors'
import { useAuth } from '@/auth/context'
import { DataCard, EmptyState, TableSkeleton } from '@/components/app/DataTable'
import { PageHeader } from '@/components/app/PageHeader'

import { usePatientReports } from './api'

export function MyReportsPage() {
  const { user } = useAuth()
  const reportsQuery = usePatientReports(user?.id)

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Imaging"
        title="My reports"
        description="Signed radiology reports for your MRI scans."
      />

      <DataCard title="Signed radiology reports">
        {reportsQuery.isPending ? (
          <TableSkeleton />
        ) : reportsQuery.isError ? (
          <EmptyState text={toApiError(reportsQuery.error).message} />
        ) : !reportsQuery.data?.length ? (
          <EmptyState text="No signed radiology reports are available yet." />
        ) : (
          <div className="space-y-4 p-5">
            {reportsQuery.data.map((report) => (
              <div key={report.id} className="space-y-2 rounded-xl border p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      MRI Report — {report.accessionNumber}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Radiologist: {report.radiologistName}
                      {report.signedAt
                        ? ` · Signed ${new Date(report.signedAt).toLocaleString()}`
                        : ''}
                    </p>
                  </div>
                  {report.icd10Code && (
                    <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-xs">
                      ICD-10: {report.icd10Code}
                    </span>
                  )}
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Findings</p>
                  <p className="whitespace-pre-wrap">{report.findings}</p>
                </div>
                {report.impression && (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Impression</p>
                    <p>{report.impression}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </DataCard>
    </div>
  )
}
