// Ses autres demandes, dans « Ce que j'ai vérifié » (liaison demande, fiche et commandes) : les demandes de la même cliente (même demandeur), les
// ouvertes d'abord, chacune en lien vers sa page. Lectures de la base seules (sujet, état) : aucune requête vers Shopify, Gmail ou Futurlog.
// Une lecture qui échoue ne casse pas la page : la liste se contente des états bruts.
import 'server-only';
import { ListeDemandes } from '../../../../components/crm.tsx';
import { base } from '../../../../lib/base.ts';
import { groupesDesDemandes } from '../../../../lib/demandes-base.ts';
import { intentionsDesDossiers } from '../../../../lib/intentions-dossiers.ts';
import { categoriesFormulaireDesDossiers } from '../../../../../store/identite.ts';
import type { DossierResume } from '../../../../../store/vue-client.ts';
import '../../clients/clientes.css';

export async function AutresDemandes({ demandes, maintenant }: { demandes: DossierResume[]; maintenant: Date }) {
  const { db } = base();
  const ids = demandes.map((d) => d.id);
  const [intentions, groupes, categories] = await Promise.all([
    intentionsDesDossiers(ids).catch(() => undefined),
    groupesDesDemandes(db, ids, maintenant).catch(() => undefined),
    categoriesFormulaireDesDossiers(db, ids).catch(() => undefined),
  ]);
  return <ListeDemandes demandes={demandes} maintenant={maintenant} intentions={intentions} groupes={groupes} categories={categories} />;
}

export { Rattachements } from '../../../../components/rattachements.tsx';
