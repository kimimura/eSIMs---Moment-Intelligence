import 'dotenv/config';
import { execSync } from 'node:child_process';
import pg from 'pg';

export default async function createTestDatabase() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const { rowCount } = await client.query(`SELECT 1 FROM pg_database WHERE datname = 'esim_test'`);
  if (!rowCount) await client.query('CREATE DATABASE esim_test');
  await client.end();

  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/esim_test';
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'ignore' });
}
