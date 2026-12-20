import { prisma } from './index.js';

console.log('[seed] No demo data. Database schema is ready.');
console.log('[seed] Create your first workspace via POST /api/auth/register or the app UI.');
await prisma.$disconnect();
