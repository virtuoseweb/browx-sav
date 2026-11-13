// Lecture d'un e-mail de suivi de ticket Futurlog (outil Zendesk de Futurlog, docs/capacites-sav.md §6, preuve du 2026-11-13) : le n° de
// ticket et un statut en code, rien d'autre. Fonction pure sur le corps ; l'authentification et le domaine de l'expéditeur sont jugés par
// jobs/entree.ts (lireMailFuturlog), le rattachement au dossier par store/enquetes.ts (n° connu dans `tickets`). Jamais l'objet, jamais le
// n° de commande : seul le n° de ticket du corps rattache. Le corps n'est jamais gardé.

export const STATUTS_MAIL_FUTURLOG = ['recue', 'mise_a_jour', 'resolue', 'autre'] as const;
export type StatutMailFuturlog = (typeof STATUTS_MAIL_FUTURLOG)[number];

// Marqueur que Zendesk place en tête de ses notifications ; son absence : ce n'est pas une notification de ticket (écarté).
export const MARQUEUR_ZENDESK = '##- Veuillez saisir votre réponse au-dessus de cette ligne -##';

// Formes relevées le 2026-11-13 sur le ticket 106613 : « (106613) » et « n° #106613 ».
const FORMES_TICKET = [/\((\d{6})\)/g, /n°\s*#(\d{6})\b/gi];

// Formules de statut : aucune n'est encore relevée sur un vrai e-mail (seuls le marqueur et le n° le sont). Tant que le relevé n'est pas fait,
// tout e-mail lu porte le statut `autre` ; le rattachement, lui, ne dépend pas du statut.
const FORMULES: readonly { statut: Exclude<StatutMailFuturlog, 'autre'>; motif: RegExp }[] = [];

export type LectureMailFuturlog =
  | { type: 'lu'; ticket: string; statut: StatutMailFuturlog }
  | { type: 'ecarte'; raison: 'sans_marqueur' | 'sans_ticket' | 'ticket_ambigu' };

export function lireCorpsFuturlog(corps: string): LectureMailFuturlog {
  if (!corps.includes(MARQUEUR_ZENDESK)) return { type: 'ecarte', raison: 'sans_marqueur' };
  const numeros = new Set<string>();
  for (const forme of FORMES_TICKET) for (const m of corps.matchAll(forme)) numeros.add(m[1]!);
  if (numeros.size === 0) return { type: 'ecarte', raison: 'sans_ticket' };
  // Deux n° distincts : jamais le premier au hasard, l'e-mail est écarté.
  if (numeros.size > 1) return { type: 'ecarte', raison: 'ticket_ambigu' };
  const statut = FORMULES.find((f) => f.motif.test(corps))?.statut ?? 'autre';
  return { type: 'lu', ticket: [...numeros][0]!, statut };
}
