// Conversations aux rangs 2 et suivants (lot 3, tranche 3c, migration 0044) : seul module d'accès aux tables conversations et etapes_conversation.
// Règles pures dans core/conversation.ts. Le passage réel n'écrit aucune ligne ; les écritures viennent du job d'échéance (jobs/echeances.ts, non
// branché), du gel et du retour au service (store/reglages.ts prendreLaMain, rendreAuService : en production, depuis l'application) et des tests. Jamais un texte de cliente.
import { and, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { CONVERSATION_INITIALE, conversationLue, DELAIS_DEFAUT, geler, rendreAuService as rendreEtat } from '../core/conversation.ts';
import type { AttenteDe, Delais, EtatConversation, FinAttente, LectureReponse } from '../core/conversation.ts';
import type { Db } from './db.ts';
import { dossiers, dossiersFils, fils, parametres, tickets } from './schema.ts';
import { conversations, etapesConversation } from './schema-conversations.ts';

type Lecteur = Pick<Db, 'select'>;
type Ecrivain = Pick<Db, 'select' | 'insert' | 'update'>;

// Réglages du registre (h9/catalogue.json : relance_delai_jours_ouvres, cloture_apres_relance_jours_ouvres, fin_attente_sans_reponse), lus dans
// `parametres` ; absents ou illisibles : valeurs par défaut du registre (4, 4, « clore »). Aucun écran ne les règle encore (suite REGLAGES-DELAIS-3C).
export const CLES_DELAIS = { relance: 'relance_delai_jours_ouvres', cloture: 'cloture_apres_relance_jours_ouvres', fin: 'fin_attente_sans_reponse' } as const;
export function delaisDeValeurs(v: (cle: string) => string | null): Delais {
  const jours = (brute: string | null, defaut: number): number => (brute !== null && /^\d{1,2}$/.test(brute) && Number(brute) >= 1 && Number(brute) <= 30 ? Number(brute) : defaut);
  const fin = v(CLES_DELAIS.fin);
  return {
    relance: jours(v(CLES_DELAIS.relance), DELAIS_DEFAUT.relance),
    cloture: jours(v(CLES_DELAIS.cloture), DELAIS_DEFAUT.cloture),
    fin: fin === 'clore' || fin === 'equipe' ? fin as FinAttente : DELAIS_DEFAUT.fin,
  };
}
export async function lireDelais(db: Lecteur): Promise<Delais> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, Object.values(CLES_DELAIS)));
  return delaisDeValeurs((cle) => lignes.find((l) => l.cle === cle)?.valeur ?? null);
}

export interface ConversationLue { dossierId: number; etat: EtatConversation; version: number }

const colonnes = {
  dossierId: conversations.dossierId, etape: conversations.etape, attenteDe: conversations.attenteDe, modeleAttendu: conversations.modeleAttendu,
  demandeLe: conversations.demandeLe, echeanceLe: conversations.echeanceLe, relances: conversations.relances, gelee: conversations.gelee, version: conversations.version,
  reclamationDepuis: conversations.reclamationDepuis,
};
type Ligne = { dossierId: number; etape: string; attenteDe: string; modeleAttendu: string | null; demandeLe: Date | null; echeanceLe: Date | null; relances: number; gelee: boolean; version: number; reclamationDepuis: Date | null };
function deLigne(l: Ligne): ConversationLue | null {
  const etat = conversationLue({
    etape: l.etape, attenteDe: l.attenteDe, modeleAttendu: l.modeleAttendu, demandeLe: l.demandeLe?.toISOString() ?? null,
    echeanceLe: l.echeanceLe?.toISOString() ?? null, relances: l.relances, gelee: l.gelee, reclamationDepuis: l.reclamationDepuis?.toISOString() ?? null,
  });
  return etat === null ? null : { dossierId: l.dossierId, etat, version: l.version };
}

export async function lireConversation(db: Lecteur, dossierId: number): Promise<ConversationLue | null> {
  const [l] = await db.select(colonnes).from(conversations).where(eq(conversations.dossierId, dossierId));
  return l === undefined ? null : deLigne(l);
}
// Même lecture, ligne verrouillée jusqu'à la fin de la transaction (gel et retour : jamais une écriture perdue face au job d'échéance).
async function lireConversationVerrouillee(tx: Lecteur, dossierId: number): Promise<ConversationLue | null> {
  const [l] = await tx.select(colonnes).from(conversations).where(eq(conversations.dossierId, dossierId)).for('update');
  return l === undefined ? null : deLigne(l);
}

