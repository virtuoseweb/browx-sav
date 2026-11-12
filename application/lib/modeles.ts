// Libellés de la page /modeles (docs/application.md §2, phase 7) : erreurs du parseur de core/modeles.ts rendues lisibles, nom court de
// chaque modèle. Fonctions pures, testées par lib/modeles.spec.ts ; aucune valeur saisie n'est reprise (seulement codes et noms).
const ERREURS: Record<string, string> = {
  variable_manquante: 'Variable non permise pour ce modèle (ou {prenom} hors de la ligne « Bonjour {prenom}, »)',
  variable_invalide: 'Variable de forme invalide',
  modele_illisible: 'Modèle illisible : il faut exactement un bloc de texte entre deux lignes ```, sans crochet ni accolade hors des variables',
  piece_refusee: 'Pièce jointe refusée',
  piece_alteree: 'Pièce jointe altérée',
  texte_trop_long: 'Texte trop long ou vide',
  donnee_personnelle: 'Donnée personnelle écrite en dur (un modèle sert à toutes les clientes)',
};
const NOMS: Record<string, string> = {
  adresse_email: 'adresse e-mail', telephone: 'n° de téléphone', numero_commande: 'n° de commande', residu: 'crochet ou accolade',
  contenu: 'contenu',
};

// Détail repris de l'URL de retour : seulement la forme d'un ErreurModele.detail (code, noms de variables ou de fichier), sinon ignoré.
export const detailLisible = (d: string | undefined): string | null => (d !== undefined && /^[a-z_]{1,40}(?::[a-z0-9_.,-]{1,160})?$/.test(d) ? d : null);

// `detail` : ErreurModele.detail (« code:nom1,nom2 ») ou un code de refus de store/modeles.ts.
export function messageRefus(code: string, detail: string | null): string {
  if (code === 'code_inconnu') return 'Modèle inconnu.';
  if (code === 'auteur_invalide') return 'Adresse de session illisible.';
  if (code === 'version_inconnue') return 'Version introuvable pour ce modèle.';
  if (code === 'confirmation_requise') return 'Refusé : la case de confirmation n\u2019était pas cochée.';
  if (code === 'version_changee') return 'Refusé : ce modèle a changé depuis l\u2019ouverture de la page (autre enregistrement). Rien n\u2019a été écrit : rechargez, puis reprenez votre modification.';
  if (code !== 'modele_invalide' || detail === null) return 'Refusé.';
  const [cle, noms = ''] = detail.split(':');
  const base = ERREURS[cle!] ?? 'Modèle refusé par le parseur';
  const liste = noms.split(',').filter((n) => n !== '' && !n.endsWith('.md')).map((n) => (NOMS[n] ? NOMS[n] : `{${n}}`));
  return `${base}${liste.length > 0 ? ` : ${liste.join(', ')}` : ''}.`;
}

export const NOM_MODELE: Record<string, string> = {
  T1: 'Colis en attente chez le transporteur', T2: 'Réclamation en cours', T3: 'Rétractation et retour', T4: 'Erreur de produit : justificatifs',
  T5: 'Erreur de produit : prise en charge', T6: 'Livré non reçu : n° de commande', T7: 'Livré non reçu : vérifications', T8: 'Livré non reçu : litige accepté',
  T9: 'Demande de précision', F1: 'Ticket Futurlog : réclamation colis', F2: 'Ticket Futurlog : erreur de préparation', F3: 'Ticket Futurlog : livré non reçu',
  F4: 'Relance Futurlog : erreur de préparation', F5: 'Relance Futurlog : livré non reçu',
};
