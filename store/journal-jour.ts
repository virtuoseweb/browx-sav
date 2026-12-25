// Journal du service sur une fenêtre de temps (tranche 4 du plan H9 : rapport quotidien et page « Journal du jour »). Deux lecteurs, un contenu :
//  - l'e-mail interne de jobs/recapitulatif.ts, sur la fenêtre « depuis le dernier rapport », en comptes seuls (aucun n° de demande) ;
//  - la page « Journal du jour » de l'application (application/app/(app)/journal/page.tsx), sur un jour de Paris, avec un lien vers chaque demande.
// Ce module lit la base (lireJournal) et compose les sections (composerJournal, pure). Il n'écrit rien, n'appelle aucune API.
//
// Ce que le service a fait ou aurait fait (convention de l'application, TRAITEMENT de application/lib/vocabulaire-equipe.ts) : « a envoyé » ou « a
// ouvert » seulement quand une écriture réelle existe (`envois` au statut envoye, `tickets` au statut cree) ; « aurait » pour toute décision de la
// fenêtre restée sans ligne d'envoi ou de ticket, quel que soit le mode. L'en-tête d'observation vient des réglages lus maintenant (aucun sujet ne peut
// partir seul) : il n'est dit que pour une période qui finit maintenant, et ne nie jamais une écriture réelle de la fenêtre (revue de la tranche 4).
//
// Ni nom, ni adresse, ni n° de commande : les lignes ne portent que des comptes, des noms de modèles et des anciennetés en jours ; chaque ligne
// passe le filtre anti-données fourni par l'appelant, une ligne refusée est omise et comptée (jamais tout le rapport refusé).
// Les états « réglé » et « acquitté » de l'application sont des états de vue que ni jobs/ ni ce module ne lisent (store/traitement.test.ts) : « laissées
// à l'équipe » compte les demandes (dossiers distincts) des décisions d'exception de la fenêtre, pas celles encore sans suite (la page Aujourd'hui les liste).
// Attente : photo de l'instant de la lecture (dossiers ouverts aujourd'hui), jamais reconstituée pour un jour passé. H10 : aucune relance vers
// Futurlog n'est proposée, le service attend et suit.
// Fiches de feu vert du remboursement (tranche 5) : à valider et à faire dans Shopify (état présent), gestes de la fenêtre, fiches d'essai à part.
// Pas encore construits (tasks/todo.md) : actions d'argent exécutées par le service, modèles incomplets (tranche 6). Aucune section ne les simule.
import { and, desc, eq, gte, inArray, isNull, lt, not, like, or, sql } from 'drizzle-orm';
import { FLUX, decisionLaPlusRecente, etatsDisjoncteurDeLignes, interrupteurDeValeur, modeDeValeur } from './db.ts';
import type { Db } from './db.ts';
import { alertes, brouillons, decisions, dossiers, ecartes, envois, parametres, passages, tickets, ticketsSimules, validationsDossier } from './schema.ts';
import { simulations } from './schema-simulations.ts';
import { ticketSansReponseSql } from './conversations.ts';
import { attentesParType, dossiersEnAttente } from './attentes.ts';
import { derniereDecisionDuFil, ficheDeDecision } from './validations.ts';
import { lireFichesJournal } from './remboursements.ts';
import { gestes } from './schema-gestes.ts';
import type { FichesDuJournal } from './remboursements.ts';
import { JOURS_CLOTURE_DOSSIER } from './dossiers.ts';
import { marqueursDe, texteEnvoye } from '../core/modeles.ts';
import { CATALOGUE } from '../core/route/catalogue.ts';
import { aConfirmer, pretsAvecValeurProposee, valeursDuTexte } from '../core/valeurs.ts';
import { codesValides, contenuActif } from './modeles.ts';
import { lireLignesValeurs } from './valeurs-lecture.ts';

type Lecture = Pick<Db, 'select'>;
const JOUR_MS = 86_400_000;

