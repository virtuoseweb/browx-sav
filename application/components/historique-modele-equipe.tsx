// MODELES-JOURNAL-VISIBLE (lot 3, H11) : l'équipe voit qui a changé une réponse type et quand, sur la page du texte (app/(app)/modeles/[code]/page.tsx).
// Aucun code, aucune adresse, aucune empreinte : « vous », « Simon » ou « l'équipe » (quiPourEquipe), la date de Paris, la version en vigueur marquée,
// puis le texte d'origine de Brow.X. Les différences ligne à ligne et le retour à une version précise restent dans les détails techniques de l'administration ;
// l'équipe revient au texte précédent ou d'origine par la carte de validation. Composant pur : les qui sont calculés par la page.
import { Marqueur } from '../lib/affichage.tsx';
import { HISTORIQUE_EQUIPE } from '../lib/vocabulaire-equipe.ts';

export interface VersionVue { id: number; qui: string; le: Date; active: boolean }
export const VERSIONS_EQUIPE = 20;
const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });

export function HistoriqueModeleEquipe({ versions, enPlus }: { versions: readonly VersionVue[]; enPlus: boolean }) {
  if (versions.length === 0) return null; // jamais modifié : la phrase d'en-tête le dit déjà
  const origineEnVigueur = !versions.some((v) => v.active);
  return (
    <section className="section" aria-labelledby="historique-equipe" data-historique-equipe="">
      <h2 className="display-sm marge-nulle" id="historique-equipe">{HISTORIQUE_EQUIPE.titre}</h2>
      <ol className="md-versions">
        {versions.map((v) => (
          <li key={v.id} className="carte" data-version={v.id} data-active={v.active ? 'oui' : 'non'}>
            <span>{HISTORIQUE_EQUIPE.modifie(jour.format(v.le), v.qui)}</span>
            {v.active && <> <Marqueur famille="etat-envoi">{HISTORIQUE_EQUIPE.enVigueur}</Marqueur></>}
          </li>
        ))}
        {enPlus && <li className="caption secondaire" data-versions-en-plus="">{HISTORIQUE_EQUIPE.enPlus}</li>}
        <li className="carte" data-version="origine" data-active={origineEnVigueur ? 'oui' : 'non'}>
          <span>{HISTORIQUE_EQUIPE.origine}</span>
          {origineEnVigueur && <> <Marqueur famille="etat-envoi">{HISTORIQUE_EQUIPE.enVigueur}</Marqueur></>}
        </li>
      </ol>
    </section>
  );
}
