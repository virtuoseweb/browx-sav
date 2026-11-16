// Mes chiffres > Produits (§K.5 de la spécification) : tableau de TOUS les produits (ventes, part, unités, écarts contre la comparaison, marge, tendance sur
// 12 mois, demandes SAV pour 100 unités, stock et jours de stock, verdict saisonnier quand il s'applique), trié et filtré par l'adresse (aucun script), 50
// lignes par page ; au-dessus, les produits à mettre en avant ; export CSV des mêmes lignes. Une valeur inconnue s'écrit « – » (non connue), jamais 0 ; sans
// le détail des commandes (ou pour une période finie avant le premier jour lu en détail), la colonne SAV n'est pas montrée et la raison est dite ; période à
// cheval sur ce jour : les nombres SAV sont des minimums, dits dans l'en-tête et la note. Jour manquant : nombres dits minimums, aucun écart ni verdict.
import Link from 'next/link';
import { Suspense } from 'react';
import 'server-only';
import { MiniCourbe } from '../../../../components/graphiques/mini-courbe.tsx';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { EtatVide, Section, SqueletteTableau } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { CHEMIN_PRODUITS, champsCaches, chargerBase, chargerProduits, extraTableau, hrefChiffres, hrefFiche } from '../../../../lib/chiffres-donnees.ts';
import type { BaseChiffres, Lu, Parametres, VueProduits } from '../../../../lib/chiffres-donnees.ts';
import { croissance12Mois } from '../../../../lib/chiffres-ventes.ts';
import { lireOptionsTableau, produitsAPousser, trierEtFiltrer } from '../../../../lib/chiffres-produits.ts';
import type { ColonneTri, LigneProduit, OptionsTableau } from '../../../../lib/chiffres-produits.ts';
import { TEXTES, euros, libelleVerdict, phraseCroissance, nombre, phraseSavLie, pourcent, raisonAPousser, statutProduit, tauxPour100, tendanceEnMots } from '../../../../lib/chiffres-textes.ts';
import { boutonsPages } from '../../../../lib/pages-liste.ts';
import { CHIFFRES_EQUIPE as M } from '../../../../lib/vocabulaire-equipe.ts';
import { BandeauFraicheur } from '../bandeau-fraicheur.tsx';
import { Selecteur } from '../selecteur.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Produits · Mes chiffres · SAV Brow.X' };

const CHEMIN = CHEMIN_PRODUITS;
const STATUTS: readonly [OptionsTableau['statut'], string][] = [['tous', 'Tous les produits'], ['actif', 'En vente'], ['sans_vente', 'Sans vente sur la période'], ['hors_catalogue', 'Retirés du catalogue']];

// Valeur inconnue : un tiret lisible, dit « non connue » au lecteur d'écran.
function Inconnu() {
  return <span className="vide" title="non connue">–<span className="graph-sr"> non connue</span></span>;
}
const ou = (t: string | null) => (t === null ? <Inconnu /> : t);
const signe = (r: number | null) => (r === null ? null : Math.round(r * 100) === 0 ? 'stable' : `${r > 0 ? '↑ +' : '↓ −'}${pourcent(Math.abs(r))}`);

function EnTeteTri({ col, libelle, b, o, nombreAligne = true }: { col: ColonneTri; libelle: string; b: BaseChiffres; o: OptionsTableau; nombreAligne?: boolean }) {
  const actif = o.tri === col;
  const defaut: 'asc' | 'desc' = col === 'rang' || col === 'titre' ? 'asc' : 'desc';
  const sens = actif ? (o.sens === 'asc' ? 'desc' : 'asc') : defaut;
  const href = hrefChiffres(CHEMIN, b.choix, extraTableau({ ...o, tri: col, sens }));
  return (
    <th scope="col" className={`th-tri${nombreAligne ? ' nombre' : ''}`} aria-sort={actif ? (o.sens === 'asc' ? 'ascending' : 'descending') : undefined} data-tri={col}>
      <Link href={href} prefetch={false}>{libelle}<span className="tri-sens" aria-hidden="true">{actif ? (o.sens === 'asc' ? '↑' : '↓') : ''}</span></Link>
    </th>
  );
}