// États d'un dossier qui attend la cliente (numéro, justificatifs, attestation, précision).
const CODES_TICKET = new Set(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F9']); // F6, F7, F9 : tickets d'un geste (H12 b, F9-TICKET-RETOUR-1202), ouverts par l'exécuteur seul
const RELANCES = new Set(['F4', 'F5']);

export type EtatObservation = 'observation' | 'reel' | 'illisible';

export interface JournalLu {
  debut: Date;
  fin: Date;
  maintenant: Date;
  observation: EtatObservation; // observation : aucun sujet ne peut partir seul ; illisible : réglages en erreur (traité comme l'observation)
  fiches: { dossierId: number; code: string; depuis: Date }[]; // réclamations Futurlog à valider, fiches F2 et F3 ouvertes, sans validation (état présent)
  laissees: { dossierId: number | null; urgente: boolean }[]; // décisions d'exception de la fenêtre
  reponses: { dossierId: number | null; code: string; fait: boolean }[];
  prevues: { dossierId: number | null; code: string }[]; // envois planifiés ou en cours, pas encore partis (créés dans la fenêtre)
  annulees: number; // envois annulés avant de partir (créés dans la fenêtre)
  brouillons: number; // brouillons de réponse posés dans Gmail par le mode brouillon (jobs/brouillons.ts), statut cree
  ticketsSimules: number; // réclamations Futurlog préparées par le mode brouillon, jamais ouvertes
  tickets: { dossierId: number | null; code: string; fait: boolean }[];
  clotures: { dossierId: number }[]; // clôture écrite dans la fenêtre, ou échéance d'inactivité dans la fenêtre pas encore écrite
  classees: { dossierId: number | null }[]; // lues et classées sans réponse (aucune_action)
  ignores: number; // e-mails écartés avant le tri (robots, réponses automatiques, rebonds, notre adresse)
  attenteFuturlog: { dossierId: number | null; code: string; depuis: Date }[]; // une entrée par demande (sa plus ancienne réclamation ouverte), état présent
  attenteCliente: { dossierId: number; depuis: Date }[]; // état présent
  // Tranche 3c (RAPPORT-MODELES-INCOMPLETS) : simulations de la fenêtre où le moteur aurait choisi un modèle prêt dont une valeur reste à renseigner
  // (étape moteur_valeur_a_renseigner). Absent : aucune.
  modelesIncomplets?: { dossierId: number | null; code: string }[];
  // Tranche 3c (RAPPORT-ATTENTE-3C) : conversations du moteur en attente, par type, avec l'ancienneté du plus ancien (état présent). Absent : aucune.
  attentesConversation?: { attenteDe: string; nombre: number; plusAncienJours: number }[];
  // H9, tranche 5 : fiches de feu vert du remboursement (store/remboursements.ts lireFichesJournal). Absent : aucune lecture (décor de test).
  remboursements?: FichesDuJournal;
  // H12 a (lot V) : valeurs proposées, état présent (comptes seuls). `prets` : statut strict « prêt avec valeur proposée » (core/valeurs.ts), jamais
  // « réponses prêtes » au sens large. Absent : aucune lecture (décor de test).
  valeurs?: { total: number; aVerifier: number; aRevoir: number; prets: number; derniereRelecture: Date | null };
  // H12 b, lot G : gestes (annulation, adresse, renvoi). Réels : à confirmer, confirmés pas encore faits, réponse de Futurlog à noter, issue incertaine
  // ou en échec (état présent) ; confirmés, faits, refusés, classés sans suite (fenêtre). Simulés (essai) : créés dans la fenêtre, comptés à part.
  // Absent : aucune lecture (décor de test).
  gestes?: GestesDuJournal;
  anomalies: {
    alertes: string[]; envoisEchec: number; envoisIncertains: number; ticketsEchec: number; ticketsIncertains: number; passagesEchec: number;
    sujetsCoupes: string[];
  };
}

// --- Lecture ---

export interface GestesDuJournal {
  aConfirmer: { dossierId: number; type: string; depuis: Date }[];
  confirmesEnCours: number[];
  // Lot V5 : changements d'adresse automatiques dont la nouvelle adresse n'est pas encore saisie dans Shopify (marqueur `saisie_adresse_attendue`, sans clic d'une personne,
  // état `confirme`). Comptés ici et plus dans `confirmesEnCours`. `depuis` : la confirmation automatique (à défaut, la création).
  adressesASaisir: { dossierId: number; depuis: Date }[];
  attenteFuturlog: { dossierId: number; depuis: Date }[];
  incertains: number[];
  echecs: number[];
  confirmes: number[];
  faits: number[];
  refuses: number[];
  sansSuite: number[];
  simules: number;
}
// Une lecture de `gestes` : fiches ouvertes (état présent) et fiches touchées dans la fenêtre. Ni commande, ni adresse, ni motif de refus lus.
export async function lireGestesJournal(db: Lecture, debut: Date, fin: Date): Promise<GestesDuJournal> {
  const t = gestes;
  const dans = (c: typeof t.creeLe | typeof t.confirmeLe) => sql`coalesce(${c} >= ${debut.toISOString()}::timestamptz and ${c} < ${fin.toISOString()}::timestamptz, false)`;
  const lignes = await db.select({
    dossierId: t.dossierId, type: t.type, etat: t.etat, simule: t.simule, creeLe: t.creeLe, confirmeLe: t.confirmeLe, detail: t.detail, confirmePar: t.confirmePar,
    cree: sql<boolean>`${dans(t.creeLe)}`, confirme: sql<boolean>`${dans(t.confirmeLe)}`, fait: sql<boolean>`${dans(t.faitLe)}`,
    refuse: sql<boolean>`${dans(t.refuseLe)}`, sansSuite: sql<boolean>`${dans(t.sansObjetLe)}`,
  }).from(gestes).where(sql`${t.etat} in ('a_confirmer', 'confirme', 'attente_futurlog', 'ambigu', 'echec') or ${dans(t.creeLe)} or ${dans(t.confirmeLe)}
    or ${dans(t.faitLe)} or ${dans(t.refuseLe)} or ${dans(t.sansObjetLe)}`).orderBy(t.creeLe, t.id);
  const reels = lignes.filter((l) => !l.simule);
  const dossiersOu = (f: (l: (typeof reels)[number]) => boolean) => reels.filter(f).map((l) => l.dossierId);
  const aSaisir = (l: (typeof reels)[number]): boolean => l.type === 'adresse' && l.etat === 'confirme' && l.detail === 'saisie_adresse_attendue' && l.confirmePar === null; // automatique : aucun clic
  return {
    aConfirmer: reels.filter((l) => l.etat === 'a_confirmer').map((l) => ({ dossierId: l.dossierId, type: l.type, depuis: l.creeLe })),
    confirmesEnCours: dossiersOu((l) => l.etat === 'confirme' && !aSaisir(l)),
    adressesASaisir: reels.filter(aSaisir).map((l) => ({ dossierId: l.dossierId, depuis: l.confirmeLe ?? l.creeLe })),
    attenteFuturlog: reels.filter((l) => l.etat === 'attente_futurlog').map((l) => ({ dossierId: l.dossierId, depuis: l.confirmeLe ?? l.creeLe })),
    incertains: dossiersOu((l) => l.etat === 'ambigu'),
    echecs: dossiersOu((l) => l.etat === 'echec'),
    confirmes: dossiersOu((l) => l.confirme),
    faits: dossiersOu((l) => l.fait),
    refuses: dossiersOu((l) => l.refuse),
    sansSuite: dossiersOu((l) => l.sansSuite),
    simules: lignes.filter((l) => l.simule && l.cree).length,
  };
}
// Nom d'un type de geste pour l'équipe (fiches à confirmer).
const A_CONFIRMER: Readonly<Record<string, [string, string]>> = {
  annulation: ['Annulations préparées, à confirmer', 'la plus ancienne'], adresse: ['Changements d’adresse préparés, à confirmer', 'le plus ancien'],
  renvoi: ['Renvois préparés, à confirmer', 'le plus ancien'],
};


async function lireObservation(db: Lecture): Promise<{ observation: EtatObservation; sujetsCoupes: string[] }> {
  const cles = ['interrupteur_arret', 'envoi_actif', 'mode_cron', ...FLUX.map((f) => `mode_${f}`), ...FLUX.map((f) => `disjoncteur_${f}`)];
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, cles));
  const par = new Map(lignes.map((l) => [l.cle, l.valeur]));
  let sujetsCoupes: string[] = [];
  try {
    const etats = etatsDisjoncteurDeLignes(lignes);
    sujetsCoupes = FLUX.filter((f) => etats[f] === 'ouvert');
    const arret = interrupteurDeValeur(par.get('interrupteur_arret') ?? null);
    const envoi = par.get('envoi_actif') ?? null;
    if (envoi !== null && envoi !== 'oui' && envoi !== 'non') throw new Error('envoi_actif : valeur inconnue');
    const cron = modeDeValeur('mode_cron', par.get('mode_cron') ?? null);
    const unSujet = FLUX.some((f) => modeDeValeur(`mode_${f}`, par.get(`mode_${f}`) ?? null) === 'envoi' && !sujetsCoupes.includes(f));
    return { observation: arret || envoi !== 'oui' || cron !== 'envoi' || !unSujet ? 'observation' : 'reel', sujetsCoupes };
  } catch {
    return { observation: 'illisible', sujetsCoupes };
  }
}

