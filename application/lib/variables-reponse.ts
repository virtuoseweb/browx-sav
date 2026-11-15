// Variables des réponses types : module sans import, utilisable par le composant client (components/reponses-types.tsx) comme par le serveur.
// Détail et règles : lib/reponses-equipe.ts.
export const VARIABLES_REPONSE = ['prenom', 'nom', 'numero_commande', 'email', 'telephone', 'lien_suivi', 'numero_suivi', 'adresse'] as const;
export type VariableReponse = (typeof VARIABLES_REPONSE)[number];
export type Valeurs = Partial<Record<VariableReponse | 'lien_portail', string | null | undefined>>;

export const VARIABLE = /\{([a-z_]+)\}/g;
export const presente = (v: string | null | undefined): v is string => typeof v === 'string' && v.trim() !== '';

// Noms des variables qui restent dans le texte, dans l'ordre, sans doublon.
export const variablesRestantes = (texte: string): string[] => [...new Set([...texte.matchAll(VARIABLE)].map((m) => m[1]!))];

// Variables remplies par leur valeur ; les autres restent écrites telles quelles (« {prenom} »). Une valeur qui porte elle-même une accolade
// n'est pas posée (elle ferait croire à une variable) : la variable reste visible.
export function remplir(texte: string, valeurs: Valeurs): { texte: string; restantes: string[] } {
  const rempli = texte.replace(VARIABLE, (tel, nom: string) => {
    const v = (valeurs as Record<string, string | null | undefined>)[nom];
    return presente(v) && !/[{}]/.test(v) ? v.trim() : tel;
  });
  return { texte: rempli, restantes: variablesRestantes(rempli) };
}

