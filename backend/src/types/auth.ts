export type Role = 'administrador' | 'operativo';
export type PublicUser = { id: number; nombre: string; email: string; rol: Role };
export type AuthIdentity = { user: PublicUser; sessionId: string };
declare global {
  namespace Express { interface Request { auth?: AuthIdentity } }
}
