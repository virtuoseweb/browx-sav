// Consentement unique de la boîte SAV : obtient le refresh token Gmail (portée gmail.modify)
// et l'écrit dans .env. Aucune dépendance. Le jeton n'est jamais affiché.
// Usage : node scripts/gmail-authorize.mjs   (puis ouvrir l'adresse affichée avec le compte de la boîte SAV)
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const envPath = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');
const SCOPE = 'https://www.googleapis.com/auth/gmail.modify';

const readEnv = () => Object.fromEntries(
  readFileSync(envPath, 'utf8').split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const setEnv = (key, value) => {
  const s = readFileSync(envPath, 'utf8');
  const re = new RegExp(`^${key}=.*$`, 'm');
  writeFileSync(envPath, re.test(s) ? s.replace(re, `${key}=${value}`) : `${s.trimEnd()}\n${key}=${value}\n`, { mode: 0o600 });
};

const env = readEnv();
const clientId = env.GOOGLE_CLIENT_ID;
const clientSecret = env.GOOGLE_CLIENT_SECRET;
if (!clientId || clientId.startsWith('REMPLACER_') || !clientSecret || clientSecret.startsWith('REMPLACER_')) {
  console.error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET manquants dans .env');
  process.exit(1);
}
const mailbox = env.SAV_MAILBOX && !env.SAV_MAILBOX.startsWith('REMPLACER_') ? env.SAV_MAILBOX : undefined;

const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = randomBytes(16).toString('base64url');

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname !== '/callback') { res.writeHead(404).end(); return; }
  const fail = (msg) => { res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(msg); console.error(msg); server.close(); process.exitCode = 1; };
  if (url.searchParams.get('state') !== state) return fail('État invalide, autorisation annulée.');
  const code = url.searchParams.get('code');
  if (!code) return fail(`Refus ou erreur : ${url.searchParams.get('error') ?? 'code absent'}`);

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: clientId, client_secret: clientSecret, code_verifier: verifier,
      redirect_uri: `http://127.0.0.1:${server.address().port}/callback`, grant_type: 'authorization_code',
    }),
  });
  const tokens = await tokenRes.json();
  if (!tokenRes.ok || !tokens.refresh_token) return fail(`Échange refusé (${tokens.error ?? tokenRes.status}) ou refresh token absent.`);
  if (!String(tokens.scope ?? '').includes(SCOPE)) return fail('La portée gmail.modify n\'a pas été accordée.');

  const profile = await (await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  })).json();
  setEnv('GOOGLE_REFRESH_TOKEN', tokens.refresh_token);
  if (!mailbox && profile.emailAddress) setEnv('SAV_MAILBOX', profile.emailAddress);

  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('Autorisation enregistrée. Vous pouvez fermer cet onglet.');
  console.log(`Refresh token écrit dans .env pour la boîte : ${profile.emailAddress ?? 'inconnue'} (${profile.messagesTotal ?? '?'} messages).`);
  server.close();
});

server.listen(0, '127.0.0.1', () => {
  const redirect = `http://127.0.0.1:${server.address().port}/callback`;
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', state,
    code_challenge: challenge, code_challenge_method: 'S256',
    ...(mailbox ? { login_hint: mailbox } : {}),
  }).toString();
  console.log('Ouvrir cette adresse avec le compte de la boîte SAV, puis accepter :\n');
  console.log(auth.toString());
});

setTimeout(() => { console.error('Délai dépassé (10 min), arrêt.'); process.exit(1); }, 10 * 60 * 1000).unref();
