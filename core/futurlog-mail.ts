// Lecture d'un e-mail de suivi de ticket Futurlog (outil Zendesk de Futurlog, docs/capacites-sav.md §6, preuve du 2026-11-13) : le n° de
// ticket et un statut en code, rien d'autre. Fonction pure sur le corps ; l'authentification et le domaine de l'expéditeur sont jugés par
// jobs/entree.ts (lireMailFuturlog), le rattachement au dossier par store/enquetes.ts (n° connu dans `tickets`). Jamais l'objet, jamais le
// n° de commande : seul le n° de ticket du corps rattache. Le corps n'est jamais gardé.

// Lot V3a (h12/auto-validations.md D-V3a) : `erreur_reconnue` (ticket F2) et `adresse_modifiee` (ticket F7) sont des constats lus dans le dernier commentaire de Futurlog.
export const STATUTS_MAIL_FUTURLOG = ['recue', 'mise_a_jour', 'resolue', 'autre', 'erreur_reconnue', 'adresse_modifiee'] as const;
export type StatutMailFuturlog = (typeof STATUTS_MAIL_FUTURLOG)[number];

// Marqueur que Zendesk place en tête de ses notifications ; son absence : ce n'est pas une notification de ticket (écarté).
export const MARQUEUR_ZENDESK = '##- Veuillez saisir votre réponse au-dessus de cette ligne -##';

