// Demandes trouvées par la recherche du haut, telles que la liste les montre : le sujet et l'état réels (lib/demandes-base.ts), jamais l'état brut du fil
// ni « Dossier n° » (réunion du 21/12 : la recherche d'une demande doit la montrer d'abord, sous son nom). Fonction pure, testée sans base.
// Un e-mail ignoré (`exclue`) n'est pas une demande : absent pour l'équipe, comme de la liste ; l'administration le voit, dit tel.
import { etatEnMots, sujetAffiche } from './demandes.ts';
import { ETATS_DEMANDE, RECHERCHE_IGNORE } from './vocabulaire-equipe.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';
import type { DossierResume } from '../../store/vue-client.ts';

export interface DemandeTrouvee { id: number; sujet: string; etat: string; commandes: string[] }
export type EtatLu = { groupe: GroupeDemandes; prise: boolean; exclue: boolean };

export function demandesTrouvees(
  dossiers: readonly Pick<DossierResume, 'id' | 'dernierEtat' | 'commandes'>[], etats: ReadonlyMap<number, EtatLu>, sujets: ReadonlyMap<number, string | null>, admin: boolean,
): DemandeTrouvee[] {
  return dossiers.filter((d) => admin || etats.get(d.id)?.exclue !== true).map((d) => {
    const e = etats.get(d.id);
    // État illisible (lecture en échec) : celui du fil, en mots, plutôt que rien.
    const etat = e === undefined ? ETATS_DEMANDE[d.dernierEtat] : e.exclue ? RECHERCHE_IGNORE : etatEnMots(e.groupe, e.prise);
    return { id: d.id, sujet: sujetAffiche(sujets.get(d.id) ?? null), etat, commandes: d.commandes };
  });
}
