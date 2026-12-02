// « Stocks » (STOCKS-RETOURS-1202) : le stock de chaque produit à l'entrepôt, tel que le dernier relevé réussi du passage l'a gardé
// (store/logistique.ts, jobs/retours-stocks.ts) ; l'application n'appelle jamais Futurlog. Lecture seule. Recherche par code ou code-barres, filtre
// « Ruptures seulement », tri, pagination, date de la dernière lecture. Le nom du produit n'est pas relié (aucune correspondance code ↔ produit
// Shopify en base) : la page le dit. Une lecture en échec se dit, jamais une liste vide trompeuse.
import Link from 'next/link';
import { EnTete, EtatVide, Pagination, Section } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { PAR_PAGE_STOCKS, adresseStocks, decouper, estRupture, filtreStocks, filtreStocksActif, stocksAffiches, TRIS_STOCKS } from '../../../lib/logistique.ts';
import { STOCKS } from '../../../lib/vocabulaire-logistique.ts';
import { DerniereLecture, TableauStocks } from '../../../components/logistique-vues.tsx';
import { stocksGardes } from '../../../../store/logistique.ts';
import './logistique.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: STOCKS.ongletNavigateur };

export default async function PageStocks({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = filtreStocks(await searchParams);
  const maintenant = new Date();
  const releve = await stocksGardes(base().db).catch(() => null);
  if (releve === null) {
    return (
      <>
        <EnTete titre={STOCKS.titre} phrase={STOCKS.intro} />
        <EtatVide>{STOCKS.indisponible}</EtatVide>
      </>
    );
  }
  if (releve.lignes.length === 0) {
    return (
      <>
        <EnTete titre={STOCKS.titre} phrase={STOCKS.intro} />
        <DerniereLecture luLe={releve.luLe} maintenant={maintenant} />
        <EtatVide>{STOCKS.vide}</EtatVide>
      </>
    );
  }
  const affiches = stocksAffiches(releve.lignes, f);
  const p = decouper(affiches, f.page, PAR_PAGE_STOCKS);
  const ruptures = releve.lignes.filter(estRupture).length;
  return (
    <>
      <EnTete titre={STOCKS.titre} phrase={STOCKS.intro} />
      <div className="lg-resume">
        <DerniereLecture luLe={releve.luLe} maintenant={maintenant} />
        <p className="secondaire marge-nulle" data-total-stocks={releve.lignes.length} data-ruptures={ruptures}>{STOCKS.nombre(releve.lignes.length)}, {STOCKS.ruptures(ruptures)}.</p>
      </div>
      <p className="caption secondaire marge-nulle">{STOCKS.nomsAbsents}</p>
      <Section titre={STOCKS.titre} id="lg-stocks">
        <form className="filtres" method="get" action="/stocks" role="search" aria-label={STOCKS.titre}>
          <label className="champ-etiquete">
            <span className="caption secondaire">{STOCKS.filtres.recherche}</span>
            <input className="champ champ-filtre" type="search" name="q" defaultValue={f.recherche} maxLength={80} placeholder={STOCKS.filtres.rechercheAide} />
          </label>
          <label className="champ-etiquete">
            <span className="caption secondaire">{STOCKS.filtres.tri}</span>
            <select className="champ champ-filtre" name="tri" defaultValue={f.tri}>
              {TRIS_STOCKS.map((t) => <option key={t} value={t}>{STOCKS.tris[t]}</option>)}
            </select>
          </label>
          <label className="filtre-case">
            <input type="checkbox" name="ruptures" value="oui" defaultChecked={f.ruptures} />
            <span>{STOCKS.filtres.ruptures}</span>
          </label>
          <button type="submit" className="bouton bouton-secondaire">{STOCKS.filtres.appliquer}</button>
          {filtreStocksActif(f) && <Link href="/stocks" className="bouton bouton-secondaire">{STOCKS.filtres.effacer}</Link>}
        </form>
        {affiches.length === 0 ? <EtatVide variante="ligne">{STOCKS.videFiltre}</EtatVide> : <TableauStocks lignes={p.lignes} />}
        {affiches.length > 0 && <p className="caption secondaire marge-nulle" data-affiches={affiches.length}>{STOCKS.nombre(affiches.length)}</p>}
        <Pagination premiere={p.page > 1 ? adresseStocks(f, 1) : null} suivante={p.page < p.pages ? adresseStocks(f, p.page + 1) : null} />
      </Section>
    </>
  );
}
