// Juge de l'ombre planifié (H12 e, lot J1g ; docs/decisions-delegation.md « Levées de gardes », Exploitation) : étape du job `ombre` de
// .github/workflows/passage.yml, après « Ombre fil_humain ». Juge au plus JUGE_MAX_PAR_EXECUTION lignes par exécution (scripts/juge-concordance.ts evaluer,
// écriture des concordances), seulement si l'interrupteur d'arrêt n'est pas posé (lu en premier ; lecture en échec ou valeur inconnue : arrêt), si
// `juge_actif` vaut `oui` ET si le plafond mensuel de dépense d'IA est fixé et non atteint (`ok` ou `quatre_vingts`). Arrêt, coupé, plafond absent, atteint
// ou illisible : rien n'est fabriqué (ni jeton Gmail, ni client Claude), code 0. Aucun fichier de rapport ;
// stdout : des compteurs seulement. Jamais importé par le passage, les actions ni le disjoncteur (jobs/ombre-isolement.test.ts).
import { erreurCourte, lireInterrupteur, ouvrir, requeteParametre } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { lireCouts } from '../store/appels-ia.ts';
import type { EtatPlafond } from '../store/appels-ia.ts';
import { CLE_JUGE, valeurEffective } from '../store/reglages.ts';
import { compteurs, depsReelles, evaluer, lireVariables } from '../scripts/juge-concordance.ts';
import type { DepsJuge } from '../scripts/juge-concordance.ts';
import { jugerEnvoisTelsQuels } from '../store/envois-tels-quels.ts';

// 100 par exécution (Brow.X, 2026-12-16 : « pas que les dernières demandes ») : sur Haiku, environ 0,05 $ ; le retard de 493 étapes se rattrape en quelques passages.
export const JUGE_MAX_PAR_EXECUTION = 100;
export type IssueJuge = 'arret' | 'coupe' | 'plafond' | 'juge';

export interface DepsJugeOmbre {
  arret(): Promise<boolean>; // interrupteur d'arrêt (`interrupteur_arret` = `oui`) ; une valeur inconnue lève
  juge(): Promise<boolean>; // `juge_actif` vaut `oui`
  plafond(): Promise<EtatPlafond | null>; // null : illisible
  fabrique(): Promise<{ deps: DepsJuge; fermer(): Promise<void> }>;
  journal(l: string): void;
  // COPILOTE-1218 (idée 4) : réponses types envoyées telles quelles, comptées « C'est juste » (store/envois-tels-quels.ts) ; base seule, aucun appel d'IA.
  telsQuels?(): Promise<Record<string, number>>;
}

const PLAFOND_PERMIS: readonly EtatPlafond[] = ['ok', 'quatre_vingts'];

export async function jugerOmbre(d: DepsJugeOmbre): Promise<{ issue: IssueJuge; rc: number }> {
  // Comme le passage et l'ombre : l'arrêt d'urgence coupe tout, avant tout autre réglage ; une lecture impossible ne suppose jamais qu'il est levé.
  const arret = await d.arret().catch(() => true);
  if (arret) { d.journal('Juge de l\'ombre : interrupteur d\'arrêt actif (ou illisible), rien n\'est jugé.'); return { issue: 'arret', rc: 0 }; }
  // Sans coût d'IA : ni juge_actif ni le plafond ne le retiennent. Un échec est journalisé, jamais levé (le juge passe quand même).
  if (d.telsQuels !== undefined) {
    const c = await d.telsQuels().catch(() => ({ tel_quel_en_echec: 1 }));
    d.journal(`Envois tels quels : ${JSON.stringify(c)}`);
  }
  const ouvert = await d.juge().catch(() => false);
  if (!ouvert) { d.journal('Juge de l\'ombre : coupé (juge_actif), rien n\'est jugé.'); return { issue: 'coupe', rc: 0 }; }
  const etat = await d.plafond().catch(() => null);
  if (etat === null || !PLAFOND_PERMIS.includes(etat)) {
    d.journal(`Juge de l'ombre : plafond mensuel ${etat ?? 'illisible'}, rien n'est jugé.`);
    return { issue: 'plafond', rc: 0 };
  }
  const { deps, fermer } = await d.fabrique();
  try {
    const bilan = await evaluer(deps, { max: JUGE_MAX_PAR_EXECUTION, ecrire: true, recentesDabord: true });
    try {
      await deps.journaliserCouts?.(bilan.usage);
    } catch {
      // coût non journalisé : rien d'autre ne change
    }
    d.journal(`Juge de l'ombre : ${compteurs(bilan)}`);
    return { issue: 'juge', rc: bilan.fatale || bilan.ecrituresEchouees > 0 ? 1 : 0 };
  } finally {
    await fermer();
  }
}

export async function jugeOuvert(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await requeteParametre(db, CLE_JUGE);
  return valeurEffective(CLE_JUGE, l?.valeur ?? null) === 'oui';
}

export async function main(env: Record<string, string | undefined> = process.env): Promise<number> {
  if (!env.DATABASE_URL?.trim()) throw new Error('variables manquantes : DATABASE_URL');
  const base = ouvrir(env.DATABASE_URL);
  try {
    const r = await jugerOmbre({
      arret: () => lireInterrupteur(base.db),
      juge: () => jugeOuvert(base.db),
      plafond: () => lireCouts(base.db, new Date()).then((c) => c.etat),
      fabrique: () => depsReelles(lireVariables(env)),
      journal: (l) => console.log(l),
      telsQuels: () => jugerEnvoisTelsQuels(base.db),
    });
    return r.rc;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main().then((code) => { process.exitCode = code; }, (e: unknown) => {
    const notre = e instanceof Error && /^variables manquantes : /.test(e.message);
    console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
    process.exitCode = 1;
  });
}
