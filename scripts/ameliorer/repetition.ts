// Répétition du passage réel sur une COPIE de la base (branche Neon) : lectures réelles (Gmail, Shopify, Futurlog), IA réelle, AUCUNE écriture extérieure (les
// envois sont capturés, tout autre appel est refusé avant de partir). Sortie : codes, comptes et textes anonymisés, dans un fichier de `data/` (jamais suivi).
// Usage, depuis la racine du dépôt :
//   REPETITION_HOTE=<hôte de la copie, « ep-… »> SORTIE=data/ameliorer/repetition.txt node --env-file=<.env> scripts/ameliorer/repetition.ts
//   FIL=<id Gmail> : cette seule conversation, comme « Actualiser » (une minute au lieu de dix) ; les réglages et les gardes sont ceux de la copie.
//   JUSQUA=<date ISO> (avec FIL) : la conversation telle qu'elle était à cette date, pour rejouer un passage dont la réponse est déjà partie (la copie ne connaît pas cet envoi).
//   PASSAGES=3 : nombre de passages (défaut 1). RESET=oui DEPUIS=<date ISO> : oublie, sur la copie, les réponses de l'IA et les reprises écrites depuis.
// Refusé si la copie est la base de départ : cet outil écrit dans sa base.
import { appendFileSync, writeFileSync } from 'node:fs';
const R = new URL('../../', import.meta.url).href;
const sortie = process.env.SORTIE ?? 'data/ameliorer/repetition.txt';
const u = new URL(process.env.DATABASE_URL!);
const HOTE = process.env.REPETITION_HOTE ?? '';
const DEPART = u.hostname.split('.')[0]!;
if (!/^ep-[a-z0-9-]+$/.test(HOTE) || HOTE === DEPART || DEPART.replace(/-pooler$/, '') === HOTE.replace(/-pooler$/, '')) throw new Error('REPETITION_HOTE : l\'hôte d\'une copie de la base est attendu, jamais celui de DATABASE_URL');
u.hostname = u.hostname.replace(DEPART, HOTE);
process.env.DATABASE_URL = u.toString();
delete process.env.GITHUB_STEP_SUMMARY;

const vrai = globalThis.fetch;
const MARQUE_REDACTION: string[] = [];
const bloques: Record<string, number> = {};
globalThis.fetch = (async (cible: any, init: any = {}) => {
  const url = new URL(typeof cible === 'string' ? cible : cible.url ?? String(cible));
  const methode = String(init.method ?? cible?.method ?? 'GET').toUpperCase();
  const corps = typeof init.body === 'string' ? init.body : init.body === undefined ? '' : String(init.body);
  const h = url.hostname;
  const permis = h === 'api.anthropic.com'
    || (h === 'oauth2.googleapis.com' && url.pathname === '/token')
    || (/googleapis\.com$/.test(h) && methode === 'GET')
    || (/\.myshopify\.com$/.test(h) && (url.pathname.endsWith('/oauth/access_token') || (url.pathname.endsWith('/graphql.json') && !/\bmutation\b/.test(corps))))
    || (h === new URL(process.env.FUTURLOG_API_BASE_URL!).hostname && (methode === 'GET' || /GetShipments|GetOrder|GetStock|GetReturn|login|token/i.test(url.pathname)) && !/create|answer|ticket|reply/i.test(url.pathname));
  if (!permis) {
    const cle = `${methode} ${h}${url.pathname.replace(/\/[^/]{12,}/g, '/…')}`;
    bloques[cle] = (bloques[cle] ?? 0) + 1;
    throw new Error(`repetition : appel bloqué ${cle}`);
  }
  const rep = await vrai(cible, init);
  if (h === 'api.anthropic.com' && rep.ok) {
    try {
      const q = JSON.parse(corps); const sys = JSON.stringify(q.system ?? '');
      const juge = sys.includes('Tu relis'); const red = sys.includes(MARQUE_REDACTION[0]!) || sys.includes(MARQUE_REDACTION[1]!) || sys.includes(MARQUE_REDACTION[2]!);
      if (juge || red) {
        const j: any = await rep.clone().json(); const t = (j.content ?? []).map((x: any) => x.text ?? JSON.stringify(x.input ?? '')).join(' ');
        const u0 = JSON.stringify(q.messages); const m = /<message>([\s\S]*?)<\/message>/.exec(u0)?.[1] ?? u0.slice(-300); const rf = /<regles_refusees>([^<]*)</.exec(u0)?.[1];
        const fa = /<faits>([\s\S]*?)<\/faits>/g; const faits = [...u0.matchAll(fa)].at(-1)?.[1] ?? '';
        traces.push({ quoi: juge ? 'JUGE' : 'ECRIT', message: m, refusees: rf, faits, texte: t, brut: u0 });
      }
    } catch { /* trace seulement */ }
  }
  return rep;
}) as typeof fetch;
const traces: any[] = [];

