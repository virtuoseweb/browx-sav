// Rapport d'un passage : `node --env-file=.env jobs/rapport.ts --passage <id>` écrit data/rapports/rapport-passage-<id>.md.
// Le rapport peut contenir des données client (n° de commande et de suivi, texte rendu des tickets) : il ne quitte jamais
// data/ (ignoré par git) ; la console n'affiche que son chemin.
// Lectures : la base (passage, décisions, brouillons, tickets simulés et de test), Gmail (réponses réelles de l'équipe dans
// chaque fil, comparées aux modèles par eval/team-label.ts) et Futurlog (GetShipments, pour re-rendre les tickets simulés).
// Le prénom n'est pas en base : les brouillons ne sont pas re-rendus (leur texte est dans Gmail). Les tickets le sont, avec les
// données relues : le rendu peut différer de celui du passage si Futurlog a changé entre-temps.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { asc, eq } from 'drizzle-orm';
import { MODELE_A, MODELE_B } from '../core/classifieurs.ts';
import { DOSSIER_MODELES } from '../core/modeles.ts';
import type { CodeTicket } from '../core/modeles.ts';
import { accessToken, getThread } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { sansNosBrouillons } from '../connectors/gmail-brouillons.ts';
import { indexerParNumero, lireExpeditions } from '../connectors/futurlog.ts';
import { FENETRE_JOURS } from '../connectors/shopify.ts';
import { PRICES } from '../eval/classify-run.ts';
import { familyOfFile, labelThread, loadTemplates } from '../eval/team-label.ts';
import type { TeamLabel, TemplateBody } from '../eval/team-label.ts';
import { erreurCourte, ouvrir } from '../store/db.ts';
import { brouillons, decisions, passages, ticketsSimules, ticketsTest } from '../store/schema.ts';
import { rendreTicketSimule } from './brouillons.ts';

export interface DonneesRapport {
  passage: { id: number; mode: string; debut: Date; fin: Date | null; statut: string; comptes: Record<string, number> | null };
  decisions: {
    id: number; filId: string; route: string; routeAujourdhui: string; motif: string; codeMessage: string | null; modele: string | null;
    intentionA: string | null; intentionB: string | null; tokensEntree: number | null; tokensSortie: number | null; numeroRetenu: string | null;
    actions: string[];
  }[];
  brouillons: { decisionId: number; codeMessage: string; modele: string; statut: string; detail: string | null; brouillonGmailId: string | null }[];
  tickets: {
    decisionId: number; codeAction: string; commande: string; modele: string | null; pieces: number;
    rendu: { objet: string | null; corps: string } | { erreur: string };
  }[];
  equipe: Map<string, { label: TeamLabel | 'illisible'; comparaison: string }>; // par fil
  ticketsTest: { ticketFuturlog: string; codeAction: string; commande: string; creeLe: Date; reponseEnvoyeeLe: Date | null; statutConstate: string | null }[];
}

// --- Comparaison avec l'équipe ---

// Réponses de l'équipe postérieures au message décidé : envoyées depuis la boîte (adresse ou libellé SENT), hors brouillons
// (les nôtres comme ceux de l'équipe) : un brouillon n'est pas une réponse.
export function repliquesEquipe(fil: FilGmail, messageGmail: string, boite: string): string[] {
  const propre = sansNosBrouillons(fil);
  const depuis = propre.messages.find((m) => m.id === messageGmail)?.date ?? 0;
  return propre.messages
    .filter((m) => m.date > depuis && !m.labelIds.includes('DRAFT') && (m.de.adresse === boite.toLowerCase() || m.labelIds.includes('SENT')))
    .map((m) => m.texte);
}

let modeles: TemplateBody[] | null = null;

// Famille de la réponse de l'équipe (recouvrement de n-grammes avec les modèles : un indice, pas une vérité) contre celle du
// modèle choisi par le service.
export function comparerEquipe(repliques: string[], fichierModele: string | null): { label: TeamLabel; comparaison: string } {
  modeles ??= loadTemplates(fileURLToPath(DOSSIER_MODELES));
  const { label } = labelThread({ teamReplies: repliques, labels: [] }, modeles);
  if (label === 'aucune_reponse') return { label, comparaison: 'aucune réponse de l\'équipe' };
  if (label === 'reponse_libre') return { label, comparaison: 'réponse libre' };
  const attendue = fichierModele === null ? null : familyOfFile(fichierModele);
  return { label, comparaison: label === attendue ? 'concorde' : `diffère (service : ${attendue ?? 'aucun modèle de cette famille'})` };
}

// --- Coût ---

// tokens_entree et tokens_sortie additionnent A et B, cache compris (lecture à 0,1 fois l'entrée, écriture à 1,25 fois) :
// ni la répartition ni la part du cache ne sont stockées, le coût exact n'est pas calculable. Estimations : basse, tout au prix
// de A, entrée au prix plein ; haute, tout au prix de B, entrée à 1,25 fois (eval/classify-run.ts PRICES).
export function coutBornes(entree: number, sortie: number): { bas: number; haut: number } {
  const prix = (m: string, facteur: number) => (entree * PRICES[m]!.input * facteur + sortie * PRICES[m]!.output) / 1_000_000;
  return { bas: prix(MODELE_A, 1), haut: prix(MODELE_B, 1.25) };
}