function Ligne({ l, b, verdicts, sav, devise }: { l: LigneProduit; b: BaseChiffres; verdicts: boolean; sav: boolean; devise: string }) {
  const statut = statutProduit(l.statut, l.surCatalogue);
  return (
    <tr data-produit={l.cle}>
      <td className="nombre">{l.rang}</td>
      <th scope="row" className="cf-produit-cellule">
        <Link href={hrefFiche(l.cle, b.choix)} prefetch={false} data-fiche>{l.titre}</Link>
        {statut !== 'en vente' && <span className="secondaire"> · {statut}</span>}
      </th>
      <td className="nombre" data-col="ca" data-centimes={l.caCentimes ?? undefined}>{ou(euros(l.caCentimes, devise))}</td>
      <td className="nombre">{ou(pourcent(l.partCa, 1))}</td>
      <td className="nombre" data-col="unites">{nombre(l.unites)}</td>
      <td className="nombre" data-col="ecart">{ou(signe(l.ecartUnitesRelatif))}</td>
      <td className="nombre">{ou(signe(l.ecartCaRelatif))}</td>
      <td className="nombre">{ou(euros(l.margeCentimes, devise))}</td>
      <td className="nombre">{ou(pourcent(l.tauxMarge))}</td>
      <td><MiniCourbe valeurs={l.tendance12} libelle={`Unités par mois de ${l.titre}, 12 derniers mois`} unite="nombre" /><span className="graph-sr" data-tendance-texte>{tendanceEnMots(l.tendance12, b.dernierJour.slice(0, 7))}</span></td>
      {sav && <td className="nombre" data-col="sav">{ou(tauxPour100(l.savPour100Unites))}</td>}
      <td className="nombre">{ou(nombre(l.stock))}</td>
      <td className="nombre" data-col="couverture">{ou(l.couvertureJours === null ? null : nombre(Math.round(l.couvertureJours)))}</td>
      {verdicts && <td data-col="verdict">{l.verdict === null ? <span className="secondaire">aucun écart net</span> : libelleVerdict(l.verdict)}</td>}
    </tr>
  );
}

