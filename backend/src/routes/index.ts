import { Router } from 'express';
import { HealthController } from '../controllers/health.controller';

export interface ApiRouterDeps {
  healthController: HealthController;
}

export function createApiRouter(deps: ApiRouterDeps): Router {
  const router = Router();

  router.get('/health', deps.healthController.getHealth);

  return router;
}
