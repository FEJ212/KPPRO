import fs from 'fs';
import express, { Express } from 'express';
import { HealthController } from './controllers/health.controller';
import { HealthService } from './services/health.service';
import { HealthRepository } from './repositories/health.repository';
import { createApiRouter } from './routes';
import { errorHandler } from './middleware/errorHandler';
import { getPool } from './db/pool';

export interface AppDependencies {
  healthController?: HealthController;
  frontendDir?: string;
}

export function createApp(deps: AppDependencies = {}): Express {
  const app = express();

  app.use(express.json());

  const healthController =
    deps.healthController ??
    new HealthController(new HealthService(new HealthRepository(getPool())));

  app.use('/api', createApiRouter({ healthController }));

  // Neznámé API endpointy vrátí čisté JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'Požadovaný API endpoint neexistuje.',
    });
  });

  // Statické servírování responzivního frontendu (bez CORS komplikací)
  if (deps.frontendDir && fs.existsSync(deps.frontendDir)) {
    app.use(express.static(deps.frontendDir));
  }

  app.use(errorHandler);

  return app;
}
