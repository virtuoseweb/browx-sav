// Famille de chaque intention du routage (store/categories.ts, catégories de vue). Module pur, sans base : il est lu aussi par le vocabulaire
// de l'interface, chargé dans le navigateur (application/lib/vocabulaire-categories.ts) ; store/categories.ts importe store/db.ts et son pilote.
import type { Intention } from '../core/route/types.ts';

export type FamilleIntention = 'sav' | 'prospect' | 'sans_demande';

// Chaque intention du routage a exactement une famille (Record : une intention ajoutée à INTENTIONS sans famille ne compile pas, et le test le
// revérifie à l'exécution).
export const FAMILLE_INTENTION: Record<Intention, FamilleIntention> = {
  suivi_colis: 'sav',
  livre_non_recu: 'sav',
  retractation: 'sav',
  erreur_preparation: 'sav',
  produit_defectueux: 'sav',
  annulation: 'sav',
  modification: 'sav',
  facture: 'sav',
  point_relais: 'sav',
  autre_sav: 'sav',
  hors_perimetre: 'prospect', // prospect ou démarchage (partenariat, vente de service)
  sans_demande: 'sans_demande',
  suivi_retour: 'sav',
};
