function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

function requiredPassword(): string {
  const value = process.env.DB_PASSWORD;
  if (value === undefined || value.length === 0) throw new Error('Falta la variable de entorno DB_PASSWORD');
  return value;
}

function port(name: string, defaultValue: number): number {
  const raw = process.env[name] ?? String(defaultValue);
  if (!/^\d+$/.test(raw)) throw new Error(`${name} debe ser un puerto válido`);
  const value = Number(raw);
  if (value < 1 || value > 65535) throw new Error(`${name} debe ser un puerto válido`);
  return value;
}

function origins(): string[] {
  const values = required('CORS_ORIGINS').split(',').map((value) => value.trim());
  if (values.some((value) => {
    try {
      const url = new URL(value);
      return !['http:', 'https:'].includes(url.protocol) || url.origin !== value;
    } catch { return true; }
  })) throw new Error('CORS_ORIGINS debe contener orígenes HTTP(S) exactos separados por comas');
  return values;
}

function jwtSecret(): string {
  const value = process.env.JWT_SECRET;
  // La longitud no demuestra entropía: el valor debe generarse aleatoriamente.
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('JWT_SECRET debe ser base64url sin relleno y contener al menos 32 bytes');
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length < 32 || decoded.toString('base64url') !== value) throw new Error('JWT_SECRET debe ser base64url sin relleno y contener al menos 32 bytes');
  return value;
}

function jwtMinutes(): number {
  const raw = process.env.JWT_EXPIRES_IN_MINUTES ?? '30';
  if (!/^[1-9]\d*$/.test(raw)) throw new Error('JWT_EXPIRES_IN_MINUTES debe ser un entero entre 1 y 60');
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value > 60) throw new Error('JWT_EXPIRES_IN_MINUTES debe ser un entero entre 1 y 60');
  return value;
}

function jwtIdentifier(name: string): string {
  const value = process.env[name];
  if (!value || value.length > 255 || /[\s\x00-\x1f\x7f]/u.test(value)) throw new Error(`${name} debe ser un identificador no vacío sin espacios (máximo 255 caracteres)`);
  return value;
}

export function loadEnv() {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) throw new Error('NODE_ENV inválido');
  return {
    nodeEnv,
    port: port('PORT', 3000),
    corsOrigins: origins(),
    jwt: {
      secret: jwtSecret(),
      expiresInMinutes: jwtMinutes(),
      issuer: jwtIdentifier('JWT_ISSUER'),
      audience: jwtIdentifier('JWT_AUDIENCE'),
    },
    db: {
      host: required('DB_HOST'),
      port: port('DB_PORT', 5432),
      database: required('DB_NAME'),
      user: required('DB_USER'),
      password: requiredPassword(),
    },
  };
}