// Fiches de validation F2 et F3 ouvertes (store/validations.ts, ficheDeDecision sur la dernière décision du routeur du fil), dossier ouvert, sans validation
// au statut validee pour ce code. Candidats : décisions dont le motif peut ouvrir une fiche ; la dernière décision du fil tranche.
export async function lireFiches(db: Lecture): Promise<JournalLu['fiches']> {
  const candidats = await db.select({ dossierId: decisions.dossierId, filId: decisions.filId, messageGmail: decisions.messageGmail, le: decisions.decideLe })
    .from(decisions).innerJoin(dossiers, eq(dossiers.id, decisions.dossierId))
    .where(and(inArray(decisions.motif, ['pieces_rattachees', 'dossier_valide_f2_t5', 'dossier_valide_f3_t8']), isNull(dossiers.closLe),
      not(like(decisions.versionRouteur, '%-rejeu'))))
    .orderBy(desc(decisions.id));
  const vus = new Set<string>();
  const sortie: JournalLu['fiches'] = [];
  for (const c of candidats) {
    if (c.dossierId === null || vus.has(`${c.dossierId}:${c.filId}`)) continue;
    vus.add(`${c.dossierId}:${c.filId}`);
    const derniere = await derniereDecisionDuFil(db, c.dossierId, c.filId);
    const fiche = ficheDeDecision(derniere);
    if (fiche === null || derniere?.messageGmail !== c.messageGmail) continue;
    const [validee] = await db.select({ id: validationsDossier.id }).from(validationsDossier)
      .where(and(eq(validationsDossier.dossierId, c.dossierId), eq(validationsDossier.codeAction, fiche.code), eq(validationsDossier.statut, 'validee'))).limit(1);
    if (validee === undefined) sortie.push({ dossierId: c.dossierId, code: fiche.code, depuis: c.le });
  }
  return sortie;
}

// ATTENTES-ONGLET-COHERENCE : « En attente de la cliente » a UNE définition, celle de l'onglet de la liste (application/lib/demandes-base.ts
// demandesEnAttenteCliente) ; ce module ne la redit pas (store ne lit pas application) : l'appelant la passe (page Journal, jobs/recapitulatif.ts).
export interface LecturesJournal { attenteCliente: (db: Lecture, maintenant: Date) => Promise<{ dossierId: number; depuis: Date }[]> }

// Valeurs proposées (lot V) : une lecture de valeurs_proposees ; le texte actif n'est lu que pour les fiches admissibles qui déclarent une valeur du texte
// (aucune aujourd'hui).
export async function lireValeursJournal(db: Lecture, maintenant: Date): Promise<NonNullable<JournalLu['valeurs']>> {
  const lignes = await lireLignesValeurs(db);
  const codes = CATALOGUE.map((f) => f.code).filter((c) => valeursDuTexte(c).length > 0);
  const valides = codes.length === 0 ? new Set<string>() : await codesValides(db);
  const entrees = await Promise.all(codes.map(async (code) => ({
    code, admissible: true, valide: valides.has(code), marqueurs: marqueursDe(texteEnvoye(code as never, await contenuActif(db, code as never))),
  })));
  const relues = lignes.map((l) => l.relueLe?.getTime() ?? 0).filter((t) => t > 0);
  return {
    total: lignes.length,
    aVerifier: lignes.filter((l) => aConfirmer(l, maintenant)).length,
    aRevoir: lignes.filter((l) => l.perimeeLe !== null).length,
    prets: pretsAvecValeurProposee(entrees, lignes, maintenant).length,
    derniereRelecture: relues.length === 0 ? null : new Date(Math.max(...relues)),
  };
}

