import express from 'express';
import cors from 'cors';
import { ZodError } from 'zod';
import { config } from './config.js';
import { connectDb, pingDb, prisma } from './db/index.js';
import { authRouter } from './routes/auth.js';
import { apiRouter, gmailCallbackRouter } from './routes/api.js';
import { docsRouter } from './routes/docs.js';
import { ticketsRouter } from './routes/tickets.js';
import { projectsRouter } from './routes/projects.js';
import { whiteboardsRouter } from './routes/whiteboards.js';
import { contactRouter } from './routes/contact.js';
import { HttpError } from './lib/errors.js';

await connectDb();

const app = express();
app.use(cors({ origin(origin, cb) { if (!origin) return cb(null, true); if (config.corsOrigins.includes(origin)) return cb(null, true); if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return cb(null, true); return cb(null, false); }, credentials: true }));
// Docs routes need a larger body limit (5MB). Mount their parser before the global 1MB parser.
app.use('/api/docs', express.json({ limit: '5mb' }), docsRouter);
app.use(express.json({ limit: '1mb' }));

app.get('/health', async (_req, res) => { res.json({ ok: true, service: 'finall-api', db: await pingDb(), time: new Date().toISOString() }); });
app.use('/api/auth', authRouter);
app.use('/api/integrations', gmailCallbackRouter);
app.use('/api/tickets', ticketsRouter);
app.use('/api/contact', contactRouter);
app.use('/api', projectsRouter);
app.use('/api', whiteboardsRouter);
app.use('/api', apiRouter);
app.use((_req, res) => { res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } }); });
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  if (err instanceof ZodError) {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Invalid request', details: err.flatten() } });
  }
  const anyErr = err as { status?: number; type?: string; message?: string };
  if (anyErr?.status === 413 || anyErr?.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'payload_too_large', message: 'Request body too large' } });
  }
  if (anyErr?.status === 400 && anyErr?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'bad_request', message: 'Malformed JSON body' } });
  }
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
