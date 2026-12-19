import * as argon2 from 'argon2';

// Los caracteres se cuentan como puntos de código Unicode, sin normalización.
export function validateNewPassword(password: string): void {
  const length = Array.from(password).length;
  if (length < 15 || length > 128) {
    throw new Error('La contraseña debe tener entre 15 y 128 caracteres');
  }
}

export async function hashPassword(password: string): Promise<string> {
  validateNewPassword(password);
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

// La política de creación no se aplica al verificar contraseñas existentes.
export async function verifyPasswordStrict(hash: string, password: string): Promise<boolean> {
  if (!hash.startsWith('$argon2id$')) throw new Error('Formato de hash no compatible');
  return argon2.verify(hash, password);
}

// Comprobación estructural PHC; no sustituye la validación del motor Argon2.
// Un error del motor al verificar un hash estructuralmente válido se propaga.
export function hasSupportedPasswordHashFormat(hash: string): boolean {
  return /^\$argon2id\$(?:v=\d+\$)?[a-z][a-z0-9-]*=[A-Za-z0-9+/.-]+(?:,[a-z][a-z0-9-]*=[A-Za-z0-9+/.-]+)*\$[A-Za-z0-9+/]{11,}\$[A-Za-z0-9+/]{6,}$/.test(hash);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await verifyPasswordStrict(hash, password);
  } catch {
    return false;
  }
}
