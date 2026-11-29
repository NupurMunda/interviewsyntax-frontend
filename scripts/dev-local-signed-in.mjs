// Local review with the signed-in UI (account menu, done/revisit marks on questions, dashboard), no Google and no real account.
//
//   node scripts/dev-local-signed-in.mjs [port]        (default 8889; npm run dev:local:signed-in)
//   then open http://127.0.0.1:8889/__test/login       (creates a fake "Ada Lovelace" session cookie and redirects to the site)
//
// It runs the test server (tests-e2e/server.mjs): the real netlify/functions/private.mjs in front of an in-memory fake Worker, so marks
// you make are kept in memory only and vanish when you stop it. Public question data is read from the live site, read-only.
// Nothing is written to any database. (No CSP header here; use dev:local to check the CSP.)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const port = process.argv[2] ?? '8889';
const server = fileURLToPath(new URL('../tests-e2e/server.mjs', import.meta.url));
spawn(process.execPath, [server, port, 'on'], { stdio: 'inherit', env: { ...process.env, LOCAL_REVIEW_API: process.env.API_ORIGIN ?? 'https://interviewsyntax.netlify.app' } });
console.log(`Signed-in local preview: open http://127.0.0.1:${port}/__test/login`);
