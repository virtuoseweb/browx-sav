// Toutes les informations (variables) des textes, pour l'équipe (demande de Brow.X, 2026-12-18 : « je vois pas l'ensemble des variables possibles
// pour les messages, réclamations et e-mails »). Affichage seulement : la liste de ce que chaque texte peut recevoir reste celle du code
// (core/modeles.ts VARIABLES_PERMISES, élargir une liste : décision de Simon) ; ici on montre TOUTES les informations connues, d'où vient chacune,
// un exemple fictif et les textes qui l'utilisent. Construit depuis le code (comme lib/flux-blocs.ts), jamais recopié à la main, sauf la table
// fermée ORIGINE (une variable nouvelle sans origine fait échouer lib/informations-textes.spec.ts).
import { CODES_MODELE, EXEMPLE_MESSAGE, EXEMPLE_NOUVEAU, EXEMPLE_TICKET, VARIABLES_PERMISES, estCodeTicket } from '../../core/modeles.ts';
import type { CodeModele } from '../../core/modeles.ts';
import { VARIABLES_REPONSE } from './variables-reponse.ts';
import { VARIABLES_CARTE } from './vocabulaire-simulations.ts';
import { NOM_MODELE } from './modeles.ts';

export type Origine = 'commande' | 'suivi' | 'geste' | 'reclamation' | 'fixe' | 'equipe' | 'sans_source';

// D'où vient l'information, en mots d'équipe, dans l'ordre d'affichage.
export const ORIGINES: readonly { cle: Origine; titre: string; phrase: string }[] = [
  { cle: 'commande', titre: 'Lue dans la commande', phrase: 'Le service la lit dans la commande Shopify de la cliente, au moment d’écrire.' },
  { cle: 'suivi', titre: 'Lue chez le transporteur ou Futurlog', phrase: 'Le service la lit dans le suivi du colis ou chez Futurlog.' },
  { cle: 'geste', titre: 'Remplie après une action', phrase: 'Remplie quand l’action est faite dans l’application (remboursement, renvoi, adresse).' },
  { cle: 'reclamation', titre: 'Remplie pour une réclamation Futurlog', phrase: 'Remplie quand l’équipe valide la réclamation, ou reprise de la réclamation déjà ouverte.' },
  { cle: 'fixe', titre: 'Toujours la même', phrase: 'Une phrase ou un lien fixé par Brow.X, le même pour toutes les clientes.' },
  { cle: 'equipe', titre: 'Pour vos réponses enregistrées', phrase: 'Remplie à l’affichage dans le champ Répondre, depuis la commande de la cliente.' },
  { cle: 'sans_source', titre: 'Pas encore lue par le service', phrase: 'Le service ne sait pas encore la trouver : un texte qui en a besoin attend une personne de l’équipe.' },
];

// Table fermée : chaque variable connue et son origine. Vérifiée contre core/route/catalogue.ts SOURCE_DE_VARIABLE et jobs/actions.ts (gestes).
const ORIGINE: Readonly<Record<string, Origine>> = {
  prenom: 'commande', numero_commande: 'commande', order_number: 'commande', lien_suivi: 'commande', pays_livraison: 'commande',
  numero_suivi: 'commande', tracking_number: 'commande', nom_produit: 'commande',
  transporteur: 'suivi', date_livraison: 'suivi',
  montant_rembourse: 'geste', numero_commande_renvoi: 'geste', articles_manquants: 'geste', articles_renvoyes: 'geste', adresse_livraison: 'geste',
  sku: 'reclamation', quantite: 'reclamation', produit_et_quantite_commandes: 'reclamation', produit_et_quantite_recus: 'reclamation',
  message_client: 'reclamation', signature_livraison: 'reclamation', date_premiere_demande: 'reclamation', probleme_constate: 'reclamation',
  attendu: 'reclamation', numero_ticket: 'reclamation',
  lien_portail: 'fixe', interlocuteurs: 'fixe',
  nom: 'equipe', email: 'equipe', telephone: 'equipe', adresse: 'equipe',
  tarif_reexpedition: 'sans_source', montant_geste: 'sans_source', code_promo: 'sans_source', lien_bordereau: 'sans_source', nom_kit: 'sans_source',
  nom_lot: 'sans_source', nom_formation: 'sans_source', date_remboursement: 'sans_source', objet_remboursement: 'sans_source',
  commandes_concernees: 'sans_source', retour_colis: 'sans_source', montant_complement: 'sans_source',
};