const { main, DEPS_PASSAGE_REELLES } = await import(R + 'jobs/passage.ts');
const { connecteursReels, ecritureSurConnecteurs, diffusionSur } = await import('../../jobs/actions.ts'); // chemin en clair : la garde d'import (jobs/passage.test.ts) voit cet outil
const { anonymize, collectNames } = await import(R + 'core/anonymize.ts');
const { ouvrir } = await import(R + 'store/db.ts');
const K = await import(R + 'core/redaction.ts');
MARQUE_REDACTION.push(...[K.SYSTEME_REDACTION, K.SYSTEME_SECONDE, K.SYSTEME_MARQUEURS].map((x: string) => JSON.stringify(x.slice(0, 45)).slice(1, -1)));
const refuser = (nom: string) => async () => { throw new Error(`repetition : écriture refusée ${nom}`); };
const captures: any[] = [];
const acces = (c: any) => ({
  boite: c.SAV_MAILBOX, refreshToken: c.GOOGLE_REFRESH_TOKEN, clientId: c.GOOGLE_CLIENT_ID, clientSecret: c.GOOGLE_CLIENT_SECRET,
  futurlog: { baseUrl: c.FUTURLOG_API_BASE_URL, merchantCode: c.FUTURLOG_MERCHANT_CODE, login: c.FUTURLOG_LOGIN, apiKey: c.FUTURLOG_API_KEY },
  shopify: { handle: c.SHOPIFY_STORE_HANDLE, clientId: c.SHOPIFY_CLIENT_ID, clientSecret: c.SHOPIFY_CLIENT_SECRET, version: c.SHOPIFY_API_VERSION },
});
let lireFilReel: any;
const deps = {
  ...DEPS_PASSAGE_REELLES,
  sources: async (...a: any[]) => {
    const lues = await DEPS_PASSAGE_REELLES.sources(...a);
    if (!process.env.JUSQUA) return lues;
    const fin = Date.parse(process.env.JUSQUA);
    if (Number.isNaN(fin) || !process.env.FIL) throw new Error('JUSQUA : une date ISO, avec FIL');
    return { ...lues, lireFil: async (id: string) => { const f = await lues.lireFil(id); return { ...f, messages: f.messages.filter((m: any) => m.date <= fin) }; } };
  },
  brouillons: async () => async () => {},
  portail: () => null,
  logistique: () => null,
  resume: () => {},
  diffusion: (db: any) => diffusionSur(db, refuser('alerte')),
  ecriture: async (db: any, c: any, mode: any, passage: any, reponseBase: any) => {
    const k = await connecteursReels(acces(c));
    lireFilReel = k.ecriture.lireFil;
    return ecritureSurConnecteurs(db, {
      ...k,
      gestes: { ...k.gestes, annuler: refuser('annuler'), rembourser: refuser('rembourser'), creerRenvoi: refuser('creerRenvoi'), creerBrouillon: refuser('creerBrouillon'), poserTva: refuser('poserTva') },
      manuel: { ...k.manuel, supprimerBrouillon: refuser('supprimerBrouillon') },
      ecriture: {
        ...k.ecriture,
        envoyer: async (d: any) => { captures.push(d); return { id: `capture${captures.length}`, threadId: d.filId }; },
        creerTicket: async (d: any) => { captures.push({ ticket: true, commande: 'x' }); throw new Error('repetition : ticket capturé'); },
        repondreTicket: refuser('repondreTicket'), attendre: async () => {},
      },
    }, mode, passage, () => {}, reponseBase);
  },
};
const env: Record<string, string | undefined> = { ...process.env, PASSAGE_MODE: undefined, GITHUB_EVENT_NAME: undefined, PASSAGE_FIL: undefined };
const b = ouvrir(process.env.DATABASE_URL!);
const [{ avant }] = await b.sql`select coalesce(max(id), 0)::int as avant from decisions where decide_le < ${process.env.DEPUIS ?? '2100-01-01'}::timestamptz`;
const [{ apres: envAvant }] = await b.sql`select coalesce(max(id), 0)::int as apres from envois where cree_le < ${process.env.DEPUIS ?? '2100-01-01'}::timestamptz`;
const [{ red: redAvant }] = await b.sql`select coalesce(max(id), 0)::int as red from redactions where cree_le < ${process.env.DEPUIS ?? '2100-01-01'}::timestamptz`;
writeFileSync(sortie, '');
const dire = (...a: unknown[]) => appendFileSync(sortie, a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n');
if (process.env.RESET === 'oui' && process.env.DEPUIS) {
  await b.sql`delete from envois where cree_le >= ${process.env.DEPUIS}::timestamptz and code_message like 'REDACTION%'`;
  await b.sql`update decisions set version_routeur = regexp_replace(version_routeur, '[+]reprise[0-9]*', ${`+essai${Date.now()}`}) where decide_le >= ${process.env.DEPUIS}::timestamptz`;
}
const [{ maxd }] = await b.sql`select coalesce(max(id), 0)::int as maxd from decisions`;
const [{ maxr }] = await b.sql`select coalesce(max(id), 0)::int as maxr from redactions`;
for (let k = 0; k < Number(process.env.PASSAGES ?? '1'); k += 1) {
  const [log, err] = [console.log, console.error];
  const journal: string[] = [];
  console.log = (...a: unknown[]) => void journal.push(a.map(String).join(' ')); console.error = console.log;
  let code: unknown;
  try { code = await main(process.env.FIL ? ['--mode', 'fil', '--fil', process.env.FIL] : ['--mode', 'envoi', '--force'], env, deps as never); } catch (e) { code = `lève ${(e as Error).message.slice(0, 160)}`; } finally { console.log = log; console.error = err; }
  const [p] = await b.sql`select id, comptes from passages order by id desc limit 1`;
  dire(`== passage ${p!.id} code ${code}`);
  if (code !== 0) dire(journal.slice(-6).map((l) => anonymize(l, [])).join(' | ').slice(0, 900));
  const c = p!.comptes ?? {};
  dire(Object.fromEntries(Object.entries(c).filter(([x]) => /^(reprise|redaction|envoi|route|decisions|fils_ret|sousraison|disj|pieces_(echec|non))/.test(x))));
}
const lignes = await b.sql`select d.id, d.dossier_id, d.fil_id, d.message_gmail, d.route, d.motif, d.version_routeur like '%+reprise%' as reprise,
  (select array_agg(x.motif order by x.id) from decisions x where x.fil_id = d.fil_id and x.message_gmail = d.message_gmail and x.id < d.id) as avant,
  (select array_agg(r.issue || ':' || coalesce(r.juge, '-') || ':' || array_to_string(r.juge_codes, '+') || ':' || array_to_string(r.regles, '+') order by r.id) from redactions r where r.fil_id = d.fil_id and r.id > ${process.env.RESET === 'oui' ? maxr : redAvant}) as redactions,
  (select array_agg(e.code_message || ':' || e.statut || ':' || coalesce(e.detail, '')) from envois e where e.fil_id = d.fil_id and e.id > ${envAvant}) as envois
  from decisions d where d.id > ${process.env.RESET === 'oui' ? maxd : avant} order by d.id`.catch(async (e: Error) => { dire('requête', e.message.slice(0, 200)); return []; });
const net = (t: string, noms: string[]): string => anonymize(t, noms).replace(/https?:\/\/([^\s/]+)\S*/g, '[lien $1]').replace(/#?\b\d{4,}\b/g, '[n°]');
for (const l of lignes) {
  dire(`\n--- dossier ${l.dossier_id} | avant ${JSON.stringify(l.avant)} | ${l.route}/${l.motif}${l.reprise ? ' (reprise)' : ''} | IA ${JSON.stringify(l.redactions)} | envois ${JSON.stringify(l.envois)}`);
  try {
    const f = await lireFilReel(l.fil_id);
    const boite = process.env.SAV_MAILBOX!.toLowerCase();
    const noms = f.messages.flatMap((m: any) => collectNames({ from: [m.de.nom], texte: m.texte })) as string[];
    const nomsTous = [...new Set([...noms, ...f.messages.flatMap((m: any) => [m.de.nom, ...m.a.map((x: any) => x.nom)])])].filter((x) => x && !/brow/i.test(x));
    const m = f.messages.find((x: any) => x.id === l.message_gmail) ?? f.messages.filter((x: any) => x.de.adresse.toLowerCase() !== boite).at(-1);
    const { stripQuoted } = await import(R + 'core/anonymize.ts');
    dire(`CLIENTE : ${net(stripQuoted(m.texte), nomsTous).replace(/\s+/g, ' ').slice(0, 900)}`);
    for (const g of await b.sql`select gabarit, faits_cites from redactions where fil_id = ${l.fil_id} and id > ${process.env.RESET === 'oui' ? maxr : redAvant} and gabarit is not null`) dire(`TEXTE IA : ${net(g.gabarit, nomsTous).replace(/\n+/g, ' ¶ ').slice(0, 1300)} | faits ${JSON.stringify(g.faits_cites)}`);
    const cle = stripQuoted(m.texte).replace(/\s+/g, ' ').trim().slice(0, 25);
    const mots = (x: string) => x.replace(/\\n/g, ' ').replace(/\s+/g, ' ');
    for (const t of traces.filter((x) => cle.length > 5 && mots(x.brut).includes(cle.replace(/"/g, '\\"')))) dire(`  ${t.quoi}${t.refusees ? ` [refus ${t.refusees}]` : ''} : ${net(t.texte, nomsTous).replace(/\s+/g, ' ').slice(0, 900)}`);
    for (const e of captures.filter((x) => x.filId === l.fil_id)) dire(`RÉPONSE : ${net(e.texte, nomsTous).replace(/\n+/g, ' ¶ ').slice(0, 1200)}`);
  } catch (e) { dire('lecture', (e as Error).message.slice(0, 120)); }
}
dire(`\ncaptures ${captures.length}, appels bloqués`, bloques);
await b.fermer?.();
process.exit(0);
