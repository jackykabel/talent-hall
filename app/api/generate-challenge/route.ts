import { NextRequest } from 'next/server'
import { GoogleAuth } from 'google-auth-library'
import { GoogleGenAI } from '@google/genai'
import { formatPrivateKey } from '../../../lib/utils/formatter'

export const runtime = 'nodejs'

export async function GET(_req: NextRequest) {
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

    const system = 'You generate concise, varied banking technology operations/support email-writing challenges.'
    const prompt = `Generate one realistic email-writing challenge for a banking technology operations/support candidate.
Constraints:
- One sentence, <= 220 characters
- Vary scenario (incident/outage, payments failure, security/fraud alert, regulatory/audit request, change rollback, data reconciliation, SLA breach, vendor dependency, multi-stakeholder coordination)
- End with no punctuation besides a period
Return ONLY the sentence.`

    const resp = await genai.models.generateContent({
      model: process.env.GEMINI_2_5_MODEL || 'gemini-2.0-flash-001',
      contents: [{ role: 'user', parts: [{ text: `SYSTEM:\n${system}` }, { text: prompt }] }],
    })

    const text = resp?.candidates?.[0]?.content?.parts?.map(p => (p as any)?.text || '').join('\n').trim()
    const challenge = (text || '').replace(/^"|"$/g, '')
    if (!challenge) {
      return new Response(JSON.stringify({ error: 'Failed to generate challenge' }), { status: 502, headers: { 'Content-Type': 'application/json' } })
    }

    return new Response(JSON.stringify({ challenge_prompt: challenge }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || 'Unhandled error' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
  }
}


