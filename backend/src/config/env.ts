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

export function loadEnv() {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) throw new Error('NODE_ENV inválido');
  return {
    nodeEnv,
    port: port('PORT', 3000),
    corsOrigins: origins(),
    db: {
      host: required('DB_HOST'),
      port: port('DB_PORT', 5432),
      database: required('DB_NAME'),
      user: required('DB_USER'),
      password: requiredPassword(),
    },
  };
}
