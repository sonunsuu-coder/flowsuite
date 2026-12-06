import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://flowsuite:flowsuite@127.0.0.1:5432/flowsuite_test?schema=public';

export default function globalSetup(): void {
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    SEED_DEMO: 'false',
  };

  console.log('\n[test setup] Applying migrations to the test database...');
  execSync('npx prisma migrate deploy', { cwd: apiRoot, env, stdio: 'inherit' });

  console.log('[test setup] Seeding plan definitions...');
  execSync('npx tsx prisma/seed.ts', { cwd: apiRoot, env, stdio: 'inherit' });
}
