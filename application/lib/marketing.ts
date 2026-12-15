// Module Marketing de l'application (lot M1, Simon, 2026-11-24 ; docs/application.md §3 ter) : écran à part des demandes du SAV, réservé à
// l'administration. Ici, seulement les lectures pour les pages et les actions : réglages du module (store/marketing.ts), listes préétablies lues
// dans Shopify (connectors/shopify-marketing.ts) et aperçu des exclusions (store/marketing.ts calculerApercu). Aucun envoi : la file d'envoi est
// le job jobs/marketing.ts.
//  - Module coupé (`marketing_actif` absent, `non` ou illisible) : l'entrée du menu disparaît et chaque page rend « introuvable » (notFound).
//  - Lecture d'une liste : le nombre de clientes de la liste, puis ses abonnées (adresse, prénom, consentement relus), au plus 900, gardés cinq
//    minutes en mémoire du processus (jamais en base ni sur disque) ; l'aperçu et la planification lisent la même lecture, pour que le nombre
//    confirmé soit celui qui est planifié.
import { lectureChiffres } from './lecture-gardee-serveur.ts';
import { cache } from 'react';
import { calculerApercu, lireReglagesMarketing, marquesDeLaCliente, marquesDesFils } from '../../store/marketing.ts';
import type { Apercu, MarqueReponse } from '../../store/marketing.ts';
import type { Db } from '../../store/db.ts';
import type { ReglagesMarketing } from '../../core/marketing-reglages.ts';
import { urlPubliqueValide } from '../../core/marketing.ts';
import { abonneesDeLaListe, listeDeCode } from '../../connectors/shopify-marketing.ts';
import type { CodeListe, LectureListe } from '../../connectors/shopify-marketing.ts';
import { compterSegment } from '../../connectors/shopify.ts';
import { base } from './base.ts';
import { boiteSav, lireAvecShopify } from './lecture-directe.ts';
import type { Lecture } from './lecture-directe.ts';

export type ReglagesCourants = ReglagesMarketing & { arret: boolean };

// Réglages du module, une lecture par requête ; base illisible : module coupé (jamais une erreur dans le menu).
export const reglagesMarketing = cache(async (): Promise<ReglagesCourants | null> => {
  try {
    return await lireReglagesMarketing(base().db);
  } catch {
    return null;
  }
});
export const marketingOuvert = async (): Promise<boolean> => (await reglagesMarketing())?.actif === true;

// Lot M3 : marques « réponse à la campagne » d'une demande (ses fils) ou d'une fiche cliente ; module coupé ou lecture en échec : aucune marque,
// jamais une erreur sur la page de l'équipe.
export async function marquesMarketing(q: { filIds?: string[]; empreintes?: string[]; clientShopify?: string | null }): Promise<MarqueReponse[]> {
  if (!(await marketingOuvert())) return [];
  const { db } = base();
  try {
    return q.filIds !== undefined ? await marquesDesFils(db, q.filIds) : await marquesDeLaCliente(db, q);
  } catch {
    return [];
  }
}

// Une liste entière peut demander une vingtaine d'appels Shopify (pages de 100 et fiches) : délai plus long que l'affichage ordinaire.
export const DELAI_LISTE_MS = 30_000;

export interface ListeLue { totalListe: number; lecture: LectureListe }

export function lireListe(code: CodeListe, env: Record<string, string | undefined> = process.env): Promise<Lecture<ListeLue>> {
  const l = listeDeCode(code);
  if (l === null) throw new Error('liste inconnue');
  return lectureChiffres(`marketing:${code}`, () => lireAvecShopify(env, async (config, jeton) => {
    const [totalListe, lecture] = await Promise.all([compterSegment(config, jeton, l.segment, l.filtres), abonneesDeLaListe(config, jeton, l)]);
    return { totalListe, lecture };
  }, { delaiMs: DELAI_LISTE_MS }));
}

