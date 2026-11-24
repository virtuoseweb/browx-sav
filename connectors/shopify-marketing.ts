// Module Marketing (lot M1, 2026-11-24, docs/application.md §3 ter) : listes préétablies et lecture des destinataires dans Shopify, en lecture seule
// (portée read_customers, déjà accordée). Aucune écriture, aucun envoi ici.
//  - Listes : un segment de la liste fermée de connectors/shopify.ts et ses filtres ; le ShopifyQL est composé par requeteSegment (jamais écrit ici).
//    Toutes réutilisent les segments, groupes et périodes existants (application/lib/business.ts GROUPES_EMAIL, QUI_RELANCER).
//  - Destinataires : membres ABONNÉS du segment (email_subscription_status = 'SUBSCRIBED', filtre existant), par pages de 100, triés par montant
//    dépensé (rang de priorité), jusqu'au plafond ; puis, pour chaque page, prénom, adresse et état du consentement (`defaultEmailAddress.marketingState`,
//    champ documenté de CustomerEmailAddress, API 2026-01, non encore relu par un appel réel) par une requête nodes(ids:) dédiée.
//    Adresse et prénom ne servent qu'au moment de l'appel : l'appelant n'en garde que l'empreinte HMAC.
import { ErreurShopify, TAILLE_SEGMENT_MAX, graphql, membresDuSegment } from './shopify.ts';
import type { ConfigShopify, FiltresSegment, Segment } from './shopify.ts';

export const CODES_LISTES = ['reachat', 'une_commande', 'meilleures', 'inactives', 'nouvelles_mois'] as const;
export type CodeListe = (typeof CODES_LISTES)[number];

export interface ListeMarketing {
  code: CodeListe;
  nom: string;
  critere: string; // le critère en clair, tel que l'écran le montre
  segment: Segment;
  filtres: FiltresSegment;
  but: string;
}

// Les cinq listes du lot M1. Les critères sont ceux de requeteSegment (segments et périodes du connecteur) ; aucune n'invente une donnée que Shopify
// ne donne pas. « Nouvelles clientes du mois » (décision par défaut annoncée au client, lot M2) : PREMIÈRE commande dans les 30 derniers jours
// (`first_order_date`, comme le segment `nouveaux`), qu'elle soit déjà revenue ou non ; avant le lot M2, une seule commande dans les 30 jours écartait
// une nouvelle cliente déjà revenue.
export const LISTES_MARKETING: readonly ListeMarketing[] = [
  {
    code: 'reachat', nom: 'À relancer pour un réachat', segment: 'acheteurs', filtres: { commandesMin: 2, derniere: 'entre_60j_180j' },
    critere: 'Deux commandes ou plus, la dernière entre 60 et 180 jours : des habituées qui ralentissent (groupe « Fidèles qui ralentissent »).',
    but: 'Faire revenir avant la perte',
  },
  {
    code: 'une_commande', nom: 'Une seule commande, jamais revenue', segment: 'acheteurs', filtres: { commandesExactes: 1, derniere: 'entre_90j_365j' },
    critere: 'Une seule commande, passée il y a 3 à 12 mois (groupe « Une commande, 3 à 12 mois »).',
    but: 'Déclencher le deuxième achat',
  },
  {
    code: 'meilleures', nom: 'Meilleures clientes', segment: 'grands_comptes', filtres: { derniere: 'moins_365j' },
    critere: '1 000 € dépensés ou plus au total, une commande dans les 12 derniers mois (segment « Grands comptes »).',
    but: 'Remercier, présenter les nouveautés',
  },
  {
    code: 'inactives', nom: 'Inactives depuis longtemps', segment: 'acheteurs', filtres: { derniere: 'plus_365j' },
    critere: 'Au moins une commande, la dernière il y a plus d\'un an.',
    but: 'Reprendre contact',
  },
  {
    code: 'nouvelles_mois', nom: 'Nouvelles clientes du mois', segment: 'acheteurs', filtres: { premiere: 'moins_30j' },
    critere: 'Première commande passée dans les 30 derniers jours, revenue depuis ou non.',
    but: 'Accueillir, conseiller l\'usage',
  },
];
if (LISTES_MARKETING.map((l) => l.code).join() !== CODES_LISTES.join()) throw new Error('listes marketing : codes désaccordés');

export const listeDeCode = (code: string): ListeMarketing | null => LISTES_MARKETING.find((l) => l.code === code) ?? null;

