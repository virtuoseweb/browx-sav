// Fusion de deux modèles en UN message (directive de Simon du 2026-11-23 : « on peut fusionner 2 modèles (nouveau modèle qui pose les 2 questions pour
// débloquer on le fait) » ; « s'est juste que s'est traité du même coup en 1 seul message »). Pur : deux rendus de modèles Brow.X (core/modeles.ts
// rendreMessage) donnent un seul corps : la salutation du premier, le corps de chacun (sans salutation, sans formule de fin, sans signature), une seule
// formule de fin et une seule signature (celles du second). Aucun mot ajouté : chaque phrase vient d'un modèle écrit par Brow.X. En ombre : le
// routeur ne fait que tracer les deux codes (Diagnostic.fusion) ; l'envoi composé n'existe pas tant que `suite_envoi` reste fermé.
// Décision de Simon du 2026-12-01 (point 21, « le service traite les deux demandes dans la même réponse ») : la route calculée est la réponse fusionnée
// (`sortieFusionnee`) ; le rendu composé à l'envoi reste à brancher (FUSION-ENVOI-COMPOSE : jobs/brouillons.ts ne rend qu'un code).
import { SIGNATURE_MODELE } from './modeles.ts';
import type { Sortie } from './route/types.ts';

const SALUTATION = /^(?:bonjour|bonsoir|hello|hi|hola|buongiorno|guten tag)\b/i;
// Formule de fin : paragraphe court sans question, qui ne fait que saluer (« À très bientôt, », « Belle journée à vous ✨ », « Merci pour votre patience »).
const FIN = /^(?:a tres bientot|à très bientôt|a bientot|à bientôt|belle journee|belle journée|bien cordialement|cordialement|merci pour votre (?:patience|confiance)|nous vous remercions)/i;

export interface Parties { salutation: string | null; corps: string[]; fin: string[] }

export function decouper(corps: string): Parties {
  const paras = corps.replace(/\r\n/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter((p) => p !== '');
  const salutation = paras.length > 0 && SALUTATION.test(paras[0]!) && paras[0]!.length <= 60 ? paras[0]! : null;
  const reste = salutation === null ? paras : paras.slice(1);
  let k = reste.length;
  if (k > 0 && reste[k - 1]!.includes(SIGNATURE_MODELE)) k -= 1;
  while (k > 0 && FIN.test(reste[k - 1]!) && reste[k - 1]!.length <= 160 && !reste[k - 1]!.includes('?')) k -= 1;
  return { salutation, corps: reste.slice(0, k), fin: reste.slice(k) };
}

// Le corps composé, ou null si l'un des deux n'est pas un modèle signé (jamais une fusion d'un texte qui n'est pas de Brow.X).
export function composerMessage(premier: string, second: string): string | null {
  if (!premier.includes(SIGNATURE_MODELE) || !second.includes(SIGNATURE_MODELE)) return null;
  const a = decouper(premier);
  const b = decouper(second);
  if (a.corps.length === 0 || b.corps.length === 0) return null;
  // Un paragraphe du second déjà dit par le premier (« Merci pour votre message. ») n'est pas répété.
  const vus = new Set(a.corps.map((p) => p.toLowerCase()));
  const corpsB = b.corps.filter((p) => !vus.has(p.toLowerCase()));
  const fin = b.fin.length > 0 ? b.fin : a.fin;
  return [...(a.salutation === null ? [] : [a.salutation]), ...a.corps, ...corpsB, ...fin].join('\n\n');
}

// Sortie d'un message à deux vraies demandes (core/route.ts router) : `exception` est la sortie `fusion_deux_demandes` du routeur (diagnostic et motif),
// `a` et `b` les deux demandes routées seules (admissibles : un modèle, aucune action, aucune urgence, aucune variante). La route, le modèle, le premier code et
// le prénom sont ceux de la première demande ; les deux codes et les motifs de chaque demande restent au diagnostic (`fusion`, trace de concordance). Route du
// jour : la réponse fusionnée seulement quand `suiteOuverte` (suite_envoi) et que les deux demandes envoient aujourd'hui ; sinon l'exception, comme toute
// sortie de la suite en ombre. Envoi au plus tôt : le plus tardif des deux. Pure.
export function sortieFusionnee(exception: Sortie, a: Sortie, b: Sortie, suiteOuverte: boolean): Sortie {
  const jour = suiteOuverte && a.routeAujourdhui !== 'exception' && b.routeAujourdhui !== 'exception' ? a.routeAujourdhui : 'exception';
  const tard = a.envoiAuPlusTot === null || b.envoiAuPlusTot === null ? (a.envoiAuPlusTot ?? b.envoiAuPlusTot)
    : new Date(a.envoiAuPlusTot) > new Date(b.envoiAuPlusTot) ? a.envoiAuPlusTot : b.envoiAuPlusTot;
  const suite = exception.diagnostic.suite;
  return {
    ...a, routeAujourdhui: jour, actions: [], urgente: false, variante: null, envoiAuPlusTot: tard, motif: exception.motif, regle: exception.regle,
    diagnostic: { ...exception.diagnostic, ...(suite === undefined ? {} : { suite: { ...suite, issue: 'traitee' as const } }) },
  };
}