// Aperçu d'une liste : destinataires et exclusions par raison, au moment présent (oppositions, dossiers ouverts, fréquence relus en base).
export async function apercuDeListe(db: Db, code: CodeListe, frequenceJours: number, maintenant: Date, env: Record<string, string | undefined> = process.env): Promise<Lecture<Apercu>> {
  const l = await lireListe(code, env);
  if (l.etat !== 'ok') return l;
  // Boîte SAV absente : aucune adresse ne lui est égale (l'envoi, lui, exige SAV_MAILBOX).
  return { etat: 'ok', valeur: await calculerApercu(db, l.valeur.lecture, l.valeur.totalListe, boiteSav(env) ?? '', maintenant, frequenceJours) };
}

// URL publique de l'application pour le lien de désinscription (MARKETING_URL_PUBLIQUE, application/.env.example) : absente ou invalide, l'écran le dit
// et le job refuse l'envoi réel.
export const urlPubliqueMarketing = (env: Record<string, string | undefined> = process.env): string | null => urlPubliqueValide(env.MARKETING_URL_PUBLIQUE);

// Raisons d'exclusion en clair, dans l'ordre du cœur (core/marketing.ts) ; `doublon` : deux fiches Shopify pour une même adresse.
export const RAISONS_EN_CLAIR: Readonly<Record<string, string>> = {
  introuvable: 'Fiche Shopify introuvable',
  adresse_invalide: 'Adresse absente ou invalide',
  adresse_boite: 'Adresse de la boîte du SAV',
  non_abonnee: 'Non abonnée aux e-mails',
  opposition: 'Désinscrite',
  dossier_ouvert: 'Demande SAV en cours',
  frequence: 'E-mail marketing récent',
  doublon: 'Même adresse qu’une autre fiche',
};

// Issues d'un destinataire en clair (avancement d'une campagne).
export const ISSUES_EN_CLAIR: Readonly<Record<string, string>> = {
  envoye: 'Envoyés', simule: 'Simulés (aucun e-mail)', en_attente: 'En attente', en_cours: 'En cours', echec: 'Échecs',
};

export const STATUTS_EN_CLAIR: Readonly<Record<string, string>> = {
  brouillon: 'Brouillon', planifiee: 'Planifiée', en_cours: 'En cours', terminee: 'Terminée', arretee: 'Arrêtée',
};

// Refus des actions en clair (store/marketing.ts RefusMarketing, core/marketing.ts RefusTexte).
export const REFUS_EN_CLAIR: Readonly<Record<string, string>> = {
  reserve_admin: 'Réservé à l’administration.',
  liste_inconnue: 'Liste inconnue.',
  campagne_inconnue: 'Campagne introuvable.',
  deja_planifiee: 'Cette campagne est déjà planifiée.',
  confirmation_requise: 'Cochez la case de confirmation.',
  nombre_change: 'Le nombre de destinataires a changé depuis l’affichage : relisez-le, puis confirmez de nouveau.',
  aucun_destinataire: 'Aucune cliente joignable dans cette liste.',
  arret_general: 'Le service est en pause : rien ne se planifie.',
  module_coupe: 'Le module Marketing est coupé.',
  non_arretable: 'Cette campagne n’est ni planifiée ni en cours.',
  shopify_indisponible: 'Shopify n’a pas répondu : la liste n’a pas pu être relue.',
  intitule_vide: 'Donnez un nom à la campagne.',
  intitule_long: 'Nom trop long (80 caractères au plus).',
  sujet_vide: 'L’objet de l’e-mail est vide.',
  sujet_long: 'Objet trop long (150 caractères au plus).',
  sujet_sur_une_ligne: 'L’objet tient sur une seule ligne.',
  contenu_vide: 'Le texte de l’e-mail est vide.',
  contenu_long: 'Texte trop long (5 000 caractères au plus).',
  variable_inconnue: 'Seule la variable {prenom} est permise (aucune autre accolade).',
  a_personnaliser: 'Un passage « [à personnaliser : …] » reste à remplir.',
};
