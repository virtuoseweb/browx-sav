// Boucle de jugement d'une étape (Suivi du service, lot S2 ; conception §4) : ce que la carte montre de la correction et de l'exemple de la personne connectée.
// Module pur : il lit store/revue-simulations.ts lireCorrections (codes et état), jamais un réglage. Aucun code n'est montré : la proposition se dit avec le
// nom de la réponse type (TYPES_EQUIPE, NOM_MODELE), une réponse apprise ou tirée de la base par un nom générique.
import type { CorrectionsLues } from '../../store/revue-simulations.ts';
import type { EtatConsigne, SensConsigne } from '../../store/schema-simulations.ts';
import { NOM_MODELE } from './modeles.ts';
import { TYPES_EQUIPE } from './vocabulaire-simulations.ts';
import { CORRECTION, MANQUES } from './vocabulaire-suivi.ts';

export interface CorrectionVue {
  etat: Exclude<EtatConsigne, 'retiree'> | null; // la correction de la personne, active ; null : aucune, ou retirée par « C'est juste »
  texte: string | null; // son texte, pour préremplir le champ (rendu à elle seule)
  proposition: string | null; // ce que le service propose de changer, en mots ; null pour une étape mise de côté par sécurité
  exemple: boolean; // son « C'est juste » est gardé comme exemple
  autres: number; // corrections d'autres personnes encore en attente de rejeu
}

export const CORRECTION_VIDE: CorrectionVue = { etat: null, texte: null, proposition: null, exemple: false, autres: 0 };

// Nom d'une réponse pour l'équipe : liste fermée des attendus, puis noms des réponses types ; une réponse apprise (A<n>) ou tirée de la base, par un nom générique.
export function nomPourEquipe(code: string | null): string {
  if (code === null) return MANQUES.nomInconnu;
  if (Object.hasOwn(TYPES_EQUIPE, code)) return TYPES_EQUIPE[code as keyof typeof TYPES_EQUIPE];
  if (/^A[1-9][0-9]*$/.test(code)) return MANQUES.nomApprise;
  if (code === 'BASE') return MANQUES.nomBase;
  return Object.hasOwn(NOM_MODELE, code) && /^T/.test(code) ? NOM_MODELE[code]! : MANQUES.nomInconnu;
}

export function phraseProposition(sens: SensConsigne | null, code: string | null): string | null {
  if (sens === 'laisser') return CORRECTION.laisser;
  if (sens === 'preferer') return CORRECTION.preferer(nomPourEquipe(code));
  if (sens === 'exclure') return CORRECTION.exclure(nomPourEquipe(code));
  return null;
}

export function correctionVue(lu: CorrectionsLues | undefined, moi: string): CorrectionVue {
  if (lu === undefined) return CORRECTION_VIDE;
  const mienne = lu.consignes.find((c) => c.auteur === moi && c.etat !== 'retiree');
  return {
    etat: mienne === undefined ? null : mienne.etat === 'gardee' ? 'gardee' : 'rejeu_prevu',
    texte: lu.consignes.find((c) => c.auteur === moi)?.texte ?? null,
    proposition: mienne === undefined ? null : phraseProposition(mienne.sens, mienne.code),
    exemple: lu.exemples.some((e) => e.auteur === moi && e.actif),
    autres: lu.consignes.filter((c) => c.auteur !== moi && c.etat === 'rejeu_prevu').length,
  };
}
