import { NextRequest, NextResponse } from 'next/server'

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl

  // Allow the login page itself
  if (pathname.startsWith('/admin/login')) {
    return NextResponse.next()
  }

  // Protect admin and dashboard paths
  const isProtected = pathname.startsWith('/admin') || pathname.startsWith('/dashboard')
  if (isProtected) {
    const cookie = req.cookies.get('th_admin')?.value
    if (cookie !== '1') {
      const loginUrl = req.nextUrl.clone()
      loginUrl.pathname = '/admin/login'
      loginUrl.search = `?next=${encodeURIComponent(pathname + (search || ''))}`
      return NextResponse.redirect(loginUrl)
    }
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/admin/:path*', '/dashboard/:path*'],
}


