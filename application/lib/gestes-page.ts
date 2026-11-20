import 'server-only';
// Lectures des pages qui montrent les actions préparées (« À confirmer », page d'une demande ; H12 b, lot F) : réglages lus une fois par page, règle du
// clic de chaque fiche (lib/gestes-ecran.ts clicPermis, la même que l'action serveur), réponse à la cliente rendue depuis la version active du modèle
// (comme l'exécuteur), et, pour une fiche de remboursement née d'une annulation, la réponse T53 montrée comme modèle (elle ne part pas seule, H12-T53-PLANIFICATION).
import { DOSSIER_MODELES_APP } from './dossier-modeles.ts';
import { clicDeFiche, rendreReponseGeste, reponseDeFiche } from './gestes-ecran.ts';
import type { ClicPermis, ReglagesClic, ReponseRendue } from './gestes-ecran.ts';
import { euros } from '../../core/remboursement.ts';
import type { PositionGeste, TypeGeste } from '../../core/gestes.ts';
import type { Db } from '../../store/db.ts';
import { reglagesEnvoiManuel } from '../../store/db.ts';
import { annulationFaiteDeFiche } from '../../store/gestes.ts';
import type { GesteLu } from '../../store/gestes.ts';
import { contenuActif } from '../../store/modeles.ts';
import { CLES_GESTES, reglagesAffiches } from '../../store/reglages.ts';
import type { FicheLue } from '../../store/remboursements.ts';

type Lecteur = Pick<Db, 'select'>;
export interface GesteAffiche { g: GesteLu; clic: ClicPermis | null; reponse: ReponseRendue | null }

// Réglages de chaque type ; null : lecture en échec (la fiche dit « je n'arrive pas à lire les réglages », aucun bouton).
async function reglagesDesTypes(db: Lecteur): Promise<((t: TypeGeste) => ReglagesClic) | null> {
  try {
    const [r, m] = await Promise.all([reglagesAffiches(db), reglagesEnvoiManuel(db)]);
    return (t) => ({ position: (r[CLES_GESTES[t]]?.effective ?? null) as PositionGeste | null, arret: m.arret, envoiManuelActif: m.actif });
  } catch {
    return null;
  }
}

export async function lireGestesAffiches(db: Lecteur, gestes: readonly GesteLu[]): Promise<GesteAffiche[]> {
  if (gestes.length === 0) return [];
  const reglages = await reglagesDesTypes(db);
  const source = (code: string) => contenuActif(db, code as never, DOSSIER_MODELES_APP);
  return Promise.all(gestes.map(async (g) => {
    const clic = clicDeFiche(g, reglages === null ? null : reglages(g.type)); // lib/gestes-ecran.ts, testée en pur (gestes-ecran.spec.ts)
    const attendue = reponseDeFiche(g);
    const reponse = attendue === null ? null : await rendreReponseGeste(attendue, g.commande, source);
    return { g, clic, reponse };
  }));
}

// Fiches réelles « À faire dans Shopify » nées d'une annulation faite par le service : T53, rendue avec le montant proposé, montrée comme modèle ; elle ne
// part pas seule (aucune planification de T53, suite H12-T53-PLANIFICATION) : la fiche le dit. Rend fiche → réponse.
export async function reponsesT53(db: Lecteur, fiches: readonly FicheLue[]): Promise<Map<number, ReponseRendue>> {
  const m = new Map<number, ReponseRendue>();
  const source = (code: string) => contenuActif(db, code as never, DOSSIER_MODELES_APP);
  for (const f of fiches) {
    if (f.simulee || f.regle !== 'annulation_avant_expedition' || f.etat !== 'a_faire_shopify') continue;
    if (await annulationFaiteDeFiche(db, f) === null) continue;
    m.set(f.id, await rendreReponseGeste({ code: 'T53', quand: 'remboursement' }, f.commande, source, f.montantProposeCentimes === null ? null : euros(f.montantProposeCentimes)));
  }
  return m;
}
