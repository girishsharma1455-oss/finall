import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { connectDb, pingDb, prisma } from './db/index.js';
import { authRouter } from './routes/auth.js';
import { apiRouter, gmailCallbackRouter } from './routes/api.js';
import { HttpError } from './lib/errors.js';

await connectDb();

const app = express();
app.use(cors({ origin(origin, cb) { if (!origin) return cb(null, true); if (config.corsOrigins.includes(origin)) return cb(null, true); if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return cb(null, true); return cb(null, false); }, credentials: true }));
app.use(express.json({ limit: '10mb' }));

app.get('/health', async (_req, res) => { res.json({ ok: true, service: 'finall-api', db: await pingDb(), time: new Date().toISOString() }); });
app.use('/api/auth', authRouter);
app.use('/api/integrations', gmailCallbackRouter);
app.use('/api', apiRouter);
app.use((_req, res) => { res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } }); });
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  const message = err instanceof Error ? err.message : 'Internal server error';
  console.error('[api] unhandled error:', err);
  return res.status(500).json({ error: { code: 'internal_error', message } });
});

const server = app.listen(config.port, () => {
  console.log(`[finall-api] listening on http://localhost:${config.port}`);
  console.log(`[finall-api] db: ${config.databaseUrl}`);
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
