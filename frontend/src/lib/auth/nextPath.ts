/** Where to land after signing in: only a path on this site, never another host. */
export function safeNextPath(value: string | null | undefined, fallback = '/ar/chat'): string {
  if (!value || typeof value !== 'string' || value.length > 300) return fallback;
  // Control characters and backslashes are refused anywhere: URL parsers drop tabs and newlines
  // and read "\" as "/", so "/\t/evil.example" would otherwise become "//evil.example".
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\') || /[\x00-\x1f\x7f\\]/.test(value)) return fallback;
  return value;
}

/** Reads the claims of a Google ID token received directly from Google's token endpoint. */
export function googleClaims(idToken: string, clientId: string, now = Date.now()) {
  const part = idToken.split('.')[1];
  if (!part) return null;
  try {
    const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    const issuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
    const audience = claims.aud === clientId;
    const fresh = Number.isFinite(claims.exp) && claims.exp * 1000 > now;
    if (!issuer || !audience || !fresh || typeof claims.sub !== 'string' || typeof claims.email !== 'string') return null;
    return {
      sub: claims.sub as string,
      email: claims.email as string,
      email_verified: claims.email_verified === true || claims.email_verified === 'true',
      name: typeof claims.name === 'string' ? (claims.name as string) : null,
      hd: typeof claims.hd === 'string' ? (claims.hd as string) : null,
    };
  } catch {
    return null;
  }
}
