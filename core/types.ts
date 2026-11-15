// Contrat de données de la mesure M1 (rejeu en lecture seule).
// Aucun champ ne contient de texte brut : tout texte est passé par core/anonymize.ts.

export type Source = 'formulaire' | 'email';

export type Exclusion =
  | 'reponse_automatique'
  | 'rebond'
  | 'propre_adresse'
  | 'futurlog'
  | 'notification'
  | 'liste_diffusion'
  | 'sans_texte'
  | 'erreur_lecture' // fil illisible (erreur API), distinct d'un rejet de contenu
  | 'autre';

export interface ThreadRecord {
  id: string;                    // hachage SHA-256 tronqué de l'id du fil Gmail, jamais l'id brut
  date: string;                  // date ISO du premier message client
  source: Source;
  formCategory: string | null;   // catégorie choisie dans le formulaire, sinon null
  subject: string;               // objet du premier message client, anonymisé ('' pour un formulaire)
  orderInField: boolean;         // le champ « Numéro de commande » du formulaire contient un numéro
  labels: string[];              // libellés Gmail utilisateur (noms seulement)
  customerText: string;          // premier message client, anonymisé, historique cité et signature retirés
  followUps: number;             // messages client suivants dans le fil
  teamReplies: string[];         // réponses envoyées par la boîte SAV, anonymisées
  hasAttachments: boolean;       // présence seule : l'extraction n'ouvre aucune pièce (la lecture par l'IA vit dans core/lecture-pieces.ts)
  messageCount: number;
}

export interface ExtractionSummary {
  days: number;
  threadsSeen: number;
  kept: number;
  excluded: Record<Exclusion, number>;
  leaks: Record<string, number>; // compteurs du contrôle de fuite, doivent tous valoir 0
  readErrors: Record<string, number>; // « statut:code sûr » -> nombre de fils illisibles, jamais de texte libre
}

// Intentions : noms repris des specs (docs/flux-*.md).
export const INTENTS = [
  'suivi_colis',          // où est mon colis, commande partie ? (flux 1, cas A à C)
  'livre_non_recu',       // indiqué livré, non reçu (flux 4)
  'retractation',         // retour par changement d'avis, erreur de commande du client (flux 2)
  'erreur_preparation',   // mauvais produit, quantité, manquant, conditionnement (flux 3)
  'produit_defectueux',   // défectueux, abîmé, cassé (flux à venir)
  'annulation',
  'modification',         // adresse, article, avant expédition
  'facture',
  'point_relais',         // colis en point relais, retour expéditeur, incident transporteur
  'autre_sav',            // question SAV hors flux (produit, stock, compte)
  'hors_perimetre',       // prospection, partenariat, candidature, pas une demande client
] as const;

export type Intent = (typeof INTENTS)[number];

export interface Classification {
  id: string;
  model: string;
  intent: Intent | 'exception';  // 'exception' : refus du modèle, sortie invalide, erreur API
  confidence: number;            // 0 à 1
  orderNumberPresent: boolean;
  language: string;              // code ISO 639-1 (fr, en, es, it, de…)
  mixed: boolean;                // plusieurs demandes dans le même message
  inputTokens: number;
  outputTokens: number;
  error?: string;
}
