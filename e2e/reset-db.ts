// Empties the e2e database before the server starts (the server then migrates it).
import postgres from 'postgres';

const url = process.env.DATABASE_URL ?? '';
if (!/_e2e$/.test(new URL(url).pathname)) throw new Error('E2E resets its database: DATABASE_URL must name a *_e2e database');
const sql = postgres(url, { onnotice: () => {} });
await sql`drop schema if exists public cascade`;
await sql`create schema public`;
await sql.end();
