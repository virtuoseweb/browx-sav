// « Couverture » (stocks) : combien de jours le stock de l'entrepôt tient au rythme des ventes des 30 derniers jours, et quoi commander. Lecture seule
// en base : stock (relevé du passage), noms (variantes Shopify gardées) et ventes (lignes de commandes agrégées par variante) ; aucun appel externe.
// Calcul dans lib/couverture.ts. Pas de fournisseur en base : aucune colonne « Fournisseur ».
import Link from 'next/link';
import { EnTete, EtatVide, Section } from '../../../../lib/affichage.tsx';
import { Marqueur } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { COUVERTURE, JOURS_VENTES, aCommander, calculerCouverture, filtreCouverture, fournisseursParCode, lignesAffichees, nombreFr, parFournisseur } from '../../../../lib/couverture.ts';
import type { LigneCouverture, StatutCouverture } from '../../../../lib/couverture.ts';
import { DerniereLecture } from '../../../../components/logistique-vues.tsx';
import { fichesGardees, stocksGardes } from '../../../../../store/logistique.ts';
import { variantesAvecId, ventesParVariante } from '../../../../../store/couverture.ts';
import '../logistique.css';
import { OngletsStocks } from '../onglets.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: COUVERTURE.ongletNavigateur };

const FAMILLE: Record<StatutCouverture, 'etat-echec' | 'etat-attention' | 'etat-succes' | 'etat-ombre'> = { rupture: 'etat-echec', commander: 'etat-attention', ok: 'etat-succes', inconnu: 'etat-ombre' };

