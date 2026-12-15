// Mots qui ont bloqué une question de précision (motif `veto_t9_vocabulaire`, core/route.ts, demande de Simon du 2026-12-15 : « on doit donc connaître
// précisément les mots qui l'ont bloqué »). Recalculés à l'affichage, avec la même règle que le routeur (core/route/lexiques.ts horsVocabulaire), sur le
// message gardé en base (fils_gardes) : jamais écrits dans `decisions` (le motif reste un code). Le texte est préparé comme au passage (jobs/entree.ts
// texteDuMessage : citation, pieds de messagerie, formulaire) et l'objet est lu comme le routeur (hors formulaire). Recalcul, pas relecture : un écart
// reste possible (prénom de la commande admis par le routeur, non connu ici ; message fusionné avec d'autres de l'unité).
import { estFormulaire } from '../../eval/extract.ts';
import { texteDuMessage } from '../../jobs/entree.ts';
import { horsVocabulaire, VOCABULAIRE_T9, VOCABULAIRE_T9_NUMERO } from '../../core/route/lexiques.ts';
import { plier } from '../../core/route/texte.ts';
import type { FilGmail } from '../../connectors/gmail.ts';

const PAR_NUMERO = new Set(['erreur_preparation', 'produit_defectueux']); // core/route.ts JOIGNABLES_PAR_NUMERO
const PREFIXES = /^\s*((re|tr|fwd?|aw|wg|r|rv)\s*:\s*)+/i;

export interface DecisionAExpliquer { motif: string; messageGmail: string; intentionA: string | null; intentionB: string | null }

// Mot tel qu'écrit par la cliente pour chaque jeton replié (« reçu » plutôt que « recu ») ; à défaut, le jeton.
function tels(texte: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const brut of texte.normalize('NFKC').match(/[\p{L}\p{N}#°º'’]+/gu) ?? []) {
    for (const j of plier(brut).split(' ').filter((x) => x !== '')) if (!m.has(j)) m.set(j, brut.toLocaleLowerCase('fr-FR'));
  }
  return m;
}

const LANGUES: Record<string, string> = { en: 'anglais', es: 'espagnol', it: 'italien', de: 'allemand', pt: 'portugais', nl: 'néerlandais' };
const MONTRES = 8;

// Phrase du « Pourquoi » d'une question de précision bloquée par les mots. null : motif sans mots à dire, ou message absent de la base.
export function phraseBlocage(d: DecisionAExpliquer & { langue?: string | null }, fil: FilGmail | undefined, boite: string): string | null {
  if (d.motif !== 'veto_t9_vocabulaire') return null;
  const langue = d.langue ?? 'fr';
  if (langue !== 'fr' && langue !== '') {
    return `Le service aurait demandé une précision, mais le message est en ${LANGUES[langue] ?? `langue « ${langue} »`} : cette question n’existe qu’en français, la demande vous revient.`;
  }
  const mots = motsBloquants(d, fil, boite);
  if (mots === null) return 'Le service aurait demandé une précision, mais des mots du message sont hors de sa liste. Le message n’est pas gardé en base : les mots ne peuvent pas être relus ici.';
  if (mots.length === 0) return 'Le service aurait demandé une précision, mais le message a été refusé par sa liste de mots. Le recalcul ne retrouve pas le mot en cause : à signaler à Simon.';
  const vus = mots.slice(0, MONTRES).map((m) => `« ${m} »`).join(', ');
  const reste = mots.length > MONTRES ? ` et ${mots.length - MONTRES} autre${mots.length - MONTRES > 1 ? 's' : ''}` : '';
  return `Le service aurait demandé une précision, mais ${mots.length > 1 ? 'ces mots du message sont' : 'ce mot du message est'} hors de sa liste : ${vus}${reste}. Il ne pose cette question que sur un message fait des seuls mots qu’il connaît.`;
}

// null : motif sans mots à dire, ou message absent de la base. [] : aucun mot hors liste retrouvé (le recalcul ne reproduit pas le blocage).
export function motsBloquants(d: DecisionAExpliquer, fil: FilGmail | undefined, boite: string): string[] | null {
  if (d.motif !== 'veto_t9_vocabulaire' || fil === undefined) return null;
  const m = fil.messages.find((x) => x.id === d.messageGmail);
  if (m === undefined) return null;
  const lu = texteDuMessage(m, boite);
  const objet = estFormulaire(m) ? '' : (m.objet ?? '').replace(PREFIXES, '').trim();
  const texte = [objet, lu.texte].filter((x) => x !== '').join('\n');
  const liste = [d.intentionA, d.intentionB].some((i) => i !== null && PAR_NUMERO.has(i)) ? VOCABULAIRE_T9_NUMERO : VOCABULAIRE_T9;
  const { refuses } = horsVocabulaire(texte, liste, [m.de?.nom ?? null]);
  const ecrits = tels(texte);
  return [...new Set(refuses.map((j) => ecrits.get(j) ?? j))];
}