// Plafond de destinataires d'une campagne : 30 jours au quota maximal (30 par jour). Au-delà, la lecture est coupée (« partiel ») au rang 900.
export const PLAFOND_DESTINATAIRES = 900;
const TAILLE_PAGE = TAILLE_SEGMENT_MAX;
if (PLAFOND_DESTINATAIRES % TAILLE_PAGE !== 0) throw new Error('plafond de destinataires : multiple de la page attendu');

export const ETATS_CONSENTEMENT = ['SUBSCRIBED', 'NOT_SUBSCRIBED', 'PENDING', 'UNSUBSCRIBED', 'REDACTED', 'INVALID'] as const;
export type EtatConsentement = (typeof ETATS_CONSENTEMENT)[number] | 'inconnu';

export interface DestinataireLu {
  id: string; // identifiant numérique du Customer
  email: string | null; // en minuscules ; jamais gardé
  prenom: string | null; // jamais gardé
  consentement: EtatConsentement;
}

const REQUETE_DESTINATAIRES = `query DestinatairesMarketing($ids: [ID!]!) {
  nodes(ids: $ids) { ... on Customer { id firstName defaultEmailAddress { emailAddress marketingState } } }
}`;

const forme = (): ErreurShopify => new ErreurShopify(200, 'Shopify : réponse illisible (forme inattendue)', 'forme_inattendue');
const objet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function decoderDestinataire(brut: unknown): DestinataireLu {
  if (!objet(brut)) throw forme();
  const m = typeof brut.id === 'string' ? /^gid:\/\/shopify\/Customer\/(\d{1,20})$/.exec(brut.id) : null;
  if (m === null) throw forme();
  const adresse = objet(brut.defaultEmailAddress) ? brut.defaultEmailAddress : null;
  const email = adresse !== null && typeof adresse.emailAddress === 'string' && adresse.emailAddress.trim() !== '' ? adresse.emailAddress.trim().toLowerCase() : null;
  const etat = adresse !== null && typeof adresse.marketingState === 'string' && (ETATS_CONSENTEMENT as readonly string[]).includes(adresse.marketingState)
    ? adresse.marketingState as EtatConsentement : 'inconnu';
  const prenom = typeof brut.firstName === 'string' && brut.firstName.trim() !== '' ? brut.firstName.trim() : null;
  return { id: m[1]!, email, prenom, consentement: etat };
}

// Destinataires par identifiant (100 au plus) : un identifiant sans client (supprimé) est absent du résultat.
export async function destinatairesParIds(config: ConfigShopify, jeton: string, ids: readonly string[]): Promise<Map<string, DestinataireLu>> {
  const uniques = [...new Set(ids)];
  if (uniques.some((id) => !/^[1-9]\d{0,19}$/.test(id))) throw new ErreurShopify(0, 'Shopify : identifiant client invalide', 'argument_invalide');
  if (uniques.length > TAILLE_PAGE) throw new ErreurShopify(0, 'Shopify : taille hors liste', 'argument_invalide');
  const lus = new Map<string, DestinataireLu>();
  if (uniques.length === 0) return lus;
  const data = await graphql(config, jeton, REQUETE_DESTINATAIRES, { ids: uniques.map((id) => `gid://shopify/Customer/${id}`) });
  if (!Array.isArray(data.nodes)) throw forme();
  for (const n of data.nodes) {
    if (n === null || (objet(n) && Object.keys(n).length === 0)) continue;
    const d = decoderDestinataire(n);
    if (uniques.includes(d.id)) lus.set(d.id, d);
  }
  return lus;
}

export interface LectureListe { abonnees: DestinataireLu[]; total: number; partiel: boolean }

// Abonnées d'une liste, par ordre de priorité (montant dépensé décroissant), au plus `plafond` ; `total` : nombre exact d'abonnées du segment.
export async function abonneesDeLaListe(config: ConfigShopify, jeton: string, liste: ListeMarketing, plafond = PLAFOND_DESTINATAIRES): Promise<LectureListe> {
  const abonnees: DestinataireLu[] = [];
  let apres: string | null = null;
  let total = 0;
  do {
    const page = await membresDuSegment(config, jeton, { segment: liste.segment, filtres: { ...liste.filtres, abonneesEmail: true }, tri: 'depense', inverse: true, apres, taille: TAILLE_PAGE });
    total = page.total;
    const fiches = await destinatairesParIds(config, jeton, page.membres.map((m) => m.id));
    for (const m of page.membres) abonnees.push(fiches.get(m.id) ?? { id: m.id, email: null, prenom: null, consentement: 'inconnu' });
    apres = page.suivant;
  } while (apres !== null && abonnees.length < plafond);
  return { abonnees: abonnees.slice(0, plafond), total, partiel: total > plafond };
}