// Libellés qui manquent à la table des simulations (variables des réponses enregistrées de l'équipe).
const LIBELLES_EN_PLUS: Readonly<Record<string, string>> = {
  pays_livraison: 'pays de livraison', order_number: 'n° de commande sans #', tracking_number: 'n° de suivi pour Futurlog', transporteur: 'transporteur du colis', nom: 'nom de la cliente', email: 'e-mail de la cliente', telephone: 'téléphone de la cliente', adresse: 'adresse de la cliente',
};
// Exemples fictifs des variables des réponses enregistrées (aucune donnée réelle).
const EXEMPLES_EN_PLUS: Readonly<Record<string, string>> = {
  nom: 'Exemple', email: 'cliente@exemple.invalid', telephone: '06 00 00 00 00', adresse: '1 rue de l’Exemple, 75000 Paris', pays_livraison: 'la Suisse',
  order_number: '10001', tracking_number: 'SUIVI-EXEMPLE',
};

export interface Information {
  nom: string;
  libelle: string;
  exemple: string | null;
  origine: Origine;
  textes: string[]; // codes des textes qui peuvent la recevoir, dans l'ordre du code
}

export const aUnLibelle = (nom: string): boolean => Object.hasOwn(LIBELLES_EN_PLUS, nom) || Object.hasOwn(VARIABLES_CARTE, nom);
export const libelleInformation = (nom: string): string =>
  Object.hasOwn(LIBELLES_EN_PLUS, nom) ? LIBELLES_EN_PLUS[nom]! : Object.hasOwn(VARIABLES_CARTE, nom) ? VARIABLES_CARTE[nom]! : nom.replace(/_/g, ' ');

function exempleDe(nom: string): string | null {
  for (const t of [EXEMPLES_EN_PLUS, EXEMPLE_NOUVEAU, EXEMPLE_TICKET, EXEMPLE_MESSAGE] as Record<string, unknown>[]) {
    const v = t[nom];
    if (typeof v === 'string' && v !== '') return v;
  }
  return null;
}

// Toutes les variables connues : celles des textes de Brow.X et des réclamations, puis celles des réponses enregistrées de l'équipe.
export function toutesLesInformations(): Information[] {
  const parNom = new Map<string, string[]>();
  for (const code of CODES_MODELE) for (const v of VARIABLES_PERMISES[code]) parNom.set(v, [...(parNom.get(v) ?? []), code]);
  for (const v of VARIABLES_REPONSE) if (!parNom.has(v)) parNom.set(v, []);
  const rang = (o: Origine) => ORIGINES.findIndex((x) => x.cle === o);
  return [...parNom.entries()]
    .map(([nom, textes]) => ({ nom, libelle: libelleInformation(nom), exemple: exempleDe(nom), origine: origineDe(nom), textes }))
    .sort((a, b) => rang(a.origine) - rang(b.origine) || b.textes.length - a.textes.length || a.libelle.localeCompare(b.libelle, 'fr'));
}

// Origine d'une variable ; une variable absente de la table est dite « pas encore lue » (jamais une origine supposée).
export function origineDe(nom: string): Origine {
  return Object.hasOwn(ORIGINE, nom) ? ORIGINE[nom]! : 'sans_source';
}
export const variablesSansOrigine = (): string[] => toutesLesInformations().filter((i) => !Object.hasOwn(ORIGINE, i.nom)).map((i) => i.nom);

// Pour un texte : ce qu'il peut recevoir, et toutes les autres informations, avec la raison en une phrase.
export function informationsDuTexte(code: CodeModele): { ici: Information[]; ailleurs: Information[] } {
  const permises = new Set(VARIABLES_PERMISES[code]);
  const toutes = toutesLesInformations();
  return { ici: toutes.filter((i) => permises.has(i.nom)), ailleurs: toutes.filter((i) => !permises.has(i.nom)) };
}

// Pourquoi une information n'est pas proposée dans ce texte, en mots simples.
export function raisonAbsente(i: Information, code: CodeModele): string {
  if (i.origine === 'equipe') return 'Sert seulement dans vos réponses enregistrées.';
  if (i.origine === 'sans_source') return 'Le service ne sait pas encore la trouver.';
  if (i.origine === 'reclamation' && !estCodeTicket(code)) return 'Sert seulement dans les réclamations envoyées à Futurlog.';
  if (estCodeTicket(code) && i.origine !== 'reclamation' && i.textes.every((c) => !estCodeTicket(c))) return 'Sert seulement dans les réponses aux clientes.';
  return 'Ce texte n’en a pas besoin aujourd’hui. Pour l’ajouter, demandez à Simon.';
}

// Noms des textes, pour la liste « utilisée dans ».
export const nomDuTexte = (code: string): string => (NOM_MODELE[code] ?? (code.startsWith('F') ? 'Réclamation Futurlog' : 'Réponse sans nom')).replace(/^Ticket Futurlog : /, 'Réclamation Futurlog : ');
