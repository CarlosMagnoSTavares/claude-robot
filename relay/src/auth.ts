const encoder = new TextEncoder();

async function digest(s: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-256', encoder.encode(s));
}

/** Constant-time check of `Authorization: Bearer <token>`. An empty token never matches. */
export async function checkBearer(req: Request, token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const header = req.headers.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) return false;
  const given = header.slice(7);
  if (!given) return false;
  // Hash both sides so lengths match, then compare in constant time.
  const [a, b] = await Promise.all([digest(given), digest(token)]);
  return crypto.subtle.timingSafeEqual(a, b);
}
