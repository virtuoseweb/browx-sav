// Relevé des demandes laissées à l'équipe après un passage (skill `.claude/skills/ameliorer-sav`). LECTURE SEULE : base ouverte en lecture seule, et tout appel
// autre qu'une lecture Gmail, Shopify ou Futurlog est refusé avant de partir. Les conversations sont anonymisées ; elles vont dans un fichier de `data/`
// (jamais suivi par git), l'écran ne montre que des codes et des comptes.
// Usage, depuis la racine du dépôt :
//   node --env-file=<.env> scripts/ameliorer/releve.ts              relevé complet et nouveaux cas depuis le dernier relevé noté
//   node --env-file=<.env> scripts/ameliorer/releve.ts --noter      note les cas du relevé comme vus (à la fin de la boucle seulement)
//   IDS=815,825 …                                                   seulement ces demandes
//   AMELIORER_DOSSIER=<dossier>                                     où vont le relevé et l'état (défaut `data/ameliorer`)
// Code de sortie : 0 nouveaux cas, 2 aucun nouveau cas, 3 passage en cours ou dernier passage en échec (revenir plus tard).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, inArray, sql as sqlDrizzle } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { aVousDeRepondreEnBase, groupeClienteEnBase } from '../../application/lib/demandes-base.ts';
import { anonymize, collectNames, stripQuoted } from '../../core/anonymize.ts';
import { sansNosBrouillons } from '../../connectors/gmail-brouillons.ts';
import { accessToken, getThread } from '../../connectors/gmail.ts';
import { annonceUneSuite } from '../../core/redaction.ts';
import { lireConfig } from '../../jobs/passage.ts';
import { dossiers } from '../../store/schema.ts';

const vrai = globalThis.fetch;
globalThis.fetch = (async (cible: Parameters<typeof fetch>[0], init: RequestInit = {}) => {
  const url = new URL(cible instanceof Request ? cible.url : String(cible));
  const methode = (init.method ?? (cible instanceof Request ? cible.method : 'GET')).toUpperCase();
  const corps = typeof init.body === 'string' ? init.body : String(init.body ?? '');
  const h = url.hostname;
  const lecture = (h === 'oauth2.googleapis.com' && url.pathname === '/token') || (h.endsWith('googleapis.com') && methode === 'GET')
    || (h.endsWith('.myshopify.com') && (url.pathname.endsWith('/oauth/access_token') || (url.pathname.endsWith('/graphql.json') && !/\bmutation\b/.test(corps))));
  if (!lecture) throw new Error(`relevé : appel refusé ${methode} ${h}`);
  return vrai(cible, init);
}) as typeof fetch;

interface Cas { id: number; message: string | null; motif: string | null; ia: string | null; envoi: string | null; attenteJours: number | null; futurlog: boolean }
const dossier = process.env.AMELIORER_DOSSIER ?? 'data/ameliorer';
mkdirSync(dossier, { recursive: true });
const fichierEtat = join(dossier, 'etat.json');
const fichierReleve = join(dossier, 'releve.json');
const vus: Record<string, string | null> = existsSync(fichierEtat) ? JSON.parse(readFileSync(fichierEtat, 'utf8')) as Record<string, string | null> : {};

if (process.argv.includes('--noter')) {
  const cas = JSON.parse(readFileSync(fichierReleve, 'utf8')) as Cas[];
  writeFileSync(fichierEtat, `${JSON.stringify(Object.fromEntries(cas.map((c) => [c.id, c.message])), null, 1)}\n`);
  if (existsSync(join(dossier, 'reponses.json'))) writeFileSync(join(dossier, 'reponses-vues.json'), readFileSync(join(dossier, 'reponses.json'), 'utf8'));
  console.log(`${cas.length} demandes notées comme vues`);
  process.exit(0);
}

const config = lireConfig(process.env);
const sql = postgres(config.DATABASE_URL, { max: 1, connection: { default_transaction_read_only: true } });
const fermer = async (code: number): Promise<never> => { await sql.end(); process.exit(code); };