export async function lireJournal(db: Lecture, debut: Date, fin: Date, maintenant: Date, lectures: LecturesJournal): Promise<JournalLu> {
  const dansFenetre = and(gte(decisions.decideLe, debut), lt(decisions.decideLe, fin), not(like(decisions.versionRouteur, '%-rejeu')), decisionLaPlusRecente);
  const lues = await db.select({
    id: decisions.id, dossierId: decisions.dossierId, routeAujourdhui: decisions.routeAujourdhui, codeMessage: decisions.codeMessage,
    actions: decisions.actions, urgente: decisions.urgente,
  }).from(decisions).where(dansFenetre).orderBy(decisions.id);
  const ids = lues.map((d) => d.id);
  const [envoisDes, ticketsDes] = ids.length === 0 ? [[], []] : await Promise.all([
    db.select({ decisionId: envois.decisionId }).from(envois).where(inArray(envois.decisionId, ids)),
    db.select({ decisionId: tickets.decisionId, code: tickets.codeAction }).from(tickets).where(inArray(tickets.decisionId, ids)),
  ]);
  const avecEnvoi = new Set(envoisDes.map((e) => e.decisionId));
  const avecTicket = new Set(ticketsDes.map((t) => `${t.decisionId}:${t.code}`));

  const [envoyes, prevues, ticketsCrees, clos, ecartesLus, alertesLues, envoisAnormaux, ticketsAnormaux, passagesEchec, attenteF, attenteC, obs, fiches] = await Promise.all([
    db.select({ dossierId: envois.dossierId, code: envois.codeMessage }).from(envois)
      .where(and(eq(envois.statut, 'envoye'), gte(envois.envoyeLe, debut), lt(envois.envoyeLe, fin))).orderBy(envois.id),
    db.select({ dossierId: envois.dossierId, code: envois.codeMessage }).from(envois)
      .where(and(inArray(envois.statut, ['planifie', 'prevu']), gte(envois.creeLe, debut), lt(envois.creeLe, fin))).orderBy(envois.id),
    db.select({ dossierId: tickets.dossierId, code: tickets.codeAction }).from(tickets)
      .where(and(eq(tickets.statut, 'cree'), sql`coalesce(${tickets.resultatLe}, ${tickets.creeLe}) >= ${debut.toISOString()}::timestamptz`,
        sql`coalesce(${tickets.resultatLe}, ${tickets.creeLe}) < ${fin.toISOString()}::timestamptz`)).orderBy(tickets.id),
    // Clôture écrite dans la fenêtre, ou échéance d'inactivité (dernière nouvelle + JOURS_CLOTURE_DOSSIER jours) tombée dans la fenêtre sans être
    // encore écrite : requeteCloreInactifs (store/dossiers.ts) la date de l'échéance, au passage suivant, parfois après la fin de la fenêtre.
    // Une fois écrite, closLe vaut cette échéance : la clôture reste dans la même fenêtre, jamais comptée deux fois.
    db.select({ dossierId: dossiers.id }).from(dossiers).where(or(
      and(gte(dossiers.closLe, debut), lt(dossiers.closLe, fin)),
      and(isNull(dossiers.closLe), sql`${dossiers.majLe} + make_interval(days => ${JOURS_CLOTURE_DOSSIER}) >= ${debut.toISOString()}::timestamptz`,
        sql`${dossiers.majLe} + make_interval(days => ${JOURS_CLOTURE_DOSSIER}) < ${fin.toISOString()}::timestamptz`),
    )).orderBy(dossiers.id),
    db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(ecartes).where(and(gte(ecartes.vuLe, debut), lt(ecartes.vuLe, fin))),
    db.select({ type: alertes.type }).from(alertes).where(and(gte(alertes.creeLe, debut), lt(alertes.creeLe, fin))).orderBy(alertes.id),
    db.select({ statut: envois.statut }).from(envois).where(and(inArray(envois.statut, ['echec', 'ambigu']), gte(envois.creeLe, debut), lt(envois.creeLe, fin))),
    db.select({ statut: tickets.statut }).from(tickets).where(and(inArray(tickets.statut, ['echec', 'ambigu']), gte(tickets.creeLe, debut), lt(tickets.creeLe, fin))),
    db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(passages).where(and(eq(passages.statut, 'echec'), gte(passages.debut, debut), lt(passages.debut, fin))),
    // Réclamation créée ou d'issue inconnue (`prevu`, `ambigu`), demande ouverte, et Futurlog ne l'a pas dite réglée : le dernier e-mail Futurlog de CE ticket (son numéro, par date de
    // réception puis id) n'est pas « resolue » reçu après lui (store/conversations.ts ticketSansReponseSql, la règle de G13).
    db.select({ dossierId: tickets.dossierId, code: tickets.codeAction, depuis: tickets.creeLe, majLe: dossiers.majLe }).from(tickets)
      .leftJoin(dossiers, eq(dossiers.id, tickets.dossierId)).where(and(isNull(dossiers.closLe),
        sql.raw(ticketSansReponseSql('tickets'))))
      .orderBy(tickets.creeLe, tickets.id),
    lectures.attenteCliente(db, maintenant),
    lireObservation(db),
    lireFiches(db),
  ]);
  const [incomplets, attentesConv, remboursements, valeurs, gestesLus] = await Promise.all([
    // Une ligne par demande et par modèle, sur la version d'ombre la plus récente de chaque fil (comme l'onglet Simulé) : ni chaque version rejouée, ni
    // chaque rang d'un même fil ne s'additionnent.
    db.select({ dossierId: decisions.dossierId, code: simulations.codeMessage }).from(simulations).innerJoin(decisions, eq(decisions.id, simulations.decisionId))
      .where(and(eq(simulations.etape, 'moteur_valeur_a_renseigner'), gte(simulations.calculeLe, debut), lt(simulations.calculeLe, fin),
        sql`${simulations.versionOmbre} = (select "s2"."version_ombre" from "simulations" "s2" where "s2"."fil_id" = ${simulations.filId} order by "s2"."calcule_le" desc, "s2"."id" desc limit 1)`))
      .orderBy(decisions.dossierId, simulations.codeMessage),
    dossiersEnAttente(db, maintenant),
    lireFichesJournal(db, debut, fin),
    lireValeursJournal(db, maintenant),
    lireGestesJournal(db, debut, fin),
  ]);
  const [annulees, brouillonsPoses, simules] = await Promise.all([
    db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(envois).where(and(eq(envois.statut, 'annule'), gte(envois.creeLe, debut), lt(envois.creeLe, fin))),
    db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(brouillons).where(and(eq(brouillons.statut, 'cree'), gte(brouillons.creeLe, debut), lt(brouillons.creeLe, fin))),
    db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(ticketsSimules).where(and(gte(ticketsSimules.creeLe, debut), lt(ticketsSimules.creeLe, fin))),
  ]);
  // Une entrée par demande : sa plus ancienne réclamation ouverte (lignes triées par date de création).
  const vusF = new Set<number>();
  const attenteParDemande: typeof attenteF = [];
  for (const t of attenteF) {
    if (t.dossierId !== null && vusF.has(t.dossierId)) continue;
    if (t.dossierId !== null) vusF.add(t.dossierId);
    attenteParDemande.push(t);
  }

  const avecCode = lues.filter((d) => d.routeAujourdhui !== 'exception' && d.routeAujourdhui !== 'aucune_action');
  return {
    debut, fin, maintenant,
    observation: obs.observation,
    fiches,
    laissees: lues.filter((d) => d.routeAujourdhui === 'exception').map((d) => ({ dossierId: d.dossierId, urgente: d.urgente })),
    reponses: [
      ...envoyes.map((e) => ({ dossierId: e.dossierId, code: e.code as string, fait: true })),
      ...avecCode.filter((d) => d.codeMessage !== null && !avecEnvoi.has(d.id)).map((d) => ({ dossierId: d.dossierId, code: d.codeMessage as string, fait: false })),
    ],
    prevues: prevues.map((e) => ({ dossierId: e.dossierId, code: e.code as string })),
    annulees: annulees[0]?.n ?? 0,
    brouillons: brouillonsPoses[0]?.n ?? 0,
    ticketsSimules: simules[0]?.n ?? 0,
    tickets: [
      ...ticketsCrees.map((t) => ({ dossierId: t.dossierId, code: t.code as string, fait: true })),
      ...avecCode.flatMap((d) => d.actions.filter((a) => CODES_TICKET.has(a) && !avecTicket.has(`${d.id}:${a}`)).map((a) => ({ dossierId: d.dossierId, code: a as string, fait: false }))),
    ],
    clotures: clos,
    classees: lues.filter((d) => d.routeAujourdhui === 'aucune_action').map((d) => ({ dossierId: d.dossierId })),
    ignores: ecartesLus[0]?.n ?? 0,
    // Une réclamation sans réponse garde sa demande ouverte au-delà de 30 jours (closEnSql, ATTENTE-FUTURLOG-TICKET-CLOTURE) : jamais filtrée sur la durée.
    attenteFuturlog: attenteParDemande.map((t) => ({ dossierId: t.dossierId, code: t.code as string, depuis: t.depuis })),
    // La lecture de l'onglet « En attente de la cliente » (lectures.attenteCliente), sans autre filtre.
    attenteCliente: [...attenteC].sort((a, b) => a.depuis.getTime() - b.depuis.getTime() || a.dossierId - b.dossierId),
    modelesIncomplets: [...new Map(incomplets.filter((x) => x.code !== null).map((x) => [`${x.dossierId}:${x.code}`, { dossierId: x.dossierId, code: x.code as string }])).values()],
    attentesConversation: attentesParType(attentesConv.filter((x) => x.source === 'conversation'), maintenant),
    remboursements,
    valeurs,
    gestes: gestesLus,
    anomalies: {
      alertes: alertesLues.map((a) => a.type),
      envoisEchec: envoisAnormaux.filter((e) => e.statut === 'echec').length,
      envoisIncertains: envoisAnormaux.filter((e) => e.statut === 'ambigu').length,
      ticketsEchec: ticketsAnormaux.filter((t) => t.statut === 'echec').length,
      ticketsIncertains: ticketsAnormaux.filter((t) => t.statut === 'ambigu').length,
      passagesEchec: passagesEchec[0]?.n ?? 0,
      sujetsCoupes: obs.sujetsCoupes,
    },
  };
}

