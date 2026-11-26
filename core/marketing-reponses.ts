// Réponses d'une cliente à un e-mail de campagne, reçues dans la boîte SAV (lot M3, Simon, 2026-11-26 ; docs/application.md §3 ter) : règles pures.
// Reconnaissance déterministe, HORS DU ROUTEUR : l'e-mail de campagne parti a un fil Gmail (rendu par messages.send, noté sur le destinataire) ; la
// réponse de la cliente arrive dans ce fil. jobs/marketing.ts relit les fils que le passage a vus changer et ne garde ici que les messages :
//  - de l'extérieur (ni la boîte, ni l'équipe), ni réponse automatique ni rebond, ni brouillon ;
//  - reçus après l'envoi.
// Le traitement SAV du fil ne change pas : aucune décision, aucun modèle, aucun envoi ne dépend de cette marque (information ajoutée seulement).
// Désinscription demandée en réponse : lexique court, déterministe, sur la partie ÉCRITE du message (citations retirées par l'appelant, et le pied de nos
// e-mails retiré ici : il contient « Pour ne plus les recevoir »). Français, anglais, espagnol ; aucune entrée étrangère n'est un mot français une fois
// repliée (AGENTS.md, leçons). « stop » ne compte qu'en premier mot ou seul sur sa ligne (« stop aux ruptures de stock » ne désinscrit pas).
// Choix assumé : une négation (« je ne veux pas me désinscrire ») désinscrit aussi ; une désinscription de trop coûte moins qu'une de manquée.
import { PHRASE_PIED } from './marketing.ts';

export interface MessageDuFil { id: string; le: number; deNous: boolean; automatique: boolean; brouillon: boolean }

// Messages de la cliente reçus après l'envoi (millisecondes), dans l'ordre du fil.
export function reponsesDeLaCliente<T extends MessageDuFil>(messages: readonly T[], envoyeLe: number): T[] {
  return messages.filter((m) => !m.brouillon && !m.deNous && !m.automatique && Number.isFinite(m.le) && m.le > envoyeLe);
}

const plier = (t: string): string => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’`]/g, '\'').replace(/[\t ]+/g, ' ');

// Lexique : chaque entrée est une expression complète (une alternative ne vaut que pour le jeton où elle est écrite).
export const LEXIQUE_DESINSCRIPTION: readonly RegExp[] = [
  // Français
  /\bdesinscri(?:re|s|t|vez|vais|ption)\b/,
  /\bdesabonn(?:er|ez|e|ement)\b/,
  /\bne (?:(?:veux|souhaite|desire|voudrais|souhaiterais) )?plus (?:les |vos |ces |aucun )?(?:recevoir|e-?mails?|mails?|newsletters?)\b/,
  /\bne (?:m'envoyez|m'ecrivez) plus\b/,
  /\bne plus (?:m'envoyer|m'ecrire)\b/,
  /\b(?:retirez|supprimez|enlevez|rayez)[- ]moi\b/,
  // Anglais
  /\bunsubscribe\b/,
  /\bopt[- ]?out\b/,
  /\bremove me\b/,
  /\bstop (?:sending|emailing)\b/,
  /\bno more (?:e-?mails?|newsletters?)\b/,
  // Espagnol
  /\bdar(?:me|se)? de baja\b/,
  /\bcancelar (?:la |mi )?suscripcion\b/,
  /\bno (?:quiero|deseo) recibir\b/,
  /\bno me (?:envien|manden|escriban) mas\b/,
];

// Le pied ajouté par le service à chaque e-mail de campagne (core/marketing.ts corpsAvecPied), retiré s'il est recopié sans marque de citation.
const PIED = plier(PHRASE_PIED);

export function demandeDesinscription(ecrit: string): boolean {
  const t = plier(ecrit).split(PIED).join(' ');
  const lignes = t.split(/\r?\n/).map((l) => l.trim().replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, ''));
  const premiere = lignes.find((l) => l !== '') ?? '';
  if (/^stop\b/.test(premiere) || lignes.includes('stop')) return true;
  return LEXIQUE_DESINSCRIPTION.some((r) => r.test(t));
}
