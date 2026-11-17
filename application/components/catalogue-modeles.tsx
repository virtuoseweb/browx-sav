// Section « Autres réponses types » de la page /modeles (catalogue H10, tranche 3a, docs/ux-equipe.md §3.8 bis), sans lecture : la page lui passe
// les lignes calculées (valeurs restantes, date et auteur en mots). Rendue seule par lib/catalogue-modeles.spec.ts.
import Link from 'next/link';
import { Marqueur } from '../lib/affichage.tsx';
import { NOM_MODELE, estACompleter, ficheDuCatalogue } from '../lib/modeles.ts';
import type { AComplete } from '../lib/modeles.ts';
import { CATALOGUE_EQUIPE } from '../lib/vocabulaire-equipe.ts';
import { FAMILLES_MODELES } from '../../core/catalogue-modeles.ts';

// Catalogue H10 (tranche 3a) : les autres réponses aux clientes (T14, T23 à T85), par famille, avec un filtre « À compléter » et son compteur. Une
// réponse à compléter dit ce qu'il manque en mots simples : valeurs du texte (à écrire dans la réponse), seules comptées ; valeurs de condition et pièces
// jointes listées à part (« à préciser plus tard, par Simon », tranche 6).
export type LigneCatalogue = { code: string; manque: AComplete; quand: string }; // quand : date et auteur de la dernière modification, en mots

export function Catalogue({ lignes, filtre }: { lignes: LigneCatalogue[]; filtre: 'tous' | 'a_completer' }) {
  const n = lignes.filter((l) => estACompleter(l.manque)).length;
  const vues = filtre === 'a_completer' ? lignes.filter((l) => estACompleter(l.manque)) : lignes;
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
        </nav>
        <p className="caption secondaire marge-nulle" role="status" data-a-completer-total={n}>{CATALOGUE_EQUIPE.compteur(n)}</p>
      </div>
      <div className="rt-groupes">
        {FAMILLES_MODELES.map((famille) => {
          const dans = vues.filter((l) => ficheDuCatalogue(l.code)?.famille === famille);
          if (dans.length === 0) return null;
          return (
            <section key={famille} className="rt-groupe" aria-labelledby={`famille-${famille}`} data-famille={famille}>
              <div className="rt-groupe-tete"><h3 className="display-sm" id={`famille-${famille}`}>{CATALOGUE_EQUIPE.familles[famille]}</h3></div>
              <ul className="rt-liste">
                {dans.map((l) => (
                  <li key={l.code} data-reponse={l.code} data-a-completer={estACompleter(l.manque) ? 'oui' : 'non'}>
                    <Link className="rt-ligne ct-ligne" href={`/modeles/${l.code}`}>
                      <span className="rangee">
                        <span className="rt-nom">{NOM_MODELE[l.code]}</span>
                        {estACompleter(l.manque) && <Marqueur famille="etat-attention">{CATALOGUE_EQUIPE.aCompleter}</Marqueur>}
                      </span>
                      <span className="caption secondaire">{l.quand}</span>
                    </Link>
                    {estACompleter(l.manque) && (
                      <div className="caption">
                        <span className="secondaire">{CATALOGUE_EQUIPE.manque}</span>
                        <ul className="ct-manques" data-manques={l.code}>
                          {l.manque.texte.map((v) => <li key={v.nom}>{`${v.description} (${CATALOGUE_EQUIPE.dansLeTexte})`}</li>)}
                        </ul>
                      </div>
                    )}
                    {/* Valeurs de condition et pièces jointes : pas encore saisissables ici, jamais comptées dans « À compléter » (revue de la tranche 3a). */}
                    {l.manque.condition.length > 0 && (
                      <div className="caption" data-plus-tard={l.code}>
                        <span className="secondaire">{CATALOGUE_EQUIPE.plusTardListe}</span>
                        <ul className="ct-manques">
                          {l.manque.condition.map((v) => <li key={v.nom}>{v.description}</li>)}
                        </ul>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
