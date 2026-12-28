// Articles d'un retour, un par un (RETOUR-DETAIL-1228) : ce que Futurlog a compté, et ce qu'il liste sans le compter. Même rendu sur « Colis revenus » et sur la page
// d'une commande. MyFuturLog n'a pas d'adresse connue vers un retour précis : le lien ouvre le portail, avec le n° à y chercher.
import { articlesDuRetour, detailDuRetour } from '../lib/logistique.ts';
import type { RetourEcran } from '../lib/logistique.ts';
import { COLIS_REVENUS } from '../lib/vocabulaire-logistique.ts';
import { normaliserSku } from '../../core/sku.ts';

const PORTAIL_FUTURLOG = 'https://my.futurlog.com'; // le connecteur du portail n'est importé que par jobs/portail-futurlog.ts

const D = COLIS_REVENUS.detail;

export function DetailRetour({ retour, titres }: { retour: RetourEcran & { numeroSuivi: string | null }; titres: ReadonlyMap<string, string> }) {
  const a = articlesDuRetour(retour.lignes);
  const articles = detailDuRetour(retour);
  const annonces = articles.filter((x) => x.sort === 'annonce').length;
  const aVerifier = articles.filter((x) => x.sort === 'pas_compte').length;
  const total = annonces > 0 && annonces === articles.length ? COLIS_REVENUS.annonces(annonces) : COLIS_REVENUS.articles(a.revenus, a.abimes);
  const resume = <span data-articles={`${a.revenus ?? ''}/${a.abimes ?? ''}`}>{total}{aVerifier > 0 && <> <span className="marqueur etat-attention" data-a-verifier={aVerifier}>{COLIS_REVENUS.aVerifier(aVerifier)}</span></>}</span>;
  if (articles.length === 0) return resume;
  return (
    <details className="lg-detail-retour" open={aVerifier > 0 || undefined}>
      <summary>{resume}</summary>
      <ul className="lg-detail-liste">
        {articles.map((x, i) => {
          const cle = normaliserSku(x.reference);
          const titre = cle === null ? undefined : titres.get(cle);
          return (
            <li key={`${x.reference ?? ''}-${i}`} data-article={x.sort}>
              <span>{titre ?? (x.reference === null ? D.sansReference : <span className="code">{x.reference}</span>)}</span>{' '}
              <span className="caption secondaire">
                {x.sort === 'recu' ? D.recu(x.recus) : x.sort === 'annonce' ? D.annonce : x.sort === 'pas_compte' ? D.pasCompte : D.inconnu}
                {x.abimes > 0 && `, ${D.abime(x.abimes)}`}
              </span>
            </li>
          );
        })}
      </ul>
      {aVerifier > 0 && (
        <p className="caption marge-nulle">
          <a href={PORTAIL_FUTURLOG} target="_blank" rel="noopener noreferrer">{D.futurlog}</a>{retour.numeroSuivi !== null && <> <span className="secondaire">{D.futurlogAide(retour.numeroSuivi)}</span></>}
        </p>
      )}
    </details>
  );
}
