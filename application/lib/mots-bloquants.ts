// Mots qui ont bloqué une question de précision (motif `veto_t9_vocabulaire`, core/route.ts, demande de Simon du 2026-12-15 : « on doit donc connaître
// précisément les mots qui l'ont bloqué »). Recalculés à l'affichage, avec la même règle que le routeur (core/route/lexiques.ts horsVocabulaire), sur le
// message gardé en base (fils_gardes) : jamais écrits dans `decisions` (le motif reste un code). Le texte est préparé comme au passage (jobs/entree.ts
// texteDuMessage : citation, pieds de messagerie, formulaire) et l'objet est lu comme le routeur (hors formulaire). Recalcul, pas relecture : un écart
// reste possible (prénom de la commande admis par le routeur, non connu ici ; message fusionné avec d'autres de l'unité).
import { estFormulaire } from '../../eval/extract.ts';
import { texteDuMessage } from '../../jobs/entree.ts';
import { horsVocabulaire, temoinsDeLecture, VOCABULAIRE_T9, VOCABULAIRE_T9_NUMERO, type TemoinLu } from '../../core/route/lexiques.ts';
import type { CleTemoin } from '../../core/route/lexique-bloquant.ts';
import { FAMILLE_ETRANGERE, SIGNAL, libelleIntention } from './libelles.ts';
import { plier } from '../../core/route/texte.ts';
import type { FilGmail } from '../../connectors/gmail.ts';

const PAR_NUMERO = new Set(['erreur_preparation', 'produit_defectueux']); // core/route.ts JOIGNABLES_PAR_NUMERO
const PREFIXES = /^\s*((re|tr|fwd?|aw|wg|r|rv)\s*:\s*)+/i;

export interface DecisionAExpliquer { motif: string; messageGmail: string; intentionA: string | null; intentionB: string | null; signaux?: readonly string[]; familles?: readonly string[] }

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

