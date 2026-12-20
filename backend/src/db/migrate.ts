import { execSync } from 'node:child_process';
import path from 'node:path';

const cwd = path.resolve(import.meta.dirname, '../..');
execSync('npx prisma db push --skip-generate', { cwd, stdio: 'inherit' });
console.log('[db] prisma schema pushed');
