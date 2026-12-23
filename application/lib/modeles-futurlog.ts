// Réponses types vers Futurlog (« Échanges avec Futurlog » de la page d'une demande) : l'objet et le texte d'un modèle de ticket (F1 à F9), lus
// dans son .md actif, puis remplis pour une commande. Module pur (aucun import de core/ ni de fichier) : le composant client l'importe.
// Une valeur que la page ne connaît pas devient « [à compléter : …] », que l'envoi refuse tant qu'elle reste (core/a-completer.ts).

export interface ModeleFuturlog { cle: string; titre: string; sujet: string; texte: string; relance: boolean }
// Réponse type gardée par l'équipe (store/modeles-futurlog-equipe.ts) : clé `equipe-<id>`, sujet vide pour une réponse dans un ticket.
export const PREFIXE_MODELE_EQUIPE = 'equipe-';
export interface ValeursFuturlog { numero_commande: string; numero_suivi: string | null; transporteur: string | null; numero_ticket: string | null }

const OBJET = /^Objet\s*:\s*`([^`\n]+)`\s*$/m;
const BLOC = /```[^\n]*\n([\s\S]*?)\n```/g;
const LIGNE_TABLE = (champ: string) => new RegExp(`^\\|\\s*${champ}\\s*\\|\\s*\`([^\`\\n]+)\`\\s*\\|\\s*$`, 'm');

// Objet et texte d'un .md de ticket : « Objet : `…` » et son seul bloc ```, ou le tableau « | Sujet | `…` | » et « | Description | `…` | » (F1).
export function sujetEtTexte(md: string): { sujet: string; texte: string } | null {
  const objet = OBJET.exec(md)?.[1];
  const blocs = [...md.matchAll(BLOC)];
  if (objet !== undefined && blocs.length === 1) return { sujet: objet.trim(), texte: blocs[0]![1]!.trim() };
  const sujet = LIGNE_TABLE('Sujet').exec(md)?.[1];
  const description = LIGNE_TABLE('Description').exec(md)?.[1];
  if (sujet !== undefined && description !== undefined) return { sujet: sujet.trim(), texte: description.trim() };
  return null;
}

const LIBELLES: Record<string, string> = {
  sku: 'référence du produit', quantite: 'quantité', attendu: 'ce qui était attendu', probleme_constate: 'problème constaté',
  produit_et_quantite_commandes: 'produits et quantités commandés', produit_et_quantite_recus: 'produits et quantités reçus',
  date_livraison: 'date de livraison', signature_livraison: 'signature à la livraison', adresse_livraison: 'nouvelle adresse',
  date_premiere_demande: 'date de la première demande', message_client: 'ce que dit la cliente', numero_ticket: 'n° du ticket',
  numero_suivi: 'n° de suivi', tracking_number: 'n° de suivi', transporteur: 'transporteur',
};

// Remplit les variables connues ; les autres deviennent « [à compléter : …] ». Le n° de commande s'écrit sans « # ».
export function remplirFuturlog(t: string, v: ValeursFuturlog): string {
  const numero = v.numero_commande.replace(/^#/, '');
  const connues: Record<string, string | null> = {
    numero_commande: numero, order_number: numero, numero_suivi: v.numero_suivi, tracking_number: v.numero_suivi,
    transporteur: v.transporteur, numero_ticket: v.numero_ticket,
  };
  return t.replace(/\{([a-z_]+)\}/g, (_, nom: string) => {
    const val = connues[nom];
    return val != null && val !== '' ? val : `[à compléter : ${LIBELLES[nom] ?? nom.replace(/_/g, ' ')}]`;
  });
}

// Champs proposés par l'éditeur (/modeles/futurlog) : `seul` = rempli pour la commande ou le ticket à l'insertion ; les autres deviennent
// « [à compléter : …] » dans le ticket. `reponse` : connu seulement quand on écrit dans un ticket existant.
export interface ChampFuturlog { nom: string; libelle: string; seul: boolean; reponse?: true }
const champ = (nom: string, seul: boolean, reponse?: true): ChampFuturlog => {
  const l = LIBELLES[nom] ?? 'n° de commande';
  return { nom, libelle: l.charAt(0).toLocaleUpperCase('fr-FR') + l.slice(1), seul, ...(reponse ? { reponse } : {}) };
};
export const CHAMPS_FUTURLOG: readonly ChampFuturlog[] = [
  champ('numero_commande', true), champ('numero_suivi', true), champ('transporteur', true), champ('numero_ticket', true, true),
  champ('sku', false), champ('quantite', false), champ('probleme_constate', false), champ('adresse_livraison', false),
  champ('date_livraison', false), champ('message_client', false),
];

// Accolades qu'aucune valeur ne remplira (« {numéro} », « {nom} ») : refusées à l'enregistrement, elles partiraient telles quelles chez Futurlog.
export function champsInconnus(t: string): string[] {
  const connus = new Set(['numero_commande', 'order_number', ...Object.keys(LIBELLES)]);
  return [...new Set([...t.matchAll(/\{([^{}\n]*)\}/g)].filter((m) => !connus.has(m[1]!)).map((m) => m[0]))];
}

// Commande fictive de l'aperçu.
export const EXEMPLE_FUTURLOG: ValeursFuturlog = { numero_commande: '#19750', numero_suivi: '84154908', transporteur: 'Mondial Relay', numero_ticket: '556677' };
