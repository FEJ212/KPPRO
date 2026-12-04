import { describe, it, expect, vi } from 'vitest';
import { HealthService } from '../../src/services/health.service';
import { IHealthRepository } from '../../src/repositories/health.repository';

describe('HealthService (unit)', () => {
  it('vrátí status ok a connected, pokud je databáze dostupná', async () => {
    const repo: IHealthRepository = {
      checkDatabase: vi.fn().mockResolvedValue({
        serverTime: '2026-12-04T15:00:00.000Z',
      }),
    };

    const service = new HealthService(repo);
    const result = await service.getHealth();

    expect(result.status).toBe('ok');
    expect(result.database).toBe('connected');
    expect(result.serverTime).toBe('2026-12-04T15:00:00.000Z');
    expect(result.service).toBe('drevenka-backend');
  });

  it('vrátí status degraded a disconnected při výpadku databáze', async () => {
    const repo: IHealthRepository = {
      checkDatabase: vi.fn().mockRejectedValue(new Error('Connection refused')),
    };

    const service = new HealthService(repo);
    const result = await service.getHealth();

    expect(result.status).toBe('degraded');
    expect(result.database).toBe('disconnected');
    expect(result.serverTime).toBeNull();
  });
});
