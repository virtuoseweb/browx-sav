// JUGE-APPRIS-1218 : recalcule, sans nouvel appel au juge, la gravité des concordances déjà écrites que la table gravite-2 rendait non comparables
// faute d'issue du service (modèle appris A<id>, réponse type du catalogue absente de ISSUE_DU_CODE) (geste_non_rattache, issue du service inconnue). Lit la sortie du juge déjà gardée (processus, intention, gestes,
// substantielle, thème) ; n'écrit que issue_service, gravite et cause_gravite des lignes concernées, et seulement avec --ecrire. Codes seulement.
// Usage : node scripts/regravite-appris.ts [--ecrire]   (DATABASE_URL lue dans l'environnement)
import postgres from 'postgres';
import type { SortieJuge } from '../core/juge-concordance.ts';
import { gravite, issueService } from '../store/gravite.ts';

const ecrire = process.argv.includes('--ecrire');
const c = postgres(process.env.DATABASE_URL!, { max: 1 });
const lignes = await c`
  select co.id, co.processus_equipe, co.intention_traitee, co.confiance, co.gestes_equipe, co.substantielle, co.theme, co.code_equipe,
    s.route, s.code_message, s.actions, s.sans_classifieur, m.acte, m.intention
  from concordances co join simulations s on s.id = co.simulation_id left join modeles_appris m on s.code_message ~ '^A[0-9]+$' and m.id::text = substring(s.code_message from 2)
  where co.cause_gravite = 'geste_non_rattache' and co.processus_equipe is not null and s.route not in ('exception', 'aucune_action')
    -- geste « inconnu » (fiche simulée déjà écrite pour la commande) : jamais recalculé, la ligne reste non comparable
    and not (s.numero_retenu is not null and exists (select 1 from fiches_remboursement f where f.simulee and f.commande = s.numero_retenu and f.cree_le < s.calcule_le))`;
const bilan: Record<string, number> = {};
for (const l of lignes) {
  const ligne = { route: l.route, codeMessage: l.code_message, actions: l.actions ?? [], geste: null, issueBase: null, sansClassifieur: l.sans_classifieur,
    appris: l.acte === null ? null : { acte: l.acte, intention: l.intention } };
  const juge = { processus: l.processus_equipe, intentionTraitee: l.intention_traitee, confiance: l.confiance, gestes: l.gestes_equipe ?? [],
    substantielle: l.substantielle, theme: l.theme } as SortieJuge;
  const g = gravite(ligne, juge, l.code_equipe ?? 'aucun');
  const issue = issueService(ligne).classe;
  bilan[`${g.gravite}/${g.cause}`] = (bilan[`${g.gravite}/${g.cause}`] ?? 0) + 1;
  if (ecrire) await c`update concordances set issue_service = ${issue}, gravite = ${g.gravite}, cause_gravite = ${g.cause} where id = ${l.id}`;
}
console.log(JSON.stringify({ lignes: lignes.length, ecrit: ecrire, bilan }, null, 1));
await c.end();
