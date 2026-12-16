// Revue des simulations : lectures de l'application (cartes de la page d'une demande, page « Mise en service ») et des scripts, et l'avis de l'équipe
// (store/schema-simulations.ts). L'avis est un simple ÉTAT DE VUE : rien n'est envoyé, aucun réglage ne change ; le routeur, les envois, le disjoncteur
// et le canvas ne le lisent jamais (jobs/ombre-isolement.test.ts). Aucun texte de cliente : codes, identifiants, dates, et la note courte de la personne
// qui donne son avis. L'application lit `simulations`, écrite par le pas d'ombre ; elle ne lit jamais la table de la première lecture (garde de source).
import { and, asc, desc, eq, inArray, isNotNull, isNull, not, like, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CodeAction, CodeMessage } from '../core/route/types.ts';
import { cleFine } from '../core/consignes-equipe.ts';
import type { ConsigneActive, ExempleGarde } from '../core/consignes-equipe.ts';
import type { Db } from './db.ts';
import { exigerAuteur } from './reglages.ts';
import { RefusReglage } from './reglages.ts';
import { brouillons, decisions, dossiers, envois, tickets } from './schema.ts';
import { ATTENDUS, NOTE_MAX, MOTIF_NOTE_INTERDIT, TEXTE_CONSIGNE_MAX, avisSimulations, casReference, concordances, consignes, simulations, VERDICTS_AVIS } from './schema-simulations.ts';
import type { Attendu, CauseGravite, Ecart, EtatConsigne, GardeConsigne, GraviteJuge, SensConsigne, VerdictAvis } from './schema-simulations.ts';
import { PREFIXES_EXECUTEUR } from './tableau.ts';

type Lecture = Pick<Db, 'select'>;

export type Cible = { genre: 'decision' | 'simulation'; id: number };
export const cleDeCible = (c: Cible): string => `${c.genre}:${c.id}`;

export interface AvisLu {
  auteur: string;
  verdict: VerdictAvis;
  attendu: Attendu | null;
  note: string | null;
  modifieLe: Date;
}
export interface ConcordanceLue {
  processusEquipe: string | null;
  intentionTraitee: string | null;
  confiance: string | null;
  verdictJuge: string;
  ecart: Ecart;
  reponseEquipeLe: Date | null;
  jugeLe: Date;
  gravite: GraviteJuge | null; // juge v2 (H12 e) ; null pour un jugement v1
  causeGravite: CauseGravite | null;
  courante: boolean; // jugement de la version courante du juge (celle que la mesure compte, store/mesure-simulations.ts versionJugeCourante)
}
// Une carte : ce que le routeur a décidé (genre `decision`, le service avait la main) ou aurait décidé juste avant une réponse de l'équipe (genre
// `simulation`). Mêmes champs, pour un même rendu.
export interface CarteLue {
  cible: Cible;
  filId: string;
  messageGmail: string; // le message de la cliente auquel la carte répond (jamais affiché : sert à la placer dans la conversation)
  le: Date; // décision : decide_le ; simulation : date du message simulé, à défaut celle du calcul
  rang: number | null; // simulation : k-ième réponse de l'équipe
  contexteEquipeRetire: boolean;
  versionRouteur: string;
  route: string;
  routeAujourdhui: string;
  codeMessage: CodeMessage | null;
  actions: CodeAction[];
  motif: string;
  regle: string;
  urgente: boolean;
  flux: string | null;
  intentionA: string | null;
  intentionB: string | null;
  numeroRetenu: string | null;
  prenomPresent: boolean;
  variante: string | null;
  etape: string | null; // simulation seulement
  signaux: string[];
  familles: string[];
  identiteConfirmee: boolean | null;
  clientConnu: boolean | null; // décision seulement
  retrouvePar: string | null;
  commandesRetrouvees?: readonly string[] | null; // décision seulement : n° retrouvés par le passage (adresse, nom) quand le message n'en cite aucun
  categorieFormulaire: string | null;
  langue?: string | null; // décision seulement : langue lue par le routeur (fr, en, es…)
  sansClassifieur: boolean | null;
  // POURQUOI-1216 : simulation arrêtée sur une pièce non demandée, motif que le texte seul aurait donné quand il laisse aussi la demande (null sinon).
  texteDerrierePiece?: string | null;
  // Décision : ce que le service a réellement fait (d'après les envois et les tickets) ; simulation : toujours rien (rien n'est parti).
  agi: { envoye: boolean; ticket: boolean; brouillon: boolean };
  reponseEquipeLe: Date | null; // simulation : la réponse de l'équipe en face
  reponseEquipe: boolean; // une réponse de l'équipe a été relevée (identifiant Gmail gardé)
  reponseEquipeGmailId: string | null; // son identifiant Gmail (jamais un texte) : lie la carte au message de la conversation
  concordance: ConcordanceLue | null;
  avis: AvisLu[];
}

const RE_EXECUTEUR = `^(${PREFIXES_EXECUTEUR.join('|')}):`;

