// Mots de l'onglet « Suivi du service » (lot S1, conception de l'écran de suivi §2, §9) et de la frise par étape de la page d'une demande. Vocabulaire
// d'équipe seulement (garde des mots, lib/mots-equipe.ts) : « simulé » se dit « Rejoué sur vos demandes », jamais un code, jamais un mot de la machine.
// Étape et demande sont féminines : les états s'accordent (« Pas encore comparée », « Mise de côté »).
import type { EtatEtape, ModeDemande } from './suivi.ts';

const minuscule = (t: string): string => t.charAt(0).toLocaleLowerCase('fr-FR') + t.slice(1);
const s = (n: number): string => (n > 1 ? 's' : '');

export const SUIVI = {
  libelle: 'Suivi du service',
  region: 'Suivi du service',
  explication: 'Ce que le service a fait, ou aurait fait, pour chaque demande, étape par étape. Une étape, ce sont les messages de la cliente jusqu’à une de vos réponses. Rejoué sur vos demandes : le service a refait l’étape sur les vrais messages de la cliente, sans rien envoyer.',
  // Filtres (un formulaire GET et des contrôles segmentés, mêmes listes blanches que la page). Au téléphone, repliés sous « Réglages de la vue »,
  // avec les choix en cours dans le résumé : la synthèse reste dans le premier écran.
  reglages: 'Réglages de la vue',
  periode: 'Période',
  periodes: { 7: '7 jours', 30: '30 jours', 90: '90 jours' } as Record<number, string>,
  mode: 'Mode',
  modes: { tout: 'Tout', reel: 'Fait par le service', rejeu: 'Rejoué sur vos demandes' },
  etat: 'État',
  tousEtats: 'Tous',
  etape: 'Étapes',
  etapes: { toutes: 'Toutes', premiere: 'Une seule étape', suites: 'Avec des suites' },
  ordre: 'Ordre',
  ordres: { recentes: 'Les plus récentes', regarder: 'Le plus à regarder d’abord' },
  // Marqueur court et neutre du mode, sur chaque ligne ; le mot long est dans le filtre.
  marqueurMode: { reel: 'Fait', rejeu: 'Rejoué' } satisfies Record<ModeDemande, string>,
  // États d'une étape (lib/suivi.ts ETATS_ETAPE), au féminin : une étape, une demande.
  etats: {
    panne: 'N’a pas pu tourner',
    different: 'Pas comme votre équipe',
    bloque: 'Laissée : il manque quelque chose',
    attend: 'À vous de traiter',
    proche: 'Proche, à confirmer',
    suite_difference: 'Après une différence',
    pas_compare: 'Pas encore comparée',
    mis_de_cote: 'Mise de côté par sécurité',
    comme_equipe: 'Comme votre équipe',
    fait: 'Fait par le service',
  } satisfies Record<EtatEtape, string>,
  // Texte caché de chaque case de la bande (la couleur n'est jamais seule : glyphe, mot, phrase de ligne).
  caseEtape: (k: number, etat: string): string => `Étape ${k} : ${minuscule(etat)}`,
  bande: 'Étapes',
  // Phrase de la ligne : l'état de la pire étape, et où il est.
  ligne: {
    panne: (k: number): string => `N’a pas pu tourner à l’étape ${k}.`,
    different: (k: number): string => `Pas comme votre équipe à l’étape ${k}.`,
    bloque: (k: number, raison: string | null): string => `Laissée à l’étape ${k}${raison === null ? '' : ` : ${minuscule(raison)}`}.`,
    attend: (k: number): string => `À vous de traiter à l’étape ${k}.`,
    proche: (k: number): string => `Proche de votre équipe à l’étape ${k}, à confirmer.`,
    suite_difference: (k: number): string => `Après une différence, à l’étape ${k}.`,
    pas_compare: (k: number): string => `Pas encore comparée à votre équipe à l’étape ${k}.`,
    sansEtape: 'Pas encore rejouée : le service n’a pas encore refait cette demande.',
    mis_de_cote: 'Mise de côté par sécurité : le service ne la traite jamais seul.',
    comme_equipe: (n: number): string => (n === 1 ? 'Comme votre équipe.' : `Comme votre équipe aux ${n} étapes.`),
    fait: 'Fait par le service.',
  },
  selonVous: 'Selon vous.',
  selonComparaison: 'Selon la comparaison automatique.',
  avantPeriode: 'avant la période',
  // Synthèse en tête (sur la fenêtre, filtres compris, hors filtre État : chaque carte pose ce filtre).
  titreSynthese: 'En bref',
  synthese: {
    total: (jours: number, n: number): string => `Sur les ${jours} derniers jours, ${n} demande${s(n)}.`,
    comme: (comme: number, comparees: number): string => (comparees === 0
      ? 'Aucune n’est encore comparée à ce qu’a fait votre équipe.'
      : `Le service a fait comme votre équipe pour ${comme} des ${comparees} comparée${s(comparees)}.`),
    attend: (n: number): string => `${n} attend${n > 1 ? 'ent' : ''} une personne.`,
    bloque: (n: number): string => `${n} laissée${s(n)} : il manque quelque chose.`,
    panne: (n: number): string => `${n} n’${n > 1 ? 'ont' : 'a'} pas pu tourner.`,
    misDeCote: (n: number): string => `${n} mise${s(n)} de côté par sécurité.`,
    pasCompare: (n: number): string => `${n} pas encore comparée${s(n)}.`,
  },
  cartes: {
    comme: 'Comme votre équipe',
    commeSous: (n: number): string => `sur ${n} comparée${s(n)}`,
    different: 'Pas comme votre équipe',
    differentSous: (n: number): string => `dont ${n} avec une suite après la différence`,
    attend: 'À vous de traiter',
    bloque: 'Il manque quelque chose',
    bloqueSous: 'Voir lesquelles',
    retirer: 'Voir toutes les demandes',
  },
  noteReel: 'Fait par le service : daté par la décision du service, à quelques heures du message de la cliente.',
  note90: 'Au-delà de 30 jours, seules les demandes déjà rejouées à l’époque.',
  legende: (ordre: string): string => `Demandes, ${minuscule(ordre)}`,
  vide: (jours: number): string => `Rien sur les ${jours} derniers jours. Le service n’a encore rejoué aucune demande sur cette période.`,
  videFiltre: 'Aucune demande pour ces filtres.',
  retirerFiltres: 'Retirer les filtres',
  illisible: 'Le suivi n’a pas pu être lu. Rechargez la page.',
} as const;

// Frise de la page d'une demande (§3) : une étape par réponse de l'équipe, son verdict d'abord, son détail replié sauf l'étape de rupture.
export const FRISE = {
  titre: 'Ce que le service a fait, étape par étape',
  introduction: 'Une étape par réponse de votre équipe : ce que le service a lu, décidé et fait, puis ce qu’a fait votre équipe. L’étape à regarder est ouverte.',
  arrivee: 'À l’arrivée du message',
  etapes: (n: number): string => `${n} étape${s(n)}`,
} as const;
