// Réponses types vers Futurlog (« Échanges avec Futurlog » de la page d'une demande) : l'objet et le texte d'un modèle de ticket (F1 à F9), lus
// dans son .md actif, puis remplis pour une commande. Module pur (aucun import de core/ ni de fichier) : le composant client l'importe.
// Une valeur que la page ne connaît pas devient « [à compléter : …] », que l'envoi refuse tant qu'elle reste (core/a-completer.ts).

export interface ModeleFuturlog { cle: string; titre: string; sujet: string; texte: string; relance: boolean }
// Réponse type gardée par l'équipe (store/modeles-futurlog-equipe.ts) : clé `equipe-<id>`, sujet vide pour une réponse dans un ticket.
export const PREFIXE_MODELE_EQUIPE = 'equipe-';
export interface ValeursFuturlog {
  numero_commande: string; numero_suivi: string | null; transporteur: string | null; numero_ticket: string | null;
  produits_concernes?: string | null; sku?: string | null; quantite?: string | null; date_premiere_demande?: string | null;
}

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
  // F1 : les deux lignes que le service ajoute à la description (core/modeles.ts rendreTicketDe) sont posées aussi dans l'application.
  if (sujet !== undefined && description !== undefined) return { sujet: sujet.trim(), texte: `${description.trim()}\n\nNuméro de commande : {order_number}\nN° de suivi : {tracking_number}` };
  return null;
}

const LIBELLES: Record<string, string> = {
  sku: 'référence du produit', quantite: 'quantité', attendu: 'ce qui était attendu', probleme_constate: 'problème constaté',
  produit_et_quantite_commandes: 'produits et quantités commandés', produit_et_quantite_recus: 'produits et quantités reçus',
  date_livraison: 'date de livraison', signature_livraison: 'signature à la livraison', adresse_livraison: 'nouvelle adresse',
  date_premiere_demande: 'date de la première demande', message_client: 'ce que dit la cliente', numero_ticket: 'n° du ticket',
  numero_suivi: 'n° de suivi', tracking_number: 'n° de suivi', transporteur: 'transporteur', produits_concernes: 'produits concernés (SKU)',
};