// --- Composition (pure) ---

// Une ligne du journal ne porte ni adresse (`@`) ni n° de commande (`#` suivi d'un chiffre) ni suite de 5 chiffres ou plus (n° de commande, de
// ticket, de suivi, code postal). Filtre de l'e-mail (jobs/recapitulatif.ts) et de la page « Journal du jour ».
export function verifierSansDonneeClient(texte: string): void {
  if (/@|#\d|\d{5,}/.test(texte)) throw new Error('récapitulatif : donnée client détectée, envoi refusé');
}

export type CleSection = 'a_faire' | 'service' | 'attente' | 'anomalies';
export interface LigneJournal { texte: string; dossiers: number[] }
export interface SectionJournal { cle: CleSection; titre: string; lignes: LigneJournal[] }
export interface JournalCompose {
  entete: string[]; // phrases d'en-tête : fenêtre, mode d'observation
  sections: SectionJournal[]; // toujours dans l'ordre : à faire, service, attente, anomalies
  omises: number; // lignes refusées par le filtre anti-données
}

export interface OptionsComposition {
  nommer: (code: string) => string; // nom lisible d'une réponse type (T1), d'une réclamation Futurlog (F1) ou d'un sujet (flux_1)
  filtrer: (texte: string) => void; // lève si le texte porte une donnée de cliente (jobs/recapitulatif.ts, verifierSansDonneeClient)
  // false : la page d'un jour passé ne montre rien de l'état présent (attente, fiches à valider, sujets en pause, mode d'observation) : ces
  // lectures sont des photos de l'instant, jamais reconstituées pour un jour passé.
  present: boolean;
  fenetre: string; // phrase de la fenêtre (« Depuis lundi 16 novembre à 17 h 45. »)
  anomaliesEnPlus?: string[]; // lignes d'anomalie de l'appelant (période non couverte par un rapport)
}

const s = (n: number): string => (n > 1 ? 's' : '');
const uniques = (ids: (number | null)[]): number[] => [...new Set(ids.filter((x): x is number => x !== null))].sort((a, b) => a - b);
// Nombre de demandes : dossiers distincts, plus chaque entrée sans dossier (une décision sans demande rattachée).
const nDemandes = (ids: (number | null)[]): number => uniques(ids).length + ids.filter((x) => x === null).length;

// Ancienneté en jours entiers (« moins d'un jour », « 1 jour », « 12 jours »).
export function anciennete(depuis: Date, maintenant: Date): string {
  const j = Math.floor((maintenant.getTime() - depuis.getTime()) / JOUR_MS);
  return j < 1 ? 'moins d’un jour' : `${j} jour${s(j)}`;
}

function parCode<T extends { code: string; dossierId: number | null }>(liste: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const x of liste) m.set(x.code, [...(m.get(x.code) ?? []), x]);
  const ordre = (c: string) => [c.charAt(0), Number(c.slice(1)) || 0] as const;
  return [...m].sort(([a], [b]) => ordre(a)[0].localeCompare(ordre(b)[0]) || ordre(a)[1] - ordre(b)[1]);
}

