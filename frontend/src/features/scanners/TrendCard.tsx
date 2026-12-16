import { useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { DataCard, EmptyState, TableSkeleton, td, th } from '@/components/app/DataTable'
import { ErrorState } from '@/components/ErrorState'
import { useQaTests, useTrend } from './api'
import { formatDate, formatLimits } from './qa'

const axis = { fill: 'var(--muted-foreground)', fontSize: 12 }

/** A square outside tolerance, a circle inside: the difference does not rely on colour alone. */
function Point({ cx, cy, payload }: { cx?: number; cy?: number; payload?: { ok: boolean } }) {
  if (cx === undefined || cy === undefined) return null
  return payload?.ok ? (
    <circle cx={cx} cy={cy} r={4} fill="var(--primary)" stroke="var(--card)" strokeWidth={2} />
  ) : (
    <rect
      x={cx - 5}
      y={cy - 5}
      width={10}
      height={10}
      fill="var(--destructive)"
      stroke="var(--card)"
      strokeWidth={2}
    />
  )
}

/** One QA test over time for one scanner, with its tolerance band. */
export function TrendCard({
  scannerId,
  fieldStrength,
}: {
  scannerId: string
  fieldStrength: number
}) {
  const tests = useQaTests()
  const [chosen, setChosen] = useState('')
  const applicable = (tests.data ?? []).filter(
    (t) =>
      (t.minFieldStrength == null || fieldStrength >= t.minFieldStrength) &&
      (t.maxFieldStrength == null || fieldStrength < t.maxFieldStrength),
  )
  const test = applicable.find((t) => t.id === chosen) ?? applicable.find((t) => t.active)
  const trend = useTrend(scannerId, test?.id ?? '')

  const points = (trend.data ?? []).map((p) => ({
    at: new Date(p.performedAt).getTime(),
    value: p.value,
    ok: p.withinTolerance,
  }))
  // Band from the limits in force at the latest session (each session keeps its own snapshot).
  const latest = trend.data?.at(-1)
  const lower = latest?.lowerLimit ?? null
  const upper = latest?.upperLimit ?? null
  const bounds = [...points.map((p) => p.value), lower, upper].filter((v): v is number => v != null)
  const min = Math.min(...bounds)
  const max = Math.max(...bounds)
  const pad = (max - min) * 0.15 || 1
  const domain = [Number((min - pad).toFixed(2)), Number((max + pad).toFixed(2))]
  const unit = test?.unit ?? ''

  return (
    <DataCard
      title="QA trend"
      actions={
        <select
          aria-label="QA test to plot"
          className="rounded-md border border-input bg-card px-2 py-1 text-sm"
          value={test?.id ?? ''}
          onChange={(e) => setChosen(e.target.value)}
        >
          {applicable.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      }
    >
      {trend.isError ? (
        <div className="p-5">
          <ErrorState error={trend.error} onRetry={() => trend.refetch()} />
        </div>
      ) : test && trend.isPending ? (
        <TableSkeleton />
      ) : points.length === 0 ? (
        <EmptyState text="No measurements recorded for this test yet." />
      ) : (
        <div className="p-4">
          <p className="mb-2 text-xs text-muted-foreground">
            Tolerance: {formatLimits(lower, upper, unit)} (shaded or dashed). Squares are out of
            tolerance.
          </p>
          <ResponsiveContainer
            width="100%"
            height={260}
            initialDimension={{ width: 600, height: 260 }}
          >
            <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="at"
                type="number"
                scale="time"
                domain={['dataMin', 'dataMax']}
                tick={axis}
                tickFormatter={(t: number) =>
                  new Date(t).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })
                }
                minTickGap={24}
              />
              <YAxis domain={domain} tick={axis} width={48} />
              {lower != null && upper != null && (
                <ReferenceArea y1={lower} y2={upper} fill="var(--success)" fillOpacity={0.12} />
              )}
              {lower != null && (
                <ReferenceLine y={lower} stroke="var(--success)" strokeDasharray="4 4" />
              )}
              {upper != null && (
                <ReferenceLine y={upper} stroke="var(--success)" strokeDasharray="4 4" />
              )}
              <Tooltip
                contentStyle={{
                  background: 'var(--card)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                }}
                labelStyle={{ color: 'var(--muted-foreground)' }}
                itemStyle={{ color: 'var(--card-foreground)' }}
                labelFormatter={(t) => formatDate(new Date(Number(t)).toISOString())}
                formatter={(v) => [`${v} ${unit}`, test?.name ?? 'Value']}
              />
              <Line
                dataKey="value"
                stroke="var(--primary)"
                strokeWidth={2}
                dot={<Point />}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              Show values as a table
            </summary>
            <div className="mt-2 max-h-56 overflow-y-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Date</th>
                    <th className={th}>Value</th>
                    <th className={th}>Within</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...points].reverse().map((p) => (
                    <tr key={p.at}>
                      <td className={td}>{formatDate(new Date(p.at).toISOString())}</td>
                      <td className={td}>
                        {p.value} {unit}
                      </td>
                      <td className={td}>{p.ok ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </DataCard>
  )
}
