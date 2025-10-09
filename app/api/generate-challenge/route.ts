import { NextRequest } from 'next/server'
import { GoogleAuth } from 'google-auth-library'
import { GoogleGenAI } from '@google/genai'
import { formatPrivateKey } from '../../../lib/utils/formatter'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  try {
    const auth = new GoogleAuth({
      credentials: {
        type: process.env.GOOGLE_TYPE_VERTEX_AI || '',
        client_email: process.env.GOOGLE_CLIENT_EMAIL_VERTEX_AI || '',
        private_key: formatPrivateKey(process.env.GOOGLE_PRIVATE_KEY_VERTEX_AI || ''),
        private_key_id: process.env.GOOGLE_PRIVATE_KEY_ID_VERTEX_AI || '',
        project_id: process.env.GOOGLE_PROJECT_ID_VERTEX_AI || '',
        client_id: process.env.GOOGLE_CLIENT_ID_VERTEX_AI || '',
        universe_domain: process.env.GOOGLE_UNIVERSE_DOMAIN_VERTEX_AI || '',
      },
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    })

    const genai = new GoogleGenAI({
      vertexai: true,
      project: process.env.GOOGLE_CLOUD_PROJECT || '',
      location: process.env.GOOGLE_CLOUD_LOCATION_GLOBAL || '',
      googleAuthOptions: { credentials: auth.jsonContent!, scopes: ['https://www.googleapis.com/auth/cloud-platform'] },
    })

    function extractJsonFromString(input: string): string {
      const codeFenceMatch = input.match(/```[a-zA-Z]*\n([\s\S]*?)```/)
      if (codeFenceMatch && codeFenceMatch[1]) return codeFenceMatch[1].trim()
      const firstBrace = input.indexOf('{')
      const lastBrace = input.lastIndexOf('}')
      if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        return input.substring(firstBrace, lastBrace + 1).trim()
      }
      return input.trim()
    }

    const industry = (req.nextUrl.searchParams.get('industry') || '').toLowerCase()
    const industryHint = industry && ['banking','fintech','sales','it','civil engineering','engineering','support','devops'].includes(industry)
      ? industry
      : 'banking technology operations/support'

    const system = 'You are an assistant that generates realistic assessments. You output compact JSON only.'
    const prompt = `Generate one realistic ${industryHint} email-writing challenge AND a compact evaluation scaffold.
Constraints for challenge:
- One sentence, <= 220 characters
- Vary scenario (incident/outage, payments failure, security/fraud alert, regulatory/audit request, change rollback, data reconciliation, SLA breach, vendor dependency, multi-stakeholder coordination)
- End the challenge with a period

Return ONLY valid JSON in the exact format:
{
  "challenge_prompt": string,
  "dimensions": [ { "key": string, "label"?: string, "description"?: string } ],
  "success_signals": string[],
  "weights"?: { "<dimensionKey>": number }
}

 Rules:
- Use exactly 3 dimensions tailored to the scenario (e.g., clarity, technical accuracy, empathy, stakeholder management, risk mitigation, signals)
- Provide exactly 3 concise success_signals (short phrases)
- Do NOT use underscores in dimension keys; use human-friendly words (e.g., "technical accuracy", not "technical_accuracy")
- If adding "signals" as a dimension, keep weights summing to 1 and include all dimensions present.`

    const resp = await genai.models.generateContent({
      model: process.env.GEMINI_2_5_MODEL || 'gemini-2.0-flash-001',
      contents: [{ role: 'user', parts: [{ text: `SYSTEM:\n${system}` }, { text: prompt }] }],
    })

    const text = resp?.candidates?.[0]?.content?.parts?.map(p => (p as any)?.text || '').join('\n').trim()
    let parsed: any = null
    try {
      parsed = JSON.parse(extractJsonFromString(String(text || '').replace(/^"|"$/g, '')))
    } catch {}

    // Basic sanitation with graceful fallback when JSON parsing fails
    if (parsed && typeof parsed === 'object' && parsed.challenge_prompt) {
      const challenge = String(parsed.challenge_prompt || '').trim()
      const rawDims = Array.isArray(parsed.dimensions) ? parsed.dimensions : []
      const dimKeys: string[] = []
      const dimensions = rawDims
        .filter((d: any)=> d && typeof d.key === 'string' && d.key.trim().length>0)
        .map((d: any) => {
          const key = String(d.key).replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
          if (!key) return null
          if (dimKeys.includes(key.toLowerCase())) return null
          dimKeys.push(key.toLowerCase())
          return { key, label: typeof d.label === 'string' ? d.label : undefined, description: typeof d.description === 'string' ? d.description : undefined }
        })
        .filter(Boolean)
        .slice(0,3) as Array<{ key: string; label?: string; description?: string }>
      const success_signals = Array.isArray(parsed.success_signals)
        ? parsed.success_signals
            .filter((s: any)=> typeof s === 'string' && s.trim().length>0)
            .map((s: string) => s.replace(/\s+/g, ' ').trim())
            .slice(0,3)
        : []
      const weights = parsed.weights && typeof parsed.weights === 'object' ? parsed.weights : undefined
      if (challenge) {
        return new Response(JSON.stringify({ industry: industryHint, challenge_prompt: challenge, dimensions, success_signals, weights }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
    }

    // Fallback: try to salvage a challenge sentence from raw text
    const fallbackChallenge = String((text || '').replace(/^"|"$/g, '')).trim()
    if (fallbackChallenge) {
      return new Response(JSON.stringify({ industry: industryHint, challenge_prompt: fallbackChallenge, dimensions: [], success_signals: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    return new Response(JSON.stringify({ error: 'Failed to generate challenge payload' }), { status: 502, headers: { 'Content-Type': 'application/json' } })
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || 'Unhandled error' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
  }
}