// --- Markdown ---

const cellule = (v: string | null | undefined): string => (v === null || v === undefined || v === '' ? '—' : v.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' '));
const lien = (filId: string): string => `[fil](https://mail.google.com/mail/u/0/#all/${encodeURIComponent(filId)})`;

function compte<T>(liste: T[], cle: (x: T) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of liste) m.set(cle(x), (m.get(cle(x)) ?? 0) + 1);
  return new Map([...m].sort(([a], [b]) => a.localeCompare(b)));
}

function etatBrouillon(b: DonneesRapport['brouillons'][number] | undefined): string {
  if (b === undefined) return '—';
  const statut = b.statut === 'cree' ? 'créé' : b.statut === 'supprime' ? 'supprimé' : b.statut;
  return b.detail ? `${statut} (${b.detail})` : statut;
}

export function construireRapport(d: DonneesRapport): string {
  const p = d.passage;
  const entree = d.decisions.reduce((s, x) => s + (x.tokensEntree ?? 0), 0);
  const sortie = d.decisions.reduce((s, x) => s + (x.tokensSortie ?? 0), 0);
  const cout = coutBornes(entree, sortie);
  const ideales = compte(d.decisions, (x) => x.route);
  const aujourdhui = compte(d.decisions, (x) => x.routeAujourdhui);
  const routes = [...new Set([...ideales.keys(), ...aujourdhui.keys()])].sort();
  const lignes: string[] = [
    `# Rapport du passage ${p.id} (${p.mode})`,
    '',
    `Début ${p.debut.toISOString()}, fin ${p.fin?.toISOString() ?? '—'}, statut ${p.statut}. Données client possibles : ce fichier reste dans data/.`,
    '',
    '## Totaux',
    '',
    '| Compte | Valeur |',
    '| --- | ---: |',
    `| décisions | ${d.decisions.length} |`,
    `| brouillons | ${d.brouillons.length} |`,
    `| tickets simulés | ${d.tickets.length} |`,
    ...Object.entries(p.comptes ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `| ${cellule(k)} | ${n} |`),
    '',
    '| Brouillons par statut | Nombre |',
    '| --- | ---: |',
    ...[...compte(d.brouillons, (b) => b.statut)].map(([k, n]) => `| ${k} | ${n} |`),
    '',
    '## Routes',
    '',
    '| Route | Idéale | Aujourd\'hui |',
    '| --- | ---: | ---: |',
    ...routes.map((r) => `| ${r} | ${ideales.get(r) ?? 0} | ${aujourdhui.get(r) ?? 0} |`),
    '',
    '## Motifs',
    '',
    '| Motif | Décisions |',
    '| --- | ---: |',
    ...[...compte(d.decisions, (x) => x.motif)].map(([k, n]) => `| ${cellule(k)} | ${n} |`),
    '',
    '## Coûts des classifieurs',
    '',
    `Tokens d'entrée ${entree}, de sortie ${sortie}. Estimation basse ${cout.bas.toFixed(4)} $ (tout au prix de A, ${MODELE_A}), ` +
      `haute ${cout.haut.toFixed(4)} $ (tout au prix de B, ${MODELE_B}, entrée majorée comme une écriture de cache) : la base ` +
      'additionne A et B et ne distingue pas le cache.',
    '',
    '## Fils',
    '',
    '| Fil | A | B | Route (idéale / aujourd\'hui) | Motif | Modèle | Brouillon | Tickets simulés | Équipe |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const x of [...d.decisions].sort((a, b) => a.id - b.id)) {
    const b = d.brouillons.find((y) => y.decisionId === x.id);
    const tickets = d.tickets.filter((t) => t.decisionId === x.id).map((t) => t.codeAction);
    const modele = x.codeMessage === null ? null : `${x.codeMessage} (${b?.modele ?? `${x.modele}.fr.md`})`;
    const e = d.equipe.get(x.filId);
    lignes.push(`| ${lien(x.filId)} | ${cellule(x.intentionA)} | ${cellule(x.intentionB)} | ${x.route} / ${x.routeAujourdhui} | ${cellule(x.motif)} | ` +
      `${cellule(modele)} | ${etatBrouillon(b)} | ${cellule(tickets.join(', '))} | ${e === undefined ? '—' : cellule(`${e.label} (${e.comparaison})`)} |`);
  }
  lignes.push('', '## Tickets simulés (re-rendus)', '');
  if (d.tickets.length === 0) lignes.push('Aucun.', '');
  for (const t of d.tickets) {
    lignes.push(`### ${t.codeAction} · ${t.commande} (décision ${t.decisionId})`, '');
    if ('erreur' in t.rendu) lignes.push(`Non rendu : ${t.rendu.erreur}`, '');
    else lignes.push(...(t.rendu.objet === null ? [] : [`Objet : ${t.rendu.objet}`, '']), '```text', t.rendu.corps, '```', '');
    if (t.pieces > 0) lignes.push(`Pièces du dossier à joindre sans les ouvrir : ${t.pieces}`, '');
  }
  lignes.push('## Tickets de test', '', '| Ticket | Type | Commande | Créé le | Réponse envoyée le | Statut |', '| --- | --- | --- | --- | --- | --- |');
  for (const t of d.ticketsTest) {
    const reponse = t.reponseEnvoyeeLe?.toISOString() ?? '—';
    lignes.push(`| ${t.ticketFuturlog} | ${t.codeAction} | ${t.commande} | ${t.creeLe.toISOString()} | ${reponse} | ${cellule(t.statutConstate)} |`);
  }
  return `${lignes.join('\n')}\n`;
}

