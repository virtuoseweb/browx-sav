// COLIS-NON-RETIRE-1228 (demande 947) : « mon colis a été renvoyé à l'expéditeur, pouvez-vous me le renvoyer ? ». La réponse validée par Brow.X existe (T181), mais le routeur
// s'arrête avant elle : Futurlog ne rend plus une expédition repartie du point relais (`etat_non_relu`). Le relevé des retours, lui, porte le colis. Le CODE reconnaît ce retour
// et envoie T181 mot pour mot (version active), sans texte de l'IA. Module pur.
import { plier } from './route/texte.ts';
import { langueDetectee } from './route/lexiques.ts';
import { NON_RETIRE } from './route/non-retire.ts';
import { seulementCetteErreur } from './documents-ia.ts';
import type { CommandeLue, Entree } from './route/types.ts';

// Gardé avec la rédaction (`faits_cites`), jamais montré au rédacteur.
export const FAIT_NON_RETIRE = 'colis_non_retire';

// Le même n° de suivi à l'aller et au retour : le colis est reparti sans avoir été remis. Un retour fait par la cliente porte un autre n°.
const LIVRE = 90;
const MONDIAL_RELAY = /mondial\s*relay|^MRE/i;
export function retourNonRetire(
  retours: readonly { numeroSuivi: string | null; transporteur: string | null }[],
  expeditions: readonly { colis: readonly { numeroSuivi: string | null; codeEtat: number | null }[] }[],
): boolean {
  const aller = expeditions.flatMap((e) => e.colis);
  if (retours.length !== 1 || aller.length !== 1) return false; // un seul colis : plusieurs, une personne regarde
  const [r, a] = [retours[0]!, aller[0]!];
  return r.numeroSuivi !== null && r.numeroSuivi.trim() !== '' && r.numeroSuivi === a.numeroSuivi && a.codeEtat !== LIVRE && MONDIAL_RELAY.test(r.transporteur ?? '');
}

// COLIS-REVENU-1231 (demande 1002) : même preuve, le colis étant arrivé à l'entrepôt. Le transporteur le dit alors parfois « livré » : livré chez nous. Le retour est dans ce cas
// annoncé au plus tard ce jour-là ; annoncé après, le colis a pu être remis puis renvoyé : rien n'est dit. Un retour fait par la cliente porte un autre n°.
const RETOUR_ARRIVE: readonly (number | null)[] = [215, 300];
export function colisRevenuNonRemis(
  retours: readonly { numeroSuivi: string | null; etatCode: number | null; annonceLe: Date }[],
  expeditions: readonly { colis: readonly { numeroSuivi: string | null; codeEtat: number | null }[] }[],
  livreeVueLe: Date | null,
): boolean {
  const aller = expeditions.flatMap((e) => e.colis);
  if (retours.length !== 1 || aller.length !== 1) return false;
  const [r, a] = [retours[0]!, aller[0]!];
  if (!RETOUR_ARRIVE.includes(r.etatCode) || r.numeroSuivi === null || r.numeroSuivi.trim() === '' || r.numeroSuivi !== a.numeroSuivi) return false;
  if (livreeVueLe === null) return a.codeEtat !== LIVRE;
  return r.annonceLe.toISOString().slice(0, 10) <= livreeVueLe.toISOString().slice(0, 10);
}

// Tarifs de T181 : France seulement. Rien de déjà fait sur la commande, renvoi compris.
export const commandeAReexpedier = (c: Pick<CommandeLue, 'annulee' | 'remboursement' | 'retourExistant' | 'articleRembourse' | 'pays' | 'renvoi' | 'emailIdentique'> | undefined): boolean =>
  c !== undefined && c.emailIdentique && c.pays === 'FR' && !c.annulee && !c.remboursement && !c.retourExistant && !c.articleRembourse && c.renvoi !== true;

// T181 dit « n'ayant pas été retiré à temps » et demande de payer la réexpédition : jamais à une cliente qui met le retour sur le compte du transporteur, du point relais ou du
// colis (pas prévenue, point fermé, colis refusé ou abîmé, reparti trop tôt), ni à une question sur la cause. Une personne lit. Formes repliées (lettres doublées réduites à une).
const PAS_DE_SON_FAIT = /\b(?:notif\w*|averti\w*|prevenue?s?|preveni\w*|informe\w*|avis de|sans avis|jamais|aucun\w*|ferme\w*|refus\w*|endomag\w*|abim\w*|cas(?:e|es|ee|ees)|ouverts?|fautes?|er+eurs?|problemes?|seulement|deja reparti\w*|trop tot|avant (?:la fin|le delai|meme)|raisons?|pourquoi|complet|sature\w*|indisponible|introuvable|perdue?s?|mal gere\w*)\b/;
const INTENTIONS: readonly string[] = ['suivi_colis', 'point_relais', 'livre_non_recu'];
// Le message dit le colis non retiré ou reparti, en français, et rien d'autre. Un remboursement demandé est déjà un choix : T181 le redemanderait.
export function ditSeulementNonRetire(e: Pick<Entree, 'A' | 'B' | 'piecesJointes'>, texte: string, levees: readonly string[]): boolean {
  if (e.A == null || e.B == null || e.piecesJointes > 0) return false;
  if ([e.A, e.B].some((x) => x.mixed || x.instructionDetectee || !INTENTIONS.includes(x.intention))) return false;
  const replie = plier(texte);
  return langueDetectee(texte) === 'fr' && NON_RETIRE.some((m) => new RegExp(m.source, m.flags.replace('g', '')).test(replie)) && !PAS_DE_SON_FAIT.test(replie)
    && seulementCetteErreur(texte, levees);
}
