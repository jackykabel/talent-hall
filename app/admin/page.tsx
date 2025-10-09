'use client'

import React from 'react'
import { getSupabaseClient } from '../../lib/supabaseClient'
import Link from 'next/link'

export default function AdminPage() {
  const supabase = React.useMemo(() => getSupabaseClient(), [])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [configs, setConfigs] = React.useState<any[]>([])

  // Form state
  const [name, setName] = React.useState('Default Rubric')
  const [challengePrompt, setChallengePrompt] = React.useState('An internal stakeholder reports intermittent payment failures impacting priority clients; write a 150-word email to the business owner explaining impact, actions, and next steps.')
  const [dimensionsInput, setDimensionsInput] = React.useState('clarity, technical_accuracy, empathy')
  const [successSignalsInput, setSuccessSignalsInput] = React.useState('Quantify business impact\nClear rollback and comms plan\nAddresses compliance/regulatory constraints')
  const [weightsInput, setWeightsInput] = React.useState('')
  const [isActive, setIsActive] = React.useState(true)
  const [genLoading, setGenLoading] = React.useState(false)
  const [industry, setIndustry] = React.useState<string>('banking technology operations/support')

  React.useEffect(() => {
    ;(async () => {
      try {
        const { data, error } = await supabase.from('challenge_config').select('*').order('created_at', { ascending: false })
        if (error) throw error
        setConfigs(data || [])
      } catch (e: any) {
        setError(e?.message || 'Failed to load configs')
      } finally {
        setLoading(false)
      }
    })()
  }, [supabase])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    try {
      const dimensionKeys = dimensionsInput.split(',').map(s => s.trim()).filter(Boolean)
      const successSignals = successSignalsInput.split('\n').map(s => s.trim()).filter(Boolean)
      let weights: Record<string, number> | undefined
      if (weightsInput.trim()) {
        try {
          const obj = JSON.parse(weightsInput)
          if (obj && typeof obj === 'object') weights = obj
        } catch {
          setError('Weights must be valid JSON, e.g. {"clarity":0.3,"technical_accuracy":0.5,"empathy":0.2}')
          return
        }
      }

      const rubric = { dimensions: dimensionKeys.map(k => ({ key: k })), success_signals: successSignals, weights }

      if (isActive) {
        await supabase.from('challenge_config').update({ is_active: false }).eq('is_active', true)
      }

      const { data, error } = await supabase.from('challenge_config').insert([{ name, industry, is_active: isActive, challenge_prompt: challengePrompt, rubric }]).select('*')
      if (error) throw error
      setConfigs((prev) => {
        const updatedPrev = isActive ? prev.map(c => ({ ...c, is_active: false })) : prev
        return [...(data || []), ...updatedPrev]
      })
      setName('')
      setWeightsInput('')
      setError(null)
    } catch (e: any) {
      setError(e?.message || 'Failed to save config')
    }
  }

  async function setActiveConfig(id: string) {
    setError(null)
    try {
      await supabase.from('challenge_config').update({ is_active: false }).eq('is_active', true)
      const { error } = await supabase.from('challenge_config').update({ is_active: true }).eq('id', id)
      if (error) throw error
      setConfigs((prev) => prev.map(c => ({ ...c, is_active: c.id === id })))
    } catch (e: any) {
      setError(e?.message || 'Failed to set active')
    }
  }

  async function handleGenerate() {
    try {
      setGenLoading(true)
      const r = await fetch(`/api/generate-challenge?industry=${encodeURIComponent(industry)}`, { method: 'GET' })
      if (!r.ok) return
      const data = await r.json()
      if (data?.challenge_prompt) setChallengePrompt(data.challenge_prompt)
      if (typeof data?.industry === 'string' && data.industry) setIndustry(data.industry)
      if (Array.isArray(data?.dimensions) && data.dimensions.length > 0) {
        const keys = data.dimensions.map((d: any) => d?.key).filter((k: any) => typeof k === 'string' && k)
        if (keys.length > 0) setDimensionsInput(keys.join(', '))
      }
      if (Array.isArray(data?.success_signals) && data.success_signals.length > 0) {
        setSuccessSignalsInput(data.success_signals.join('\n'))
      }
      if (data?.weights && typeof data.weights === 'object') {
        try { setWeightsInput(JSON.stringify(data.weights)) } catch {}
      }
    } catch {}
    finally { setGenLoading(false) }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Admin: Challenge & Rubric</h1>
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleGenerate} disabled={genLoading} className="inline-flex items-center rounded-md border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-60">
            {genLoading ? (
              <span className="inline-flex items-center gap-2">
                <svg className="h-4 w-4 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path></svg>
                Generating…
              </span>
            ) : 'Generate scaffold'}
          </button>
          <Link href="/" className="inline-flex items-center rounded-md border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50">Back to Apply</Link>
        </div>
      </div>

      {loading && <p>Loading…</p>}
      {error && <p className="text-red-600">{error}</p>}

      <form onSubmit={handleCreate} className="space-y-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="block text-sm font-medium">Industry</label>
            <select value={industry} onChange={(e)=>setIndustry(e.target.value)} className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black">
              <option value="banking technology operations/support">Banking Tech Ops / Support</option>
              <option value="fintech">FinTech</option>
              <option value="sales">Sales</option>
              <option value="it">IT</option>
              <option value="civil engineering">Civil Engineering</option>
              <option value="engineering">Engineering (General)</option>
              <option value="support">Customer Support</option>
              <option value="devops">DevOps / SRE</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium">Config name</label>
            <input type="text" value={name} onChange={(e)=>setName(e.target.value)} className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black" placeholder="e.g. Banking Tech Ops - Payments Incidents" required />
          </div>
          <div className="flex items-end">
            <label className="inline-flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={isActive} onChange={(e)=>setIsActive(e.target.checked)} />
              Set as active
            </label>
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm font-medium">Challenge prompt</label>
            <div className="relative">
              <textarea rows={3} value={challengePrompt} onChange={(e)=>setChallengePrompt(e.target.value)} disabled={genLoading} aria-busy={genLoading} className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black" />
              {genLoading && (
                <div className="pointer-events-none absolute inset-0 rounded-md bg-white/60">
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="animate-pulse space-y-2 p-2">
                      <div className="h-3 w-64 rounded bg-gray-200"></div>
                      <div className="h-3 w-48 rounded bg-gray-200"></div>
                      <div className="h-3 w-56 rounded bg-gray-200"></div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium">Dimensions (comma-separated)</label>
            <div className="relative">
              <input type="text" value={dimensionsInput} onChange={(e)=>setDimensionsInput(e.target.value)} disabled={genLoading} aria-busy={genLoading} className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black" placeholder="clarity, technical_accuracy, empathy" />
              {genLoading && (
                <div className="pointer-events-none absolute inset-0 rounded-md bg-white/60">
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="h-3 w-56 rounded bg-gray-200 animate-pulse"></div>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium">Weights JSON (optional)</label>
            <div className="relative">
              <input type="text" value={weightsInput} onChange={(e)=>setWeightsInput(e.target.value)} disabled={genLoading} aria-busy={genLoading} className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black" placeholder='{"clarity":0.2, "technical_accuracy":0.4, "empathy":0.2, "signals":0.2}' />
              {genLoading && (
                <div className="pointer-events-none absolute inset-0 rounded-md bg-white/60">
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="h-3 w-64 rounded bg-gray-200 animate-pulse"></div>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm font-medium">Success signals (one per line)</label>
            <div className="relative">
              <textarea rows={4} value={successSignalsInput} onChange={(e)=>setSuccessSignalsInput(e.target.value)} disabled={genLoading} aria-busy={genLoading} className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black" />
              {genLoading && (
                <div className="pointer-events-none absolute inset-0 rounded-md bg-white/60">
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="animate-pulse space-y-2 p-2">
                      <div className="h-3 w-64 rounded bg-gray-200"></div>
                      <div className="h-3 w-52 rounded bg-gray-200"></div>
                      <div className="h-3 w-56 rounded bg-gray-200"></div>
                      <div className="h-3 w-40 rounded bg-gray-200"></div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        <div>
          <button type="submit" className="inline-flex items-center rounded-md bg-black px-4 py-2 text-white">Save configuration</button>
        </div>
      </form>

      <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-lg font-semibold">Existing Configurations</h2>
        <div className="divide-y divide-gray-200">
          {configs.map((c) => (
            <div key={c.id} className="flex items-start justify-between py-3">
              <div>
                <div className="text-sm font-medium">{c.name} {c.is_active && (<span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-800">Active</span>)}</div>
                <div className="text-xs text-gray-600">{new Date(c.created_at).toLocaleString()}</div>
                {c.challenge_prompt && (
                  <div className="mt-1 text-sm text-gray-800">{c.challenge_prompt}</div>
                )}
              </div>
              {!c.is_active && (
                <button onClick={()=>setActiveConfig(c.id)} className="rounded border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50">Set active</button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}