// Cibles de la mesure (lireLignesMesure), une seule définition pour la mesure et la version courante des cartes (versionJugeEnBase) : la simulation de rang 1
// sans réponse d'une décision élargie (première décision autre que fil_humain) ne compte pas ; une décision élargie dont la simulation de rang 1 a sa réponse
// est remplacée par elle et ne compte plus.
type TableDecisions = typeof decisions;
const elargie = (d: TableDecisions): SQL => not(and(eq(d.motif, 'fil_humain'), eq(d.route, 'exception'))!);
const simulationMesuree = (sim: typeof simulations, d: TableDecisions): SQL => not(and(eq(sim.rang, 1), isNull(sim.reponseEquipeLe), elargie(d))!);
const decisionRemplacee = (d: TableDecisions): SQL => and(elargie(d),
  sql`exists (select 1 from ${simulations} where ${simulations.decisionId} = ${d.id} and ${simulations.rang} = 1 and ${simulations.reponseEquipeLe} is not null)`)!;

// Version courante du juge v2 : celle de la concordance à gravité écrite la plus récente ; égalité à la milliseconde (précision d'une Date) : l'identifiant le plus
// grand. Même règle que versionJugeCourante sur les lignes de mesure (store/mesure-simulations.ts), sur les MÊMES cibles (écart écrit, simulation ou décision
// comptée par la mesure) : une décision jugée puis remplacée par sa simulation ne fixe jamais la version des cartes (revue du juge, JUGE-DEPARTAGE-VERSION).
export async function versionJugeEnBase(db: Lecture): Promise<string | null> {
  const sim = alias(simulations, 'vj_sim');
  const dSim = alias(decisions, 'vj_dsim');
  const dDec = alias(decisions, 'vj_ddec');
  const [l] = await db.select({ v: concordances.versionJuge }).from(concordances)
    .leftJoin(sim, eq(sim.id, concordances.simulationId)).leftJoin(dSim, eq(dSim.id, sim.decisionId)).leftJoin(dDec, eq(dDec.id, concordances.decisionId))
    .where(and(isNotNull(concordances.gravite), isNotNull(concordances.ecart), or(
      and(isNotNull(dSim.id), simulationMesuree(sim as unknown as typeof simulations, dSim as unknown as TableDecisions)),
      and(isNotNull(dDec.id), not(decisionRemplacee(dDec as unknown as TableDecisions))),
    )))
    .orderBy(desc(sql`date_trunc('milliseconds', ${concordances.jugeLe})`), desc(concordances.id)).limit(1);
  return l?.v ?? null;
}

