// Semis des fiches générales de la base de connaissance (2026-11-24, core/connaissance-generales.ts) et des fiches santé (SANTE-1201, core/connaissance-sante.ts) : facture, modification de commande, colis non
// retiré, livraison avant achat, usage, formation, professionnel et partenariat, code de bienvenue. Aucune IA, aucun appel externe, coût 0 $.
// Job CLI hors du passage, lancé à la main (base de production après accord, ou branche jetable du rejeu complet avant `jobs/ombre-humain.ts
// --rejeu-complet`) : `node --env-file=<env> jobs/connaissance-generales.ts` (à blanc : compte seulement) puis `... --appliquer`. Idempotent : une
// fiche déjà présente (même question, origine équipe, tout état) n'est jamais recréée ni réécrite. Les fiches naissent « À vérifier » ; l'ombre les lit
// (store/connaissance.ts, drapeau `ombre`), jamais le passage ni l'application avant leur vérification par une personne.
import { FICHES_GENERALES } from '../core/connaissance-generales.ts';
import { FICHES_SANTE, FICHES_SANTE_INACTIVES } from '../core/connaissance-sante.ts';
import { relireFichesSemees, semerFichesGenerales } from '../store/connaissance.ts';
import { erreurCourte, exigerTables, lireInterrupteur, ouvrir } from '../store/db.ts';

export async function main(argv: string[], env: Record<string, string | undefined> = process.env, journal: (l: string) => void = console.log): Promise<number> {
  if (!env.DATABASE_URL?.trim()) throw new Error('variables manquantes : DATABASE_URL');
  const appliquer = argv.includes('--appliquer');
  const base = ouvrir(env.DATABASE_URL);
  try {
    await exigerTables(base.sql as unknown as Parameters<typeof exigerTables>[0], ['connaissance_entrees', 'connaissance_versions']);
    if (await lireInterrupteur(base.db)) {
      journal('interrupteur d’arrêt actif : rien n’est écrit');
      return 0;
    }
    if (!appliquer) {
      journal(`à blanc : ${FICHES_GENERALES.length} fiches générales et ${FICHES_SANTE.length} fiches santé prêtes (inactives, valeur à renseigner : ${FICHES_SANTE_INACTIVES.join(', ')}) ; relancer avec --appliquer pour les écrire « À vérifier »`);
      return 0;
    }
    const r = await semerFichesGenerales(base.db, FICHES_GENERALES);
    journal(`fiches générales : ${r.creees} créées « À vérifier », ${r.existantes} déjà présentes`);
    // FICHES-COMPLETEES-1221 : une fiche semée, encore « À vérifier » et jamais touchée par l'équipe, reprend le texte du dépôt s'il a changé.
    const rl = await relireFichesSemees(base.db, FICHES_GENERALES);
    journal(`fiches générales relues sur le dépôt : ${rl.relues} (vérifiées, écartées ou modifiées par l'équipe : jamais touchées)`);
    // Fiches santé (SANTE-1201, décision 16) : même semis ; validées par leur empreinte (core/connaissance-sante.ts), inactives tant qu'un marqueur reste.
    const s = await semerFichesGenerales(base.db, FICHES_SANTE);
    journal(`fiches santé : ${s.creees} créées « À vérifier », ${s.existantes} déjà présentes (jamais réécrites) ; inactives : ${FICHES_SANTE_INACTIVES.join(', ')}`);
    return 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e: unknown) => {
      const notre = e instanceof Error && /^(variables manquantes|tables absentes)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}
