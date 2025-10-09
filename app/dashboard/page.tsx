'use client'

import React from 'react'
import { getSupabaseClient } from '../../lib/supabaseClient'
import Link from 'next/link'
import {
  Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts'

type Application = {
  id: string
  created_at: string
  candidate_name: string
  candidate_email: string
  challenge_prompt?: string | null
  response_text: string
  score: number | null
  rationale: string | null
  clarity?: number | null
  persuasion?: number | null
  empathy?: number | null
  word_count?: number | null
  length_delta?: number | null
  within_target?: boolean | null
  has_greeting?: boolean | null
  has_cta?: boolean | null
  evidence?: Array<{ quote: string; dimension: string }>
  reasons?: Record<string, any>
  subscores?: Record<string, number> | null
  rubric?: any
  signals_coverage?: number | null
  signals_matched?: string[] | null
}

export default function DashboardPage() {
  const supabase = React.useMemo(() => getSupabaseClient(), [])
  const [applications, setApplications] = React.useState<Application[] | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [minScore, setMinScore] = React.useState(0)
  const [expandedRationaleIds, setExpandedRationaleIds] = React.useState<Set<string>>(new Set())

  function toggleRationale(id: string) {
    setExpandedRationaleIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  React.useEffect(() => {
    ;(async () => {
      try {
        const { data, error } = await supabase
          .from('application')
          .select('*')
          .order('score', { ascending: false })

        if (error) throw error
        setApplications(data as Application[])
      } catch (err: any) {
        setError(err?.message || 'Failed to load applications')
      } finally {
        setLoading(false)
      }
    })()
  }, [supabase])

  function scoreColor(score: number | null) {
    if (score == null) return 'text-gray-500'
    if (score > 80) return 'text-green-600'
    if (score > 60) return 'text-yellow-600'
    return 'text-red-600'
  }

  function scoreAccent(score: number | null) {
    if (score == null) return { border: 'border-gray-200', chip: 'bg-gray-100 text-gray-800' }
    if (score > 80) return { border: 'border-emerald-300', chip: 'bg-emerald-100 text-emerald-800' }
    if (score > 60) return { border: 'border-amber-300', chip: 'bg-amber-100 text-amber-900' }
    return { border: 'border-rose-300', chip: 'bg-rose-100 text-rose-800' }
  }

  function highlightEvidence(text: string, evidence?: Array<{ quote: string; dimension: string }>, dimensionColor?: Record<string, string>) {
    if (!evidence || evidence.length === 0) return text
    let result = text
    // naive replace with span wrappers; do shortest-first to avoid nesting issues
    const sorted = [...evidence]
      .filter(e => e.quote && e.quote.length > 0)
      .sort((a, b) => a.quote.length - b.quote.length)
    for (const ev of sorted) {
      const safeQuote = ev.quote.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const re = new RegExp(safeQuote, 'i')
      const color = (dimensionColor && dimensionColor[ev.dimension]) ? dimensionColor[ev.dimension] : 'bg-gray-100'
      result = result.replace(re, (m) => `<span class=\"${color}\">${m}</span>`)
    }
    return (
      <span dangerouslySetInnerHTML={{ __html: result }} />
    )
  }

  const allDimensionKeys = React.useMemo(() => {
    if (!applications || applications.length === 0) return []
    let hasDynamic = false
    const dynamicSet = new Set<string>()
    const legacySet = new Set<string>()

    for (const a of applications) {
      const subs = (a as any)?.subscores || (a?.reasons as any)?.subscores || null
      if (subs && typeof subs === 'object' && Object.keys(subs).length > 0) {
        hasDynamic = true
        Object.keys(subs).forEach(k => dynamicSet.add(k))
      } else {
        if (typeof a.clarity === 'number') legacySet.add('clarity')
        if (typeof a.persuasion === 'number') legacySet.add('technical_accuracy')
        if (typeof a.empathy === 'number') legacySet.add('empathy')
      }
    }

    if (hasDynamic) {
      // Only show dynamic subscores; ignore legacy keys to avoid duplicates
      return Array.from(dynamicSet)
    }

    // Fallback to legacy-only keys
    return Array.from(legacySet)
  }, [applications])

  const dynamicAverages = React.useMemo(() => {
    if (!applications || applications.length === 0) return null
    const sums: Record<string, { sum: number; n: number }> = {}
    for (const a of applications) {
      const subs = (a as any)?.subscores || (a?.reasons as any)?.subscores || null
      if (subs && typeof subs === 'object') {
        for (const [k, v] of Object.entries(subs)) {
          const num = typeof v === 'number' ? v : null
          if (num == null) continue
          if (!sums[k]) sums[k] = { sum: 0, n: 0 }
          sums[k].sum += num
          sums[k].n += 1
        }
      }
    }
    const keys = Object.keys(sums)
    if (keys.length === 0) return null
    const denom = applications.length || 1
    return keys.map(k => ({ metric: k, value: Number(((sums[k].sum / denom) || 0).toFixed(2)) }))
  }, [applications])

  const legacyAverages = React.useMemo(() => {
    if (!applications || applications.length === 0) return null
    const nums = applications.reduce(
      (acc, a) => {
        if (typeof a.clarity === 'number') { acc.clarity += a.clarity }
        if (typeof a.persuasion === 'number') { acc.persuasion += a.persuasion }
        if (typeof a.empathy === 'number') { acc.empathy += a.empathy }
        return acc
      },
      { clarity: 0, persuasion: 0, empathy: 0 }
    )
    const denom = applications.length || 1
    return {
      clarity: nums.clarity / denom || 0,
      persuasion: nums.persuasion / denom || 0,
      empathy: nums.empathy / denom || 0,
    }
  }, [applications])

  const radarData = React.useMemo(() => {
    if (dynamicAverages && dynamicAverages.length > 0) {
      return dynamicAverages.map(d => ({ metric: d.metric, value: d.value }))
    }
    if (legacyAverages) {
      return [
        { metric: 'clarity', value: Number(legacyAverages.clarity?.toFixed(2)) },
        { metric: 'persuasion', value: Number(legacyAverages.persuasion?.toFixed(2)) },
        { metric: 'empathy', value: Number(legacyAverages.empathy?.toFixed(2)) },
      ]
    }
    return []
  }, [dynamicAverages, legacyAverages])

  const palette = ['bg-sky-100','bg-amber-100','bg-emerald-100','bg-purple-100','bg-rose-100','bg-indigo-100','bg-teal-100','bg-cyan-100']
  const dimensionColor = React.useMemo(() => {
    const map: Record<string, string> = {}
    allDimensionKeys.forEach((k, i) => { map[k] = palette[i % palette.length] })
    return map
  }, [allDimensionKeys])

  const filteredApps = React.useMemo(() => {
    if (!applications) return []
    return applications.filter(a => (a.score ?? 0) >= minScore)
  }, [applications, minScore])

  function exportCsv() {
    const rows = filteredApps.map(a => ({
      id: a.id,
      created_at: a.created_at,
      candidate_name: a.candidate_name,
      candidate_email: a.candidate_email,
      score: a.score ?? '',
      clarity: a.clarity ?? '',
      persuasion: a.persuasion ?? '',
      empathy: a.empathy ?? '',
      word_count: a.word_count ?? '',
      within_target: a.within_target ? 'yes' : 'no',
      has_greeting: a.has_greeting ? 'yes' : 'no',
      has_cta: a.has_cta ? 'yes' : 'no',
      rationale: (a.rationale || '').replace(/\n/g, ' '),
      signals_coverage: (typeof a.signals_coverage === 'number') ? a.signals_coverage : '',
      signals_matched: Array.isArray(a.signals_matched) ? a.signals_matched.join(' | ') : '',
    }))
    const headers = Object.keys(rows[0] || { id: '', candidate_name: '', score: '' })
    const csv = [headers.join(','), ...rows.map(r => headers.map(h => {
      const v = (r as any)[h]
      if (v == null) return ''
      const s = String(v)
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
    }).join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'applications.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const topBarData = React.useMemo(() => {
    if (!filteredApps) return []
    return filteredApps
      .filter(a => typeof a.score === 'number')
      .slice(0, 10)
      .map(a => ({ name: a.candidate_name, score: a.score as number }))
  }, [filteredApps])

  const compliancePie = React.useMemo(() => {
    if (!filteredApps) return []
    const yes = filteredApps.filter(a => a.within_target).length
    const no = filteredApps.length - yes
    return [
      { name: 'Within 150±20', value: yes },
      { name: 'Out of range', value: no },
    ]
  }, [filteredApps])

  const wordDist = React.useMemo(() => {
    if (!filteredApps) return []
    const buckets: Record<string, number> = {}
    for (const a of filteredApps) {
      const wc = typeof a.word_count === 'number' ? a.word_count : null
      if (wc == null) continue
      const bucketStart = Math.floor(wc / 25) * 25
      const label = `${bucketStart}-${bucketStart + 24}`
      buckets[label] = (buckets[label] || 0) + 1
    }
    return Object.entries(buckets).map(([range, count]) => ({ range, count }))
  }, [filteredApps])

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-gradient-to-r from-violet-600 via-fuchsia-500 to-rose-500 p-6 text-white shadow-sm">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold">Candidate Leaderboard</h1>
          <div className="flex items-center gap-2">
            <button onClick={exportCsv} className="inline-flex items-center rounded-md bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/20">Export CSV</button>
            <Link href="/" className="inline-flex items-center rounded-md bg-white px-3 py-2 text-sm font-medium text-violet-700 hover:bg-white/90">
              Back to Apply
            </Link>
          </div>
        </div>
      </div>

      {loading && <p>Loading...</p>}
      {error && <p className="text-red-600">{error}</p>}

      {!loading && applications && applications.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="rounded-md bg-gradient-to-br from-emerald-50 to-emerald-100 p-3 text-center">
              <div className="text-xs text-gray-600">Applicants</div>
              <div className="text-2xl font-semibold">{applications.length}</div>
            </div>
            <div className="rounded-md bg-gradient-to-br from-indigo-50 to-indigo-100 p-3 text-center">
              <div className="text-xs text-gray-600">Avg Score</div>
              <div className="text-2xl font-semibold">{Math.round((filteredApps.reduce((s,a)=>s+(a.score||0),0)/(filteredApps.length||1))||0)}</div>
            </div>
            <div className="rounded-md bg-gradient-to-br from-amber-50 to-amber-100 p-3 text-center">
              <div className="text-xs text-gray-600">Within Target</div>
              <div className="text-2xl font-semibold">{filteredApps.filter(a=>a.within_target).length}</div>
            </div>
            <div className="rounded-md bg-gradient-to-br from-sky-50 to-sky-100 p-3 text-center">
              <div className="text-xs text-gray-600">Avg Words</div>
              <div className="text-2xl font-semibold">{Math.round((filteredApps.reduce((s,a)=>s+(a.word_count||0),0)/(filteredApps.length||1))||0)}</div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3">
            <label className="text-sm text-gray-700">Min score</label>
            <input type="range" min={0} max={100} value={minScore} onChange={(e)=>setMinScore(Number(e.target.value))} className="w-64 accent-fuchsia-600" />
            <span className="text-sm">{minScore}</span>
          </div>
        </div>
      )}

      {!loading && applications && applications.length > 0 && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-lg font-semibold">Average Subscores</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData} outerRadius={80}>
                  <defs>
                    <linearGradient id="radarGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.8} />
                      <stop offset="100%" stopColor="#ec4899" stopOpacity={0.6} />
                    </linearGradient>
                  </defs>
                  <PolarGrid />
                  <PolarAngleAxis dataKey="metric" />
                  <PolarRadiusAxis angle={30} domain={[0, 5]} />
                  <Radar name="Avg" dataKey="value" stroke="#8b5cf6" fill="url(#radarGrad)" fillOpacity={0.7} />
                  <Tooltip />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div> */}
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-lg font-semibold">Top Scores</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topBarData}>
                  <defs>
                    <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" />
                      <stop offset="100%" stopColor="#3b82f6" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" hide />
                  <YAxis domain={[0, 100]} />
                  <Tooltip />
                  <Bar dataKey="score" fill="url(#barGrad)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          {/* <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-lg font-semibold">150-word Compliance</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={compliancePie}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="value" fill="#f59e0b" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div> */}
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-lg font-semibold">Word Count Distribution</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={wordDist}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="range" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#06b6d4" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {!loading && applications && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {filteredApps.map((app) => (
            <div key={app.id} className={`rounded-xl border ${scoreAccent(app.score).border} bg-white p-4 shadow-sm transition hover:shadow-lg`}>
              {/* Header */}
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-lg font-semibold">{app.candidate_name}</p>
                  <p className="text-sm text-gray-600">{app.candidate_email}</p>
                </div>
                <div className="text-right">
                  <div className={`text-2xl font-bold ${scoreColor(app.score)}`}>{app.score ?? '—'} / 100</div>
                  <div className="text-xs text-gray-500">Score</div>
                </div>
              </div>
              {/* Chips */}
              <div className="mt-2 flex flex-wrap gap-2">
                {app.within_target && (<span className={`rounded-full px-2 py-1 text-xs ${scoreAccent(app.score).chip}`}>Within target</span>)}
                {app.has_greeting && (<span className="rounded-full bg-sky-100 px-2 py-1 text-xs text-sky-800">Greeting</span>)}
                {app.has_cta && (<span className="rounded-full bg-fuchsia-100 px-2 py-1 text-xs text-fuchsia-800">CTA</span>)}
                {typeof app.word_count === 'number' && (<span className="rounded-full bg-gray-100 px-2 py-1 text-xs text-gray-800">{app.word_count} words</span>)}
                {typeof app.signals_coverage === 'number' && (
                  <span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-900">Signals {(app.signals_coverage*100).toFixed(0)}% (beta)</span>
                )}
              </div>

              {/* Body: single-column layout */}
              <div className="mt-4 space-y-4">
                {/* Scores + reasons */}
                <div className="space-y-3">
                  {(() => {
                    const subs: Record<string, number> | null = (app as any)?.subscores || (app?.reasons as any)?.subscores || null
                    if (subs && Object.keys(subs).length > 0) {
                      return (
                        <details open className="rounded-md border border-gray-200 p-3">
                          <summary className="cursor-pointer text-sm font-medium text-gray-700">Subscores</summary>
                          <div className="mt-2 space-y-2">
                            {Object.entries(subs)
                              .filter(([k]) => k !== 'signals')
                              .sort((a, b) => {
                                const ak = String(a[0])
                                const bk = String(b[0])
                                return ak.localeCompare(bk)
                              })
                              .map(([k, v]) => {
                                const valueNum = typeof v === 'number' ? Number(v) : null
                                const pct = Math.min(100, Math.max(0, (((valueNum || 0) / 5) * 100)))
                                const label = k === 'technical_accuracy' ? 'technical accuracy' : k
                                const barColor = 'bg-violet-500'
                                return (
                                  <div key={k}>
                                    <div className="flex items-center justify-between text-xs"><span className="font-medium text-gray-700">{label}</span><span className="text-gray-600">{valueNum != null ? valueNum : '—'}/5</span></div>
                                    <div className="h-2 w-full rounded bg-gray-100"><div className={`h-2 rounded ${barColor}`} style={{ width: `${pct}%` }} /></div>
                                  </div>
                                )
                              })}
                          </div>
                        </details>
                      )
                    }
                    if (app.clarity != null || app.persuasion != null || app.empathy != null) {
                      return (
                        <details open className="rounded-md border border-gray-200 p-3">
                          <summary className="cursor-pointer text-sm font-medium text-gray-700">Subscores</summary>
                          <div className="mt-2 space-y-2">
                            {[{k:'clarity',v:app.clarity},{k:'persuasion',v:app.persuasion},{k:'empathy',v:app.empathy}].map((s) => (
                              <div key={s.k}>
                                <div className="flex items-center justify-between text-xs"><span className="font-medium text-gray-700">{s.k}</span><span className="text-gray-600">{s.v ?? '—'}/5</span></div>
                                <div className="h-2 w-full rounded bg-gray-100"><div className="h-2 rounded bg-violet-500" style={{ width: `${Math.min(100, Math.max(0, (((s.v||0) as number)/5)*100))}%` }} /></div>
                              </div>
                            ))}
                          </div>
                        </details>
                      )
                    }
                    return null
                  })()}

                  {app.reasons && (
                    <details className="rounded-md border border-gray-200 p-3">
                      <summary className="cursor-pointer text-sm font-medium text-gray-700">Reasons</summary>
                      <div className="mt-2 grid grid-cols-1 gap-3 text-sm">
                        {Object.entries(app.reasons)
                          .filter(([k,v]) => Array.isArray(v) && ['subscores','rubric'].indexOf(k) === -1)
                          .map(([k,v]) => (
                            <div key={k}>
                              <div className="text-xs font-semibold text-gray-600">{k}</div>
                              <ul className="mt-1 list-disc pl-5 text-gray-800">{(v as string[]).slice(0,2).map((r,i)=>(<li key={`${k}-${i}`}>{r}</li>))}</ul>
                            </div>
                          ))}
                      </div>
                    </details>
                  )}
                </div>

        {/* Success Signals */}
        {(() => {
          const rubricSignals: string[] = Array.isArray((app as any)?.rubric?.success_signals)
            ? (app as any).rubric.success_signals
            : []
          if (!rubricSignals || rubricSignals.length === 0) return null
          const matchedList: string[] = Array.isArray(app.signals_matched) ? app.signals_matched as string[] : []
          const matched = new Set(matchedList.map(s => String(s).trim()))
          const coveragePct = typeof app.signals_coverage === 'number' ? Math.round(app.signals_coverage * 100) : null
          const subs: Record<string, number> | null = (app as any)?.subscores || (app?.reasons as any)?.subscores || null
          const signalsScore: number | null = subs && typeof (subs as any)['signals'] === 'number' ? Number((subs as any)['signals']) : null
          return (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-amber-900">Success Signals</div>
                {coveragePct != null && (
                  <div className="text-xs text-amber-900">{coveragePct}% coverage</div>
                )}
              </div>
              {coveragePct != null && (
                <div className="mt-2 h-2 w-full rounded bg-amber-100">
                  <div className="h-2 rounded bg-amber-400" style={{ width: `${Math.min(100, Math.max(0, coveragePct))}%` }} />
                </div>
              )}
              {signalsScore != null && (
                <div className="mt-1 text-xs text-amber-900">Signals score: {signalsScore}/5</div>
              )}
              <ul className="mt-2 grid grid-cols-1 gap-1 md:grid-cols-2">
                {rubricSignals.map((sig, idx) => {
                  const key = String(sig).trim()
                  const isMatched = matched.has(key)
                  return (
                    <li key={`${key}-${idx}`} className={`flex items-start gap-2 rounded px-2 py-1 ${isMatched ? 'bg-emerald-100 text-emerald-900' : 'bg-white text-amber-900 border border-amber-200'}`}>
                      <span className={`mt-1 inline-block h-2.5 w-2.5 rounded-full ${isMatched ? 'bg-emerald-500' : 'bg-gray-300'}`} />
                      <span className="text-sm">{sig}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })()}

                {/* Rationale + evidence/submission */}
                <div>
                  {app.rationale && (
                    <div>
                      <div className="text-sm font-medium">Rationale</div>
                      <p className={`mt-1 text-gray-800 ${expandedRationaleIds.has(app.id) ? '' : 'clamp-4'}`}>{app.rationale}</p>
                      {app.rationale.length > 160 && (
                        <button type="button" onClick={() => toggleRationale(app.id)} className="mt-1 text-xs text-gray-700 underline">
                          {expandedRationaleIds.has(app.id) ? 'Show less' : 'View more'}
                        </button>
                      )}
                    </div>
                  )}

                  {app.evidence && app.evidence.length > 0 && (
                    <details className="mt-3 rounded-md border border-gray-200 p-3">
                      <summary className="cursor-pointer text-sm font-medium text-gray-700">Evidence</summary>
                      <ul className="mt-2 space-y-2">
                        {app.evidence.slice(0,4).map((ev, idx) => (
                          <li key={idx} className="text-sm text-gray-800">
                            <span className="rounded-sm bg-gray-200 px-1 py-0.5 text-[10px] uppercase tracking-wide text-gray-800">{ev.dimension}</span>
                            <span className="ml-2 italic">“{ev.quote}”</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {(() => {
                    const subs: Record<string, number> | null = (app as any)?.subscores || (app?.reasons as any)?.subscores || null
                    const keys = subs && Object.keys(subs).length > 0
                      ? Object.keys(subs)
                      : ['clarity','persuasion','empathy'].filter(k => (app as any)[k] != null)
                    if (keys.length === 0) return null
                    const palette = ['bg-sky-100','bg-amber-100','bg-emerald-100','bg-purple-100','bg-rose-100','bg-indigo-100','bg-teal-100','bg-cyan-100']
                    const colorMap: Record<string, string> = {}
                    keys.forEach((k, i) => { colorMap[k] = palette[i % palette.length] })
                    return (
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-700">
                        <span>Highlight legend:</span>
                        {keys.map(k => (
                          <span key={k} className={`rounded px-1.5 py-0.5 ${colorMap[k] || 'bg-gray-100'} text-gray-800`}>{k}</span>
                        ))}
                      </div>
                    )
                  })()}

                  <details className="mt-2">
                    <summary className="cursor-pointer text-sm font-medium text-gray-700">View Submission</summary>
                    {(() => {
                      const subs: Record<string, number> | null = (app as any)?.subscores || (app?.reasons as any)?.subscores || null
                      const keys = subs && Object.keys(subs).length > 0
                        ? Object.keys(subs)
                        : ['clarity','persuasion','empathy'].filter(k => (app as any)[k] != null)
                      const palette = ['bg-sky-100','bg-amber-100','bg-emerald-100','bg-purple-100','bg-rose-100','bg-indigo-100','bg-teal-100','bg-cyan-100']
                      const colorMap: Record<string, string> = {}
                      keys.forEach((k, i) => { colorMap[k] = palette[i % palette.length] })
                      return (
                        <pre className="mt-2 whitespace-pre-wrap text-sm text-gray-800">{highlightEvidence(app.response_text, app.evidence, colorMap)}</pre>
                      )
                    })()}
                  </details>
                  {app.challenge_prompt && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-sm font-medium text-gray-700">View Challenge</summary>
                      <p className="mt-2 text-sm text-gray-800">{app.challenge_prompt}</p>
                    </details>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}


