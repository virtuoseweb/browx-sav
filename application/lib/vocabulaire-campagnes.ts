// Textes de l'écran « Nouvelle campagne » ajoutés le 2026-12-15 : suggestions de demandes à traiter ensemble et balises par cliente. Module sans
// import exécutable de base ni de réseau (importé par le composant client). Les phrases des suggestions sont écrites en mots de l'équipe
// (lib/mots-equipe.ts : ni « flux », « ticket », « fil », « dossier », « passage », « exclusion »…) : lib/vocabulaire-campagnes.spec.ts le vérifie
// pour chaque sujet et chaque motif. L'aide des balises cite les trois noms entre accolades, seul écrit technique permis (écran d'administration).
import { texteSurPourEquipe } from './mots-equipe.ts';
import { FLUX_EQUIPE, motifEquipe } from './vocabulaire-equipe.ts';

export const SUGGESTIONS_TEXTES = {
  titre: 'Demandes qui attendent la même chose',
  intro: 'Un clic prépare la sélection : vous gardez la main sur le message, le nombre et la confirmation.',
  lien: 'Préparer un message pour ces demandes',
} as const;

const SUJET_AUTRE = 'un autre sujet';
const PROBLEME_AUTRE = 'à regarder une par une';

// « 7 demandes ouvertes, Suivi de colis : <le problème> ». Sujet et problème en mots de l'équipe ; un code sans mot devient une formule neutre.
export function phraseDeSuggestion(flux: string, motif: string, cibles: number): { titre: string; detail: string } {
  const sujet = texteSurPourEquipe(Object.hasOwn(FLUX_EQUIPE, flux) ? FLUX_EQUIPE[flux]! : SUJET_AUTRE, SUJET_AUTRE);
  const probleme = texteSurPourEquipe(motifEquipe(motif) ?? PROBLEME_AUTRE, PROBLEME_AUTRE);
  return { titre: `${cibles} demande${cibles > 1 ? 's' : ''} ouverte${cibles > 1 ? 's' : ''} · ${sujet}`, detail: probleme };
}

export const BALISES_AIDE = {
  libelle: 'Texte, écrit par l’équipe. Trois balises sont remplies pour chaque cliente : {prenom}, {numero_commande}, {numero_suivi}',
  precision: 'Toute autre accolade est refusée. Une balise sans valeur pour une cliente (plusieurs commandes citées, par exemple) refuse cette seule cliente : rien ne part avec un trou.',
} as const;

// Refus de création dont le code brut ne parle pas de lui-même ; les autres s'affichent comme avant.
export const REFUS_CREATION: Record<string, string> = {
  balise_interdite: 'Seules les balises {prenom}, {numero_commande} et {numero_suivi} sont permises dans le texte : retirez les autres accolades.',
};
export const refusCreation = (code: string): string => (Object.hasOwn(REFUS_CREATION, code) ? REFUS_CREATION[code]! : code);
