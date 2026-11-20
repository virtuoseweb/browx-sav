// Relecture des valeurs proposées (H12 a, lot V, conception §7.3) : job CLI hors du passage, lancé en tête du job `recapitulatif` (veille.yml, jours
// ouvrés), coupé par défaut : sans `valeurs_relecture_active` à « oui » (administration), aucune requête et rien n'est écrit. Bornes : 30 requêtes au
// plus, 10 s par requête, 60 s en tout ; au-delà, les valeurs restantes sont illisibles (rien suspendu, relecture non avancée). Garde de masse : plus de
// la moitié des valeurs relues jugées périmées = exécution illisible, une seule alerte. Une valeur suspendue écrit son journal et une alerte, une fois.
// Lecture publique seulement (connectors/pages-publiques.ts) : aucun jeton, aucune écriture externe, aucun prix comparé.
import { lireFicheProduit, lirePolitiqueLivraison } from '../connectors/pages-publiques.ts';
import { juger, lecturesDe, masseIllisible } from '../core/valeurs-relecture.ts';
import type { CleLecture, Lecture } from '../core/valeurs-relecture.ts';
import { erreurCourte, exigerTables, lireInterrupteur, ouvrir, requeteParametre } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { CLE_VALEURS_RELECTURE, valeurEffective } from '../store/reglages.ts';
import { alerterRelectureIllisible, marquerRelue, suspendreValeur } from '../store/valeurs.ts';
import { lireLignesValeurs } from '../store/valeurs-lecture.ts';
import { ecrireResume } from './resume.ts';

export const REQUETES_MAX = 30;
export const DELAI_REQUETE_MS = 10_000;
export const BUDGET_MS = 60_000;

export interface Lecteur { produit(handle: string): Promise<Lecture>; politique(): Promise<Lecture> }
export interface BilanRelecture { etat: 'coupe' | 'masse' | 'fait'; requetes: number; inchangees: number; suspendues: number; illisibles: number; dejaSuspendues: number }

export async function relireValeurs(d: { db: Db; lecteur: Lecteur; maintenant: Date; horloge?: () => number; budgetMs?: number; requetesMax?: number }): Promise<BilanRelecture> {
  const horloge = d.horloge ?? Date.now;
  const debut = horloge();
  const lignes = (await lireLignesValeurs(d.db)).filter((l) => l.origine === 'delegation');
  const aRelire = lignes.filter((l) => l.perimeeLe === null);
  const cles = [...new Set(aRelire.flatMap(lecturesDe))].filter((c) => !c.startsWith('inconnue:'));
  const lectures = new Map<CleLecture, Lecture>();
  let requetes = 0;
  for (const c of cles) {
    if (requetes >= (d.requetesMax ?? REQUETES_MAX) || horloge() - debut >= (d.budgetMs ?? BUDGET_MS)) break; // le reste : illisible
    requetes += 1;
    lectures.set(c, c === 'politique' ? await d.lecteur.politique() : await d.lecteur.produit(c.slice(2)));
  }
  const issues = aRelire.map((l) => ({ l, r: juger(l, lectures) }));
  const relues = issues.filter((x) => x.r.issue !== 'illisible');
  const perimees = relues.filter((x) => x.r.issue === 'perimee');
  const bilan: BilanRelecture = { etat: 'fait', requetes, inchangees: 0, suspendues: 0, illisibles: issues.length - relues.length, dejaSuspendues: lignes.length - aRelire.length };
  if (masseIllisible(perimees.length, relues.length)) {
    await alerterRelectureIllisible(d.db, perimees.length, relues.length);
    return { ...bilan, etat: 'masse', illisibles: issues.length };
  }
  for (const { l, r } of issues) {
    if (r.issue === 'inchangee') {
      await marquerRelue(d.db, l.cle, d.maintenant);
      bilan.inchangees += 1;
    } else if (r.issue === 'perimee') {
      if ((await suspendreValeur(d.db, l.cle, r.motif, d.maintenant)) === 'suspendue') bilan.suspendues += 1;
    }
  }
  return bilan;
}

export async function relectureOuverte(db: Db): Promise<boolean> {
  const [l] = await requeteParametre(db, CLE_VALEURS_RELECTURE);
  return valeurEffective(CLE_VALEURS_RELECTURE, l?.valeur ?? null) === 'oui';
}

export function resumerRelecture(b: BilanRelecture): string {
  if (b.etat === 'coupe') return 'Relecture des valeurs proposées : coupée (valeurs_relecture_active), rien n’est lu.';
  if (b.etat === 'masse') return `Relecture des valeurs proposées : jugée illisible (plus de la moitié changées), rien n’est suspendu ; ${b.requetes} lectures.`;
  return `Relecture des valeurs proposées : ${b.inchangees} relues, ${b.suspendues} suspendues, ${b.illisibles} illisibles, ${b.dejaSuspendues} déjà à revoir ; ${b.requetes} lectures.`;
}

export async function main(env: Record<string, string | undefined> = process.env, lecteur?: Lecteur): Promise<number> {
  if (!env.DATABASE_URL?.trim()) throw new Error('variables manquantes : DATABASE_URL');
  const base = ouvrir(env.DATABASE_URL);
  try {
    await exigerTables(base.sql as unknown as Parameters<typeof exigerTables>[0], ['valeurs_proposees', 'journal_reglages', 'alertes', 'parametres']);
    if (await lireInterrupteur(base.db)) {
      console.log('interrupteur d’arrêt actif : aucune lecture');
      return 0;
    }
    // Réglage lu avant toute requête : coupé, aucun appel réseau.
    if (!(await relectureOuverte(base.db))) {
      console.log(resumerRelecture({ etat: 'coupe', requetes: 0, inchangees: 0, suspendues: 0, illisibles: 0, dejaSuspendues: 0 }));
      return 0;
    }
    const controle = new AbortController();
    const minuteur = setTimeout(() => controle.abort(), BUDGET_MS);
    try {
      const o = { delaiMs: DELAI_REQUETE_MS, signal: controle.signal };
      const b = await relireValeurs({ db: base.db, lecteur: lecteur ?? { produit: (h) => lireFicheProduit(h, o), politique: () => lirePolitiqueLivraison(o) }, maintenant: new Date() });
      console.log(resumerRelecture(b));
      ecrireResume(`## Valeurs proposées\n\n- ${resumerRelecture(b)}\n`);
      return 0;
    } finally {
      clearTimeout(minuteur);
    }
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main().then((code) => { process.exitCode = code; }, (e: unknown) => {
    const notre = e instanceof Error && /^(variables manquantes|tables absentes)/.test(e.message);
    console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
    process.exitCode = 1;
  });
}
