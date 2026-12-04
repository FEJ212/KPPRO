import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { HealthController } from '../../src/controllers/health.controller';
import { HealthService } from '../../src/services/health.service';

describe('HTTP vrstva a /api/health (unit)', () => {
  it('GET /api/health vrátí 200 když je DB připojená', async () => {
    const healthService = new HealthService({
      checkDatabase: vi.fn().mockResolvedValue({ serverTime: '2026-12-04T15:00:00.000Z' }),
    });
    const app = createApp({ healthController: new HealthController(healthService) });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
  });

  it('GET /api/health vrátí 503 když je DB nedostupná', async () => {
    const healthService = new HealthService({
      checkDatabase: vi.fn().mockRejectedValue(new Error('DB down')),
    });
    const app = createApp({ healthController: new HealthController(healthService) });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.database).toBe('disconnected');
  });

  it('GET /api/neexistuje vrátí JSON 404', async () => {
    const healthService = new HealthService({
      checkDatabase: vi.fn().mockResolvedValue({ serverTime: '2026-12-04T15:00:00.000Z' }),
    });
    const app = createApp({ healthController: new HealthController(healthService) });

    const res = await request(app).get('/api/neexistuje');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });
});
