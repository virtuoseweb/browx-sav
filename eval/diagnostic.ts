// Diagnostic agrégé de l'extraction M1 : compteurs, formes et classes de position, jamais un mot du client.
// Fonction pure : prend les textes produits par les étapes précises (avant le filet) et rejoue le filet.
// Seules sorties permises : nombres, noms de champs, de catégories et de classes, formes (a, A, 9, ponctuation).
import { appliquerFilet } from '../core/anonymize.ts';
import {
  CATEGORIES, compteursVides, correspondances, detailsFinDeMessage, detailsNomsProbables, DETECTES, scan,
} from '../core/leak-check.ts';
import type { Categorie, Compteurs, Detecte } from '../core/leak-check.ts';
import type { Source } from '../core/types.ts';

export const CHAMPS = ['customerText', 'teamReplies', 'subject', 'labels', 'formCategory'] as const;
export type Champ = (typeof CHAMPS)[number];
// Champs de texte libre : noms et fin de message ; champs courts : noms seulement (comme scanner()).
const CHAMPS_LIBRES: ReadonlySet<Champ> = new Set(['customerText', 'teamReplies']);
// Champs courts : noms probables mesurés comme pour le texte libre, fin de message sans objet.
const modeDuChamp = (champ: Champ): true | 'court' => (CHAMPS_LIBRES.has(champ) ? true : 'court');

export const CLASSES_POSITION = [
  'debut_de_ligne', 'milieu_de_ligne', 'ligne_courte_isolee', 'apres_salutation', 'dans_3_dernieres_lignes',
] as const;

export interface TextesAvantFilet {
  customerText: string;
  teamReplies: string[];
  subject: string;
  labels: string[];
  formCategory: string | null;
}

export interface EntreeDiagnostic {
  source: Source;
  noms: string[];
  avant: TextesAvantFilet;
}

export interface PropreAdresse {
  total: number;
  replyToExterne: number;
  shopifyOuFormulaire: number;
}

export interface Mesure { occurrences: number; fils: number }
export interface Forme { forme: string; n: number }
export interface Positions { classes: Record<string, number>; longueurMots: Record<string, number> }

export interface Diagnostic {
  fils: number;
  keptParSource: Record<Source, number>;
  propreAdresse: PropreAdresse;
  champs: Record<Champ, { avant: Record<Categorie, Mesure>; apres: Record<Categorie, Mesure> }>;
  formes: Record<Champ, Record<Detecte, Forme[]>>;
  positions: { nom_probable: Record<'customerText' | 'teamReplies', Positions>; fin_de_message: Record<'customerText' | 'teamReplies', Positions> };
  filet: {
    jetonsNomAjoutes: number;
    lignesRetirees: number;
    partMasqueeMoyenne: number; // (mots masqués + mots des lignes retirées) / mots, moyenne par customerText non vide
    partMasqueeP95: number;
  };
}

// Lettres minuscules -> a, majuscules -> A, chiffres -> 9, le reste gardé, tronqué à 40 caractères.
export function formeDe(s: string): string {
  let sortie = '';
  for (const c of s) {
    if (/\p{Lu}/u.test(c)) sortie += 'A';
    else if (/\p{L}/u.test(c)) sortie += 'a';
    else if (/\p{N}/u.test(c)) sortie += '9';
    else if (/\p{M}/u.test(c)) continue;
    else if (/\s/u.test(c)) sortie += ' ';
    else if (c >= '!' && c <= '~') sortie += c; // ASCII imprimable seulement : tout autre symbole (lettres cerclées...) devient '?'
    else sortie += '?';
  }
  return Array.from(sortie).slice(0, 40).join('');
}

const SALUTATION = /^\s*(?:bonjour|bonsoir|salut|hello|hi|hey|dear|hola|ciao|buongiorno|buonasera|hallo|cher|chère|chere|gentile|estimad[oa]|liebe[r]?)(?![\p{L}])/iu;

const compter = (): Record<Categorie, Mesure> =>
  Object.fromEntries(CATEGORIES.map((k) => [k, { occurrences: 0, fils: 0 }])) as Record<Categorie, Mesure>;

const classeLongueur = (n: number): string => `mots_${n >= 5 ? '5+' : n}`;
const incr = (h: Record<string, number>, k: string): void => { h[k] = (h[k] ?? 0) + 1; };
const positionsVides = (): Positions => ({ classes: Object.fromEntries(CLASSES_POSITION.map((c) => [c, 0])), longueurMots: {} });

function textesDuChamp(t: TextesAvantFilet, champ: Champ): string[] {
  const v = t[champ];
  return Array.isArray(v) ? v : v ? [v] : [];
}

export function percentile95(valeurs: number[]): number {
  if (valeurs.length === 0) return 0;
  const tri = [...valeurs].sort((a, b) => a - b);
  return tri[Math.max(0, Math.ceil(0.95 * tri.length) - 1)];
}

const arrondir = (x: number): number => Math.round(x * 10000) / 10000;

