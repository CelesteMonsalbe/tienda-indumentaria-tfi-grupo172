import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import SwaggerParser from '@apidevtools/swagger-parser';
import { createApp } from '../src/app';
import { HealthService } from '../src/services/health.service';
import { healthRoutes } from '../src/routes/health.routes';
import { authRoutes } from '../src/routes/auth.routes';
import { usersRoutes } from '../src/routes/users.routes';
import type { AuthService } from '../src/services/auth.service';
import type { UsersService } from '../src/services/users.service';

const health = new HealthService({ check: vi.fn() });
const origins = ['http://localhost:3000'];
const auth = { login: vi.fn(async () => ({ user: { id: 1, nombre: 'Prueba', email: 'prueba@example.invalid', rol: 'administrador' }, token: 'token-ficticio', expires: new Date(Date.now() + 60000) })) } as unknown as AuthService;
const app = () => createApp(health, origins, auth, false, {} as UsersService, true);

describe('documentación OpenAPI', () => {
  it('sirve Swagger UI y recursos locales con CSP de Helmet', async () => {
    const ui = await request(app()).get('/api/docs/');
    expect(ui.status).toBe(200); expect(ui.text).toContain('swagger-ui-bundle.js');
    expect(ui.headers['content-security-policy']).toContain("script-src 'self'");
    expect((await request(app()).get('/api/docs/swagger-ui-bundle.js')).status).toBe(200);
    const init = await request(app()).get('/api/docs/swagger-ui-init.js');
    expect(init.text).toContain('/api/docs/openapi.json'); expect(init.text).toMatch(/"validatorUrl"\s*:\s*null/); expect(init.text).toMatch(/"withCredentials"\s*:\s*true/);
  });
  it('valida localmente la especificación OpenAPI 3.0.3', async () => {
    const result = await request(app()).get('/api/docs/openapi.json');
    expect(result.status).toBe(200); expect(result.body.openapi).toBe('3.0.3');
    await expect(SwaggerParser.validate(result.body)).resolves.toBeDefined();
  });
  it('documenta exactamente los métodos y rutas implementados', async () => {
    const result = await request(app()).get('/api/docs/openapi.json');
    const actual: string[] = [];
    for (const [prefix, router] of [['/api', healthRoutes(health)], ['/api/auth', authRoutes(auth, origins, false)], ['/api/users', usersRoutes(auth, {} as UsersService, origins)]] as const) {
      for (const layer of router.stack) {
        if (!layer.route) continue;
        const route = layer.route as unknown as { path: string; methods: Record<string, boolean> };
        const path = `${prefix}${route.path === '/' ? '' : route.path}`.replace(/:([a-z]+)/g, '{$1}');
        for (const method of Object.keys(route.methods)) actual.push(`${method} ${path}`);
      }
    }
    const documented = Object.entries(result.body.paths as Record<string, Record<string, unknown>>).flatMap(([path, methods]) => Object.keys(methods).map((method) => `${method} ${path}`));
    expect(documented.sort()).toEqual(actual.sort());
  });
  it.each([false, true])('no publica documentación en producción ni por defecto (%s)', async (production) => {
    const a = createApp(health, origins, undefined, production);
    expect((await request(a).get('/api/docs/')).status).toBe(404);
    expect((await request(a).get('/api/docs/openapi.json')).status).toBe(404);
    if (production) expect((await request(createApp(health, origins, undefined, true, undefined, true)).get('/api/docs/openapi.json')).status).toBe(404);
  });
  it('conserva CSRF y permite el login con Origin autorizado', async () => {
    const payload = { email: 'prueba@example.invalid', password: 'contraseña ficticia' };
    expect((await request(app()).post('/api/auth/login').set('Origin', 'http://otro.invalid').send(payload)).status).toBe(403);
    const response = await request(app()).post('/api/auth/login').set('Origin', origins[0]).send(payload);
    expect(response.status).toBe(200); expect(String(response.headers['set-cookie'])).toContain('HttpOnly'); expect(response.text).not.toContain('token-ficticio');
  });
  it('utiliza ejemplos ficticios y no incluye claves privadas ni credenciales de base', async () => {
    const text = (await request(app()).get('/api/docs/openapi.json')).text;
    expect(text).not.toMatch(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|postgres(?:ql)?:\/\/[^\s/@]+:[^\s/@]+@|\$argon2id\$/);
    expect(text).not.toContain('JWT_SECRET'); expect(text).not.toContain('DB_PASSWORD');
  });
});
