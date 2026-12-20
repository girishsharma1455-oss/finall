import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const dbFile = config.databaseUrl.startsWith('file:')
  ? path.resolve(config.root, 'prisma', config.databaseUrl.replace('file:', ''))
  : path.resolve(config.root, 'data', 'ledgerlens.db');

for (const suffix of ['', '-wal', '-shm', '-journal']) {
  const file = dbFile + suffix;
  if (fs.existsSync(file)) fs.rmSync(file, { force: true });
}
console.log('[db] removed', dbFile);
