'use client'

import React from 'react';
import Link from 'next/link'
import { getSupabaseClient } from '../lib/supabaseClient';

const DEFAULT_CHALLENGE_PROMPT = "A prospect says, 'We already use your competitor and we're happy.' Write the 150-word email you'd send them."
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

  React.useEffect(() => {
    if (hasFetchedRef.current) return
    hasFetchedRef.current = true
    const cached = typeof window !== 'undefined' ? window.localStorage.getItem(CHALLENGE_STORAGE_KEY) : null
    if (cached && cached.trim().length > 0) {
      setChallengePrompt(cached)
      return
    }
    ;(async () => {
      try {
        setChallengeLoading(true)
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
      const apiResp = await fetch('/api/score-application', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response_text: responseText, challenge_prompt: challengePrompt }),
      })
      if (!apiResp.ok) {
        const err = await apiResp.json().catch(() => ({}))
        throw new Error(err?.error || `Scoring API failed (${apiResp.status})`)
      }
      const scorePayload = await apiResp.json()
      const score = Number(scorePayload?.score)
      const rationale: string = scorePayload?.rationale
      const clarity: number | null = scorePayload?.clarity ?? null
      const persuasion: number | null = scorePayload?.persuasion ?? null
      const empathy: number | null = scorePayload?.empathy ?? null
      const word_count: number | null = scorePayload?.word_count ?? null
      const length_delta: number | null = scorePayload?.length_delta ?? null
      const within_target: boolean | null = scorePayload?.within_target ?? null
      const has_greeting: boolean | null = scorePayload?.has_greeting ?? null
      const has_cta: boolean | null = scorePayload?.has_cta ?? null
      const evidence: any = Array.isArray(scorePayload?.evidence) ? scorePayload.evidence : null
      const reasons: any = scorePayload?.reasons && typeof scorePayload.reasons === 'object' ? scorePayload.reasons : null

      if (!Number.isFinite(score) || !rationale) {
        throw new Error('Invalid scoring response')
      }

      const { error: insertError } = await supabase.from('application').insert([
        {
          candidate_name: candidateName,
          candidate_email: candidateEmail,
          challenge_prompt: challengePrompt,
          response_text: responseText,
          score,
          rationale,
          clarity,
          persuasion,
          empathy,
          word_count,
          length_delta,
          within_target,
          has_greeting,
          has_cta,
          evidence,
          reasons,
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
        <h1 className="text-3xl font-bold">Apply for Sales Development Rep</h1>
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
          <button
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
          </button>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-md bg-gray-50 p-3 text-sm">Aim for <span className="font-medium">~150 words</span> (130–170).</div>
          <div className="rounded-md bg-gray-50 p-3 text-sm">Show <span className="font-medium">empathy</span> and acknowledge satisfaction.</div>
          <div className="rounded-md bg-gray-50 p-3 text-sm">Close with a friendly <span className="font-medium">call-to-action</span>.</div>
        </div>
      </div>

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
          <div className="mt-2 flex flex-wrap gap-2 text-xs text-gray-600">
            <span>Tips:</span>
            <ul className="list-disc pl-5">
              <li>Acknowledge their satisfaction</li>
              <li>Offer specific, low-friction value</li>
              <li>Close with a simple next step</li>
            </ul>
          </div>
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


