// Rapport d'un passage : `node --env-file=.env jobs/rapport.ts --passage <id>` écrit data/rapports/rapport-passage-<id>.md.
// Le rapport peut contenir des données client (n° de commande et de suivi, texte rendu des tickets) : il ne quitte jamais
// data/ (ignoré par git) ; la console n'affiche que son chemin.
// Lectures : la base (passage, décisions, brouillons, tickets simulés et de test), Gmail (réponses réelles de l'équipe dans
// chaque fil, comparées aux modèles par eval/team-label.ts) et Futurlog (GetShipments, pour re-rendre les tickets simulés).
// Le prénom n'est pas en base : les brouillons ne sont pas re-rendus (leur texte est dans Gmail). Les tickets le sont, avec les
// données relues : le rendu peut différer de celui du passage si Futurlog a changé entre-temps.
// Modèles : les modèles effectifs (version active en base, sinon fichier, store/modeles.ts), lus une fois au début du rapport, servent
// au re-rendu des tickets et à la comparaison avec l'équipe ; une lecture en base qui échoue fait échouer le rapport (pas de repli
// vers le fichier, comme le moteur). Le rapport donne la source de chaque modèle utilisé. Le contenu actuel peut différer de celui du
// passage si un modèle a été enregistré depuis.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { asc, eq } from 'drizzle-orm';
import { MODELE_A, MODELE_B } from '../core/classifieurs.ts';
import { CODES_ENVOYABLES, DOSSIER_MODELES, empreinteModele, fichierDuModele, fichierMessage, lireMd } from '../core/modeles.ts';
import type { CodeModele, CodeTicket } from '../core/modeles.ts';
import type { CodeMessage } from '../core/route/types.ts';
import { accessToken, getThread } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { LIGNE_TEST, sansNosBrouillons } from '../connectors/gmail-brouillons.ts';
import { indexerParNumero, lireExpeditions } from '../connectors/futurlog.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { FENETRE_JOURS } from '../connectors/shopify.ts';
import { PRICES } from '../eval/classify-run.ts';
import { familyOfFile, labelThread, parseTemplate } from '../eval/team-label.ts';
import type { TeamLabel, TemplateBody } from '../eval/team-label.ts';
import { erreurCourte, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { modelesEffectifs } from '../store/modeles.ts';
import { brouillons, decisions, modelesVersions, passages, ticketsSimules, ticketsTest } from '../store/schema.ts';
import { rendreTicketSimule } from './brouillons.ts';
import { SUFFIXE_REJEU, estAdresseBrowX } from './entree.ts';

// Modèle effectif lu au début du rapport : `rang` = n° de la version active en base (null : le fichier).
export interface ModeleLu { code: CodeModele; fichier: string; rang: number | null; empreinte: string; contenu: string }
export interface ModeleUtilise { code: CodeModele; fichier: string; source: string }

export const sourceDuModele = (m: { fichier: string; rang: number | null; empreinte: string }): string =>
  m.rang === null ? `fichier ${m.fichier}` : `version n° ${m.rang} en base (empreinte ${m.empreinte.slice(0, 12)})`;

export interface DonneesRapport {
  passage: { id: number; mode: string; debut: Date; fin: Date | null; statut: string; comptes: Record<string, number> | null };
  decisions: {
    id: number; filId: string; route: string; routeAujourdhui: string; motif: string; codeMessage: string | null; modele: string | null;
    intentionA: string | null; intentionB: string | null; tokensEntree: number | null; tokensSortie: number | null; numeroRetenu: string | null;
    actions: string[];
  }[];
  brouillons: {
    id: number; decisionId: number; codeMessage: string; modele: string; statut: string; detail: string | null; brouillonGmailId: string | null;
    filGmailCree: string | null; // fil où Gmail a rangé le brouillon ; diffère du fil de la décision si hors_fil
  }[];
  tickets: {
    decisionId: number; codeAction: string; commande: string; modele: string | null; pieces: number;
    rendu: { objet: string | null; corps: string } | { erreur: string };
  }[];
  equipe: Map<number, { label: TeamLabel | 'illisible'; comparaison: string }>; // par décision : réponses postérieures à son message
  modeles: ModeleUtilise[]; // modèles utilisés par le passage, avec leur source effective
  ticketsTest: { ticketFuturlog: string; codeAction: string; commande: string; creeLe: Date; reponseEnvoyeeLe: Date | null; statutConstate: string | null }[];
}

// --- Comparaison avec l'équipe ---

// Réponses de l'équipe postérieures au message décidé : envoyées depuis la boîte ou son domaine (estAdresseBrowX, même règle
// que la coupe du rejeu) ou au libellé SENT, hors brouillons
// (les nôtres comme ceux de l'équipe) : un brouillon n'est pas une réponse, ni un brouillon de test envoyé par erreur (ligne de
// test en tête, jobs/nettoyer.ts le marque envoye). null si le message décidé n'est plus dans le fil relu : sans sa date, rien
// ne sépare les réponses antérieures des postérieures.
export function repliquesEquipe(fil: FilGmail, messageGmail: string, boite: string): string[] | null {
  const propre = sansNosBrouillons(fil);
  const decide = propre.messages.find((m) => m.id === messageGmail);
  if (decide === undefined) return null;
  return propre.messages
    .filter((m) => m.date > decide.date && !m.labelIds.includes('DRAFT') && !m.texte.startsWith(LIGNE_TEST)
      && (estAdresseBrowX(m.de.adresse, boite) || m.labelIds.includes('SENT')))
    .map((m) => m.texte);
}

let modeles: TemplateBody[] | null = null;

// Corpus de comparaison des modèles effectifs (le contenu lu, pas le fichier).
export const corpusDesModeles = (lus: Pick<ModeleLu, 'fichier' | 'contenu'>[]): TemplateBody[] => lus.flatMap((m) => parseTemplate(m.fichier, m.contenu));

// Famille de la réponse de l'équipe (recouvrement de n-grammes avec les modèles : un indice, pas une vérité) contre celle du
// modèle choisi par le service. `corpus` : les modèles effectifs ; absent, les fichiers du dépôt.
export function comparerEquipe(repliques: string[], fichierModele: string | null, corpus?: TemplateBody[]): { label: TeamLabel; comparaison: string } {
  modeles ??= corpusDesModeles(CODES_ENVOYABLES.map((c) => {
    const fichier = fichierDuModele(c);
    return { fichier, contenu: lireMd(fichier) };
  }));
  const { label } = labelThread({ teamReplies: repliques, labels: [] }, corpus ?? modeles);
  if (label === 'aucune_reponse') return { label, comparaison: 'aucune réponse de l\'équipe' };
  if (label === 'reponse_libre') return { label, comparaison: 'réponse libre' };
  const attendue = fichierModele === null ? null : familyOfFile(fichierModele);
  return { label, comparaison: label === attendue ? 'concorde' : `diffère (service : ${attendue ?? 'aucun modèle de cette famille'})` };
}

// --- Coût ---

// tokens_entree et tokens_sortie additionnent A et B, cache compris : ni la répartition ni la part du cache n'y sont. Estimations :
// basse, tout au prix de A, entrée au prix plein ; haute, tout au prix de B, entrée à 1,25 fois (eval/classify-run.ts PRICES).
// Passages récents : coutDesComptes (eval/classify-run.ts) donne le coût exact à partir des clés jetons_A_* et jetons_B_*.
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

// envoye : incident, acquitté ou non (jobs/nettoyer.ts --acquitter, detail 'acquitte') ; fil réel quand Gmail a rangé le brouillon
// ailleurs que dans le fil de la décision.
function etatBrouillon(b: DonneesRapport['brouillons'][number] | undefined, filId: string): string {
  if (b === undefined) return '—';
  const acquitte = b.statut === 'envoye' && b.detail === 'acquitte';
  const noms: Record<string, string> = {
    cree: 'créé', supprime: 'supprimé', envoye: `ENVOYÉ (incident, ${acquitte ? 'acquitté' : 'non acquitté'})`,
  };
  const statut = noms[b.statut] ?? b.statut;
  const etat = b.detail && !acquitte ? `${statut} (${b.detail})` : statut;
  return b.filGmailCree !== null && b.filGmailCree !== filId ? `${etat}, fil réel ${lien(b.filGmailCree)}` : etat;
}

// Fichier du modèle d'une décision : celui du brouillon, sinon celui du code du message (jamais « null.fr.md »).
const fichierDecision = (x: { codeMessage: string | null }, b: { modele: string } | undefined): string | null =>
  b?.modele ?? (x.codeMessage === null ? null : fichierMessage(x.codeMessage as CodeMessage));

export function construireRapport(d: DonneesRapport): string {
  const p = d.passage;
  const entree = d.decisions.reduce((s, x) => s + (x.tokensEntree ?? 0), 0);
  const sortie = d.decisions.reduce((s, x) => s + (x.tokensSortie ?? 0), 0);
  const cout = coutBornes(entree, sortie);
  const ideales = compte(d.decisions, (x) => x.route);
  const aujourdhui = compte(d.decisions, (x) => x.routeAujourdhui);
  const routes = [...new Set([...ideales.keys(), ...aujourdhui.keys()])].sort();
  const rejeu = p.comptes?.rejeu === 1
    ? `rejeu sur ${p.comptes.jours ?? '?'} jours : chaque fil est coupé avant la première réponse de l'équipe et décidé comme au message ` +
      'de la cliente, comparé à cette seule réponse. Futurlog et Shopify sont lus le jour du passage : l\'état du colis est celui ' +
      'd\'aujourd\'hui, pas celui du jour du message.'
    : 'rejeu : non.';
  const lignes: string[] = [
    `# Rapport du passage ${p.id} (${p.mode})`,
    '',
    `Mode ${p.mode}, ${rejeu}`,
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
    const modele = x.codeMessage === null ? null : `${x.codeMessage} (${fichierDecision(x, b)})`;
    const e = d.equipe.get(x.id);
    lignes.push(`| ${lien(x.filId)} | ${cellule(x.intentionA)} | ${cellule(x.intentionB)} | ${x.route} / ${x.routeAujourdhui} | ${cellule(x.motif)} | ` +
      `${cellule(modele)} | ${etatBrouillon(b, x.filId)} | ${cellule(tickets.join(', '))} | ${e === undefined ? '—' : cellule(`${e.label} (${e.comparaison})`)} |`);
  }
  // Brouillons de test envoyés (jobs/nettoyer.ts) : comptés par le nettoyage tant qu'ils ne sont pas acquittés.
  const envoyes = d.brouillons.filter((b) => b.statut === 'envoye').sort((a, b) => a.id - b.id);
  lignes.push('', '## Brouillons envoyés (incidents)', '');
  if (envoyes.length === 0) lignes.push('Aucun.');
  else {
    const nonAcquittes = envoyes.filter((b) => b.detail !== 'acquitte').length;
    lignes.push('| Ligne | Décision | Fil d\'origine | Fil réel (fil_gmail_cree) | Acquitté |', '| --- | --- | --- | --- | --- |');
    for (const b of envoyes) {
      const filId = d.decisions.find((x) => x.id === b.decisionId)?.filId;
      lignes.push(`| ${b.id} | ${b.decisionId} | ${filId === undefined ? '—' : lien(filId)} | ${b.filGmailCree === null ? 'inconnu' : lien(b.filGmailCree)} | ` +
        `${b.detail === 'acquitte' ? 'oui' : 'non'} |`);
    }
    lignes.push('', `Envoyés non acquittés : ${nonAcquittes} (acquitter : node --env-file=.env jobs/nettoyer.ts --acquitter <id>).`);
  }
  lignes.push('', '## Modèles utilisés', '');
  if (d.modeles.length === 0) lignes.push('Aucun.');
  else lignes.push('| Modèle | Fichier | Source |', '| --- | --- | --- |', ...d.modeles.map((m) => `| ${m.code} | ${m.fichier} | ${cellule(m.source)} |`));
  lignes.push('', '## Tickets simulés (re-rendus)', '');
  if (d.tickets.length === 0) lignes.push('Aucun.', '');
  for (const t of d.tickets) {
    lignes.push(`### ${t.codeAction} · ${t.commande} (décision ${t.decisionId})`, '');
    if ('erreur' in t.rendu) lignes.push(`Non rendu : ${t.rendu.erreur}`, '');
    else lignes.push(...(t.rendu.objet === null ? [] : [`Objet : ${t.rendu.objet}`, '']), '```text', t.rendu.corps, '```', '');
    if (t.pieces > 0) lignes.push(`Pièces du dossier à joindre (jamais copiées hors de la mémoire) : ${t.pieces}`, '');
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

// --- Collecte (lectures seulement, injectées) ---

export interface DepotRapport {
  passage(id: number): Promise<typeof passages.$inferSelect | null>;
  decisions(passageId: number): Promise<(typeof decisions.$inferSelect)[]>; // par id croissant
  brouillons(passageId: number): Promise<(typeof brouillons.$inferSelect)[]>;
  ticketsSimules(passageId: number): Promise<(typeof ticketsSimules.$inferSelect)[]>;
  ticketsTest(): Promise<(typeof ticketsTest.$inferSelect)[]>;
  modeles(): Promise<ModeleLu[]>; // modèles effectifs (base, sinon fichier) ; une lecture en échec lève
}

export interface LecturesRapport {
  boite: string; // SAV_MAILBOX
  lireFil(filId: string): Promise<FilGmail>;
  expeditions(commande: string): ExpeditionFuturlog[]; // index GetShipments lu une fois
}

export async function collecterRapport(id: number, depot: DepotRapport, l: LecturesRapport): Promise<DonneesRapport> {
  const passage = await depot.passage(id);
  if (!passage) throw new Error(`passage ${id} introuvable`);
  const lus = await depot.modeles(); // une fois, avant tout rendu et toute comparaison
  const contenus = new Map(lus.map((m) => [m.code, m]));
  const corpus = corpusDesModeles(lus);
  const lesDecisions = await depot.decisions(id);
  const lesBrouillons = await depot.brouillons(id);
  const simules = await depot.ticketsSimules(id);
  const tests = await depot.ticketsTest();

  // Chaque fil est relu une fois ; la comparaison vaut par décision (réponses postérieures à son message). Décision de rejeu
  // (version -rejeu) : la seule première réponse, celle à laquelle le fil a été coupé ; les suivantes répondent à d'autres messages.
  const filsLus = new Map<string, Promise<FilGmail>>();
  const equipe: DonneesRapport['equipe'] = new Map();
  for (const x of lesDecisions) {
    if (!filsLus.has(x.filId)) filsLus.set(x.filId, l.lireFil(x.filId));
    try {
      const toutes = repliquesEquipe(await filsLus.get(x.filId)!, x.messageGmail, l.boite);
      const repliques = toutes !== null && x.versionRouteur.endsWith(SUFFIXE_REJEU) ? toutes.slice(0, 1) : toutes;
      equipe.set(x.id, repliques === null
        ? { label: 'illisible', comparaison: 'message décidé absent du fil relu' }
        : comparerEquipe(repliques, fichierDecision(x, lesBrouillons.find((b) => b.decisionId === x.id)), corpus));
    } catch (e) {
      equipe.set(x.id, { label: 'illisible', comparaison: `fil illisible (${erreurCourte(e)})` });
    }
  }
  const tickets = simules.map((t) => {
    const r = rendreTicketSimule(t.codeAction as CodeTicket, t.commande, l.expeditions(t.commande), contenus.get(t.codeAction as CodeModele)?.contenu);
    return { ...t, rendu: 'rendu' in r ? { objet: r.rendu.objet, corps: r.rendu.corps } : r };
  });
  const codes = new Set<string>([...lesDecisions.map((x) => x.codeMessage), ...lesBrouillons.map((b) => b.codeMessage), ...simules.map((t) => t.codeAction)].filter((c): c is NonNullable<typeof c> => c !== null));
  return {
    passage: { id: passage.id, mode: passage.mode, debut: passage.debut, fin: passage.fin, statut: passage.statut, comptes: passage.comptes },
    decisions: lesDecisions,
    brouillons: lesBrouillons,
    tickets,
    equipe,
    modeles: lus.filter((m) => codes.has(m.code)).map((m) => ({ code: m.code, fichier: m.fichier, source: sourceDuModele(m) })),
    ticketsTest: tests,
  };
}

// --- Branchement réel (lectures seulement) ---

// Modèles effectifs avec leur contenu : version active en base, sinon fichier. Une lecture en base qui échoue lève. Le contenu lu doit
// porter l'empreinte annoncée (modelesEffectifs) : sinon un modèle a changé entre les deux lectures, le rapport échoue.
export async function lireModelesRapport(db: Pick<Db, 'select'>, dossier: URL = DOSSIER_MODELES): Promise<ModeleLu[]> {
  const effectifs = await modelesEffectifs(db, dossier);
  const actifs = new Map((await db.select({ code: modelesVersions.code, contenu: modelesVersions.contenu }).from(modelesVersions)
    .where(eq(modelesVersions.active, true))).map((v) => [v.code, v.contenu]));
  return effectifs.map((e) => {
    const contenu = e.version === null ? lireMd(e.fichier, dossier) : actifs.get(e.code);
    if (contenu === undefined || empreinteModele(contenu) !== e.empreinte) throw new Error(`modèle ${e.code} modifié pendant la lecture du rapport`);
    return { code: e.code, fichier: e.fichier, rang: e.version?.rang ?? null, empreinte: e.empreinte, contenu };
  });
}

const VARIABLES = [
  'DATABASE_URL', 'SAV_MAILBOX', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'FUTURLOG_API_BASE_URL',
  'FUTURLOG_MERCHANT_CODE', 'FUTURLOG_LOGIN', 'FUTURLOG_API_KEY',
] as const;

async function main(argv: string[]): Promise<number> {
  const id = lirePassage(argv);
  const manquantes = VARIABLES.filter((k) => !process.env[k]?.trim());
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  const env = process.env as Record<(typeof VARIABLES)[number], string>;
  const futurlog = { baseUrl: env.FUTURLOG_API_BASE_URL, merchantCode: env.FUTURLOG_MERCHANT_CODE, login: env.FUTURLOG_LOGIN, apiKey: env.FUTURLOG_API_KEY };
  const base = ouvrir(env.DATABASE_URL);
  try {
    const db = base.db;
    const depot: DepotRapport = {
      async passage(n) {
        const [p] = await db.select().from(passages).where(eq(passages.id, n));
        return p ?? null;
      },
      decisions: (n) => db.select().from(decisions).where(eq(decisions.passageId, n)).orderBy(asc(decisions.id)),
      brouillons: (n) => db.select().from(brouillons).where(eq(brouillons.passageId, n)).orderBy(asc(brouillons.id)),
      ticketsSimules: (n) => db.select().from(ticketsSimules).where(eq(ticketsSimules.passageId, n)).orderBy(asc(ticketsSimules.id)),
      ticketsTest: () => db.select().from(ticketsTest).orderBy(asc(ticketsTest.id)),
      modeles: () => lireModelesRapport(db),
    };
    const index = indexerParNumero(await lireExpeditions(futurlog, new Date(Date.now() - FENETRE_JOURS * 86_400_000)));
    const token = await accessToken(env.GOOGLE_REFRESH_TOKEN, env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
    const texte = construireRapport(await collecterRapport(id, depot, {
      boite: env.SAV_MAILBOX, lireFil: (filId) => getThread(token, filId), expeditions: (commande) => index.get(commande) ?? [],
    }));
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
