import { NextRequest } from 'next/server'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const password: string | undefined = body?.password
    const expected = process.env.ADMIN_PASSWORD || ''
    if (!expected) {
      return new Response(JSON.stringify({ error: 'ADMIN_PASSWORD not configured' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
    }
    if (!password || password !== expected) {
      return new Response(JSON.stringify({ error: 'Invalid credentials' }), { status: 401, headers: { 'Content-Type': 'application/json' } })
    }

    // Set a simple cookie for demo purposes (secure sites should use HttpOnly + JWT/session)
    const res = new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    // Cookie valid for 24 hours
    res.headers.append('Set-Cookie', `th_admin=1; Path=/; Max-Age=86400; SameSite=Lax`)
    return res
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || 'Unhandled error' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
  }
}