// Cartes des fils d'une demande. Décisions : celles du routeur (ni exécuteur, ni rejeu), SAUF la première d'un fil repris par l'équipe (`fil_humain`) :
// celle-là est remplacée par ses simulations (une par réponse de l'équipe). Aucune autre décision n'est filtrée : « il vous l'aurait laissée » et
// « rien à faire » ont leur carte. Plus anciennes d'abord (puis rang, puis identifiant).
export async function lireCartes(db: Lecture, filIds: readonly string[]): Promise<CarteLue[]> {
  if (filIds.length === 0) return [];
  const ids = [...filIds];
  const [decs, sims] = await Promise.all([
    db.select().from(decisions).where(and(
      inArray(decisions.filId, ids), not(sql`${decisions.messageGmail} ~ ${RE_EXECUTEUR}`), not(like(decisions.versionRouteur, '%-rejeu')),
    )).orderBy(asc(decisions.decideLe), asc(decisions.id)),
    db.select().from(simulations).where(inArray(simulations.filId, ids)).orderBy(asc(simulations.filId), asc(simulations.rang), asc(simulations.calculeLe), asc(simulations.id)),
  ]).then(([d, toutes]) => {
    // Une carte par réponse de l'équipe (fil, rang) : la simulation la plus récente, toutes versions du routeur confondues (jamais deux cartes
    // contradictoires pour la même réponse). Une ancienne version n'a plus de carte, donc plus d'avis possible (commandes-avis.ts relit ces cartes).
    const recente = new Map<string, (typeof toutes)[number]>();
    for (const s of toutes) recente.set(`${s.filId}|${s.rang}`, s); // triées par date de calcul : la dernière l'emporte
    return [d, [...recente.values()]] as const;
  });
  const idsDecisions = decs.map((d) => d.id);
  const idsSimulations = sims.map((s) => s.id);
  const [lEnvois, lTickets, lBrouillons, lAvis, lConcordances, versionJuge] = await Promise.all([
    idsDecisions.length === 0 ? [] : db.select({ decisionId: envois.decisionId, statut: envois.statut }).from(envois).where(inArray(envois.decisionId, idsDecisions)),
    idsDecisions.length === 0 ? [] : db.select({ decisionId: tickets.decisionId, statut: tickets.statut }).from(tickets).where(inArray(tickets.decisionId, idsDecisions)),
    idsDecisions.length === 0 ? [] : db.select({ decisionId: brouillons.decisionId, statut: brouillons.statut }).from(brouillons).where(inArray(brouillons.decisionId, idsDecisions)),
    db.select().from(avisSimulations).where(or(
      idsDecisions.length === 0 ? undefined : inArray(avisSimulations.decisionId, idsDecisions),
      idsSimulations.length === 0 ? undefined : inArray(avisSimulations.simulationId, idsSimulations),
    )).orderBy(asc(avisSimulations.creeLe)),
    db.select().from(concordances).where(or(
      idsDecisions.length === 0 ? undefined : inArray(concordances.decisionId, idsDecisions),
      idsSimulations.length === 0 ? undefined : inArray(concordances.simulationId, idsSimulations),
    )).orderBy(asc(concordances.jugeLe), asc(concordances.id)),
    versionJugeEnBase(db),
  ]);
  const avisDe = new Map<string, AvisLu[]>();
  for (const a of lAvis) {
    const c: Cible = a.decisionId !== null ? { genre: 'decision', id: a.decisionId } : { genre: 'simulation', id: a.simulationId! };
    avisDe.set(cleDeCible(c), [...(avisDe.get(cleDeCible(c)) ?? []), { auteur: a.auteur, verdict: a.verdict, attendu: a.attendu, note: a.note, modifieLe: a.modifieLe }]);
  }
  // Une carte montre le jugement de la version courante du juge s'il existe (la même que la mesure), sinon le dernier écrit, alors marqué non courant.
  const concordanceDe = new Map<string, ConcordanceLue>();
  for (const c of lConcordances) {
    const cible: Cible = c.decisionId !== null ? { genre: 'decision', id: c.decisionId } : { genre: 'simulation', id: c.simulationId! };
    const courante = versionJuge !== null && c.versionJuge === versionJuge;
    if (concordanceDe.get(cleDeCible(cible))?.courante === true && !courante) continue;
    concordanceDe.set(cleDeCible(cible), {
      processusEquipe: c.processusEquipe, intentionTraitee: c.intentionTraitee, confiance: c.confiance, verdictJuge: c.verdictJuge, ecart: c.ecart,
      reponseEquipeLe: c.reponseEquipeLe, jugeLe: c.jugeLe, gravite: c.gravite, causeGravite: c.causeGravite, courante,
    });
  }
  const aAgi = (id: number) => ({
    envoye: lEnvois.some((e) => e.decisionId === id && e.statut === 'envoye'),
    ticket: lTickets.some((t) => t.decisionId === id && t.statut === 'cree'),
    brouillon: lBrouillons.some((b) => b.decisionId === id && (b.statut === 'cree' || b.statut === 'envoye')),
  });
  const premiereHumaine = new Set(decs.filter((d) => d.motif === 'fil_humain' && d.route === 'exception').map((d) => d.filId));
  const cartes: CarteLue[] = [];
  // Décision d'un fil devenu HUMAIN après une première lecture (cible élargie, première décision autre que `fil_humain`) : remplacée par sa simulation de rang 1
  // seulement quand celle-ci a sa réponse de l'équipe (jamais deux cartes pour le même moment) ; sans réponse, c'est la simulation qui n'a pas de carte.
  const decisionsElargies = new Set(decs.filter((d) => !(d.motif === 'fil_humain' && d.route === 'exception')).map((d) => d.id));
  const remplacees = new Set(sims.filter((s) => s.rang === 1 && s.reponseEquipeLe !== null).map((s) => s.decisionId));
  const masquee = (s: (typeof sims)[number]): boolean => s.rang === 1 && s.reponseEquipeLe === null && decisionsElargies.has(s.decisionId);
  // Seules les simulations qui ont une carte remplacent une décision `fil_humain` : une simulation masquée laisserait sinon un message sans carte.
  const filsAvecSimulation = new Set(sims.filter((s) => !masquee(s)).map((s) => s.filId));
  for (const d of decs) {
    // Remplacée par ses simulations : seulement quand celles-ci existent ; sinon la décision réelle reste visible (jamais une carte absente).
    if (d.motif === 'fil_humain' && d.route === 'exception' && filsAvecSimulation.has(d.filId) && premiereHumaine.has(d.filId)) continue;
    if (remplacees.has(d.id) && decisionsElargies.has(d.id)) continue;
    const cible: Cible = { genre: 'decision', id: d.id };
    cartes.push({
      cible, filId: d.filId, messageGmail: d.messageGmail, le: d.decideLe, rang: null, contexteEquipeRetire: false, versionRouteur: d.versionRouteur, route: d.route,
      routeAujourdhui: d.routeAujourdhui, codeMessage: d.codeMessage, actions: d.actions, motif: d.motif, regle: d.regle, urgente: d.urgente,
      flux: null, intentionA: d.intentionA, intentionB: d.intentionB, numeroRetenu: d.numeroRetenu, prenomPresent: d.prenomPresent, variante: d.variante,
      etape: d.etape, signaux: [], familles: [], identiteConfirmee: null, clientConnu: d.clientConnu, retrouvePar: d.retrouvePar, commandesRetrouvees: d.commandesRetrouvees, categorieFormulaire: d.categorieFormulaire, langue: d.langue,
      sansClassifieur: null, agi: aAgi(d.id), reponseEquipeLe: null, reponseEquipe: false, reponseEquipeGmailId: null,
      concordance: concordanceDe.get(cleDeCible(cible)) ?? null, avis: avisDe.get(cleDeCible(cible)) ?? [],
    });
  }
  // Une simulation ne garde pas comment la commande a été retrouvée : on reprend la dernière décision du même fil qui l'a retrouvée par l'adresse (même cliente,
  // même adresse), pour que la carte ne dise pas « Aucun n° » quand la commande est connue.
  const retrouveeDuFil = (filId: string) => [...decs].reverse().find((d) => d.filId === filId && d.retrouvePar === 'adresse' && (d.commandesRetrouvees?.length ?? 0) === 1);
  for (const s of sims) {
    if (masquee(s)) continue;
    const cible: Cible = { genre: 'simulation', id: s.id };
    const retrouvee = s.numeroRetenu === null ? retrouveeDuFil(s.filId) : undefined;
    cartes.push({
      cible, filId: s.filId, messageGmail: s.messageGmail, le: s.messageLe ?? s.calculeLe, rang: s.rang, contexteEquipeRetire: s.contexteEquipeRetire, versionRouteur: s.versionOmbre,
      route: s.route, routeAujourdhui: s.routeAujourdhui, codeMessage: s.codeMessage, actions: s.actions, motif: s.motif, regle: s.regle, urgente: s.urgente, flux: s.flux,
      intentionA: s.intentionA, intentionB: s.intentionB, numeroRetenu: s.numeroRetenu, prenomPresent: s.prenomPresent, variante: s.variante, etape: s.etape,
      signaux: s.signaux, familles: s.familles, identiteConfirmee: s.identiteConfirmee, clientConnu: null, retrouvePar: retrouvee?.retrouvePar ?? null, commandesRetrouvees: retrouvee?.commandesRetrouvees ?? null, categorieFormulaire: null,
      sansClassifieur: s.sansClassifieur, texteDerrierePiece: s.texteInattendu?.route === 'exception' ? s.texteInattendu.motif : null,
      agi: { envoye: false, ticket: false, brouillon: false }, reponseEquipeLe: s.reponseEquipeLe, reponseEquipe: s.reponseEquipeGmailId !== null, reponseEquipeGmailId: s.reponseEquipeGmailId,
      concordance: concordanceDe.get(cleDeCible(cible)) ?? null, avis: avisDe.get(cleDeCible(cible)) ?? [],
    });
  }
  return cartes.sort((a, b) => a.le.getTime() - b.le.getTime() || (a.rang ?? 0) - (b.rang ?? 0) || a.cible.id - b.cible.id);
}

