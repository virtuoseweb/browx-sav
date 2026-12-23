// Variables des réponses types : module sans import, utilisable par le composant client (components/reponses-types.tsx) comme par le serveur.
// Détail et règles : lib/reponses-equipe.ts.
export const VARIABLES_REPONSE = ['prenom', 'nom', 'numero_commande', 'email', 'telephone', 'lien_suivi', 'numero_suivi', 'transporteur', 'adresse'] as const;
export type VariableReponse = (typeof VARIABLES_REPONSE)[number];
export type Valeurs = Partial<Record<VariableReponse | 'lien_portail', string | null | undefined>>;

// Les réponses types de Brow.X nomment autrement la même valeur (templates/) : le n° du colis et le transporteur.
const MEME_VALEUR: Readonly<Record<string, VariableReponse>> = { numero_colis: 'numero_suivi', nom_transporteur: 'transporteur' };

export const VARIABLE = /\{([a-z_]+)\}/g;
export const presente = (v: string | null | undefined): v is string => typeof v === 'string' && v.trim() !== '';

// Noms des variables qui restent dans le texte, dans l'ordre, sans doublon.
export const variablesRestantes = (texte: string): string[] => [...new Set([...texte.matchAll(VARIABLE)].map((m) => m[1]!))];

// Variables remplies par leur valeur ; les autres restent écrites telles quelles (« {prenom} »). Une valeur qui porte elle-même une accolade
// n'est pas posée (elle ferait croire à une variable) : la variable reste visible.
export function remplir(texte: string, valeurs: Valeurs): { texte: string; restantes: string[] } {
  const rempli = texte.replace(VARIABLE, (tel, nom: string) => {
    const connues = valeurs as Record<string, string | null | undefined>;
    const v = presente(connues[nom]) ? connues[nom] : connues[MEME_VALEUR[nom] ?? nom];
    return presente(v) && !/[{}]/.test(v) ? v.trim() : tel;
  });
  return { texte: rempli, restantes: variablesRestantes(rempli) };
}

// « Partir d'une réponse enregistrée » (/modeles/[code], H12 c, conception `connaissance.md` §6.4) : table FERMÉE des variables d'une réponse
// enregistrée vers celles d'une réponse type. Nom, e-mail, téléphone et adresse n'ont pas d'équivalent (une réponse type n'en reçoit jamais).
export const CORRESPONDANCE_VARIABLES: Readonly<Record<string, string | null>> = {
  prenom: 'prenom', numero_commande: 'numero_commande', lien_suivi: 'lien_suivi', numero_suivi: 'numero_suivi', lien_portail: 'lien_portail',
  nom: null, email: null, telephone: null, adresse: null, transporteur: null,
};

// Texte d'une réponse enregistrée traduit pour une réponse type dont `permises` sont les variables. Refus si une variable n'a pas d'équivalent
// dans la table ou n'est pas permise par ce texte : `sans` en donne les noms (libellés en mots par l'appelant). Rien d'autre n'est changé.
export function versReponseType(texte: string, permises: readonly string[]): { ok: true; texte: string } | { ok: false; sans: string[] } {
  const sans = variablesRestantes(texte).filter((n) => { const c = CORRESPONDANCE_VARIABLES[n]; return c === undefined || c === null || !permises.includes(c); });
  if (sans.length > 0) return { ok: false, sans };
  return { ok: true, texte: texte.replace(VARIABLE, (_, n: string) => `{${CORRESPONDANCE_VARIABLES[n]}}`).replace(/\r\n?/g, '\n').trim() };
}
