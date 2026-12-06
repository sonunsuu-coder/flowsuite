import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { parse as parseYaml } from 'yaml';
import { env } from './config/env.js';
import { authRouter } from './routes/auth.routes.js';
import { invitesRouter } from './routes/invites.routes.js';
import { organizationRouter } from './routes/organization.routes.js';
import { projectsRouter } from './routes/projects.routes.js';
import { tasksRouter } from './routes/tasks.routes.js';
import { customersRouter } from './routes/customers.routes.js';
import { dashboardRouter } from './routes/dashboard.routes.js';
import { billingRouter, billingWebhookHandler } from './routes/billing.routes.js';
import { auditRouter } from './routes/audit.routes.js';
import { authenticate } from './middleware/auth.js';
import { apiUsageMiddleware } from './middleware/api-usage.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true,
    }),
  );

  if (!env.isTest) {
    app.use(morgan(env.isProduction ? 'combined' : 'dev'));
  }

  // Stripe webhooks must be verified against the raw request body.
  app.post('/api/billing/webhook', express.raw({ type: 'application/json' }), billingWebhookHandler);

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'flowsuite-api', version: '1.0.0' });
  });

  const specPath = fileURLToPath(new URL('../openapi.yaml', import.meta.url));
  if (fs.existsSync(specPath)) {
    const openApiDocument = parseYaml(fs.readFileSync(specPath, 'utf8'));
    app.get('/api/openapi.yaml', (_req, res) => {
      res.type('application/yaml').send(fs.readFileSync(specPath, 'utf8'));
    });
    app.use(
      '/api/docs',
      swaggerUi.serve,
      swaggerUi.setup(openApiDocument, {
        customSiteTitle: 'FlowSuite API',
        swaggerOptions: { persistAuthorization: true },
      }),
    );
  }

  app.use('/api/auth', authRouter);
  app.use('/api/invites', invitesRouter);

  const protectedApi = express.Router();
  protectedApi.use(authenticate);
  protectedApi.use(apiUsageMiddleware);
  protectedApi.use('/organization', organizationRouter);
  protectedApi.use('/projects', projectsRouter);
  protectedApi.use('/tasks', tasksRouter);
  protectedApi.use('/customers', customersRouter);
  protectedApi.use('/dashboard', dashboardRouter);
  protectedApi.use('/billing', billingRouter);
  protectedApi.use('/audit-logs', auditRouter);
  app.use('/api', protectedApi);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