export function diagnostiquer(entrees: EntreeDiagnostic[], propreAdresse: PropreAdresse): Diagnostic {
  const champs = Object.fromEntries(CHAMPS.map((c) => [c, { avant: compter(), apres: compter() }])) as Diagnostic['champs'];
  const histo = Object.fromEntries(
    CHAMPS.map((c) => [c, Object.fromEntries(DETECTES.map((k) => [k, new Map<string, number>()]))]),
  ) as Record<Champ, Record<Detecte, Map<string, number>>>;
  const positions: Diagnostic['positions'] = {
    nom_probable: { customerText: positionsVides(), teamReplies: positionsVides() },
    fin_de_message: { customerText: positionsVides(), teamReplies: positionsVides() },
  };
  const keptParSource: Record<Source, number> = { formulaire: 0, email: 0 };
  let jetons = 0;
  let lignes = 0;
  const parts: number[] = [];

  for (const e of entrees) {
    keptParSource[e.source]++;
    for (const champ of CHAMPS) {
      const libre = modeDuChamp(champ);
      const totalAvant: Compteurs = compteursVides();
      const totalApres: Compteurs = compteursVides();
      for (const texte of textesDuChamp(e.avant, champ)) {
        const filet = appliquerFilet(texte, libre);
        for (const [cible, t] of [[totalAvant, texte], [totalApres, filet.texte]] as Array<[Compteurs, string]>) {
          const c = scan(t, e.noms, libre);
          for (const k of CATEGORIES) cible[k] += c[k];
        }
        jetons += filet.nomsAjoutes;
        lignes += filet.lignesRetirees;
        if (champ === 'customerText') {
          const mots = texte.split(/\s+/).filter(Boolean).length;
          if (mots > 0) parts.push(Math.min(1, (filet.motsMasques + filet.motsRetires) / mots));
        }
        const trouvees = correspondances(texte);
        for (const k of DETECTES) for (const m of trouvees[k]) histoAjouter(histo[champ][k], formeDe(m));
        if (champ === 'customerText' || champ === 'teamReplies') {
          const cible = (k: 'nom_probable' | 'fin_de_message'): Positions => positions[k][champ];
          for (const d of detailsNomsProbables(texte)) {
            const p = cible('nom_probable');
            if (d.type === 'ligne') incr(p.classes, 'ligne_courte_isolee');
            else incr(p.classes, d.indiceMot === 0 ? 'debut_de_ligne' : 'milieu_de_ligne');
            if (SALUTATION.test(d.precedente) || (d.indiceMot > 0 && SALUTATION.test(d.ligne))) incr(p.classes, 'apres_salutation');
            if (d.rangDepuisLaFin <= 2) incr(p.classes, 'dans_3_dernieres_lignes');
            incr(p.longueurMots, classeLongueur(d.type === 'paire' ? 2 : d.nbMots));
          }
          for (const d of detailsFinDeMessage(texte)) {
            const p = cible('fin_de_message');
            incr(p.classes, 'ligne_courte_isolee');
            if (d.rangDepuisLaFin <= 2) incr(p.classes, 'dans_3_dernieres_lignes');
            incr(p.longueurMots, classeLongueur(d.nbMots));
          }
        }
      }
      for (const k of CATEGORIES) {
        champs[champ].avant[k].occurrences += totalAvant[k];
        champs[champ].apres[k].occurrences += totalApres[k];
        if (totalAvant[k] > 0) champs[champ].avant[k].fils++;
        if (totalApres[k] > 0) champs[champ].apres[k].fils++;
      }
    }
  }

  const formes = Object.fromEntries(
    CHAMPS.map((c) => [
      c,
      Object.fromEntries(
        DETECTES.map((k) => [
          k,
          [...histo[c][k].entries()]
            .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
            .slice(0, 30)
            .map(([forme, n]) => ({ forme, n })),
        ]),
      ),
    ]),
  ) as Diagnostic['formes'];

  return {
    fils: entrees.length,
    keptParSource,
    propreAdresse: { ...propreAdresse },
    champs,
    formes,
    positions,
    filet: {
      jetonsNomAjoutes: jetons,
      lignesRetirees: lignes,
      partMasqueeMoyenne: arrondir(parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0),
      partMasqueeP95: arrondir(percentile95(parts)),
    },
  };
}

function histoAjouter(h: Map<string, number>, cle: string): void {
  h.set(cle, (h.get(cle) ?? 0) + 1);
}

// Résumé console : nombres seulement.
export function resumeDiagnostic(d: Diagnostic): string[] {
  const lignes = [
    `diagnostic : ${d.fils} fils conservés (formulaire ${d.keptParSource.formulaire}, e-mail ${d.keptParSource.email})`,
    `propre_adresse : ${d.propreAdresse.total} dont Reply-To externe ${d.propreAdresse.replyToExterne}, expéditeur Shopify ou marqueur de formulaire ${d.propreAdresse.shopifyOuFormulaire}`,
  ];
  for (const champ of CHAMPS) {
    const f = (m: Record<Categorie, Mesure>): string =>
      CATEGORIES.filter((k) => m[k].occurrences > 0).map((k) => `${k} ${m[k].occurrences}/${m[k].fils} fils`).join(', ') || 'rien';
    lignes.push(`  ${champ} avant filet : ${f(d.champs[champ].avant)} ; après : ${f(d.champs[champ].apres)}`);
  }
  lignes.push(
    `filet : ${d.filet.jetonsNomAjoutes} jetons [NOM] ajoutés, ${d.filet.lignesRetirees} lignes retirées, part masquée moyenne ${d.filet.partMasqueeMoyenne}, p95 ${d.filet.partMasqueeP95}`,
  );
  return lignes;
}
