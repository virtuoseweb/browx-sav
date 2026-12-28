// « Colis revenus » (STOCKS-RETOURS-1202) : les retours des clientes relevés par le passage sur 90 jours (store/logistique.ts, jobs/retours-stocks.ts) ;
// l'application n'appelle jamais Futurlog. Lecture seule. État dans les mots de l'équipe, dates d'annonce et de retour à l'entrepôt, transporteur,
// n° de suivi (le lien n'est pas gardé : il porte souvent le code postal), articles revenus et abîmés, lien vers la commande et vers la demande SAV la
// plus récente qui la cite. Filtre par état, recherche par n° de commande, tri par date de retour décroissante, date de la dernière lecture.
import Link from 'next/link';
import { EnTete, EtatVide, Pagination, Section } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { PAR_PAGE_RETOURS, adresseRetours, compterParEtat, decouper, filtreRetours, filtreRetoursActif, retoursAffiches } from '../../../lib/logistique.ts';
import { CLE_ETAT_RETOUR, COLIS_REVENUS, ETATS_RETOUR, ETAT_RETOUR } from '../../../lib/vocabulaire-logistique.ts';
import { DerniereLecture, TableauRetours } from '../../../components/logistique-vues.tsx';
import { retoursGardes, titresDesReferences } from '../../../../store/logistique.ts';
import '../stocks/logistique.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: COLIS_REVENUS.ongletNavigateur };

export default async function PageColisRevenus({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = filtreRetours(await searchParams);
  const maintenant = new Date();
  const { db } = base();
  const [releve, titres] = await Promise.all([retoursGardes(db).catch(() => null), titresDesReferences(db).catch(() => new Map<string, string>())]);
  if (releve === null) {
    return (
      <>
        <EnTete titre={COLIS_REVENUS.titre} phrase={COLIS_REVENUS.intro} />
        <EtatVide>{COLIS_REVENUS.indisponible}</EtatVide>
      </>
    );
  }
  if (releve.lignes.length === 0) {
    return (
      <>
        <EnTete titre={COLIS_REVENUS.titre} phrase={COLIS_REVENUS.intro} />
        <DerniereLecture luLe={releve.luLe} maintenant={maintenant} />
        <EtatVide>{COLIS_REVENUS.vide}</EtatVide>
      </>
    );
  }
  const affiches = retoursAffiches(releve.lignes, f);
  const p = decouper(affiches, f.page, PAR_PAGE_RETOURS);
  const parEtat = compterParEtat(releve.lignes);
  return (
    <>
      <EnTete titre={COLIS_REVENUS.titre} phrase={COLIS_REVENUS.intro} />
      <DerniereLecture luLe={releve.luLe} maintenant={maintenant} />
      <section className="section" id="lg-retours" aria-label={COLIS_REVENUS.titre}>
        <form className="filtres" method="get" action="/colis-revenus" role="search" aria-label={COLIS_REVENUS.titre}>
          <label className="champ-etiquete">
            <span className="caption secondaire">{COLIS_REVENUS.filtres.etat}</span>
            <select className="champ champ-filtre" name="etat" defaultValue={f.etat === null ? '' : CLE_ETAT_RETOUR[f.etat]}>
              <option value="">{COLIS_REVENUS.filtres.tous} ({releve.lignes.length})</option>
              {ETATS_RETOUR.filter((e) => e !== 'autre' || parEtat.autre > 0).map((e) => <option key={e} value={CLE_ETAT_RETOUR[e]}>{ETAT_RETOUR[e]} ({parEtat[e]})</option>)}
            </select>
          </label>
          <label className="champ-etiquete">
            <span className="caption secondaire">{COLIS_REVENUS.filtres.recherche}</span>
            <input className="champ champ-filtre" type="search" name="q" defaultValue={f.recherche} maxLength={80} placeholder={COLIS_REVENUS.filtres.rechercheAide} />
          </label>
          <button type="submit" className="bouton bouton-secondaire">{COLIS_REVENUS.filtres.appliquer}</button>
          {filtreRetoursActif(f) && <Link href="/colis-revenus" className="bouton bouton-secondaire">{COLIS_REVENUS.filtres.effacer}</Link>}
        </form>
        {affiches.length === 0 ? <EtatVide variante="ligne">{COLIS_REVENUS.videFiltre}</EtatVide> : <TableauRetours lignes={p.lignes} titres={titres} />}
        {affiches.length > 0 && <p className="caption secondaire marge-nulle" data-affiches={affiches.length}>{COLIS_REVENUS.nombre(affiches.length)}</p>}
        <Pagination premiere={p.page > 1 ? adresseRetours(f, 1) : null} suivante={p.page < p.pages ? adresseRetours(f, p.page + 1) : null} />
      </section>
    </>
  );
}