const [p] = await sql`select id, statut, fin, mode from passages where planifie order by id desc limit 1`;
const [enCours] = await sql`select id from passages where fin is null and debut > now() - interval '3 hours' limit 1`;
if (p === undefined || enCours !== undefined || p.statut !== 'reussi') {
  console.log(enCours !== undefined ? `passage ${enCours.id} en cours` : `dernier passage planifié : ${p?.statut ?? 'aucun'}`);
  await fermer(3);
}
const ouverts = await sql`select cle from parametres where cle like 'disjoncteur%' and valeur = 'ouvert' order by cle`;
const choisies = (process.env.IDS ?? '').split(',').map(Number).filter((x) => x > 0);
const ids = choisies.length > 0 ? choisies : (await drizzle(sql).select({ id: dossiers.id }).from(dossiers).where(aVousDeRepondreEnBase(new Date()))).map((x) => x.id);

// Côté cliente, plus rien n'attend l'équipe : seule une réponse de Futurlog au ticket garde la demande « À vous de répondre ».
const parFuturlog = new Set(ids.length === 0 ? [] : (await drizzle(sql).select({ id: dossiers.id }).from(dossiers).where(and(inArray(dossiers.id, ids), sqlDrizzle`${groupeClienteEnBase(new Date())} <> 'aVous'`))).map((x) => x.id));

const cas: Cas[] = [];
for (const id of ids.sort((a, b) => a - b)) {
  const [d] = await sql`select motif, message_gmail, decide_le, version_routeur from decisions where dossier_id = ${id} and message_gmail not like '%:%' order by id desc limit 1`;
  const [r] = await sql`select issue, juge, juge_codes, regles from redactions where fil_id in (select fil_id from dossiers_fils where dossier_id = ${id}) order by id desc limit 1`;
  const [e] = await sql`select code_message, statut, detail from envois where dossier_id = ${id} order by id desc limit 1`;
  const [f] = await sql`select max(f.dernier_message_le) as le from dossiers_fils df join fils f on f.id = df.fil_id where df.dossier_id = ${id} and f.dernier_auteur = 'cliente'`;
  cas.push({
    id, message: d?.message_gmail as string | undefined ?? null, motif: d?.motif as string | undefined ?? null,
    ia: r === undefined ? null : [r.issue, r.juge, ...(r.juge_codes as string[]), ...(r.regles as string[])].filter(Boolean).join(' '),
    envoi: e === undefined ? null : [e.code_message, e.statut, e.detail].filter(Boolean).join(' '),
    attenteJours: f?.le == null ? null : Math.floor((Date.now() - new Date(f.le as string).getTime()) / 86_400_000),
    futurlog: parFuturlog.has(id),
  });
}
const nouveaux = cas.filter((c) => !(String(c.id) in vus) || vus[String(c.id)] !== c.message);
writeFileSync(fichierReleve, `${JSON.stringify(cas, null, 1)}\n`);

console.log(`passage ${p!.id} (${p!.mode}) terminé ; ${cas.length} demandes laissées à l'équipe, ${nouveaux.length} nouvelles`);
if (ouverts.length > 0) console.log(`ATTENTION, flux suspendus : ${ouverts.map((x) => x.cle as string).join(', ')}`);
for (const c of cas) console.log(`${nouveaux.includes(c) ? '*' : ' '} ${c.id} | ${c.motif} | IA ${c.ia ?? '-'} | envoi ${c.envoi ?? '-'} | attend depuis ${c.attenteJours ?? '-'} j${c.futurlog ? ' | Futurlog a répondu' : ''}`);

