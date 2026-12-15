// Étiquettes de l'équipe par sujet (ETIQUETTES-1215, décision de Simon du 2026-12-15, 12 h 33 : « c'est à l'équipe de statuer elle-même sur ce
// qu'elle doit elle-même répondre ou déléguer au service, donc pas de blocage comme santé »). Pour chaque sujet (les intentions que la File affiche,
// plus la santé), une position : `service` (le service répond, défaut), `a_valider` (le service prépare, rien ne part sans le clic d'une personne),
// `equipe` (le service laisse la demande, sans rien préparer). Une clé `parametres` par sujet (`etiquette_<sujet>`, store/reglages.ts).
//
// Sûreté : appliqué EN OMBRE seulement (posé par jobs/ombre-humain.ts, JAMAIS par main : test de source) ; il ne fait que rendre une demande à
// l'équipe, jamais l'inverse : une sortie déjà en exception (santé, fil repris, automate…) n'est jamais touchée, aucune route n'est ouverte.
// Santé : jamais `service` (absent = `equipe` ; `service` refusé au magasin et lu `equipe` ici) ; « à valider » ne fait que lever, dans
// l'application, la garde d'entrée de la réponse préparée (application/lib/proposer-reponse.ts), jamais l'envoi automatique.
import { INTENTIONS } from './route/types.ts';
import type { Sortie } from './route/types.ts';

export const POSITIONS_ETIQUETTE = ['service', 'a_valider', 'equipe'] as const;
export type PositionEtiquette = (typeof POSITIONS_ETIQUETTE)[number];
export const SUJET_SANTE = 'sante';
export const SUJETS_ETIQUETTE: readonly string[] = [...INTENTIONS, SUJET_SANTE];
export const PREFIXE_ETIQUETTE = 'etiquette_';
export const CLES_ETIQUETTES: readonly string[] = SUJETS_ETIQUETTE.map((s) => `${PREFIXE_ETIQUETTE}${s}`);
export const MOTIF_ETIQUETTE = { a_valider: 'etiquette_a_valider', equipe: 'etiquette_equipe' } as const;

export const sujetDeCle = (cle: string): string | null => {
  if (!cle.startsWith(PREFIXE_ETIQUETTE)) return null;
  const s = cle.slice(PREFIXE_ETIQUETTE.length);
  return SUJETS_ETIQUETTE.includes(s) ? s : null;
};

// Valeur effective d'une clé : absente = défaut (santé : équipe ; le reste : service) ; lève sur une valeur inconnue (le magasin la refuse).
// Santé : `service` n'est jamais une valeur valide (lève).
export function positionDeValeur(sujet: string, brute: string | null): PositionEtiquette {
  if (brute === null) return sujet === SUJET_SANTE ? 'equipe' : 'service';
  if (!(POSITIONS_ETIQUETTE as readonly string[]).includes(brute)) throw new Error('etiquette_illisible');
  if (sujet === SUJET_SANTE && brute === 'service') throw new Error('etiquette_sante_service');
  return brute as PositionEtiquette;
}

// Lecture pour le passage : une valeur illisible rend la demande à l'équipe (position la plus prudente), jamais au service.
export function positionsDeLignes(lignes: readonly { cle: string; valeur: string }[]): Map<string, PositionEtiquette> {
  const m = new Map<string, PositionEtiquette>();
  for (const l of lignes) {
    const sujet = sujetDeCle(l.cle);
    if (sujet === null) continue;
    let p: PositionEtiquette;
    try {
      p = positionDeValeur(sujet, l.valeur);
    } catch {
      p = 'equipe';
    }
    if (p !== 'service') m.set(sujet, p);
  }
  return m;
}

const RANG: Record<PositionEtiquette, number> = { service: 0, a_valider: 1, equipe: 2 };

// Applique la position la plus prudente des sujets lus (A et B) à une sortie qui aurait agi (réponse, modèle, flux). Sans position : la même sortie.
export function appliquerEtiquette(
  sortie: Sortie, intentionA: string | null, intentionB: string | null, positions: ReadonlyMap<string, PositionEtiquette>, compter: (nom: string) => void = () => {},
): Sortie {
  if (sortie.route === 'exception' || sortie.route === 'aucune_action') return sortie;
  let retenue: { sujet: string; position: PositionEtiquette } | null = null;
  for (const sujet of [intentionA, intentionB]) {
    if (sujet === null) continue;
    const p = positions.get(sujet) ?? 'service';
    if (p !== 'service' && (retenue === null || RANG[p] > RANG[retenue.position])) retenue = { sujet, position: p };
  }
  if (retenue === null || retenue.position === 'service') return sortie;
  const motif = MOTIF_ETIQUETTE[retenue.position];
  compter(motif);
  return {
    ...sortie, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, actions: [], motif, regle: `etiquette ${retenue.sujet}`, envoiAuPlusTot: null,
  };
}
