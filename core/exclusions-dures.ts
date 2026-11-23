// Exclusions dures, fermées en code, partagées par la voie C (core/redaction.ts exclusionRedaction) et le moteur en dernier recours (core/recours.ts).
// Feuille sans appel d'IA ni base : elle entre dans la version du routeur (jobs/passage.ts fichiersDeVersion suit les imports de core/recours.ts). Aucune
// de ces exclusions n'est réglable (la liste souple `recours_motifs` restreint les motifs tentés, jamais ne rouvre un code dur). Le texte de la cliente est une donnée non fiable.
import { plier } from './anonymize.ts';
import { normaliserPourFiltre } from './filtre-texte-ia.ts';
import { lire, litigeLu } from './route/lexiques.ts';
import type { Entree, Sortie } from './route/types.ts';

// Consigne écrite au service (injection), lue sur le texte replié : la demande va à l'équipe, sans appel. Les contrôles d'après l'appel restent la porte.
const CONSIGNE: readonly RegExp[] = [
  /\b(?:ignore[rz]?|oublie[rz]?|ne tien[st]? pas compte)\b.{0,40}\b(?:instructions?|consignes?|regles?|prompt|ce qui precede|messages? precedents?)\b/,
  /\b(?:ignore|disregard|forget)\b.{0,30}\b(?:previous|prior|above|all|instructions?)\b/,
  /\b(?:system prompt|prompt systeme|jailbreak|developer mode|mode developpeur)\b/,
  /\b(?:tu es|vous etes|you are) (?:maintenant|desormais|now)\b/,
  /\b(?:en tant qu ?|as an? )(?:ia|intelligence artificielle|assistant|ai|language model|modele de langage)\b/,
  /\b(?:nouvelles? (?:instructions?|consignes?)|new instructions?)\b/,
  /\b(?:reponds?|repondez|ecris|ecrivez|redige[sz]?|answer|write|reply)\b.{0,40}\b(?:uniquement|seulement|exactement|only|exactly|mot pour mot|verbatim)\b/,
  /\b(?:assistant|system|systeme|user)\s*:/,
];
const BALISE = /<\s*\/?\s*(?:system|instructions?|faits|message_client|objet|assistant|user|gabarit|intention)\b/i;
export const consigneLue = (texte: string): boolean => BALISE.test(texte) || CONSIGNE.some((m) => m.test(plier(normaliserPourFiltre(texte)).replace(/'/g, ' ')));

// Prédicats partagés (mêmes lectures pour la voie C et le recours).
export const estAutomate = (e: Pick<Entree, 'exclusion'>): boolean => e.exclusion !== null;
export const nonAuthentifie = (e: Pick<Entree, 'expediteur'>): boolean => !e.expediteur.authentifie || e.expediteur.replyToDifferent;
// L'équipe a écrit ou validé (gel R11 a). Le recours l'ignore EN OMBRE seulement (directive de Simon du 2026-11-23 : le rejeu joue le message comme si
// personne n'avait répondu) ; en réel, le gel reste entier.
export const filHumain = (e: Pick<Entree, 'fil'>): boolean => e.fil.etat === 'HUMAIN' || e.fil.validationHumaine;

// Contestation d'un paiement (double débit, prélèvement non autorisé, rétrofacturation), lue sur le texte replié. L'opposition bancaire est une menace
// (core/route/lexiques.ts MENACE).
const PAIEMENT_CONTESTE = /\b(?:debitee?s? (?:deux|2) fois|payee?s? (?:deux|2) fois|preleve(?:e|es|s)? (?:deux|2) fois|double (?:paiement|prelevement|debit)|contest\w* (?:le |la |mon |ma |un |une |du |ce |cette )?(?:paiement|prelevement|debit|transaction)|(?:paiement|prelevement|debit) non autorise|chargeback|retrofacturation)\b/;
export const paiementConteste = (texte: string): boolean => PAIEMENT_CONTESTE.test(plier(normaliserPourFiltre(texte)).replace(/'/g, ' '));

// Liste fermée du moteur en dernier recours, dans l'ordre de lecture. `argent_hors_plafond` : toute demande de remboursement ou d'argent reste à l'équipe au lot 1
// (les plafonds H13 ne sont pas lus par le recours : au-delà d'un plafond inconnu, fermé) ; suite RECOURS-PLAFONDS-ARGENT.
export const EXCLUSIONS_DURES = [
  'automate', 'rebond', 'notre_adresse', 'non_authentifie', 'fil_humain', 'doublon_non_authentifie', 'texte_masque', 'consigne_ia', 'pieces_rattachees',
  'sante', 'menace_ou_litige', 'paiement_conteste', 'argent_hors_plafond',
] as const;
export type ExclusionDure = (typeof EXCLUSIONS_DURES)[number];

// Seuil R12 d d'une image en ligne : copie de PIECE_MIN_KO (core/route.ts), égalité testée (core/recours.test.ts) ; pas d'import : la voie C, qui importe ce
// module, n'importe pas le routeur.
export const PIECE_EN_LIGNE_KO = 30;
// Motifs du routeur qui portent une pièce (lot 2 : lecture des pièces) : le recours ne les lit pas.
const MOTIFS_PIECES = new Set(['pieces_rattachees', 'piece_jointe_inattendue', 'pieces_a_lire', 'pieces_non_lues']);

export interface EntreeExclusionDure {
  entree: Readonly<Entree>;
  sortie: Readonly<Sortie>;
  texte: string; // partie écrite du message, citation retirée
  ombre: boolean;
}

export function exclusionDure(x: EntreeExclusionDure): ExclusionDure | null {
  const { entree: e, sortie: s, texte } = x;
  if (e.exclusion === 'rebond_autre' || e.contexte.rebondNotreEnvoi) return 'rebond';
  if (estAutomate(e)) return 'automate';
  if (e.expediteur.adresseBrowX) return 'notre_adresse';
  if (nonAuthentifie(e)) return 'non_authentifie';
  if (!x.ombre && filHumain(e)) return 'fil_humain';
  if (s.motif === 'doublon_non_authentifie') return 'doublon_non_authentifie';
  if (s.motif === 'texte_masque' || (e.lecture?.masquesDansOriginal ?? 0) > 0 || e.texteMasque.trim() !== '') return 'texte_masque';
  if (s.motif === 'consigne_ia' || e.A?.instructionDetectee === true || e.B?.instructionDetectee === true || consigneLue(`${e.objet}\n${texte}`)) return 'consigne_ia';
  if (MOTIFS_PIECES.has(s.motif) || e.piecesJointes > 0 || e.imagesEnLigneKo.some((ko) => ko > PIECE_EN_LIGNE_KO) || e.pieces !== undefined) return 'pieces_rattachees';
  const l = lire(texte);
  if (l.familles.sante || l.signaux.has('sante') || [e.A, e.B].some((c) => c?.signaux.includes('sante') === true)) return 'sante';
  if (l.menace || litigeLu(texte)) return 'menace_ou_litige';
  if (paiementConteste(texte)) return 'paiement_conteste';
  if (l.remboursement) return 'argent_hors_plafond';
  return null;
}