// --- Fichier ---

export function ecrireRapport(id: number, texte: string, racine: URL = new URL('../', import.meta.url)): string {
  const dossier = new URL('data/rapports/', racine);
  mkdirSync(dossier, { recursive: true });
  const fichier = new URL(`rapport-passage-${id}.md`, dossier);
  writeFileSync(fichier, texte);
  return fileURLToPath(fichier);
}

export function lirePassage(argv: string[]): number {
  const i = argv.indexOf('--passage');
  const v = i >= 0 ? argv[i + 1] : undefined;
  if (v === undefined || !/^[1-9]\d*$/.test(v)) throw new Error('usage : node jobs/rapport.ts --passage <id>');
  return Number(v);
}

// --- Branchement réel (lectures seulement) ---

const VARIABLES = [
  'DATABASE_URL', 'SAV_MAILBOX', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'FUTURLOG_API_BASE_URL',
  'FUTURLOG_MERCHANT_CODE', 'FUTURLOG_LOGIN', 'FUTURLOG_API_KEY',
] as const;

async function main(argv: string[]): Promise<number> {
  const id = lirePassage(argv);
  const manquantes = VARIABLES.filter((k) => !process.env[k]?.trim());
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  const env = process.env as Record<(typeof VARIABLES)[number], string>;
  const base = ouvrir(env.DATABASE_URL);
  try {
    const db = base.db;
    const [passage] = await db.select().from(passages).where(eq(passages.id, id));
    if (!passage) throw new Error(`passage ${id} introuvable`);
    const lesDecisions = await db.select().from(decisions).where(eq(decisions.passageId, id)).orderBy(asc(decisions.id));
    const lesBrouillons = await db.select().from(brouillons).where(eq(brouillons.passageId, id)).orderBy(asc(brouillons.id));
    const simules = await db.select().from(ticketsSimules).where(eq(ticketsSimules.passageId, id)).orderBy(asc(ticketsSimules.id));
    const tests = await db.select().from(ticketsTest).orderBy(asc(ticketsTest.id));

    const futurlog = { baseUrl: env.FUTURLOG_API_BASE_URL, merchantCode: env.FUTURLOG_MERCHANT_CODE, login: env.FUTURLOG_LOGIN, apiKey: env.FUTURLOG_API_KEY };
    const index = indexerParNumero(await lireExpeditions(futurlog, new Date(Date.now() - FENETRE_JOURS * 86_400_000)));
    const token = await accessToken(env.GOOGLE_REFRESH_TOKEN, env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);

    const equipe: DonneesRapport['equipe'] = new Map();
    for (const x of lesDecisions) {
      if (equipe.has(x.filId)) continue;
      const fichier = lesBrouillons.find((b) => b.decisionId === x.id)?.modele ?? (x.modele === null ? null : `${x.modele}.fr.md`);
      try {
        equipe.set(x.filId, comparerEquipe(repliquesEquipe(await getThread(token, x.filId), x.messageGmail, env.SAV_MAILBOX), fichier));
      } catch (e) {
        equipe.set(x.filId, { label: 'illisible', comparaison: `fil illisible (${erreurCourte(e)})` });
      }
    }
    const texte = construireRapport({
      passage: { id: passage.id, mode: passage.mode, debut: passage.debut, fin: passage.fin, statut: passage.statut, comptes: passage.comptes },
      decisions: lesDecisions,
      brouillons: lesBrouillons,
      tickets: simules.map((t) => {
        const r = rendreTicketSimule(t.codeAction as CodeTicket, t.commande, index.get(t.commande) ?? []);
        return { ...t, rendu: 'rendu' in r ? { objet: r.rendu.objet, corps: r.rendu.corps } : r };
      }),
      equipe,
      ticketsTest: tests,
    });
    console.log(`rapport écrit : ${ecrireRapport(id, texte)}`);
    return 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      const notre = e instanceof Error && /^(usage|variables manquantes|passage \d+ introuvable)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}