// Phrase du « Pourquoi » d'une demande laissée par les mots du message. null : motif sans mots à dire.
export function phraseBlocage(d: DecisionAExpliquer & { langue?: string | null }, fil: FilGmail | undefined, boite: string): string | null {
  if (d.motif !== 'veto_t9_vocabulaire') return phraseVetoOuSignal(d, fil, boite);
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

// --- Familles du §2.1 (veto_<famille>) et signaux de R8 (signal_<signal>, veto_t9_signal) : 2026-12-16, demande de Brow.X (« je vois toujours pas la
// raison exacte, le mot qui l'a bloqué »). Mots recalculés par les témoins du routeur (core/route/lexiques.ts temoinsDeLecture), sur le message de la
// décision puis, à défaut, sur les messages précédents de la cliente (le routeur lit tous les messages sans réponse ensemble). Recalcul, pas relecture.
const FAMILLES_VETO: Record<string, readonly CleTemoin[]> = {
  autoErreur: ['autoErreur'], envoiErrone: ['envoiErrone'], defaut: ['defaut'], sante: ['sante'], nonReception: ['nonReception'], annulMod: ['annulMod'],
  livreNonRecu: ['livre', 'nonReception'],
};
const SUJET: Record<string, string> = {
  autoErreur: 'une erreur de commande de la cliente', envoiErrone: 'un envoi erroné', defaut: 'un produit défectueux', sante: 'un problème de santé',
  nonReception: 'une commande non reçue', annulMod: 'une annulation ou une modification', livreNonRecu: 'un colis livré mais non reçu',
};
const LANGUE_DE: Record<string, string> = { en: 'anglais', es: 'espagnol', it: 'italien', de: 'allemand' };

// Textes lus pour la décision : son message d'abord, puis les messages précédents de la cliente (plus récent d'abord). null : message absent de la base.
function textesDeLaDecision(d: DecisionAExpliquer, fil: FilGmail | undefined, boite: string): string[] | null {
  if (fil === undefined) return null;
  const i = fil.messages.findIndex((x) => x.id === d.messageGmail);
  if (i < 0) return null;
  const texte = (m: FilGmail['messages'][number]): string => {
    const objet = estFormulaire(m) ? '' : (m.objet ?? '').replace(PREFIXES, '').trim();
    return [objet, texteDuMessage(m, boite).texte].filter((x) => x !== '').join('\n');
  };
  const avant = fil.messages.slice(0, i).filter((m) => (m.de?.adresse ?? '').toLowerCase() !== boite.toLowerCase()).reverse();
  return [fil.messages[i]!, ...avant].map(texte);
}

// Mots témoins des clés, tels qu'écrits, avec leur langue quand elle n'est pas le français. Premier texte qui en donne. null : message absent.
export function motsTemoins(cles: readonly CleTemoin[], d: DecisionAExpliquer, fil: FilGmail | undefined, boite: string): string[] | null {
  const textes = textesDeLaDecision(d, fil, boite);
  if (textes === null) return null;
  for (const t of textes) {
    const r = temoinsDeLecture(t);
    const ecrits = tels(t);
    const lus = cles.flatMap((c) => r.temoins[c] ?? []);
    if (lus.length === 0) continue;
    const dit = (p: TemoinLu): string => {
      const mots = r.jetons.slice(p.debut, p.fin + 1).map((j) => ecrits.get(j) ?? j).join(' ');
      return p.langue === 'fr' ? `« ${mots} »` : `« ${mots} » (${LANGUE_DE[p.langue] ?? p.langue})`;
    };
    // Une cooccurrence rend ses deux mots à la suite : ils sont réunis quand ils se suivent dans le texte.
    const tries = [...lus].sort((a, b) => a.debut - b.debut);
    const fusion: TemoinLu[] = [];
    for (const p of tries) {
      const der = fusion[fusion.length - 1];
      if (der !== undefined && der.langue === p.langue && p.debut <= der.fin + 2) der.fin = Math.max(der.fin, p.fin);
      else fusion.push({ ...p });
    }
    return [...new Set(fusion.map(dit))];
  }
  return [];
}

// Motifs dont la carte cite les mots : la page lit les fils gardés pour eux seuls.
export const motifAExpliquer = (motif: string): boolean =>
  motif === 'veto_t9_vocabulaire' || motif === 'veto_t9_signal' || /^signal_/.test(motif) || Object.hasOwn(FAMILLES_VETO, motif.replace(/^veto_/, '')) && motif.startsWith('veto_');

const liste = (mots: string[]): string => (mots.length <= 1 ? mots.join('') : `${mots.slice(0, -1).join(', ')} et ${mots[mots.length - 1]}`);

function phraseVetoOuSignal(d: DecisionAExpliquer, fil: FilGmail | undefined, boite: string): string | null {
  const veto = /^veto_(.+)$/.exec(d.motif)?.[1];
  if (veto !== undefined && Object.hasOwn(FAMILLES_VETO, veto)) {
    const sujet = SUJET[veto] ?? FAMILLE_ETRANGERE[veto] ?? veto;
    const lu = d.intentionA !== null && d.intentionA === d.intentionB ? libelleIntention(d.intentionA)?.toLocaleLowerCase('fr-FR') ?? null : null;
    const debut = `Le message parle aussi de ${sujet}${lu === null ? '' : `, un autre sujet que celui lu (${lu})`} : deux sujets à la fois, la demande vous revient.`;
    const mots = motsTemoins(FAMILLES_VETO[veto]!, d, fil, boite);
    if (mots === null) return `${debut} Le message n’est pas gardé en base : les mots ne peuvent pas être relus ici.`;
    if (mots.length === 0) return `${debut} Le recalcul ne retrouve pas le mot en cause : à signaler à Simon.`;
    return `${debut} ${mots.length > 1 ? 'Mots qui l’ont fait lire' : 'Mot qui l’a fait lire'} : ${liste(mots.slice(0, MONTRES))}.`;
  }
  if (d.motif === 'veto_t9_signal') return phraseT9Signal(d, fil, boite);
  const signal = /^signal_(.+)$/.exec(d.motif)?.[1];
  const signaux = signal !== undefined ? [signal] : [];
  if (signaux.length === 0 || !signaux.every((s) => Object.hasOwn(SIGNAL, s))) return null;
  const nom = liste(signaux.map((s) => `« ${SIGNAL[s]!.toLocaleLowerCase('fr-FR')} »`));
  const debut = `Le message contient ${signaux.length > 1 ? 'des signaux' : 'un signal'} qui demande${signaux.length > 1 ? 'nt' : ''} votre regard : ${nom}.`;
  const mots = motsTemoins(signaux as CleTemoin[], d, fil, boite);
  if (mots === null) return `${debut} Le message n’est pas gardé en base : les mots ne peuvent pas être relus ici.`;
  // Un signal vient aussi des deux lecteurs (IA) : sans mot de la liste, c'est leur lecture qui l'a posé.
  if (mots.length === 0) return `${debut} Aucun mot de la liste du service ne le porte : c’est la lecture des deux lecteurs (IA) qui l’a relevé.`;
  return `${debut} ${mots.length > 1 ? 'Mots qui l’ont déclenché' : 'Mot qui l’a déclenché'} : ${liste(mots.slice(0, MONTRES))}.`;
}

// veto_t9_signal (core/route.ts, garde de T9) : la question de précision n'est pas posée quand le message parle d'un autre sujet (familles) ou porte un
// signal ; les familles et signaux sont ceux que la décision a gardés (colonnes `familles` et `signaux`).
function phraseT9Signal(d: DecisionAExpliquer, fil: FilGmail | undefined, boite: string): string {
  const f = new Set(d.familles ?? []);
  const familles = [...(f.has('nonReception') && f.has('livre') ? ['livreNonRecu'] : []),
    ...[...f].filter((x) => Object.hasOwn(FAMILLES_VETO, x) && !(x === 'nonReception' && f.has('livre')))];
  const signaux = (d.signaux ?? []).filter((x) => Object.hasOwn(SIGNAL, x));
  const sujets = [...familles.map((x) => `il parle d’${SUJET[x] ?? x}`), ...signaux.map((x) => `il porte le signal « ${SIGNAL[x]!.toLocaleLowerCase('fr-FR')} »`)];
  const debut = `Le service aurait demandé une précision, mais ${sujets.length === 0 ? 'le message parle d’un autre sujet' : liste(sujets)} : la question ne suffirait pas, la demande vous revient.`;
  const cles = [...familles.flatMap((x) => FAMILLES_VETO[x]!), ...signaux] as CleTemoin[];
  if (cles.length === 0) return debut;
  const mots = motsTemoins(cles, d, fil, boite);
  if (mots === null) return `${debut} Le message n’est pas gardé en base : les mots ne peuvent pas être relus ici.`;
  if (mots.length === 0) return `${debut} Aucun mot de la liste du service ne le porte : c’est la lecture des deux lecteurs (IA) qui l’a relevé.`;
  return `${debut} ${mots.length > 1 ? 'Mots en cause' : 'Mot en cause'} : ${liste(mots.slice(0, MONTRES))}.`;
}
