'use client'

import React from 'react';
import Link from 'next/link'
import { getSupabaseClient } from '../lib/supabaseClient';

const DEFAULT_CHALLENGE_PROMPT = "An internal stakeholder reports intermittent payment failures impacting priority clients; write a 150-word email to the business owner explaining impact, actions, and next steps."
const CHALLENGE_STORAGE_KEY = 'th_challenge_prompt_v1'

export default function ApplyPage() {
  const supabase = React.useMemo(() => getSupabaseClient(), [])

  const [candidateName, setCandidateName] = React.useState('')
  const [candidateEmail, setCandidateEmail] = React.useState('')
  const [responseText, setResponseText] = React.useState('')
  const [isLoading, setIsLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [success, setSuccess] = React.useState(false)
  const wordCount = React.useMemo(() => (responseText.trim() ? responseText.trim().split(/\s+/).length : 0), [responseText])
  const [challengePrompt, setChallengePrompt] = React.useState<string>(DEFAULT_CHALLENGE_PROMPT)
  const hasFetchedRef = React.useRef(false)
  const [challengeLoading, setChallengeLoading] = React.useState(false)
  // Admin-configurable rubric
  const [isAdmin, setIsAdmin] = React.useState(false)
  const [customChallenge, setCustomChallenge] = React.useState<string>('')
  const [successSignalsInput, setSuccessSignalsInput] = React.useState<string>('')
  const [dimensionsInput, setDimensionsInput] = React.useState<string>('clarity, technical_accuracy, empathy')
  const [weightsInput, setWeightsInput] = React.useState<string>('')
  // Active config from DB
  const [activeConfigId, setActiveConfigId] = React.useState<string | null>(null)
  const [activeRubric, setActiveRubric] = React.useState<any | null>(null)
  const [activeIndustry, setActiveIndustry] = React.useState<string | null>(null)
  const [pageTitle, setPageTitle] = React.useState<string>('Apply')

  React.useEffect(() => {
    // detect admin mode from query (?admin=1)
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      setIsAdmin(params.get('admin') === '1')
    }
    if (hasFetchedRef.current) return
    hasFetchedRef.current = true
    ;(async () => {
      try {
        setChallengeLoading(true)
        // 1) Try to load active config from DB
        const { data: activeList } = await supabase
          .from('challenge_config')
          .select('*')
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(1)

        const active = Array.isArray(activeList) && activeList.length > 0 ? activeList[0] : null
        if (active) {
          setActiveConfigId(active.id)
          setActiveRubric(active.rubric || null)
          if (typeof active.industry === 'string' && active.industry.trim().length > 0) {
            setActiveIndustry(active.industry)
          }
          if (typeof active.industry === 'string' && active.industry.trim().length > 0) {
            const nice = active.industry.replace(/\b\w/g, (c: string) => c.toUpperCase())
            setPageTitle(`Apply for ${nice} role`)
          } else {
            setPageTitle('Apply')
          }
          if (active.challenge_prompt && String(active.challenge_prompt).trim().length > 0) {
            setChallengePrompt(active.challenge_prompt)
            window.localStorage.setItem(CHALLENGE_STORAGE_KEY, active.challenge_prompt)
            return
          }
        }

        // 2) Fallback: cached prompt
        const cached = typeof window !== 'undefined' ? window.localStorage.getItem(CHALLENGE_STORAGE_KEY) : null
        if (cached && cached.trim().length > 0) {
          setChallengePrompt(cached)
          return
        }

        // 3) Fallback: generate a challenge
        const r = await fetch('/api/generate-challenge', { method: 'GET' })
        if (!r.ok) return
        const data = await r.json()
        if (data?.challenge_prompt) {
          setChallengePrompt(data.challenge_prompt)
          window.localStorage.setItem(CHALLENGE_STORAGE_KEY, data.challenge_prompt)
        }
      } catch (_) {
        // ignore; fallback to default
      } finally { setChallengeLoading(false) }
    })()
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setIsLoading(true)

    try {
      // Build rubric payload if admin provided
      const dimensionKeys = dimensionsInput.split(',').map(s => s.trim()).filter(Boolean)
      const successSignals = successSignalsInput.split('\n').map(s => s.trim()).filter(Boolean)
      let weights: Record<string, number> | undefined = undefined
      if (weightsInput.trim().length > 0) {
        try {
          const obj = JSON.parse(weightsInput)
          if (obj && typeof obj === 'object') {
            weights = obj
          }
        } catch {}
      }
      const adminRubric = isAdmin ? { dimensions: dimensionKeys.map(k => ({ key: k })), success_signals: successSignals, weights } : undefined
      const rubricForRequest = activeRubric || adminRubric || undefined

      const apiResp = await fetch('/api/score-application', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response_text: responseText, challenge_prompt: customChallenge.trim() ? customChallenge : challengePrompt, rubric: rubricForRequest, industry: activeIndustry || undefined }),
      })
      if (!apiResp.ok) {
        const err = await apiResp.json().catch(() => ({}))
        throw new Error(err?.error || `Scoring API failed (${apiResp.status})`)
      }
      const scorePayload = await apiResp.json()
      const score = Number(scorePayload?.score)
      const rationale: string = scorePayload?.rationale
      const clarity: number | null = scorePayload?.clarity ?? null
      const technical_accuracy: number | null = scorePayload?.technical_accuracy ?? null
      const empathy: number | null = scorePayload?.empathy ?? null
      const subscores: Record<string, number> | null = scorePayload?.subscores || null
      const returnedRubric: any = scorePayload?.rubric || null
      const word_count: number | null = scorePayload?.word_count ?? null
      const length_delta: number | null = scorePayload?.length_delta ?? null
      const within_target: boolean | null = scorePayload?.within_target ?? null
      const has_greeting: boolean | null = scorePayload?.has_greeting ?? null
      const has_cta: boolean | null = scorePayload?.has_cta ?? null
      const evidence: any = Array.isArray(scorePayload?.evidence) ? scorePayload.evidence : null
      const reasons: any = scorePayload?.reasons && typeof scorePayload.reasons === 'object' ? scorePayload.reasons : null
      const signals_coverage: number | null = typeof scorePayload?.signals_coverage === 'number' ? scorePayload.signals_coverage : null
      const signals_matched: any = Array.isArray(scorePayload?.signals_matched) ? scorePayload.signals_matched : null

      if (!Number.isFinite(score) || !rationale) {
        throw new Error('Invalid scoring response')
      }

      const { error: insertError } = await supabase.from('application').insert([
        {
          candidate_name: candidateName,
          candidate_email: candidateEmail,
          challenge_prompt: customChallenge.trim() ? customChallenge : challengePrompt,
          response_text: responseText,
          score,
          rationale,
          clarity,
          persuasion: null,
          empathy,
          word_count,
          length_delta,
          within_target,
          has_greeting,
          has_cta,
          evidence,
          subscores,
          rubric: returnedRubric,
          reasons: (scorePayload?.reasons && typeof scorePayload.reasons === 'object') ? scorePayload.reasons : null,
          config_id: activeConfigId,
          signals_coverage,
          signals_matched,
        },
      ])

      if (insertError) throw insertError

      setSuccess(true)
    } catch (err: any) {
      const message = err?.message || 'Submission failed'
      setError(message)
    } finally {
      setIsLoading(false)
    }
  }

  if (success) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Thank you for applying!</h1>
        <p>We received your submission. You may close this page.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {isLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/70 backdrop-blur-sm" aria-live="polite" aria-busy="true">
          <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-sm">
            <svg className="h-5 w-5 animate-spin text-black" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
            </svg>
            <span className="text-sm font-medium text-gray-900">Scoring your response…</span>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">{pageTitle}</h1>
        <Link href="/dashboard" className="inline-flex items-center rounded-md border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50">View Dashboard</Link>
      </div>
      <div className="rounded-lg border border-gray-200 p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1">
            {challengeLoading ? (
              <div className="animate-pulse space-y-2">
                <div className="h-4 w-5/6 rounded bg-gray-200"></div>
                <div className="h-4 w-2/3 rounded bg-gray-200"></div>
              </div>
            ) : (
              <p className="text-gray-800">{challengePrompt}</p>
            )}
          </div>
          {/* <button
            type="button"
            className="shrink-0 inline-flex items-center gap-2 rounded-md border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60"
            disabled={challengeLoading}
            onClick={async () => {
              try {
                setChallengeLoading(true)
                const r = await fetch('/api/generate-challenge')
                if (r.ok) {
                  const d = await r.json()
                  if (d?.challenge_prompt) {
                    setChallengePrompt(d.challenge_prompt)
                    window.localStorage.setItem(CHALLENGE_STORAGE_KEY, d.challenge_prompt)
                  }
                }
              } catch {}
              finally { setChallengeLoading(false) }
            }}
          >
            {challengeLoading && (
              <svg className="h-4 w-4 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
              </svg>
            )}
            {challengeLoading ? 'Generating…' : 'New Challenge'}
          </button> */}
        </div>
        {/* <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-md bg-gray-50 p-3 text-sm">Aim for <span className="font-medium">~150 words</span> (130–170).</div>
          <div className="rounded-md bg-gray-50 p-3 text-sm">Show <span className="font-medium">empathy</span> and acknowledge satisfaction.</div>
          <div className="rounded-md bg-gray-50 p-3 text-sm">Close with a friendly <span className="font-medium">call-to-action</span>.</div>
        </div> */}
      </div>

      {isAdmin && (
        <div className="rounded-lg border border-purple-300 bg-purple-50 p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-purple-900">Admin: Configure challenge and rubric</h2>
            <span className="text-xs text-purple-700">Visible because ?admin=1</span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-2">
              <label className="block text-xs font-medium text-purple-900">Custom question (optional)</label>
              <textarea
                rows={3}
                value={customChallenge}
                onChange={(e) => setCustomChallenge(e.target.value)}
                className="block w-full rounded-md border border-purple-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600"
                placeholder="Override the generated challenge shown above"
              />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-medium text-purple-900">Dimensions (comma-separated)</label>
              <input
                type="text"
                value={dimensionsInput}
                onChange={(e) => setDimensionsInput(e.target.value)}
                className="block w-full rounded-md border border-purple-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600"
                placeholder="e.g. clarity, technical_accuracy, empathy"
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <label className="block text-xs font-medium text-purple-900">Success signals (one per line, optional)</label>
              <textarea
                rows={4}
                value={successSignalsInput}
                onChange={(e) => setSuccessSignalsInput(e.target.value)}
                className="block w-full rounded-md border border-purple-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600"
                placeholder={"Examples (one per line):\n- Quantify business impact\n- Clear rollback and comms plan\n- Addresses compliance/regulatory constraints"}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <label className="block text-xs font-medium text-purple-900">Weights JSON (optional)</label>
              <textarea
                rows={3}
                value={weightsInput}
                onChange={(e) => setWeightsInput(e.target.value)}
                className="block w-full rounded-md border border-purple-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600"
                placeholder='e.g. {"clarity":0.3, "technical_accuracy":0.5, "empathy":0.2}'
              />
              <p className="text-xs text-purple-800">If provided, weights should sum to 1; otherwise equal weighting is used.</p>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="candidate_name" className="block text-sm font-medium">Name</label>
          <input
            id="candidate_name"
            type="text"
            required
            value={candidateName}
            onChange={(e) => setCandidateName(e.target.value)}
            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black"
            placeholder="Jane Doe"
          />
        </div>
        <div>
          <label htmlFor="candidate_email" className="block text-sm font-medium">Email</label>
          <input
            id="candidate_email"
            type="email"
            required
            value={candidateEmail}
            onChange={(e) => setCandidateEmail(e.target.value)}
            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black"
            placeholder="jane@example.com"
          />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="response_text" className="block text-sm font-medium">Your Response</label>
            <span className={`text-xs ${wordCount >= 130 && wordCount <= 170 ? 'text-green-700' : 'text-gray-600'}`}>{wordCount} words</span>
          </div>
          <textarea
            id="response_text"
            required
            rows={10}
            value={responseText}
            onChange={(e) => setResponseText(e.target.value)}
            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black"
            placeholder="Write your ~150-word email here..."
          />
          {/* <div className="mt-2 flex flex-wrap gap-2 text-xs text-gray-600">
            <span>Tips:</span>
            <ul className="list-disc pl-5">
              <li>Acknowledge their satisfaction</li>
              <li>Offer specific, low-friction value</li>
              <li>Close with a simple next step</li>
            </ul>
          </div> */}
        </div>

        {error && (
          <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>
        )}

        <button
          type="submit"
          disabled={isLoading}
          className="inline-flex items-center gap-2 rounded-md bg-black px-4 py-2 font-medium text-white hover:bg-black/90 disabled:opacity-60"
        >
          {isLoading && (
            <svg className="h-4 w-4 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
            </svg>
          )}
          {isLoading ? 'Submitting…' : 'Submit Application'}
        </button>
      </form>
    </div>
  )
}