// --- Avis de l'équipe ---

export const CODES_REFUS_AVIS = ['auteur_invalide', 'cible_invalide', 'verdict_invalide', 'attendu_invalide', 'note_invalide', 'texte_invalide', 'cible_inconnue'] as const;
export type CodeRefusAvis = (typeof CODES_REFUS_AVIS)[number];
// Code court seulement : l'application le traduit en mots (jamais le texte d'une erreur).
export class RefusAvis extends Error {
  code: CodeRefusAvis;
  constructor(code: CodeRefusAvis) {
    super(`avis refusé (${code})`);
    this.name = 'RefusAvis';
    this.code = code;
  }
}

export interface NouvelAvis {
  auteur: string;
  cible: Cible;
  verdict: string;
  attendu?: string | null;
  note?: string | null;
  texte?: string | null; // lot S2 : « Ce que vous auriez fait à la place » (« À corriger » seulement), écrit dans `consignes`
}
const ID_MAX = 2_147_483_647;
const MOTIF_NOTE = new RegExp(MOTIF_NOTE_INTERDIT, 'i');

// Avis valide, normalisé (mêmes règles que les contraintes de la table, refusées ici avec un code avant d'atteindre la base). « C'est juste » ne garde
// ni ce qu'il aurait fallu faire, ni note ; « À corriger » exige ce qu'il aurait fallu faire (liste fermée) et accepte une note courte, sans arobase,
// URL ni suite de 5 chiffres même séparés (NFKC, sans casse : MOTIF_NOTE_INTERDIT).
export function avisValide(a: NouvelAvis): { auteur: string; cible: Cible; verdict: VerdictAvis; attendu: Attendu | null; note: string | null } {
  let auteur: string;
  try {
    auteur = exigerAuteur(a.auteur);
  } catch (e) {
    if (e instanceof RefusReglage) throw new RefusAvis('auteur_invalide');
    throw e;
  }
  if ((a.cible.genre !== 'decision' && a.cible.genre !== 'simulation') || !Number.isInteger(a.cible.id) || a.cible.id < 1 || a.cible.id > ID_MAX) throw new RefusAvis('cible_invalide');
  if (!(VERDICTS_AVIS as readonly string[]).includes(a.verdict)) throw new RefusAvis('verdict_invalide');
  const verdict = a.verdict as VerdictAvis;
  if (verdict === 'juste') return { auteur, cible: a.cible, verdict, attendu: null, note: null };
  if (a.attendu == null || !(ATTENDUS as readonly string[]).includes(a.attendu)) throw new RefusAvis('attendu_invalide');
  const note = (a.note ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (note.length > NOTE_MAX || MOTIF_NOTE.test(note)) throw new RefusAvis('note_invalide');
  return { auteur, cible: a.cible, verdict, attendu: a.attendu as Attendu, note: note === '' ? null : note };
}

// Lot S2 : texte de la correction, mêmes refus que la note (NFKC, sans casse) sur 1 000 caractères ; les retours à la ligne de la personne sont gardés, les
// espaces répétées repliées. Vide : null (la correction garde alors seulement ce qu'il aurait fallu faire).
export function texteConsigneValide(brut: string | null | undefined): string | null {
  const t = (brut ?? '').normalize('NFKC').replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (t.length > TEXTE_CONSIGNE_MAX || MOTIF_NOTE.test(t)) throw new RefusAvis('texte_invalide');
  return t === '' ? null : t;
}

// --- Correction de l'équipe : la proposition fermée (lot S2 du Suivi du service) ---

// Étapes mises de côté par sécurité : motifs du routeur des exclusions dures (core/exclusions-dures.ts EXCLUSIONS_DURES, qui lit le texte et ne laisse en
// base que le motif) et de l'argent (remboursement, rétractation : plafonds H13, administration seule). Liste fermée recopiée ici, sans import de core (ce
// module est lu par l'application) ; un motif inconnu n'y entre pas, mais une correction n'agit de toute façon qu'après sa preuve par rejeu.
export const MOTIF_SECURITE = /^(consigne_ia|texte_masque|reponse_automatique|adresse_client_invalide|doublon_non_authentifie|non_authentifie|notre_adresse|automate|rebond\w*|menace|litige\w*|sante|veto_sante|veto_famille|paiement\w*|remboursement\w*|retour_ou_remboursement|retractation_\w+|aucune_preuve_de_retour|defaut_decision_demandee|pieces_rattachees|piece_jointe_inattendue|pieces_a_lire|pieces_non_lues|photos_produit_recues)$/;

export interface SortieCorrigee { route: string; code: string | null; motif: string }
export interface PropositionCorrection { garde: GardeConsigne; sens: SensConsigne | null; code: string | null; etat: Extract<EtatConsigne, 'rejeu_prevu' | 'gardee'> }

// Ce que la correction propose de changer, en codes : jamais un texte, jamais un réglage. Étape de sécurité : aucune proposition (la correction est gardée,
// la demande reste à l'équipe). Sinon : « laisser » rend la main à l'équipe ici ; « rien » ne propose plus la réponse que le service avait choisie (ou rend
// la main s'il n'en avait pas) ; une réponse ou une réclamation de la liste fermée est préférée ici. Aucun sens n'ouvre un envoi, ne change une position
// d'action ni ne lève un plafond : la position de chaque action reste celle réglée par l'administration (H13).
export function propositionDeCorrection(sortie: SortieCorrigee, attendu: Attendu): PropositionCorrection {
  if (MOTIF_SECURITE.test(sortie.motif)) return { garde: 'securite', sens: null, code: null, etat: 'gardee' };
  if (attendu === 'laisser') return { garde: 'aucune', sens: 'laisser', code: null, etat: 'rejeu_prevu' };
  if (attendu === 'rien') {
    return sortie.code !== null && /^(T[1-9][0-9]{0,2}|A[1-9][0-9]{0,8}|BASE)$/.test(sortie.code)
      ? { garde: 'aucune', sens: 'exclure', code: sortie.code, etat: 'rejeu_prevu' }
      : { garde: 'aucune', sens: 'laisser', code: null, etat: 'rejeu_prevu' };
  }
  return { garde: 'aucune', sens: 'preferer', code: attendu, etat: 'rejeu_prevu' };
}

export type IssueAvis = 'cree' | 'modifie';

// Un avis par personne et par cible, modifiable : le second envoi de la même personne remplace le premier (verdict, ce qu'il aurait fallu faire, note).
// Lot S2 : dans la même transaction, « À corriger » écrit (ou remplace) la consigne de la personne, proposition fermée comprise, à l'état « rejeu prévu » ou
// « gardée », et désactive son exemple ; « C'est juste » écrit (ou réactive) son exemple, codes de la sortie relus de la cible, et retire sa consigne. Rien
// d'autre : ni réglage, ni position, ni plafond, ni envoi (prouvé par store/consignes.test.ts, comptes de ces tables inchangés).
export async function ecrireAvis(db: Db, brut: NouvelAvis): Promise<IssueAvis> {
  const a = avisValide(brut);
  const texte = a.verdict === 'a_corriger' ? texteConsigneValide(brut.texte) : null;
  const colonne = a.cible.genre === 'decision' ? avisSimulations.decisionId : avisSimulations.simulationId;
  const [sortie] = a.cible.genre === 'decision'
    ? await db.select({ route: decisions.route, code: decisions.codeMessage, motif: decisions.motif, actions: decisions.actions }).from(decisions).where(eq(decisions.id, a.cible.id))
    : await db.select({ route: simulations.route, code: simulations.codeMessage, motif: simulations.motif, actions: simulations.actions }).from(simulations).where(eq(simulations.id, a.cible.id));
  if (sortie === undefined) throw new RefusAvis('cible_inconnue');
  const cible = { decisionId: a.cible.genre === 'decision' ? a.cible.id : null, simulationId: a.cible.genre === 'simulation' ? a.cible.id : null };
  const consigneDeLaPersonne = and(a.cible.genre === 'decision' ? eq(consignes.decisionId, a.cible.id) : eq(consignes.simulationId, a.cible.id), eq(consignes.auteur, a.auteur));
  const exempleDeLaPersonne = and(a.cible.genre === 'decision' ? eq(casReference.decisionId, a.cible.id) : eq(casReference.simulationId, a.cible.id), eq(casReference.auteur, a.auteur));
  return db.transaction(async (tx) => {
    const lignes = await tx.update(avisSimulations).set({ verdict: a.verdict, attendu: a.attendu, note: a.note, modifieLe: sql`now()` })
      .where(and(eq(colonne, a.cible.id), eq(avisSimulations.auteur, a.auteur))).returning({ id: avisSimulations.id });
    if (lignes.length === 0) await tx.insert(avisSimulations).values({ ...cible, auteur: a.auteur, verdict: a.verdict, attendu: a.attendu, note: a.note });
    if (a.verdict === 'juste') {
      await tx.update(consignes).set({ etat: 'retiree', modifieLe: sql`now()` }).where(consigneDeLaPersonne);
      const codes = { route: sortie.route, code: sortie.code, actions: [...sortie.actions] as string[], actif: true };
      const r = await tx.update(casReference).set({ ...codes, modifieLe: sql`now()` }).where(exempleDeLaPersonne).returning({ id: casReference.id });
      if (r.length === 0) await tx.insert(casReference).values({ ...cible, auteur: a.auteur, ...codes });
    } else {
      await tx.update(casReference).set({ actif: false, modifieLe: sql`now()` }).where(exempleDeLaPersonne);
      const p = propositionDeCorrection(sortie, a.attendu!);
      const valeurs = { attendu: a.attendu!, texte, sens: p.sens, code: p.code, garde: p.garde, etat: p.etat };
      const c = await tx.update(consignes).set({ ...valeurs, modifieLe: sql`now()` }).where(consigneDeLaPersonne).returning({ id: consignes.id });
      if (c.length === 0) await tx.insert(consignes).values({ ...cible, auteur: a.auteur, ...valeurs });
    }
    return lignes.length > 0 ? 'modifie' as const : 'cree' as const;
  });
}

// Corrections et exemples des cartes d'une demande, toutes personnes : l'état de chaque consigne (rien au-delà de « rejeu prévu » dans ce lot) et les
// exemples. Le texte d'une consigne n'est rendu qu'à son auteur (la page le relit pour préremplir le champ).
export interface ConsigneLue { auteur: string; attendu: Attendu; texte: string | null; sens: SensConsigne | null; code: string | null; garde: GardeConsigne; etat: EtatConsigne; modifieLe: Date }
export interface CorrectionsLues { consignes: ConsigneLue[]; exemples: { auteur: string; actif: boolean }[] }

export async function lireCorrections(db: Lecture, cibles: readonly Cible[]): Promise<Map<string, CorrectionsLues>> {
  const idsD = cibles.filter((c) => c.genre === 'decision').map((c) => c.id);
  const idsS = cibles.filter((c) => c.genre === 'simulation').map((c) => c.id);
  const m = new Map<string, CorrectionsLues>();
  if (idsD.length === 0 && idsS.length === 0) return m;
  const [lc, lr] = await Promise.all([
    db.select().from(consignes).where(or(idsD.length === 0 ? undefined : inArray(consignes.decisionId, idsD), idsS.length === 0 ? undefined : inArray(consignes.simulationId, idsS)))
      .orderBy(asc(consignes.creeLe), asc(consignes.id)),
    db.select({ decisionId: casReference.decisionId, simulationId: casReference.simulationId, auteur: casReference.auteur, actif: casReference.actif }).from(casReference)
      .where(or(idsD.length === 0 ? undefined : inArray(casReference.decisionId, idsD), idsS.length === 0 ? undefined : inArray(casReference.simulationId, idsS))),
  ]);
  const de = (x: { decisionId: number | null; simulationId: number | null }): CorrectionsLues => {
    const k = cleDeCible(x.decisionId !== null ? { genre: 'decision', id: x.decisionId } : { genre: 'simulation', id: x.simulationId! });
    if (!m.has(k)) m.set(k, { consignes: [], exemples: [] });
    return m.get(k)!;
  };
  for (const c of lc) de(c).consignes.push({ auteur: c.auteur, attendu: c.attendu, texte: c.texte, sens: c.sens, code: c.code, garde: c.garde, etat: c.etat, modifieLe: c.modifieLe });
  for (const r of lr) de(r).exemples.push({ auteur: r.auteur, actif: r.actif });
  return m;
}

// --- Lecture pour la page de mesure et les scripts ---

// Une ligne par cible qui compte pour la mesure : toute simulation, et toute décision réelle avec un avis ou une concordance. Codes seulement.
export interface LigneMesureSimulation {
  cible: Cible;
  filId: string;
  dossierId: number | null; // lien vers la demande
  flux: string | null;
  route: string;
  codeMessage: string | null;
  actions: string[];
  regle: string;
  motif: string;
  version: string;
  rang: number | null;
  le: Date;
  avis: { auteur: string; verdict: VerdictAvis; attendu: Attendu | null; note: string | null }[];
  concordance: ConcordanceMesure | null; // la dernière écrite, toutes versions du juge (écart v1)
  concordances?: readonly ConcordanceMesure[]; // une par version du juge, de la plus ancienne à la plus récente (mesure v2 : concordanceDeVersion)
  issueBase?: string | null; // simulation : issue de la réponse tirée de la base de connaissance (reponses_base) ; sinon absente ou nulle
}
// Juge v2 (H12 e, lot J1f) : champs nuls ou absents pour une concordance v1 (gravité nulle).
export interface ConcordanceMesure {
  id?: number; // identifiant de la concordance : départage une égalité exacte de juge_le (versionJugeCourante)
  ecart: Ecart;
  processusEquipe: string | null;
  intentionTraitee?: string | null; // intention traitée par l'équipe, lue par le juge (groupe « modèle à écrire » des conclusions)
  verdictJuge: string;
  versionJuge: string;
  codeEquipe?: string | null;
  gestesEquipe?: readonly string[] | null;
  substantielle?: boolean | null;
  theme?: string | null;
  issueEquipe?: string | null;
  issueService?: string | null;
  gravite?: GraviteJuge | null;
  causeGravite?: CauseGravite | null;
  jugeLe?: Date;
}

export async function lireLignesMesure(db: Lecture): Promise<LigneMesureSimulation[]> {
  const [sims, decs, lAvis, lConc] = await Promise.all([
    db.select({
      id: simulations.id, filId: simulations.filId, flux: simulations.flux, route: simulations.route, codeMessage: simulations.codeMessage, actions: simulations.actions,
      regle: simulations.regle, motif: simulations.motif, version: simulations.versionOmbre, rang: simulations.rang, le: simulations.calculeLe, dossierId: decisions.dossierId,
      issueBase: sql<string | null>`(select rb.issue from reponses_base rb where rb.simulee and rb.fil_id = ${simulations.filId} and rb.rang = ${simulations.rang} and rb.version_ombre = ${simulations.versionOmbre} limit 1)`,
    }).from(simulations).innerJoin(decisions, eq(decisions.id, simulations.decisionId))
      // Même règle que les cartes : la simulation de rang 1 sans réponse d'une décision élargie (première décision autre que fil_humain) ne compte pas, la décision reste.
      .where(simulationMesuree(simulations, decisions))
      .orderBy(asc(simulations.id)),
    db.select({
      id: decisions.id, filId: decisions.filId, route: decisions.route, codeMessage: decisions.codeMessage, actions: decisions.actions, regle: decisions.regle, motif: decisions.motif,
      version: decisions.versionRouteur, le: decisions.decideLe, dossierId: decisions.dossierId, flux: dossiers.flux,
    }).from(decisions).leftJoin(dossiers, eq(dossiers.id, decisions.dossierId)).where(and(or(
      sql`exists (select 1 from ${avisSimulations} where ${avisSimulations.decisionId} = ${decisions.id})`,
      sql`exists (select 1 from ${concordances} where ${concordances.decisionId} = ${decisions.id})`,
    ), not(decisionRemplacee(decisions)))).orderBy(asc(decisions.id)),
    db.select().from(avisSimulations).orderBy(asc(avisSimulations.id)),
    db.select().from(concordances).where(isNotNull(concordances.ecart)).orderBy(asc(concordances.jugeLe), asc(concordances.id)),
  ]);
  const avisDe = new Map<string, LigneMesureSimulation['avis']>();
  for (const a of lAvis) {
    const k = cleDeCible(a.decisionId !== null ? { genre: 'decision', id: a.decisionId } : { genre: 'simulation', id: a.simulationId! });
    avisDe.set(k, [...(avisDe.get(k) ?? []), { auteur: a.auteur, verdict: a.verdict, attendu: a.attendu, note: a.note }]);
  }
  // La dernière écrite fait `concordance` (écart v1, inchangé) ; toutes, une par version du juge, font `concordances` : la mesure v2 lit celle de la version
  // courante, jamais une plus récente d'une autre version.
  const concDe = new Map<string, NonNullable<LigneMesureSimulation['concordance']>>();
  const toutesDe = new Map<string, ConcordanceMesure[]>();
  for (const c of lConc) {
    const k = cleDeCible(c.decisionId !== null ? { genre: 'decision', id: c.decisionId } : { genre: 'simulation', id: c.simulationId! });
    const lue: ConcordanceMesure = {
      id: c.id, ecart: c.ecart, processusEquipe: c.processusEquipe, intentionTraitee: c.intentionTraitee, verdictJuge: c.verdictJuge, versionJuge: c.versionJuge, codeEquipe: c.codeEquipe, gestesEquipe: c.gestesEquipe,
      substantielle: c.substantielle, theme: c.theme, issueEquipe: c.issueEquipe, issueService: c.issueService, gravite: c.gravite, causeGravite: c.causeGravite, jugeLe: c.jugeLe,
    };
    concDe.set(k, lue);
    toutesDe.set(k, [...(toutesDe.get(k) ?? []), lue]);
  }
  const sortie: LigneMesureSimulation[] = [];
  for (const s of sims) {
    const cible: Cible = { genre: 'simulation', id: s.id };
    sortie.push({ cible, filId: s.filId, dossierId: s.dossierId, flux: s.flux, route: s.route, codeMessage: s.codeMessage, actions: s.actions, regle: s.regle, motif: s.motif,
      version: s.version, rang: s.rang, le: s.le, avis: avisDe.get(cleDeCible(cible)) ?? [], concordance: concDe.get(cleDeCible(cible)) ?? null,
      concordances: toutesDe.get(cleDeCible(cible)) ?? [], issueBase: s.issueBase });
  }
  for (const d of decs) {
    const cible: Cible = { genre: 'decision', id: d.id };
    sortie.push({ cible, filId: d.filId, dossierId: d.dossierId, flux: d.flux, route: d.route, codeMessage: d.codeMessage, actions: d.actions, regle: d.regle, motif: d.motif,
      version: d.version, rang: null, le: d.le, avis: avisDe.get(cleDeCible(cible)) ?? [], concordance: concDe.get(cleDeCible(cible)) ?? null,
      concordances: toutesDe.get(cleDeCible(cible)) ?? [] });
  }
  return sortie;
}

// --- Corrections appliquées en ombre (CONSIGNES-OMBRE-1215, core/consignes-equipe.ts) ---
// Corrections actives (« À corriger » avec une issue fermée, hors garde de sécurité) et exemples « C'est juste » actifs, chacun avec la clé de codes de
// sa carte (motif, lectures A et B) relue sur la décision ou la simulation corrigée. Lu une fois par exécution de l'ombre (jobs/ombre-humain.ts).
export async function lireConsignesPourOmbre(db: Pick<Db, 'select'>): Promise<{ consignes: ConsigneActive[]; exemples: ExempleGarde[] }> {
  // Clé fine (APPRENTISSAGE-FIN-1215) : avec le contexte du cas écrit sur la carte jugée ; une carte d'avant 0088 (sans contexte) donne la clé seule,
  // que consignesApplicables n'applique jamais d'elle-même (elle reste un jugement proche pour le recours).
  const cle = (l: { dMotif: string | null; dA: string | null; dB: string | null; dC: string | null; sMotif: string | null; sA: string | null; sB: string | null; sC: string | null }): string | null =>
    l.sMotif !== null ? cleFine(l.sMotif, l.sA, l.sB, l.sC) : l.dMotif !== null ? cleFine(l.dMotif, l.dA, l.dB, l.dC) : null;
  const colonnes = {
    dMotif: decisions.motif, dA: decisions.intentionA, dB: decisions.intentionB, dC: decisions.contexteCas,
    sMotif: simulations.motif, sA: simulations.intentionA, sB: simulations.intentionB, sC: simulations.contexteCas,
  };
  const [lc, le] = await Promise.all([
    db.select({ id: consignes.id, sens: consignes.sens, code: consignes.code, ...colonnes }).from(consignes)
      .leftJoin(decisions, eq(decisions.id, consignes.decisionId)).leftJoin(simulations, eq(simulations.id, consignes.simulationId))
      .where(and(eq(consignes.etat, 'rejeu_prevu'), eq(consignes.garde, 'aucune'), isNotNull(consignes.sens))),
    db.select({ route: casReference.route, code: casReference.code, ...colonnes }).from(casReference)
      .leftJoin(decisions, eq(decisions.id, casReference.decisionId)).leftJoin(simulations, eq(simulations.id, casReference.simulationId))
      .where(eq(casReference.actif, true)),
  ]);
  return {
    consignes: lc.flatMap((l) => { const k = cle(l); return k === null || l.sens === null ? [] : [{ id: l.id, cle: k, sens: l.sens, code: l.code }]; }),
    exemples: le.flatMap((l) => { const k = cle(l); return k === null ? [] : [{ cle: k, route: l.route, code: l.code }]; }),
  };
}