function Tableau({ lignes, libelle }: { lignes: readonly LigneCouverture[]; libelle: string }) {
  const c = COUVERTURE.colonnes;
  return (
    <div className="tableau-cadre">
      <table className="empilable lg-tableau" aria-label={libelle}>
        <thead>
          <tr>
            <th scope="col">{c.produit}</th>
            <th scope="col" className="nombre">{c.disponible}</th>
            <th scope="col" className="nombre">{c.vendus}</th>
            <th scope="col" className="nombre">{c.moyenne}</th>
            <th scope="col" className="nombre">{c.couverture}</th>
            <th scope="col">{c.statut}</th>
            <th scope="col" className="nombre" title={COUVERTURE.suggereAide}>{c.suggere}</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((l) => (
            <tr key={l.code} data-couverture={l.code} data-statut={l.statut}>
              <td data-libelle={c.produit}>
                <span className="fort">{l.produit}</span>{l.variante !== null && <span className="secondaire lg-sous"> {l.variante}</span>}
                <span className="code lg-sous"> {l.code}</span>
              </td>
              <td data-libelle={c.disponible} className="nombre">{nombreFr(l.disponible)}</td>
              <td data-libelle={c.vendus} className="nombre">{l.relie ? nombreFr(l.vendus) : COUVERTURE.sansVente}</td>
              <td data-libelle={c.moyenne} className="nombre">{l.relie ? nombreFr(l.moyenneParJour, 1) : COUVERTURE.sansVente}</td>
              <td data-libelle={c.couverture} className="nombre">{l.couvertureJours === null ? COUVERTURE.sansVente : COUVERTURE.jours(l.couvertureJours)}</td>
              <td data-libelle={c.statut}><Marqueur famille={FAMILLE[l.statut]}>{COUVERTURE.statuts[l.statut]}</Marqueur></td>
              <td data-libelle={c.suggere} className="nombre" data-suggere={l.suggere}>{l.suggere > 0 ? nombreFr(l.suggere) : COUVERTURE.sansVente}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function PageCouverture({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = filtreCouverture(await searchParams);
  const maintenant = new Date();
  const releve = await stocksGardes(base().db).catch(() => null);
  if (releve === null) return (<><EnTete titre={COUVERTURE.titre} phrase={COUVERTURE.intro} /><OngletsStocks actif="couverture" /><EtatVide>{COUVERTURE.indisponible}</EtatVide></>);
  if (releve.lignes.length === 0) return (<><EnTete titre={COUVERTURE.titre} phrase={COUVERTURE.intro} /><OngletsStocks actif="couverture" /><DerniereLecture luLe={releve.luLe} maintenant={maintenant} /><EtatVide>{COUVERTURE.vide}</EtatVide></>);
  const [variantes, ventes, fiches] = await Promise.all([
    variantesAvecId(base().db).catch(() => null),
    ventesParVariante(base().db, JOURS_VENTES).catch(() => null),
    fichesGardees(base().db).catch(() => null),
  ]);
  // Sans noms ou sans ventes, la couverture serait fausse : la page le dit au lieu d'afficher des « OK » trompeurs.
  if (variantes === null || variantes.length === 0 || ventes === null) return (<><EnTete titre={COUVERTURE.titre} phrase={COUVERTURE.intro} /><OngletsStocks actif="couverture" /><EtatVide>{COUVERTURE.ventesIllisibles}</EtatVide></>);
  const toutes = calculerCouverture(releve.lignes, variantes, ventes.parVariante);
  const urgentes = aCommander(toutes);
  const parCode = fournisseursParCode(variantes, new Map([...(fiches?.fiches.values() ?? [])].map((x) => [x.varianteId, x.fournisseur])));
  const groupes = parFournisseur(urgentes, parCode);
  const affichees = lignesAffichees(toutes, f);
  const filtreActif = f.recherche !== '' || f.statut !== 'tous';
  const exportUrl = (() => { const q = new URLSearchParams(); if (f.recherche !== '') q.set('q', f.recherche); if (f.statut !== 'tous') q.set('statut', f.statut); return q.toString() === '' ? '/stocks/couverture/export' : `/stocks/couverture/export?${q.toString()}`; })();
  return (
    <>
      <EnTete titre={COUVERTURE.titre} phrase={COUVERTURE.intro} /><OngletsStocks actif="couverture" />
      <div className="lg-resume">
        <DerniereLecture luLe={releve.luLe} maintenant={maintenant} />
        {ventes.joursCouverts < JOURS_VENTES && <p className="caption secondaire marge-nulle" data-ventes-courtes={ventes.joursCouverts}>{COUVERTURE.ventesCourtes(ventes.joursCouverts)}</p>}
      </div>
      <Section titre={`${COUVERTURE.aCommanderTitre} (${urgentes.length})`} id="cv-a-commander">
        {urgentes.length === 0 ? <EtatVide variante="ligne">{COUVERTURE.aCommanderVide}</EtatVide>
          : groupes.map((g) => (
            <details key={g.fournisseur} className="carte" data-fournisseur={g.fournisseur} open={groupes.length <= 3}>
              <summary><span className="fort">{g.fournisseur}</span> <span className="secondaire">· {g.lignes.length} produit{g.lignes.length > 1 ? 's' : ''}</span></summary>
              <Tableau lignes={g.lignes} libelle={`${COUVERTURE.aCommanderTitre} : ${g.fournisseur}`} />
            </details>
          ))}
      </Section>
      <Section titre={COUVERTURE.tableauTitre} id="cv-tous" action={<a className="bouton bouton-secondaire" href={exportUrl}>{COUVERTURE.exporter}</a>}>
        <form className="filtres" method="get" action="/stocks/couverture" role="search" aria-label={COUVERTURE.tableauTitre}>
          <label className="champ-etiquete">
            <span className="caption secondaire">{COUVERTURE.filtres.recherche}</span>
            <input className="champ champ-filtre" type="search" name="q" defaultValue={f.recherche} maxLength={80} placeholder={COUVERTURE.filtres.rechercheAide} />
          </label>
          <label className="champ-etiquete">
            <span className="caption secondaire">{COUVERTURE.filtres.statut}</span>
            <select className="champ champ-filtre" name="statut" defaultValue={f.statut}>
              <option value="tous">{COUVERTURE.filtres.tous}</option>
              {(['rupture', 'commander', 'ok', 'inconnu'] as const).map((s) => <option key={s} value={s}>{COUVERTURE.statuts[s]}</option>)}
            </select>
          </label>
          <button type="submit" className="bouton bouton-secondaire">{COUVERTURE.filtres.appliquer}</button>
          {filtreActif && <Link href="/stocks/couverture" className="bouton bouton-secondaire">{COUVERTURE.filtres.effacer}</Link>}
        </form>
        {affichees.length === 0 ? <EtatVide variante="ligne">{COUVERTURE.videFiltre}</EtatVide> : <Tableau lignes={affichees} libelle={COUVERTURE.tableauTitre} />}
        {affichees.length > 0 && <p className="caption secondaire marge-nulle" data-affiches={affichees.length}>{COUVERTURE.nombre(affichees.length)}</p>}
      </Section>
    </>
  );
}
