import { randomUUID } from 'node:crypto';
import { AuthRepository } from '../repositories/auth.repository';
import { hashPassword, hasSupportedPasswordHashFormat, validateNewPassword, verifyPassword, verifyPasswordStrict } from '../utils/password';
import { HttpError } from '../middlewares/error-handler';
import { Tokens } from '../utils/token';
import type { AuthIdentity, PublicUser } from '../types/auth';

const dummy = '$argon2id$v=19$m=19456,t=2,p=1$f4jmdGG9rxomBDjpKF1vPQ$DTDPBIWthOcJlwnwSnvQXCWpdcUmzBpmr1xDjD9at0g';
const unauthorized = () => new HttpError(401, 'Credenciales o sesión inválidas');
export class AuthService {
  constructor(private readonly repo: AuthRepository, private readonly tokens: Tokens, private readonly minutes: number) {}
  async login(email: string, password: string): Promise<{ user: PublicUser; token: string; expires: Date }> {
    return this.repo.transaction(async (client) => {
      const user = await this.repo.lockByEmail(client, email);
      const supported = !!user && hasSupportedPasswordHashFormat(user.password_hash);
      const valid = await verifyPasswordStrict(supported ? user.password_hash : dummy, password);
      if (!user || !user.activo || !supported || !valid) throw unauthorized();
      const issued = Math.floor(Date.now() / 1000);
      const expiration = issued + this.minutes * 60;
      const expires = new Date(expiration * 1000);
      const sessionId = randomUUID();
      const token = this.tokens.issue(user.id, sessionId, issued, expiration);
      await this.repo.createSession(client, sessionId, user.id, expires);
      return { user: { id: user.id, nombre: user.nombre, email: user.email, rol: user.rol }, token, expires };
    });
  }
  async authenticate(token: string | undefined): Promise<AuthIdentity | null> {
    if (!token) return null;
    const claims = this.tokens.verify(token);
    return claims ? this.repo.identity(claims.userId, claims.sessionId) : null;
  }
  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    const claims = this.tokens.verify(token);
    if (claims) await this.repo.revoke(claims.userId, claims.sessionId);
  }
  async changePassword(identity: AuthIdentity, current: string, next: string): Promise<void> {
    try { validateNewPassword(next); } catch { throw new HttpError(400, 'Contraseña nueva inválida'); }
    await this.repo.transaction(async (client) => {
      const user = await this.repo.lockById(client, identity.user.id);
      if (!user || !user.activo || !(await this.repo.validSession(client, user.id, identity.sessionId))) throw unauthorized();
      if (!(await verifyPassword(user.password_hash, current))) throw unauthorized();
      if (current === next) throw new HttpError(400, 'La contraseña nueva debe ser diferente');
      const hash = await hashPassword(next);
      await this.repo.updatePasswordAndRevoke(client, user.id, hash);
    });
  }
}