// Formes relevées le 2026-11-13 sur le ticket 106613 : « (106613) » et « n° #106613 ».
const FORMES_TICKET = [/\((\d{6})\)/g, /n°\s*#(\d{6})\b/gi];

// Formules de statut : aucune n'est relevée sur un vrai e-mail (seuls le marqueur et le n° le sont). Elles viennent d'un réglage (table `parametres`,
// clés formules_futurlog_<statut>), vide par défaut : sans réglage, tout e-mail lu porte le statut `autre` et reste à lire par l'équipe. Le
// rattachement, lui, ne dépend pas du statut. Aucune phrase réelle n'est écrite ici.
export const STATUTS_FORMULE = ['recue', 'resolue'] as const satisfies readonly StatutMailFuturlog[];
export type StatutFormule = (typeof STATUTS_FORMULE)[number];
// Constats lus (lot V3a) : liste à part. Ces deux statuts ne se cherchent que dans le texte situé avant le séparateur de l'historique (lireCorpsFuturlog) ; sans
// séparateur posé et trouvé, ils sont impossibles : le ticket F2 cite le message de la cliente, et Zendesk recopie l'historique (une cliente injecterait la formule).
export const STATUTS_CONSTAT = ['erreur_reconnue', 'adresse_modifiee'] as const satisfies readonly StatutMailFuturlog[];
export type StatutConstat = (typeof STATUTS_CONSTAT)[number];
// Ticket qui porte chaque constat : un constat lu sur un autre ticket reste `autre`, donc à lire par l'équipe.
export const TICKET_DU_CONSTAT: Readonly<Record<StatutConstat, string>> = { erreur_reconnue: 'F2', adresse_modifiee: 'F7' };
// Motifs des décisions que le service écrit pour un constat lu (store/constats-lus.ts) ; libellés : application/lib/libelles.ts MOTIFS_ECRITURE et vocabulaire-equipe.ts MOTIFS_EQUIPE.
// Les deux premiers sont la trace d'un constat fait (route aucune_action) ; les autres, un constat que le service n'a pas pu faire (exception : la réponse reste à lire). Peu de motifs,
// chacun dit à l'équipe quoi faire ; tout refus sans motif propre devient `constat_lu_impossible` (réglage illisible, commande ou ticket inattendu).
export const MOTIFS_CONSTAT_LU = [
  'constat_lu_renvoi_prepare', 'constat_lu_adresse_constatee', // trace d'un constat fait (aucune_action)
  'constat_lu_position_coupee', 'constat_lu_deja_ouvert', 'constat_lu_deja_constate', 'constat_lu_sans_lignes', 'constat_lu_ticket_ferme', 'constat_lu_sans_geste', 'constat_lu_impossible',
] as const;
// Les sept motifs d'exception : ceux que « Réclamation réglée » règle avec le ticket (store/suivi-reclamation.ts MOTIFS_DU_TICKET).
export const MOTIFS_CONSTAT_LU_EXCEPTION = MOTIFS_CONSTAT_LU.filter((m) => m !== 'constat_lu_renvoi_prepare' && m !== 'constat_lu_adresse_constatee');
export type FormulesFuturlog = { readonly [s in StatutFormule | StatutConstat]?: readonly string[] };

export const cleFormules = (s: StatutFormule | StatutConstat): string => `formules_futurlog_${s}`;
export const CLE_SEPARATEUR = 'futurlog_separateur_historique';
// Clés réglables de la lecture des e-mails Futurlog (store/reglages.ts) : administration seule dans les deux sens, panneau (core/gestes-positions.ts).
export const CLES_MAIL_FUTURLOG: readonly string[] = [...STATUTS_FORMULE.map(cleFormules), ...STATUTS_CONSTAT.map(cleFormules), CLE_SEPARATEUR];

export interface ReglagesMailFuturlog {
  readonly formules: FormulesFuturlog;
  readonly separateur: string | null;
}
export const SANS_REGLAGE: ReglagesMailFuturlog = Object.freeze({ formules: Object.freeze({}), separateur: null });

// Tickets dont le rendu recopie un texte de la cliente (F2 : son message ; F7 : son adresse). Une formule trouvée dans tout le corps pourrait venir
// de ce texte cité : tant que le séparateur de l'historique n'est pas posé, ces tickets restent `autre` (contenu d'e-mail = donnée non fiable).
export const TICKETS_TEXTE_CLIENTE = ['F2', 'F7'] as const;

// Repli de comparaison : minuscules, accents retirés, apostrophes droites, espaces (insécables compris) réduits.
export function replier(t: string): string {
  return t
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const MARQUEUR_REPLIE = replier(MARQUEUR_ZENDESK);
const LONGUEUR_MIN = 6;
const LONGUEUR_MAX = 120;
const FORMULES_MAX = 10;

// Une phrase de formule ou de séparateur : 6 à 120 caractères après repli, aucun chiffre (un n° de ticket ou de commande ne se lit jamais comme
// une formule), ni le marqueur Zendesk ni un morceau de lui. Les erreurs ne citent jamais le texte.
function phraseValide(l: string): boolean {
  const r = replier(l);
  return r.length >= LONGUEUR_MIN && r.length <= LONGUEUR_MAX && !/\p{N}/u.test(l) && !MARQUEUR_REPLIE.includes(r) && !r.includes(MARQUEUR_REPLIE);
}

// Valeur du réglage `formules_futurlog_<statut>` : 0 à 10 phrases, une par ligne (lignes blanches ignorées, doublons repliés retirés). Lève sur une forme refusée.
export function formulesDeValeur(brute: string | null): string[] {
  if (brute === null) return [];
  const lignes = brute.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
  const vues = new Set<string>();
  const sorties: string[] = [];
  for (const l of lignes) {
    if (!phraseValide(l)) throw new Error('formules Futurlog : phrase refusée (6 à 120 caractères, sans chiffre ni marqueur Zendesk)');
    const r = replier(l);
    if (vues.has(r)) continue;
    vues.add(r);
    sorties.push(l);
  }
  if (sorties.length > FORMULES_MAX) throw new Error(`formules Futurlog : ${FORMULES_MAX} phrases au plus`);
  return sorties;
}

// Valeur du réglage `futurlog_separateur_historique` : une seule ligne, mêmes bornes. Absent ou vide : null (aucun séparateur).
export function separateurDeValeur(brute: string | null): string | null {
  if (brute === null) return null;
  const t = brute.trim();
  if (t === '') return null;
  if (/[\r\n]/.test(t) || !phraseValide(t)) throw new Error('séparateur Futurlog : une ligne de 6 à 120 caractères, sans chiffre ni marqueur Zendesk');
  return t;
}

export type SectionLue = 'commentaire' | 'corps';
export type LectureMailFuturlog =
  | { type: 'lu'; ticket: string; statut: StatutMailFuturlog; section: SectionLue }
  | { type: 'ecarte'; raison: 'sans_marqueur' | 'sans_ticket' | 'ticket_ambigu' };

// Statut d'après les formules, dans le texte `cherche` (déjà replié), parmi `statuts`. Deux statuts trouvés, ou aucun : `autre`.
function statutDesFormules(cherche: string, formules: FormulesFuturlog, statuts: readonly (StatutFormule | StatutConstat)[]): StatutMailFuturlog {
  const trouves = statuts.filter((s) => (formules[s] ?? []).some((f) => {
    const r = replier(f);
    return r !== '' && cherche.includes(r);
  }));
  return trouves.length === 1 ? trouves[0]! : 'autre';
}

export function lireCorpsFuturlog(corps: string, r: ReglagesMailFuturlog = SANS_REGLAGE): LectureMailFuturlog {
  const debut = corps.indexOf(MARQUEUR_ZENDESK);
  if (debut < 0) return { type: 'ecarte', raison: 'sans_marqueur' };
  const numeros = new Set<string>();
  for (const forme of FORMES_TICKET) for (const m of corps.matchAll(forme)) numeros.add(m[1]!);
  if (numeros.size === 0) return { type: 'ecarte', raison: 'sans_ticket' };
  // Deux n° distincts : jamais le premier au hasard, l'e-mail est écarté.
  if (numeros.size > 1) return { type: 'ecarte', raison: 'ticket_ambigu' };
  const ticket = [...numeros][0]!;
  const apresMarqueur = replier(corps.slice(debut + MARQUEUR_ZENDESK.length));
  // Sans séparateur : les constats lus (V3a) ne sont jamais cherchés, seuls « reçue » et « résolue » le sont, dans tout le corps.
  if (r.separateur === null) return { type: 'lu', ticket, statut: statutDesFormules(apresMarqueur, r.formules, STATUTS_FORMULE), section: 'corps' };
  // Séparateur posé : seul le dernier commentaire (au-dessus de sa première occurrence) est lu ; absent du mail, rien n'est lu. Les quatre statuts s'y cherchent
  // ensemble : deux statuts trouvés, de constat ou non, donnent `autre`.
  const coupe = apresMarqueur.indexOf(replier(r.separateur));
  if (coupe < 0) return { type: 'lu', ticket, statut: 'autre', section: 'commentaire' };
  return { type: 'lu', ticket, statut: statutDesFormules(apresMarqueur.slice(0, coupe), r.formules, [...STATUTS_FORMULE, ...STATUTS_CONSTAT]), section: 'commentaire' };
}

// Statut retenu pour le ticket de code `code` (F1, F2…) : un ticket qui recopie un texte de la cliente ne prend aucun statut d'une formule cherchée dans tout le corps.
// Sans séparateur (formule cherchée dans tout le corps), « reçue » n'est jamais retenu, quel que soit le code : Futurlog recopie son accusé sous une
// réponse de fond, qui serait sinon classée sans exception (revue de l'intégration, 2026-11-21). Sens sûr : une exception de plus, jamais de moins.
export function statutRetenu(l: { statut: StatutMailFuturlog; section: SectionLue }, code: string): StatutMailFuturlog {
  // Lot V3a : un constat lu ne vaut que dans le dernier commentaire (section commentaire) et sur le ticket qui le porte (F2 : erreur, F7 : adresse) ; sinon `autre`.
  if ((STATUTS_CONSTAT as readonly string[]).includes(l.statut)) return l.section === 'commentaire' && TICKET_DU_CONSTAT[l.statut as StatutConstat] === code ? l.statut : 'autre';
  if (l.section === 'corps' && l.statut === 'recue') return 'autre';
  return (TICKETS_TEXTE_CLIENTE as readonly string[]).includes(code) && l.section === 'corps' ? 'autre' : l.statut;
}