// Remplit les variables connues ; les autres deviennent « [à compléter : …] ». Le n° de commande s'écrit sans « # ».
export function remplirFuturlog(t: string, v: ValeursFuturlog): string {
  const numero = v.numero_commande.replace(/^#/, '');
  const connues: Record<string, string | null> = {
    numero_commande: numero, order_number: numero, numero_suivi: v.numero_suivi, tracking_number: v.numero_suivi,
    transporteur: v.transporteur, numero_ticket: v.numero_ticket,
    produits_concernes: v.produits_concernes ?? null, sku: v.sku ?? null, quantite: v.quantite ?? null, date_premiere_demande: v.date_premiere_demande ?? null,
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
  champ('produits_concernes', true), champ('numero_commande', true), champ('numero_suivi', true), champ('transporteur', true), champ('numero_ticket', true, true),
  champ('sku', false), champ('quantite', false), champ('probleme_constate', false), champ('adresse_livraison', false),
  champ('date_livraison', false), champ('message_client', false),
];

// Accolades qu'aucune valeur ne remplira (« {numéro} », « {nom} ») : refusées à l'enregistrement, elles partiraient telles quelles chez Futurlog.
export function champsInconnus(t: string): string[] {
  const connus = new Set(['numero_commande', 'order_number', ...Object.keys(LIBELLES)]);
  return [...new Set([...t.matchAll(/\{([^{}\n]*)\}/g)].filter((m) => !connus.has(m[1]!)).map((m) => m[0]))];
}

// Commande fictive de l'aperçu.
export const EXEMPLE_FUTURLOG: ValeursFuturlog = {
  numero_commande: '#19750', numero_suivi: '84154908', transporteur: 'Mondial Relay', numero_ticket: '556677', produits_concernes: '- SKU ABC123 × 1',
};

// Produits manquants (demande de Brow.X, commande 18335) : réponse de départ de l'application seule, aucun ticket automatique ne l'emploie.
export const MODELE_PRODUIT_MANQUANT: ModeleFuturlog = {
  cle: 'produit-manquant', titre: 'Produit manquant', sujet: 'Produit manquant – Commande n° {numero_commande}', relance: false,
  texte: 'Bonjour,\n\nCommande : {numero_commande}\nProduit manquant :\n{produits_concernes}\n\nMerci de vérifier la préparation et de nous confirmer l’erreur pour l’indemnisation.\n\nL’équipe Brow.X Professionnel',
};

// Dans l'application, la ligne d'un seul produit des modèles de ticket devient la liste des produits cochés ; le titre perd sa référence
// (avec deux produits, il resterait « à compléter »). Le service, lui, rend le fichier tel quel.
export const enListeDeProduits = (m: { sujet: string; texte: string }): { sujet: string; texte: string } => ({
  sujet: m.sujet.replace(/ – SKU \{sku\}/, ''),
  texte: m.texte.replace(/^(?:- SKU \{sku\} × \{quantite\}|SKU : \{sku\})$/m, '{produits_concernes}'),
});

export interface ProduitCommande { titre: string; variante: string | null; sku: string | null; quantite: number }
export const nomProduit = (p: ProduitCommande): string => (p.variante === null ? p.titre : `${p.titre}, ${p.variante}`);

// `choix` : indice de la ligne cochée → quantité concernée. {sku} et {quantite} ne sont remplis que pour une seule ligne cochée.
export function valeursProduits(produits: readonly ProduitCommande[], choix: Readonly<Record<number, number>>): { produits_concernes: string | null; sku: string | null; quantite: string | null } {
  const coches = produits.flatMap((p, i) => (choix[i] === undefined ? [] : [{ p, n: choix[i]! }]));
  const ligne = ({ p, n }: { p: ProduitCommande; n: number }) => (p.sku === null || p.sku === '' ? `- ${nomProduit(p)} (sans référence) × ${n}` : `- SKU ${p.sku} × ${n}`);
  const seul = coches.length === 1 ? coches[0]! : null;
  return { produits_concernes: coches.length === 0 ? null : coches.map(ligne).join('\n'), sku: seul?.p.sku || null, quantite: seul === null ? null : String(seul.n) };
}

// Texte retouché par l'équipe : ce qui avait été posé (liste, référence, « [à compléter] ») redevient un champ, puis le texte est rempli de nouveau ;
// le reste ne bouge pas. Une quantité déjà écrite (« 2 ») ne se retrouve pas sans risque : elle reste, l'appelant le dit.
export function ajusterTexte(actuel: string, avant: ValeursFuturlog, apres: ValeursFuturlog): string {
  const pose = (nom: string) => remplirFuturlog(`{${nom}}`, avant);
  let t = actuel.split(pose('produits_concernes')).join('{produits_concernes}');
  const sku = avant.sku ?? '';
  if (sku === '') t = t.split(pose('sku')).join('{sku}');
  else t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}-])${sku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}-])`, 'gu'), '{sku}');
  if ((avant.quantite ?? '') === '') t = t.split(pose('quantite')).join('{quantite}');
  // Seuls ces trois champs sont remplis : une accolade tapée par l'équipe reste telle quelle.
  return t.replace(/\{(produits_concernes|sku|quantite)\}/g, (_, nom: string) => remplirFuturlog(`{${nom}}`, apres));
}

// Comparaison de texte simple, sans IA : la référence écrite, le titre entier, ou tous les mots (au moins deux) du titre. Deux lignes de même
// titre ne se départagent que par la référence ou la variante.
const mots = (t: string): string => ` ${t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
export function reperer(message: string, produits: readonly ProduitCommande[]): boolean[] {
  const m = mots(message);
  const contient = (t: string | null): boolean => { const x = mots(t ?? ''); return x.trim() !== '' && m.includes(x); };
  return produits.map((p) => {
    if ((p.sku ?? '').length >= 3 && contient(p.sku)) return true;
    const titre = mots(p.titre).trim();
    const utiles = titre.split(' ').filter((x) => x.length >= 3);
    const nomme = (titre.length >= 5 && contient(p.titre)) || (utiles.length >= 2 && utiles.every((x) => m.includes(` ${x} `)));
    if (!nomme) return false;
    return produits.filter((q) => mots(q.titre).trim() === titre).length === 1 || contient(p.variante);
  });
}

// « Garder comme réponse type » : les références de cette commande ne sont pas figées.
export const generaliserProduits = (t: string): string => t.replace(/\r\n?/g, '\n').replace(/^- (?:SKU .+|.+ \(sans référence\)) × \d+(?:\n- (?:SKU .+|.+ \(sans référence\)) × \d+)*$/gm, '{produits_concernes}');
