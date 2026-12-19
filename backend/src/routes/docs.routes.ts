import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { openapi } from '../docs/openapi';

export function docsRoutes(): Router {
  const router = Router();
  const options = { swaggerOptions: { url: '/api/docs/openapi.json', validatorUrl: null, withCredentials: true } };
  router.get('/openapi.json', (_req, res) => { res.json(openapi); });
  router.use('/', swaggerUi.serveFiles(undefined, options), swaggerUi.setup(undefined, options));
  return router;
}