const valeurs = (e: EtatConversation) => ({
  etape: e.etape, attenteDe: e.attenteDe, modeleAttendu: e.modeleAttendu, demandeLe: e.demandeLe === null ? null : new Date(e.demandeLe),
  echeanceLe: e.echeanceLe === null ? null : new Date(e.echeanceLe), relances: e.relances, gelee: e.gelee,
  reclamationDepuis: e.reclamationDepuis === null ? null : new Date(e.reclamationDepuis),
});

// Écrit l'état sous verrou optimiste : `versionAttendue` null = la conversation ne doit pas exister ; sinon la version lue. Faux : quelqu'un a écrit entre
// la lecture et l'écriture (rien n'est écrit, l'appelant relit).
export async function poserConversation(db: Ecrivain, dossierId: number, etat: EtatConversation, versionAttendue: number | null): Promise<boolean> {
  if (versionAttendue === null) {
    const r = await db.insert(conversations).values({ dossierId, ...valeurs(etat) }).onConflictDoNothing({ target: conversations.dossierId }).returning({ id: conversations.id });
    return r.length === 1;
  }
  const r = await db.update(conversations).set({ ...valeurs(etat), version: sql`${conversations.version} + 1`, majLe: sql`now()` })
    .where(and(eq(conversations.dossierId, dossierId), eq(conversations.version, versionAttendue))).returning({ id: conversations.id });
  return r.length === 1;
}

export interface LigneEtape {
  dossierId: number;
  evenement: string; // core/conversation.ts cleEvenement
  source: 'moteur' | 'echeance' | 'equipe' | 'evenement';
  etapeAvant: string;
  etapeApres: string;
  codeModele: string | null;
  lecture?: LectureReponse | null;
  issue: 'prevu' | 'envoye' | 'annule' | 'equipe' | 'clos' | 'gele' | 'rendu';
  versionMoteur: string;
}
// Journal en ajout seul ; unicité (dossier_id, evenement). Faux : l'événement a déjà son issue (jamais deux lignes, donc jamais deux e-mails, sur un même événement).
export async function journaliserEtape(db: Pick<Db, 'insert'>, l: LigneEtape): Promise<boolean> {
  const r = await db.insert(etapesConversation).values({ ...l, lecture: l.lecture ?? null })
    .onConflictDoNothing({ target: [etapesConversation.dossierId, etapesConversation.evenement] }).returning({ id: etapesConversation.id });
  return r.length === 1;
}

// Échéances dues (dossier ouvert) : attente de la cliente seulement (H10 c : une attente de Futurlog n'a jamais d'échéance, CHECK de 0044 ; filtrée ici aussi).
// Une conversation gelée n'a jamais d'échéance (CHECK conversations_gel).
export async function echeancesDues(db: Lecteur, maintenant: Date): Promise<ConversationLue[]> {
  const l = await db.select(colonnes).from(conversations).innerJoin(dossiers, eq(dossiers.id, conversations.dossierId))
    .where(and(isNotNull(conversations.echeanceLe), lte(conversations.echeanceLe, maintenant), eq(conversations.attenteDe, 'cliente'),
      sql`${dossiers.closLe} is null`));
  return l.map(deLigne).filter((x): x is ConversationLue => x !== null);
}

// Gel par dossier (prise de main) et retour au service : dans la transaction de store/reglages.ts. Sans conversation : une ligne gelée est créée (une
// conversation qui naîtrait ensuite reste gelée jusqu'au retour). Ligne lue sous verrou (le job d'échéance la verrouille aussi) ; une écriture refusée
// lève une erreur et annule toute la prise de main ou tout le retour (jamais « pris » avec une conversation non gelée).
export async function gelerDossier(tx: Ecrivain, dossierId: number): Promise<void> {
  // Deux essais : une conversation créée au même instant par une autre transaction (insertion en conflit) est relue sous verrou, puis gelée.
  for (let essai = 0; essai < 2; essai++) {
    const c = await lireConversationVerrouillee(tx, dossierId);
    if (c !== null && c.etat.gelee) return;
    if (c === null ? await poserConversation(tx, dossierId, geler(CONVERSATION_INITIALE), null) : await poserConversation(tx, dossierId, geler(c.etat), c.version)) return;
  }
  throw new Error('conversation modifiée pendant la prise de main : rien n\'est pris, réessayer');
}
// Le gel est par dossier (G7) : tant qu'un autre fil du dossier est tenu par l'équipe (HUMAIN), la conversation reste gelée. Appelé après que le fil
// rendu a quitté HUMAIN, dans la même transaction.
export async function rendreDossier(tx: Ecrivain, dossierId: number): Promise<void> {
  const c = await lireConversationVerrouillee(tx, dossierId);
  if (c === null || !c.etat.gelee) return;
  const [autre] = await tx.select({ id: fils.id }).from(fils).innerJoin(dossiersFils, eq(dossiersFils.filId, fils.id))
    .where(and(eq(dossiersFils.dossierId, dossierId), eq(fils.etat, 'HUMAIN'))).limit(1);
  if (autre !== undefined) return;
  if (!(await poserConversation(tx, dossierId, rendreEtat(c.etat), c.version))) throw new Error('conversation modifiée pendant le retour au service : réessayer');
}

