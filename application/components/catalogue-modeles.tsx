// Section « Autres réponses types » de la page /modeles (catalogue H10, tranche 3a, docs/ux-equipe.md §3.8 bis), sans lecture : la page lui passe
// les lignes calculées (valeurs restantes, date et auteur en mots). Rendue seule par lib/catalogue-modeles.spec.ts.
import Link from 'next/link';
import { Marqueur } from '../lib/affichage.tsx';
import { NOM_MODELE, estACompleter, estARevoir, estAVerifier, ficheDuCatalogue, marqueDe } from '../lib/modeles.ts';
import type { AComplete, MarqueCatalogue } from '../lib/modeles.ts';
import type { Famille } from '../lib/affichage.tsx';
import { CATALOGUE_EQUIPE, VALEURS_EQUIPE } from '../lib/vocabulaire-equipe.ts';
import { FAMILLES_MODELES } from '../../core/catalogue-modeles.ts';

// Catalogue H10 (tranche 3a) : les autres réponses aux clientes (T14, T23 à T85), par famille, avec un filtre « À compléter » et son compteur. Une
// réponse à compléter dit ce qu'il manque en mots simples : valeurs du texte (à écrire dans la réponse), seules comptées ; valeurs de condition et pièces
// jointes listées à part (« à préciser plus tard, par Simon », tranche 6).
export type LigneCatalogue = { code: string; manque: AComplete; quand: string }; // quand : date et auteur de la dernière modification, en mots

// Lot V (H12 a) : une seule marque par ligne, la plus urgente (marqueDe) ; filtre « À vérifier » (valeur proposée sans « C'est juste ») et son compte,
// dit dans la même phrase que « À compléter ». Une réponse à vérifier ne part pas encore : aucune marque ne dit qu'elle peut partir.
const MARQUE: Record<Exclude<MarqueCatalogue, null>, { famille: Famille; mot: string }> = {
  a_revoir: { famille: 'etat-echec', mot: CATALOGUE_EQUIPE.aRevoir },
  a_completer: { famille: 'etat-attention', mot: CATALOGUE_EQUIPE.aCompleter },
  proposee: { famille: 'etat-brouillon', mot: CATALOGUE_EQUIPE.valeurProposee },
};
export type FiltreCatalogue = 'tous' | 'a_completer' | 'a_verifier';
// `valeursIllisibles` : lecture des valeurs proposées en panne ; le compteur « à vérifier » n'est pas dit (jamais « 0 » faute de lecture).
export function Catalogue({ lignes, filtre, valeursIllisibles = false }: { lignes: LigneCatalogue[]; filtre: FiltreCatalogue; valeursIllisibles?: boolean }) {
  const n = lignes.filter((l) => estACompleter(l.manque)).length;
  // « À vérifier » : valeur proposée sans « C'est juste », ou valeur à revoir (source changée) : les deux attendent un geste de l'équipe.
  const aVoir = (l: LigneCatalogue): boolean => estAVerifier(l.manque) || estARevoir(l.manque);
  const nv = lignes.filter(aVoir).length;
  const vues = filtre === 'a_completer' ? lignes.filter((l) => estACompleter(l.manque)) : filtre === 'a_verifier' ? lignes.filter(aVoir) : lignes;
  return (
    <section className="section rt-catalogue" aria-labelledby="titre-catalogue" data-catalogue="" data-filtre={filtre}>
      <div className="entete-section">
        <h2 className="display-sm" id="titre-catalogue">{CATALOGUE_EQUIPE.titre}</h2>
      </div>
      <p className="secondaire marge-nulle">{CATALOGUE_EQUIPE.intro}</p>
      <div className="ct-filtre">
        <nav className="segmente" aria-label={CATALOGUE_EQUIPE.filtreNom}>
          <Link href="/modeles#titre-catalogue" aria-current={filtre === 'tous' ? 'page' : undefined}>{CATALOGUE_EQUIPE.filtreTous}</Link>
          <Link href="/modeles?voir=a-completer#titre-catalogue" aria-current={filtre === 'a_completer' ? 'page' : undefined}>{CATALOGUE_EQUIPE.filtreACompleter}</Link>
          <Link href="/modeles?voir=a-verifier#titre-catalogue" aria-current={filtre === 'a_verifier' ? 'page' : undefined}>{CATALOGUE_EQUIPE.filtreAVerifier}</Link>
        </nav>
        <p className="caption secondaire marge-nulle" role="status" data-a-completer-total={n} data-a-verifier-total={valeursIllisibles ? 'illisible' : nv}>{valeursIllisibles ? `${CATALOGUE_EQUIPE.compteur(n)} ${VALEURS_EQUIPE.lectureEnPanne}` : `${CATALOGUE_EQUIPE.compteur(n)}${CATALOGUE_EQUIPE.compteurAVerifier(nv)}`}</p>
      </div>
      <div className="rt-groupes">
        {FAMILLES_MODELES.map((famille) => {
          const dans = vues.filter((l) => ficheDuCatalogue(l.code)?.famille === famille);
          if (dans.length === 0) return null;
          return (
            <section key={famille} className="rt-groupe" aria-labelledby={`famille-${famille}`} data-famille={famille}>
              <div className="rt-groupe-tete"><h3 className="display-sm" id={`famille-${famille}`}>{CATALOGUE_EQUIPE.familles[famille]}</h3></div>
              <details className="rt-replie" open={filtre !== 'tous' || dans.length <= 6 || undefined} data-court={dans.length <= 6 || undefined}>
              <summary className="bouton bouton-secondaire"><span className="rt-ferme">Voir les {dans.length} réponses</span><span className="rt-ouvert">Replier</span></summary>
              <ul className="rt-liste">
                {dans.map((l) => {
                  const marque = marqueDe(l.manque);
                  return (
                  <li key={l.code} data-reponse={l.code} data-a-completer={estACompleter(l.manque) ? 'oui' : 'non'} data-marque={marque ?? 'aucune'}>
                    <Link className="rt-ligne ct-ligne" href={`/modeles/${l.code}`}>
                      <span className="rangee">
                        <span className="rt-nom">{NOM_MODELE[l.code]}</span>
                        {marque !== null && <Marqueur famille={MARQUE[marque].famille}>{MARQUE[marque].mot}</Marqueur>}
                      </span>
                      <span className="caption secondaire">{l.quand}</span>
                    </Link>
                    {estACompleter(l.manque) && (
                      <div className="caption ct-detail">
                        <span className="secondaire">{CATALOGUE_EQUIPE.manque}</span>
                        <ul className="ct-manques" data-manques={l.code}>
                          {l.manque.texte.map((v) => <li key={v.nom}>{`${v.description}, ${CATALOGUE_EQUIPE.dansLeTexte}`}</li>)}
                        </ul>
                      </div>
                    )}
                    {/* Valeurs de condition et pièces jointes : pas encore saisissables ici, jamais comptées dans « À compléter » (revue de la tranche 3a). */}
                    {l.manque.condition.length > 0 && (
                      <div className="caption ct-detail" data-plus-tard={l.code}>
                        <span className="secondaire">{CATALOGUE_EQUIPE.plusTardListe}</span>
                        <ul className="ct-manques">
                          {l.manque.condition.map((v) => <li key={v.nom}>{v.description}</li>)}
                        </ul>
                      </div>
                    )}
                  </li>
                  );
                })}
              </ul>
              </details>
            </section>
          );
        })}
      </div>
    </section>
  );
}
