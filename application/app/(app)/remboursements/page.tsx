// Remboursements à valider (H9, tranche 5 ; docs/ux-equipe.md, docs/application.md) : la liste des fiches de feu vert, les plus anciennes d'abord, puis
// celles validées qui restent à faire dans Shopify, puis les fiches d'essai (préparées par le service en essai, sans aucun geste). Page de l'équipe
// (aucune garde d'administration) ; entrée « Remboursements » du menu avec le nombre à valider (lot C, lib/role.ts), et le lien d'Aujourd'hui. Lecture seule ici ;
// les gestes passent par commandes-remboursement.ts. Aucune donnée de la cliente au-delà du n° de commande ; une lecture en échec se dit.
import { EnTete } from '../../../lib/affichage.tsx';
import { auth } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { roleCourant } from '../../../lib/role.ts';
import { adresseShopify } from '../../../lib/business.ts';
import { quand } from '../../../lib/demandes.ts';
import { REMBOURSEMENT } from '../../../lib/vocabulaire-equipe.ts';
import { FicheRemboursement, ListeRemboursements, MessageRetour } from '../../../components/fiche-remboursement.tsx';
import { lireListeRemboursements } from '../../../../store/remboursements.ts';
import type { FicheLue } from '../../../../store/remboursements.ts';
import { annulerValidationRemboursement, refuserRemboursement, remboursementFait, remboursementSansObjet, validerRemboursement } from './commandes-remboursement.ts';
import '../dossiers/demandes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: REMBOURSEMENT.ongletNavigateur };

const ACTIONS = { valider: validerRemboursement, refuser: refuserRemboursement, faite: remboursementFait, annuler: annulerValidationRemboursement, sansObjet: remboursementSansObjet };

export default async function PageRemboursements({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [r, session, role] = await Promise.all([searchParams, auth(), roleCourant()]);
  const moi = session?.user?.email?.trim().toLowerCase() ?? '';
  const maintenant = new Date();
  const { db } = base();
  let reelles: FicheLue[] | null = null;
  let essais: FicheLue[] = [];
  try {
    ({ reelles, essais } = await lireListeRemboursements(db));
  } catch {
    reelles = null;
  }
  const handle = process.env.SHOPIFY_STORE_HANDLE ?? '';
  const fiche = (f: FicheLue) => (
    <li key={f.id}>
      <FicheRemboursement f={f} lienShopify={adresseShopify(handle, { type: 'commande_numero', numero: f.commande })} retour="/remboursements"
        quand={(d) => quand(d, maintenant)} actions={ACTIONS} lienDemande moi={moi} admin={role === 'admin'} />
    </li>
  );
  return (
    <>
      <EnTete titre={REMBOURSEMENT.titreListe} phrase={REMBOURSEMENT.intro} />
      <MessageRetour code={typeof r.remboursement === 'string' ? r.remboursement : null} />
      <ListeRemboursements reelles={reelles} essais={essais} fiche={fiche} />
    </>
  );
}