// REPONSES-RELUES-1225 (demande 882 : la routine disait « aucun nouveau cas » pendant que des réponses creuses partaient) : réponses de l'IA envoyées depuis 48 heures qui
// ne font qu'annoncer une suite, avec ce qui a été fait derrière (ticket, geste). Sans rien derrière, la demande est un cas à améliorer, même déjà répondue.
const parties = await sql`select e.id, e.dossier_id as d, r.gabarit, r.faits_cites as f, r.juge_codes, e.envoye_le as le,
    exists (select 1 from tickets t where t.dossier_id = e.dossier_id and t.cree_le > e.cree_le - interval '1 day') or exists (select 1 from tickets_manuels t where t.dossier_id = e.dossier_id and t.cree_le > e.cree_le - interval '1 day')
      or exists (select 1 from gestes g where g.dossier_id = e.dossier_id and not g.simule and g.cree_le > e.cree_le - interval '1 day') as suivi
  from envois e join redactions r on r.id = e.redaction_id where e.statut = 'envoye' and e.envoye_le > now() - interval '48 hours' order by e.id`;
const creuses = parties.filter((x) => annonceUneSuite({ gabarit: x.gabarit as string | null, faitsCites: x.f as string[] }) && x.suivi !== true);
const fichierReponses = join(dossier, 'reponses-vues.json');
const dejaVues = new Set<number>(existsSync(fichierReponses) ? JSON.parse(readFileSync(fichierReponses, 'utf8')) as number[] : []);
const creusesNeuves = creuses.filter((x) => !dejaVues.has(x.id as number));
writeFileSync(join(dossier, 'reponses.json'), `${JSON.stringify(creuses.map((x) => x.id))}\n`);
writeFileSync(join(dossier, 'reponses.txt'), `${creuses.map((x) => `#### ${x.d} | ${(x.f as string[]).join(' ') || 'aucun fait'}\n${x.gabarit as string}`).join('\n\n')}\n`);
console.log(`réponses envoyées en 48 h : ${parties.length} ; annoncent une suite sans ticket ni geste : ${creuses.length}, ${creusesNeuves.length} nouvelles (${[...new Set(creuses.map((x) => x.d as number))].join(', ') || '-'}) ; textes : ${join(dossier, 'reponses.txt')}`);

// Lecture seule : le connecteur de lecture Gmail, jamais jobs/actions.ts (seul module qui écrit dehors).
const jeton = await accessToken(config.GOOGLE_REFRESH_TOKEN, config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET);
const boite = config.SAV_MAILBOX.toLowerCase();
const lignes: string[] = [];
for (const c of choisies.length > 0 ? cas : nouveaux) {
  lignes.push(`\n######## ${c.id} | ${c.motif} | IA ${c.ia ?? '-'} | envoi ${c.envoi ?? '-'}`);
  for (const f of await sql`select df.fil_id, f.etat, f.dernier_auteur from dossiers_fils df join fils f on f.id = df.fil_id where df.dossier_id = ${c.id} order by f.dernier_message_le`) {
    try {
      const g = sansNosBrouillons(await getThread(jeton, f.fil_id as string));
      const noms = collectNames({ from: g.messages.map((m) => m.de.nom), texte: g.messages.map((m) => m.texte).join('\n') } as Parameters<typeof collectNames>[0]);
      lignes.push(`--- conversation ${f.etat}, dernier message : ${f.dernier_auteur}, objet : ${anonymize(g.messages[0]?.objet ?? '', noms).slice(0, 90)}`);
      for (const m of g.messages.slice(-10)) {
        const qui = m.de.adresse.toLowerCase() === boite ? 'BROWX' : /futurlog/i.test(m.de.adresse) ? 'FUTURLOG' : 'CLIENTE';
        lignes.push(`[${new Date(m.date).toISOString().slice(5, 16)}] ${qui} : ${anonymize(stripQuoted(m.texte), noms).replace(/\s+/g, ' ').slice(0, 900)}`);
      }
    } catch (e) {
      lignes.push(`conversation illisible : ${(e as Error).message.slice(0, 80)}`);
    }
  }
}
const fichierCas = join(dossier, 'cas.txt');
writeFileSync(fichierCas, `${lignes.join('\n')}\n`);
console.log(`conversations anonymisées : ${fichierCas}`);
await fermer(nouveaux.length === 0 && creusesNeuves.length === 0 && choisies.length === 0 ? 2 : 0);