// Dossiers en attente, par type, avec leur ancienneté (H10 c : une attente de Futurlog est suivie, jamais relancée ni close sur la durée). Sources, dossiers
// ouverts seulement : conversations avec une attente (une réclamation ouverte compte en attente de Futurlog depuis son ouverture, même sous une question
// à la cliente), et réclamations Futurlog créées (tickets `cree`), qui existent avant toute conversation.
// `source` : la conversation (tranche 3c, en ombre aujourd'hui) ou une réclamation Futurlog créée (tickets `cree`).
export interface DossierEnAttente { dossierId: number; attenteDe: Exclude<AttenteDe, 'aucune'>; depuis: Date; gelee: boolean; source: 'conversation' | 'ticket' }
export async function dossiersEnAttente(db: Lecteur): Promise<DossierEnAttente[]> {
  const lues = await db.select({ dossierId: conversations.dossierId, attenteDe: conversations.attenteDe, depuis: conversations.demandeLe, gelee: conversations.gelee,
    reclamationDepuis: conversations.reclamationDepuis })
    .from(conversations).innerJoin(dossiers, eq(dossiers.id, conversations.dossierId))
    .where(and(sql`${dossiers.closLe} is null`, sql`(${conversations.attenteDe} <> 'aucune' or ${conversations.reclamationDepuis} is not null)`));
  const conv = lues.flatMap((c) => [
    ...(c.attenteDe !== 'aucune' && c.attenteDe !== 'futurlog' ? [{ dossierId: c.dossierId, attenteDe: c.attenteDe, depuis: c.depuis!, gelee: c.gelee }] : []),
    ...(c.reclamationDepuis !== null ? [{ dossierId: c.dossierId, attenteDe: 'futurlog', depuis: c.reclamationDepuis, gelee: c.gelee }] : []),
  ]);
  const tic = await db.select({ dossierId: tickets.dossierId, depuis: sql<Date>`min(${tickets.creeLe})`.mapWith((v: string | Date) => new Date(v)) })
    .from(tickets).innerJoin(dossiers, eq(dossiers.id, tickets.dossierId))
    .where(and(eq(tickets.statut, 'cree'), sql`${dossiers.closLe} is null`)).groupBy(tickets.dossierId);
  const vus = new Set(conv.filter((c) => c.attenteDe === 'futurlog').map((c) => c.dossierId)); // une réclamation déjà vue par la conversation n'est pas comptée deux fois
  return [
    ...conv.map((c) => ({ dossierId: c.dossierId, attenteDe: c.attenteDe as DossierEnAttente['attenteDe'], depuis: c.depuis, gelee: c.gelee, source: 'conversation' as const })),
    ...tic.filter((t) => t.dossierId !== null && !vus.has(t.dossierId)).map((t) => ({ dossierId: t.dossierId!, attenteDe: 'futurlog' as const, depuis: t.depuis, gelee: false, source: 'ticket' as const })),
  ].sort((a, b) => a.depuis.getTime() - b.depuis.getTime() || a.dossierId - b.dossierId);
}

// Regroupement pour le rapport et la vue : nombre par type et ancienneté du plus ancien, en jours entiers.
export function attentesParType(l: readonly DossierEnAttente[], maintenant: Date): { attenteDe: DossierEnAttente['attenteDe']; nombre: number; plusAncienJours: number }[] {
  const par = new Map<DossierEnAttente['attenteDe'], { nombre: number; plusAncien: number }>();
  for (const d of l) {
    const x = par.get(d.attenteDe) ?? { nombre: 0, plusAncien: maintenant.getTime() };
    par.set(d.attenteDe, { nombre: x.nombre + 1, plusAncien: Math.min(x.plusAncien, d.depuis.getTime()) });
  }
  return [...par].map(([attenteDe, x]) => ({ attenteDe, nombre: x.nombre, plusAncienJours: Math.floor((maintenant.getTime() - x.plusAncien) / 86_400_000) }))
    .sort((a, b) => a.attenteDe.localeCompare(b.attenteDe));
}
