import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { HealthService } from '../src/services/health.service';

describe('API de salud', () => {
  it('responde sin consultar la base y aplica Helmet y CORS', async () => {
    const check = vi.fn();
    const app = createApp(new HealthService({ check }), ['http://localhost:5173']);
    const response = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(check).not.toHaveBeenCalled();
    const denied = await request(app).get('/api/health').set('Origin', 'http://otro.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('verifica la base y oculta errores internos', async () => {
    const check = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('credencial secreta'));
    const app = createApp(new HealthService({ check }), []);
    expect((await request(app).get('/api/health/db')).status).toBe(200);
    const failed = await request(app).get('/api/health/db');
    expect(failed.status).toBe(503);
    expect(failed.body).toEqual({ error: 'Base de datos no disponible' });
    expect(failed.text).not.toContain('credencial secreta');
  });

  it('responde 404 a rutas inexistentes', async () => {
    const app = createApp(new HealthService({ check: vi.fn() }), []);
    expect((await request(app).get('/api/inexistente')).status).toBe(404);
  });

  it('responde 400 ante JSON mal formado sin reflejar el contenido', async () => {
    const app = createApp(new HealthService({ check: vi.fn() }), []);
    const response = await request(app).post('/api/health').set('Content-Type', 'application/json').send('{"secreto":');
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'JSON inválido' });
    expect(response.text).not.toContain('secreto');
  });

  it('responde 413 ante un cuerpo superior al límite sin reflejarlo', async () => {
    const app = createApp(new HealthService({ check: vi.fn() }), []);
    const response = await request(app).post('/api/health').send({ data: 'x'.repeat(110 * 1024) });
    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: 'Cuerpo de solicitud demasiado grande' });
    expect(response.text).not.toContain('xxx');
  });
});
