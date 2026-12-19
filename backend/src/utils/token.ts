import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { loadEnv } from '../config/env';

type Config = ReturnType<typeof loadEnv>['jwt'];
const claims = z.object({ sub: z.string().regex(/^[1-9]\d*$/), jti: z.string().uuid(), iat: z.number().int().positive(), exp: z.number().int().positive(), iss: z.string(), aud: z.string() }).passthrough();
export class Tokens {
  constructor(private readonly config: Config) {}
  issue(userId: number, sessionId: string, issued: number, expires: number): string {
    return jwt.sign({ sub: String(userId), jti: sessionId, iat: issued, exp: expires, iss: this.config.issuer, aud: this.config.audience }, Buffer.from(this.config.secret, 'base64url'), { algorithm: 'HS256' });
  }
  verify(token: string): { userId: number; sessionId: string } | null {
    try {
      const decoded = jwt.verify(token, Buffer.from(this.config.secret, 'base64url'), { algorithms: ['HS256'], issuer: this.config.issuer, audience: this.config.audience });
      const parsed = claims.safeParse(decoded);
      if (!parsed.success || parsed.data.exp <= parsed.data.iat || parsed.data.iat > Math.floor(Date.now() / 1000)) return null;
      const userId = Number(parsed.data.sub);
      if (!Number.isSafeInteger(userId) || userId > 2147483647) return null;
      return { userId, sessionId: parsed.data.jti };
    } catch { return null; }
  }
}