function Recherche({ b, o }: { b: BaseChiffres; o: OptionsTableau }) {
  const extra = extraTableau(o);
  const caches = [...champsCaches(b.choix, []), ...Object.entries(extra).filter(([k]) => k !== 'q' && k !== 'statut')];
  return (
    <form method="get" action={CHEMIN} className="cf-form" role="search" aria-label="Chercher un produit">
      {caches.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="cf-champ">Produit <input type="search" name="q" defaultValue={o.recherche} maxLength={80} placeholder="Nom du produit" /></label>
      <label className="cf-champ">Afficher
        <select name="statut" defaultValue={o.statut}>{STATUTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </label>
      <button type="submit" className="bouton bouton-secondaire">Filtrer</button>
      {(o.recherche !== '' || o.statut !== 'tous') && <Link className="bouton bouton-secondaire" href={hrefChiffres(CHEMIN, b.choix, extraTableau({ ...o, recherche: '', statut: 'tous' }))} prefetch={false}>Tout afficher</Link>}
    </form>
  );
}

function Pages({ b, o, page, pages }: { b: BaseChiffres; o: OptionsTableau; page: number; pages: number }) {
  if (pages <= 1) return null;
  const btn = boutonsPages(page, pages);
  const vers = (n: number) => hrefChiffres(CHEMIN, b.choix, { ...extraTableau(o), ...(n > 1 ? { page: String(n) } : {}) }, 'tableau');
  const B = ({ actif, n, children }: { actif: boolean; n: number; children: string }) => (actif ? <Link className="bouton bouton-secondaire" href={vers(n)} prefetch={false}>{children}</Link> : <button type="button" className="bouton bouton-secondaire" disabled>{children}</button>);
  return (
    <div className="pagination-liste" data-pages={pages} data-page={page}>
      <p className="pagination-etat marge-nulle" aria-live="polite">Page {page} sur {pages}</p>
      <nav className="pagination" aria-label="Pages du tableau des produits">
        <B actif={btn.premiere} n={1}>Première</B><B actif={btn.precedente} n={page - 1}>Précédente</B><B actif={btn.suivante} n={page + 1}>Suivante</B><B actif={btn.derniere} n={pages}>Dernière</B>
      </nav>
    </div>
  );
}

async function Contenu({ b, o, produits }: { b: BaseChiffres; o: OptionsTableau; produits: Promise<Lu<VueProduits>> }) {
  const l = await produits;
  if (l.etat !== 'ok') return <EtatVide>{TEXTES.sourceIllisible}</EtatVide>;
  const v = l.valeur;
  const devise = b.courante.devise ?? 'EUR';
  const verdicts = v.verdicts === 'calcules';
  const sav = v.sav ?? { etat: 'indisponible' as const };
  const avecSav = sav.etat === 'ok';
  const r = trierEtFiltrer(v.lignes, o);
  const page = Math.min(o.page, r.pages);
  const aPousser = produitsAPousser(v.lignes);
  const parCle = new Map(v.lignes.map((x) => [x.cle, x]));
  return (
    <>
      <Section titre="À mettre en avant" id="a-pousser">
        {aPousser.length === 0 ? <EtatVide variante="ligne">Aucun produit vendu sur cette période.</EtatVide> : (
          <ol className="cf-a-pousser" data-a-pousser>
            {aPousser.map((p) => (
              <li key={p.cle}><Link href={hrefFiche(p.cle, b.choix)} prefetch={false}>{p.titre}</Link> <span className="secondaire">: {raisonAPousser(p.raison, parCle.get(p.cle)?.ecartUnitesRelatif ?? null)}</span></li>
            ))}
          </ol>
        )}
      </Section>
      <Section titre="Tous les produits" id="tableau" action={<span className="secondaire" data-total={r.total}>{nombre(r.total)} produit{r.total > 1 ? 's' : ''}</span>}>
        {v.plagesIncompletes && <p className="cf-message marge-nulle" data-produits-incomplets>{TEXTES.produitsIncomplets}</p>}
        <Recherche b={b} o={o} />
        {r.total === 0 ? <EtatVide variante="ligne">Aucun produit ne correspond à cette recherche.</EtatVide> : (
          <div className="tableau-cadre cf-tableau-produits" tabIndex={0} role="region" aria-labelledby="tableau">
            <table data-tableau-produits>
              <caption className="graph-sr">Produits de la période, {o.tri === 'rang' ? 'par rang des ventes' : 'triés'} ; page {page} sur {r.pages}</caption>
              <thead>
                <tr>
                  <EnTeteTri col="rang" libelle="Rang" b={b} o={o} />
                  <EnTeteTri col="titre" libelle="Produit" b={b} o={o} nombreAligne={false} />
                  <EnTeteTri col="ca" libelle="Ventes HT" b={b} o={o} />
                  <EnTeteTri col="partCa" libelle="Part" b={b} o={o} />
                  <EnTeteTri col="unites" libelle="Unités" b={b} o={o} />
                  <EnTeteTri col="ecart" libelle="Écart unités" b={b} o={o} />
                  <th scope="col" className="nombre">Écart ventes</th>
                  <EnTeteTri col="marge" libelle="Marge" b={b} o={o} />
                  <EnTeteTri col="tauxMarge" libelle="Taux" b={b} o={o} />
                  <th scope="col">12 mois</th>
                  {avecSav && <EnTeteTri col="sav" libelle={sav.minimumDepuis === null ? 'SAV / 100' : 'SAV / 100 (au moins)'} b={b} o={o} />}
                  <th scope="col" className="nombre">Stock</th>
                  <EnTeteTri col="couverture" libelle="Jours de stock" b={b} o={o} />
                  {verdicts && <th scope="col">Verdict saisonnier</th>}
                </tr>
              </thead>
              <tbody>{r.lignes.map((x) => <Ligne key={x.cle} l={x} b={b} verdicts={verdicts} sav={avecSav} devise={devise} />)}</tbody>
            </table>
          </div>
        )}
        <Pages b={b} o={o} page={page} pages={r.pages} />
        <div className="cf-notes">
          <p className="secondaire marge-nulle">Ventes hors taxes estimées. {TEXTES.margeAvertissement} « Écart » : contre la période comparée. « 12 mois » : unités par mois, le mois en cours exclu.</p>
          {v.verdicts !== 'incomplet' && <p className="secondaire marge-nulle" data-verdict-note>{verdicts ? TEXTES.produitRemplace : TEXTES.verdictNonApplicable}</p>}
          <p className="secondaire marge-nulle" data-sav-note={sav.etat}>{avecSav ? `Demandes SAV pour 100 unités vendues (30 unités au moins). ${phraseSavLie(sav)}` : `Demandes SAV par produit : ${phraseSavLie(sav)}`}</p>
          {v.lignes.every((x) => x.couvertureJours === null) && <p className="secondaire marge-nulle" data-stock-note>Jours de stock non calculés : les 30 derniers jours ne sont pas tous lus.</p>}
        </div>
      </Section>
    </>
  );
}

export default async function Produits({ searchParams }: { searchParams: Promise<Parametres> }) {
  const params = await searchParams;
  const db = base().db;
  let b;
  try {
    b = await chargerBase(db, params, new Date());
  } catch (e) {
    console.error(`[mes-chiffres] base : ${e instanceof Error ? e.name : 'erreur'}`);
    return (<><EnTeteEquipe titre="Produits" courant="Produits" ariane={[{ href: '/business', libelle: M.titre }]} /><EtatVide>{TEXTES.sourceIllisible}</EtatVide></>);
  }
  if (b.etat === 'vide') {
    return (<><EnTeteEquipe titre="Produits" courant="Produits" ariane={[{ href: '/business', libelle: M.titre }]} /><BandeauFraicheur couverture={b.couverture} dernierJour={null} /><EtatVide>Aucun chiffre enregistré pour le moment.</EtatVide></>);
  }
  const o = lireOptionsTableau(params);
  const extra = extraTableau(o);
  const produits = chargerProduits(db, b, { verdicts: true, sav: true });
  return (
    <>
      <EnTeteEquipe titre="Produits" courant="Produits" ariane={[{ href: hrefChiffres('/business', b.choix), libelle: M.titre }]} actions={<Link href={hrefChiffres(`${CHEMIN}/export`, b.choix, extra)} className="bouton bouton-secondaire" data-export prefetch={false}>Télécharger en CSV</Link>} />
      <Selecteur chemin={CHEMIN} choix={b.choix} periode={b.periode} erreurs={b.erreurs} repetees={b.repetees} dernierJour={b.dernierJour} extra={extra} />
      <BandeauFraicheur couverture={b.couverture} dernierJour={b.dernierJour} />
      {b.choix.contre === 'an-dernier' && <p className="cf-message marge-nulle" data-croissance-avertissement>{phraseCroissance(croissance12Mois(b.jours, b.dernierJour))}</p>}
      <Suspense fallback={<SqueletteTableau lignes={10} filtres libelle="Lecture des produits" />}><Contenu b={b} o={o} produits={produits} /></Suspense>
    </>
  );
}
