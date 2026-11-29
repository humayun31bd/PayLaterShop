import { jwtVerify, SignJWT } from 'jose';
import { cookies } from 'next/headers';

const secretKey = process.env.SESSION_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod';
const key = new TextEncoder().encode(secretKey);

// Optional shared-cookie domain so sibling subdomains (e.g. livestocker and
// erp under intelligenterp.tech) can read the same session. Omit to keep the
// cookie host-only, which preserves the previous behaviour.
const cookieDomain = process.env.SESSION_COOKIE_DOMAIN || undefined;

export async function encrypt(payload: any) {
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('4 hours from now')
    .sign(key);
}

export async function decrypt(input: string): Promise<any> {
  const { payload } = await jwtVerify(input, key, {
    algorithms: ['HS256'],
  });
  return payload;
}

export async function createSession(userId: string, role: string, email: string, tenantId?: string) {
  const session = await encrypt({ userId, role, email, tenantId });

  cookies().set('session', session, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24, // 1 day
    ...(cookieDomain ? { domain: cookieDomain } : {}),
  });

  return session;
}

export async function verifySession(request?: Request) {
  let authHeaderToken: string | null = null;
  let headerTenantId: string | null = null;

  if (request) {
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
    if (authHeader) {
      const match = authHeader.match(/^bearer\s+(.+)$/i);
      if (match) {
        authHeaderToken = match[1].trim();
      }
    }
    headerTenantId = request.headers.get('x-tenant-id') || request.headers.get('X-Tenant-Id');
  }

  // 1. Try Authorization header token first (primary for SPAs and mobile apps)
  if (authHeaderToken) {
    try {
      const payload = await decrypt(authHeaderToken);
      if (payload) {
        if (!payload.tenantId && headerTenantId) {
          payload.tenantId = headerTenantId;
        }
        return payload;
      }
    } catch (error) {
      console.warn('verifySession: Bearer token verification failed, checking cookies fallback...', error);
    }
  }

  // 2. Try cookie-based session
  let cookieToken: string | undefined;
  try {
    cookieToken = cookies().get('session')?.value;
  } catch (e) {
    // cookies() may throw in certain edge environments
  }

  if (cookieToken) {
    try {
      const payload = await decrypt(cookieToken);
      if (payload) {
        if (!payload.tenantId && headerTenantId) {
          payload.tenantId = headerTenantId;
        }
        return payload;
      }
    } catch (error) {
      console.error('verifySession: cookie decrypt error', error);
      try {
        clearSessionCookie();
      } catch (e) {}
    }
  }

  console.log('verifySession: No valid session found in Authorization header or cookies');
  return null;
}

function clearSessionCookie() {
  cookies().set('session', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    ...(cookieDomain ? { domain: cookieDomain } : {}),
  });
}

export async function deleteSession() {
  clearSessionCookie();
}
