// « Ce qui manque » (Suivi du service, lot S2 ; conception §6) : sous la synthèse, un repli natif. Deux blocs, dans cet ordre : ce qu'une personne doit faire
// à la main maintenant (les demandes qui l'attendent), puis ce qu'il faut fournir pour que le service y arrive seul (une ligne par manque : quoi, combien de
// demandes, le geste qui le débloque). Chaque geste mène à un écran qui le permet vraiment ; ce qui revient à Simon le dit, sans bouton, et le lien vers
// Réglages n'est rendu qu'à l'administration. Composant serveur, sans script. Styles : app/(app)/dossiers/suivi.css.
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Manque, Manques } from '../lib/manques.ts';
import { rienNeManque } from '../lib/manques.ts';
import { nomPourEquipe } from '../lib/correction-vue.ts';
import { sujetAffiche } from '../lib/demandes.ts';
import { MANQUES } from '../lib/vocabulaire-suivi.ts';

function objet(m: Manque): string {
  switch (m.genre) {
    case 'valeur': return MANQUES.dans(nomPourEquipe(m.code));
    case 'reponse_a_valider': case 'reponse_fermee': return MANQUES.nommee(nomPourEquipe(m.code));
    case 'reponse_a_ecrire': return sujetAffiche(m.sujet);
    case 'lecture': return MANQUES.objets.lecture;
    case 'panne': return MANQUES.objets.panne;
  }
}

// Le geste : un lien vers l'écran qui débloque, ou la phrase « À signaler à Simon » quand l'équipe n'a rien à faire elle-même.
function geste(m: Manque, admin: boolean): ReactNode {
  const exemple = <Link className="sv-manque-action" href={`/dossiers/${m.exemple}#service`}>{MANQUES.actions.exemple}</Link>;
  switch (m.genre) {
    case 'valeur': return <Link className="sv-manque-action" href="/modeles#titre-manques">{MANQUES.actions.renseigner}</Link>;
    case 'reponse_a_valider': return m.code !== null && /^T[1-9][0-9]*$/.test(m.code)
      ? <Link className="sv-manque-action" href={`/modeles/${m.code}`}>{MANQUES.actions.relire}</Link> : exemple;
    case 'reponse_a_ecrire': return exemple;
    case 'reponse_fermee': return admin ? <Link className="sv-manque-action" href="/reglages">{MANQUES.actions.reglages}</Link> : <span className="caption secondaire">{MANQUES.simonOuvre}</span>;
    case 'lecture': case 'panne': return <>{exemple}<span className="caption secondaire">{MANQUES.pourSimon}</span></>;
  }
}

export function CeQuiManque({ m, ouvert, admin, lienAMain }: { m: Manques; ouvert: boolean; admin: boolean; lienAMain: string }) {
  const vide = rienNeManque(m);
  return (
    <details className="sv-manques" id="ce-qui-manque" open={ouvert} data-ce-qui-manque="">
      <summary className="sv-manques-resume">
        <span className="sv-manques-titre">{MANQUES.titre}</span>
        <span className="caption secondaire">{MANQUES.resume(m.aLaMain.total, m.aFournir.length)}</span>
      </summary>
      <div className="sv-manques-corps">
        {vide ? <p className="secondaire marge-nulle">{MANQUES.vide}</p> : (
          <>
            <section className="sv-manques-bloc" aria-labelledby="sv-a-la-main">
              <h3 className="sv-manques-sous" id="sv-a-la-main">{MANQUES.aLaMainTitre}</h3>
              {m.aLaMain.total === 0 ? <p className="secondaire marge-nulle">{MANQUES.aLaMainVide}</p> : (
                <>
                  <p className="marge-nulle">{MANQUES.aLaMainPhrase(m.aLaMain.total)}</p>
                  <ul className="sv-manques-liste" data-a-la-main="">
                    {m.aLaMain.premieres.map((d) => (
                      <li key={d.id} className="sv-manque">
                        <span className="sv-manque-objet">{MANQUES.aLaMainLigne(sujetAffiche(d.sujet), d.etape)}</span>
                        <Link className="sv-manque-action" href={`/dossiers/${d.id}`}>{MANQUES.ouvrir}</Link>
                      </li>
                    ))}
                  </ul>
                  {m.aLaMain.total > m.aLaMain.premieres.length && <Link className="caption" href={lienAMain}>{MANQUES.voirAMain}</Link>}
                </>
              )}
            </section>
            <section className="sv-manques-bloc" aria-labelledby="sv-a-fournir">
              <h3 className="sv-manques-sous" id="sv-a-fournir">{MANQUES.aFournirTitre}</h3>
              {m.aFournir.length === 0 ? <p className="secondaire marge-nulle">{MANQUES.aFournirVide}</p> : (
                <>
                  <ul className="sv-manques-liste" data-a-fournir="">
                    {m.aFournir.map((x, i) => (
                      <li key={i} className="sv-manque" data-genre-manque={x.genre}>
                        <span className="sv-manque-genre">{MANQUES.genres[x.genre]}</span>
                        <span className="sv-manque-objet">{objet(x)}</span>
                        <span className="sv-manque-compte">{MANQUES.demandes(x.demandes)}</span>
                        <span className="sv-manque-geste">{geste(x, admin)}</span>
                        {x.genre === 'reponse_a_ecrire' && <span className="caption secondaire sv-manque-aide">{MANQUES.aideEcrire}</span>}
                      </li>
                    ))}
                  </ul>
                  {m.aFournir.length > 1 && <p className="caption secondaire marge-nulle">{MANQUES.note}</p>}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </details>
  );
}
