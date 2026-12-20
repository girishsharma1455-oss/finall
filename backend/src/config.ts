import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

function resolvePath(value: string | undefined, fallback: string): string {
  const raw = value?.trim() || fallback;
  return path.isAbsolute(raw) ? raw : path.resolve(root, raw);
}

export const config = {
  root,
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: process.env.JWT_SECRET ?? 'dev-only-secret-change-me',
  databaseUrl: process.env.DATABASE_URL ?? 'file:../data/ledgerlens.db',
  storageDir: resolvePath(process.env.STORAGE_DIR, './data/attachments'),
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  approvalThresholdCents: Number(process.env.APPROVAL_THRESHOLD_CENTS ?? 500_000),
  paymentToleranceCents: 1,
  openaiKey: process.env.OPENAI_API_KEY ?? '',
  openaiModel: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
  imap: {
    host: process.env.IMAP_HOST ?? '',
    port: Number(process.env.IMAP_PORT ?? 993),
    user: process.env.IMAP_USER ?? '',
    password: process.env.IMAP_PASSWORD ?? '',
    folder: process.env.IMAP_FOLDER ?? 'INBOX',
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? 'http://localhost:4000/api/integrations/gmail/callback',
  },
  appUrl: process.env.APP_URL ?? 'http://localhost:3001',
};

const dbFile = config.databaseUrl.startsWith('file:')
  ? path.resolve(root, 'prisma', config.databaseUrl.replace('file:', ''))
  : path.resolve(root, 'data', 'ledgerlens.db');
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
fs.mkdirSync(config.storageDir, { recursive: true });