export function composerJournal(j: JournalLu, o: OptionsComposition): JournalCompose {
  let omises = 0;
  const ligne = (texte: string, dossiers: (number | null)[] = []): LigneJournal[] => {
    try {
      o.filtrer(texte);
      return [{ texte, dossiers: uniques(dossiers) }];
    } catch {
      omises += 1;
      return [];
    }
  };
  const plusAncien = (dates: Date[]): string => anciennete(new Date(Math.min(...dates.map((d) => d.getTime()))), j.maintenant);
  const observation = j.observation !== 'reel';
  const fiches = o.present ? j.fiches : [];
  const nFiches = nDemandes(fiches.map((f) => f.dossierId));
  const nLaissees = nDemandes(j.laissees.map((l) => l.dossierId));
  const nUrgentes = nDemandes(j.laissees.filter((l) => l.urgente).map((l) => l.dossierId));

  // H9, tranche 5 : remboursements qui attendent un geste de l'équipe (état présent), en tête du rapport. Rien ne part vers Shopify : la personne
  // rembourse elle-même, puis le dit dans l'application.
  const r = j.remboursements;
  const ouvertes = o.present && r !== undefined ? r.ouvertes : [];
  const aValider = ouvertes.filter((f) => f.etat === 'a_valider');
  const aFaireShopify = ouvertes.filter((f) => f.etat === 'a_faire_shopify');
  const tete: LigneJournal[] = [];
  if (aValider.length > 0) tete.push(...ligne(`Remboursements à valider : ${aValider.length}, le plus ancien depuis ${plusAncien(aValider.map((f) => f.depuis))}.`, aValider.map((f) => f.dossierId)));
  if (aFaireShopify.length > 0) tete.push(...ligne(`Remboursements validés, à faire dans Shopify : ${aFaireShopify.length}, le plus ancien depuis ${plusAncien(aFaireShopify.map((f) => f.depuis))}.`, aFaireShopify.map((f) => f.dossierId)));
  const aFaire: LigneJournal[] = [
    ...tete,
    ...(nFiches === 0 ? [] : ligne(`Réclamations Futurlog à valider : ${nFiches}, la plus ancienne depuis ${plusAncien(fiches.map((f) => f.depuis))}.`, fiches.map((f) => f.dossierId))),
    ...(nLaissees === 0 ? ligne('Demandes laissées à l’équipe : aucune.') : ligne(
      `Demandes laissées à l’équipe : ${nLaissees}${nUrgentes > 0 ? `, dont ${nUrgentes} urgente${s(nUrgentes)}` : ''}.`,
      j.laissees.map((l) => l.dossierId),
    )),
  ];
  // H12 b, lot G : gestes préparés qui attendent le clic d'une personne, confirmés pas encore faits, réponse de Futurlog à noter (état présent).
  const g = j.gestes;
  if (o.present && g !== undefined) {
    for (const type of ['annulation', 'adresse', 'renvoi']) {
      const l = g.aConfirmer.filter((x) => x.type === type);
      if (l.length > 0) aFaire.push(...ligne(`${A_CONFIRMER[type]![0]} : ${l.length}, ${A_CONFIRMER[type]![1]} depuis ${plusAncien(l.map((x) => x.depuis))}.`, l.map((x) => x.dossierId)));
    }
    if (g.attenteFuturlog.length > 0) aFaire.push(...ligne(`Demandes faites à Futurlog, réponse à noter : ${g.attenteFuturlog.length}, la plus ancienne depuis ${plusAncien(g.attenteFuturlog.map((x) => x.depuis))}.`, g.attenteFuturlog.map((x) => x.dossierId)));
    if (g.adressesASaisir.length > 0) aFaire.push(...ligne(`Adresses à saisir dans Shopify : ${g.adressesASaisir.length}, la plus ancienne depuis ${plusAncien(g.adressesASaisir.map((x) => x.depuis))}.`, g.adressesASaisir.map((x) => x.dossierId)));
    if (g.confirmesEnCours.length > 0) aFaire.push(...ligne(`Actions confirmées, pas encore faites : ${g.confirmesEnCours.length}.`, g.confirmesEnCours));
  }
  // Tranche 3c : un modèle choisi en simulation garde une valeur à renseigner (H10) ; l'équipe la renseigne dans Modèles.
  for (const [code, l] of parCode(j.modelesIncomplets ?? [])) {
    aFaire.push(...ligne(`Modèle prêt, valeur à renseigner, « ${o.nommer(code)} » : ${l.length} (simulation). À compléter dans Réponses types.`, l.map((x) => x.dossierId)));
  }

  // H12 a (lot V) : valeurs proposées, état présent, dites seulement quand il y en a. « Utilisables par le service » : statut strict (0 aujourd'hui).
  const v = o.present ? j.valeurs : undefined;
  if (v !== undefined && v.total > 0) {
    aFaire.push(...ligne(`Réponses avec une valeur proposée, utilisables par le service : ${v.prets}.`));
    if (v.aVerifier > 0) aFaire.push(...ligne(`Valeurs proposées, à vérifier : ${v.aVerifier}. À voir dans Réponses types.`));
    if (v.aRevoir > 0) aFaire.push(...ligne(`Valeurs à revoir (source changée) : ${v.aRevoir}.`));
    const jours = v.derniereRelecture === null ? null : Math.floor((j.maintenant.getTime() - v.derniereRelecture.getTime()) / JOUR_MS);
    aFaire.push(...ligne(jours === null ? 'Relecture des valeurs : jamais faite.' : jours === 0 ? 'Relecture des valeurs : faite aujourd’hui.' : `Relecture des valeurs : pas faite depuis ${jours} jour${s(jours)}.`));
  }

  const service: LigneJournal[] = [];
  for (const [code, l] of parCode(j.reponses.filter((r) => r.fait))) service.push(...ligne(`A envoyé « ${o.nommer(code)} » : ${l.length}.`, l.map((x) => x.dossierId)));
  for (const [code, l] of parCode(j.reponses.filter((r) => !r.fait))) service.push(...ligne(`Aurait envoyé « ${o.nommer(code)} » : ${l.length}.`, l.map((x) => x.dossierId)));
  for (const [code, l] of parCode(j.prevues)) service.push(...ligne(`Va envoyer « ${o.nommer(code)} » (pas encore parti) : ${l.length}.`, l.map((x) => x.dossierId)));
  // F4 et F5 relancent un ticket déjà ouvert (relance décidée par le routeur, jamais à échéance : H10).
  const verbe = (code: string, fait: boolean): string => (RELANCES.has(code) ? (fait ? 'A relancé Futurlog' : 'Aurait relancé Futurlog') : (fait ? 'A ouvert une réclamation Futurlog' : 'Aurait ouvert une réclamation Futurlog'));
  for (const [code, l] of parCode(j.tickets.filter((t) => t.fait))) service.push(...ligne(`${verbe(code, true)} (${o.nommer(code)}) : ${l.length}.`, l.map((x) => x.dossierId)));
  for (const [code, l] of parCode(j.tickets.filter((t) => !t.fait))) service.push(...ligne(`${verbe(code, false)} (${o.nommer(code)}) : ${l.length}.`, l.map((x) => x.dossierId)));
  if (j.annulees > 0) service.push(...ligne(`Réponses prévues puis annulées avant l’envoi : ${j.annulees}.`));
  if (j.brouillons > 0) service.push(...ligne(`Brouillons de réponse posés dans Gmail : ${j.brouillons}.`));
  if (j.ticketsSimules > 0) service.push(...ligne(`Réclamations Futurlog préparées sans être ouvertes : ${j.ticketsSimules}.`));
  if (j.clotures.length > 0) service.push(...ligne(`Demandes closes : ${j.clotures.length}.`, j.clotures.map((c) => c.dossierId)));
  if (j.classees.length > 0) service.push(...ligne(`Lues et classées sans réponse : ${j.classees.length}.`, j.classees.map((c) => c.dossierId)));
  if (j.ignores > 0) service.push(...ligne(`E-mails ignorés (robots, réponses automatiques) : ${j.ignores}.`));
  if (r !== undefined) {
    if (r.creees.length > 0) service.push(...ligne(`Fiches de remboursement préparées : ${r.creees.length}.`, r.creees));
    if (r.validees.length > 0) service.push(...ligne(`Remboursements validés par l’équipe : ${r.validees.length}.`, r.validees));
    if (r.refusees.length > 0) service.push(...ligne(`Remboursements refusés par l’équipe : ${r.refusees.length}.`, r.refusees));
    if (r.faites.length > 0) service.push(...ligne(`Remboursements faits dans Shopify par l’équipe : ${r.faites.length}.`, r.faites));
    if (r.simulees > 0) service.push(...ligne(`Fiches de remboursement en essai (rien n’est demandé à l’équipe) : ${r.simulees}.`));
  }
  if (g !== undefined) {
    if (g.confirmes.length > 0) service.push(...ligne(`Actions confirmées par l’équipe : ${g.confirmes.length}.`, g.confirmes));
    if (g.faits.length > 0) service.push(...ligne(`Actions faites : ${g.faits.length}.`, g.faits));
    if (g.refuses.length > 0) service.push(...ligne(`Actions refusées par l’équipe : ${g.refuses.length}.`, g.refuses));
    if (g.sansSuite.length > 0) service.push(...ligne(`Actions closes sans rien faire : ${g.sansSuite.length}.`, g.sansSuite));
    if (g.simules > 0) service.push(...ligne(`Actions préparées en essai (rien n’est fait) : ${g.simules}.`));
  }
  if (service.length === 0) service.push(...ligne('Rien sur cette période.'));

  const attente: LigneJournal[] = [
    ...(j.attenteFuturlog.length === 0 ? ligne('À Futurlog de répondre : aucune.') : ligne(
      `À Futurlog de répondre : ${nDemandes(j.attenteFuturlog.map((x) => x.dossierId))}, la plus ancienne depuis ${plusAncien(j.attenteFuturlog.map((x) => x.depuis))}. Sans réponse, le service relance Futurlog tous les 4 jours.`,
      j.attenteFuturlog.map((x) => x.dossierId),
    )),
    ...(j.attenteCliente.length === 0 ? ligne('À la cliente de répondre : aucune.') : ligne(
      `À la cliente de répondre : ${j.attenteCliente.length}, la plus ancienne depuis ${plusAncien(j.attenteCliente.map((x) => x.depuis))}.`,
      j.attenteCliente.map((x) => x.dossierId),
    )),
    // Tranche 3c : conversations du moteur (en ombre), par type, ancienneté du plus ancien. Une attente de Futurlog n'est jamais relancée (H10 c).
    ...((j.attentesConversation ?? []).length === 0 ? [] : ligne(`Suivi des conversations (en essai, rien n’est envoyé), en attente : ${(j.attentesConversation ?? [])
      .map((a) => `${LIBELLE_ATTENTE[a.attenteDe] ?? 'autre'} ${a.nombre}, la plus ancienne depuis ${a.plusAncienJours} jour${s(a.plusAncienJours)}`).join(' ; ')}.`)),
  ];

  const a = j.anomalies;
  const parType = new Map<string, number>();
  for (const t of a.alertes) parType.set(t, (parType.get(t) ?? 0) + 1);
  const anomalies: LigneJournal[] = [
    ...(a.alertes.length === 0 ? [] : ligne(`Alertes : ${a.alertes.length} (${[...parType].sort(([x], [y]) => x.localeCompare(y)).map(([t, n]) => `${LIBELLE_ALERTE[t] ?? 'autre'} ${n}`).join(', ')}).`)),
    ...(a.passagesEchec === 0 ? [] : ligne(`Tournées en échec : ${a.passagesEchec}.`)),
    ...(a.envoisEchec === 0 ? [] : ligne(`Réponses refusées à l’envoi (rien n’est parti) : ${a.envoisEchec}.`)),
    ...(a.envoisIncertains === 0 ? [] : ligne(`Réponses à l’envoi incertain, à vérifier dans Gmail : ${a.envoisIncertains}.`)),
    ...(a.ticketsEchec === 0 ? [] : ligne(`Réclamations Futurlog refusées : ${a.ticketsEchec}.`)),
    ...(a.ticketsIncertains === 0 ? [] : ligne(`Réclamations Futurlog incertaines, à vérifier : ${a.ticketsIncertains}.`)),
    ...(!o.present || a.sujetsCoupes.length === 0 ? [] : ligne(`Sujets en pause automatique, en ce moment : ${a.sujetsCoupes.map(o.nommer).join(', ')}.`)),
    ...(!o.present || g === undefined || g.incertains.length === 0 ? [] : ligne(`Actions à l’issue incertaine, à vérifier : ${g.incertains.length}.`, g.incertains)),
    ...(!o.present || g === undefined || g.echecs.length === 0 ? [] : ligne(`Actions en échec : ${g.echecs.length}.`, g.echecs)),
    ...(o.anomaliesEnPlus ?? []).flatMap((t) => ligne(t)),
  ];
  // Compté après toutes les autres lignes : une ligne omise ne disparaît jamais en silence.
  const omisesAvant = omises;
  if (omisesAvant > 0) anomalies.push({ texte: `Lignes omises car elles semblaient contenir une donnée de cliente : ${omisesAvant}.`, dossiers: [] });
  if (anomalies.length === 0) anomalies.push(...ligne('Aucune.'));

  // Titre tiré des lignes elles-mêmes (une écriture réelle existe ou non), jamais des seuls réglages : un changement de mode dans la fenêtre
  // laisse des lignes « A envoyé » et « Aurait envoyé » côte à côte.
  const aFait = j.reponses.some((r) => r.fait) || j.tickets.some((t) => t.fait);
  const aurait = j.reponses.some((r) => !r.fait) || j.tickets.some((t) => !t.fait);
  const titreService = aFait && !aurait ? 'Ce que le service a fait seul'
    : aFait ? 'Ce que le service a fait ou aurait fait seul'
      : observation || aurait ? 'Ce que le service aurait fait seul' : 'Ce que le service a fait seul';
  const sections: SectionJournal[] = [
    { cle: 'a_faire', titre: 'À faire par l’équipe', lignes: aFaire },
    { cle: 'service', titre: titreService, lignes: service },
    ...(o.present ? [{ cle: 'attente' as const, titre: 'Demandes en attente, en ce moment', lignes: attente }] : []),
    { cle: 'anomalies', titre: 'Anomalies', lignes: anomalies },
  ];
  // Le mode vient des réglages lus maintenant : il n'est dit que pour la période qui finit maintenant (jamais sur un jour passé), et il ne nie
  // jamais une écriture réelle de la fenêtre.
  const entete = [
    o.fenetre,
    ...(o.present && j.observation === 'observation' ? [aFait
      ? 'Mode observation en ce moment ; des réponses ou des réclamations sont pourtant parties sur cette période.'
      : 'Mode observation : le service n’envoie rien et n’ouvre aucune réclamation. Les lignes au conditionnel disent ce qu’il aurait fait.'] : []),
    ...(o.present && j.observation === 'illisible' ? ['Réglages illisibles : le rapport est écrit comme en mode observation.'] : []),
  ];
  return { entete, sections, omises: omisesAvant };
}

