'use client'

import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { formatCurrency } from '@/lib/utils'

// Money kept per month on the Sold page (2026-12-16). One series, so no legend — the title names it.
// Bars rise from the baseline with rounded tops; hovering a month shows what was kept, the profit on
// sales with a known cost, and how many cards. Colours as Portfolio's value chart (parchment tooltip,
// recessive axis); the bar is the walnut accent, checked with the dataviz validator against the
// card surface (#9a5a26 on #ede1c6: lightness, chroma and 3:1 contrast pass).

const BAR = '#9a5a26'

export interface MonthPoint { key: string; label: string; kept: number; profit: number; cards: number }

export function SalesChart({ data }: { data: MonthPoint[] }) {
  if (data.length < 2) return null
  return (
    <div className="card-glass px-3 pt-4 pb-2 wide:px-5 mb-5">
      <div className="flex items-baseline justify-between px-1 mb-2">
        <h2 className="text-sm font-semibold text-ink">Money kept by month</h2>
        <span className="text-[0.6875rem] text-slate-500">after fees · last {data.length} months</span>
      </div>
      <div className="h-44 wide:h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: 0 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke="rgba(74,50,31,0.08)" />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#8a7558' }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
            <YAxis tickFormatter={(v: number) => formatCurrency(v).replace(/\.\d\d$/, '')} tick={{ fontSize: 10, fill: '#8a7558' }} axisLine={false} tickLine={false} width={52} tickCount={4} />
            <Tooltip
              cursor={{ fill: 'rgba(74,50,31,0.06)' }}
              contentStyle={{ background: '#ede1c6', border: '1px solid #d6c49f', color: '#2b2014', borderRadius: '0.75rem', fontSize: 12, padding: '6px 10px' }}
              labelStyle={{ fontWeight: 600, marginBottom: 2 }}
              formatter={(value: number, _name, item) => {
                const p = item.payload as MonthPoint
                return [`${formatCurrency(value)} kept · ${p.cards} card${p.cards === 1 ? '' : 's'}${p.profit ? ` · ${p.profit >= 0 ? '+' : ''}${formatCurrency(p.profit)} profit` : ''}`, '']
              }}
              separator=""
            />
            <Bar dataKey="kept" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
