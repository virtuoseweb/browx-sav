// État d'une demande pour l'équipe, en quatre statuts (spec « états et filtres ») : une LECTURE du groupe de la demande (lib/demandes-base.ts,
// groupeEnBase / groupeDemande), jamais une colonne. Fonctions pures, sans base ni réseau (testées par lib/demandes-etat.spec.ts) ; la version SQL
// (filtre « Demandes non réglées », bilan par cliente, tri) est générée depuis STATUT_DE_GROUPE dans lib/demandes-base.ts : une seule définition.
//
//   aVous   « À vous de répondre » : une réponse est attendue de l'équipe ;
//   enCours « En cours » : un geste à confirmer, en attente de la cliente ou de Futurlog, ou traitée par le service ;
//   reglee  « Réglée » ;
//   autre   « Autre demande » : aucune suite à donner (notification, message sans demande). Jamais comptée « en cours » ni « non réglée ».
// « Non réglée » = aVous + enCours. Le `satisfies` rend l'exhaustivité obligatoire : un sixième groupe ne compile pas sans son statut.
import type { GroupeDemandes } from './vocabulaire-equipe.ts';
import type { Famille } from './libelles.ts';

export type Statut = 'aVous' | 'enCours' | 'reglee' | 'autre';

export const STATUT_DE_GROUPE = {
  aVous: 'aVous', aConfirmer: 'enCours', futurlog: 'enCours', attente: 'enCours', traitees: 'enCours', reglees: 'reglee', autre: 'autre',
} as const satisfies Record<GroupeDemandes, Statut>;

// Une demande où l'équipe a quelque chose à faire : répondre à la cliente, ou un geste.
export const attendLEquipe = (g: GroupeDemandes): boolean => g === 'aVous' || g === 'aConfirmer';
export const estNonReglee = (g: GroupeDemandes): boolean => STATUT_DE_GROUPE[g] === 'aVous' || STATUT_DE_GROUPE[g] === 'enCours';
export const GROUPES_NON_REGLES: readonly GroupeDemandes[] = (Object.keys(STATUT_DE_GROUPE) as GroupeDemandes[]).filter(estNonReglee);

export interface ComptesEtat { aVous: number; enCours: number; reglees: number; autres: number }
export const COMPTES_VIDES: ComptesEtat = Object.freeze({ aVous: 0, enCours: 0, reglees: 0, autres: 0 });

const CHAMP: Record<Statut, keyof ComptesEtat> = { aVous: 'aVous', enCours: 'enCours', reglee: 'reglees', autre: 'autres' };
export function comptesDepuisGroupes(groupes: Iterable<GroupeDemandes>): ComptesEtat {
  const c = { ...COMPTES_VIDES };
  for (const g of groupes) c[CHAMP[STATUT_DE_GROUPE[g]]] += 1;
  return c;
}
export const additionner = (a: ComptesEtat, b: ComptesEtat): ComptesEtat =>
  ({ aVous: a.aVous + b.aVous, enCours: a.enCours + b.enCours, reglees: a.reglees + b.reglees, autres: a.autres + b.autres });
export const nonReglees = (c: ComptesEtat): number => c.aVous + c.enCours;

// Filtre « Demandes non réglées » de la page Demandes : liste blanche (paramètre d'URL `nonreglees`). Absent : pas de filtre.
export const SEUILS_NON_REGLEES = [2, 3] as const;
export type SeuilNonReglees = (typeof SEUILS_NON_REGLEES)[number];
export const lireSeuilNonReglees = (v: unknown): SeuilNonReglees | null => {
  const n = typeof v === 'string' && /^\d$/.test(v) ? Number(v) : NaN;
  return (SEUILS_NON_REGLEES as readonly number[]).includes(n) ? (n as SeuilNonReglees) : null;
};

// Filtres de la liste en plus du segment et du sujet. Vide : la liste d'avant, inchangée.
export interface FiltresDemandes { nonReglees?: SeuilNonReglees | null; futurlog?: boolean }

// Demandes d'une fiche (cliente, commande, autres demandes d'un dossier) : `groupes` vient de lib/demandes-base.ts groupesDesDemandes. Un e-mail
// ignoré (`exclue`, la même expression que la liste) n'est pas une demande : absent de la liste Demandes, il n'est ni listé ni compté ici non plus.
export type GroupeLu = { groupe: GroupeDemandes; exclue?: boolean };
export const demandesVisibles = <T extends { id: number }>(demandes: readonly T[], groupes?: ReadonlyMap<number, GroupeLu>): T[] =>
  demandes.filter((d) => groupes?.get(d.id)?.exclue !== true);
export const comptesDesDemandes = (demandes: readonly { id: number }[], groupes: ReadonlyMap<number, GroupeLu>): ComptesEtat =>
  comptesDepuisGroupes(demandesVisibles(demandes, groupes).flatMap((d) => groupes.get(d.id)?.groupe ?? []));

// --- Couleur d'un état (réunion du 17/12 : « les étiquettes d'état se lisent mal ») : UNE table pour tout l'outil (liste, par cliente, fiche, page
// d'une demande, onglets, légende). La couleur dit QUI doit agir, toujours la même :
//   à vous (action)           etat-brouillon (bleu, la couleur des liens et des actions) : « À vous de répondre », « Vous vous en occupez » ;
//   un geste à faire           etat-attention (orange) : « À confirmer » ;
//   on attend quelqu'un        etat-ombre (gris neutre) : la cliente, Futurlog ;
//   fait par le service        etat-succes (vert) : « Traitée par le service » ;
//   rien à faire               etat-clos (discret) : « Réglée », « Autre demande » ;
//   urgent                     etat-echec (rouge, l'alerte), en plus de l'état, jamais à sa place.
// Les familles sont des noms sémantiques de app/globals.css : la palette (jetons) peut changer sans toucher cette table.
export const FAMILLE_GROUPE = {
  aVous: 'etat-brouillon', aConfirmer: 'etat-attention', futurlog: 'etat-ombre', attente: 'etat-ombre', traitees: 'etat-succes', reglees: 'etat-clos', autre: 'etat-clos',
} as const satisfies Record<GroupeDemandes, Famille>;
export const FAMILLE_A_VOUS: Famille = FAMILLE_GROUPE.aVous;
export const FAMILLE_ATTENTE: Famille = FAMILLE_GROUPE.attente;
export const FAMILLE_URGENTE: Famille = 'etat-echec';

// Famille du marqueur d'une demande, d'après les mots qu'il montre (lib/demandes.ts etatEnMots) : une demande prise par « Je m'en occupe » dit
// « Vous vous en occupez », elle prend donc la couleur « à vous », sauf réglée.
export const familleEtat = (groupe: GroupeDemandes, prise: boolean): Famille =>
  prise && groupe !== 'reglees' ? FAMILLE_A_VOUS : FAMILLE_GROUPE[groupe];