// Types d'attente d'une conversation (core/conversation.ts ATTENTES), pour l'équipe.
const LIBELLE_ATTENTE: Readonly<Record<string, string>> = { cliente: 'de la cliente', futurlog: 'de Futurlog', equipe: 'de l’équipe', evenement: 'd’un événement' };

// Noms des alertes pour l'équipe (types fermés de TYPES_ALERTE, store/schema.ts).
const LIBELLE_ALERTE: Readonly<Record<string, string>> = {
  disjoncteur_ouvert: 'sujet en pause automatique',
  disjoncteur_ouvert_manuel: 'sujet mis en pause',
  disjoncteur_ferme: 'sujet repris',
  passage_manquant: 'tournée manquante',
  controle_en_echec: 'contrôle en échec',
  envoi_en_attente: 'réponse en attente d’envoi',
  portail_futurlog_en_echec: 'lecture des tickets Futurlog en échec',
};

// --- Fenêtre « depuis le dernier rapport » (jobs/recapitulatif.ts) ---
// Repère gardé dans `parametres` : le début et la fin du dernier rapport produit. Une valeur illisible vaut « aucun repère ».
export const CLE_REPERE_RAPPORT = 'rapport_quotidien';
export const PLAFOND_FENETRE_JOURS = 10;

export function lireRepere(valeur: string | null | undefined): { debut: Date; fin: Date } | null {
  const m = /^(\S+)\|(\S+)$/.exec(valeur ?? '');
  if (m === null) return null;
  const debut = new Date(m[1]!);
  const fin = new Date(m[2]!);
  return Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime()) || debut > fin ? null : { debut, fin };
}

export const ecrireRepere = (f: { debut: Date; fin: Date }): string => `${f.debut.toISOString()}|${f.fin.toISOString()}`;

export async function lireRepereEnBase(db: Lecture): Promise<{ debut: Date; fin: Date } | null> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_REPERE_RAPPORT));
  return lireRepere(l?.valeur);
}
