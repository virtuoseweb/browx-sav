// Mes chiffres > Produits > fiche d'un produit (§K.5 bis) : en-tête (statut, stock, rupture probable), courbe mensuelle depuis la première vente avec le même
// mois des années d'avant, période choisie contre la comparaison, produits achetés avec, acheteuses et réachat (« Préparer un e-mail »), demandes SAV liées,
// recommandations chiffrées. Des NOMBRES seulement, jamais une identité de cliente. Clé inconnue : 404 (notFound avant tout Suspense) ; base encore vide :
// l'état vide dit (§K.1). Sans le détail des commandes, chaque section qui en dépend dit son état en une phrase, jamais 0 ; jour manquant : minimums dits.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import 'server-only';
import { BarresHorizontales } from '../../../../../components/graphiques/barres-horizontales.tsx';
import { BarresMensuelles } from '../../../../../components/graphiques/barres-mensuelles.tsx';
import { EnTeteEquipe } from '../../../../../components/crm.tsx';
import { EtatVide, Section } from '../../../../../lib/affichage.tsx';
import { base } from '../../../../../lib/base.ts';
import { groupeReachatProduit } from '../../../../../lib/business.ts';
import { CHEMIN_PRODUITS, chargerBase, chargerFiche, extraReachat, hrefChiffres, hrefFiche } from '../../../../../lib/chiffres-donnees.ts';
import type { BaseChiffres, Parametres, VueFiche } from '../../../../../lib/chiffres-donnees.ts';
import { MIN_ECHANTILLON_DELAI, MIN_UNITES_VERDICT } from '../../../../../lib/chiffres-produits.ts';
import {
  MOIS, TEXTES, euros, jourEnMots, libelleVerdict, nombre, phraseDetail, phraseRecommandation, phraseSavLie, phraseStock, pourcent, statutProduit, tauxPour100,
} from '../../../../../lib/chiffres-textes.ts';
import { CHIFFRES_EQUIPE as M } from '../../../../../lib/vocabulaire-equipe.ts';
import { BandeauFraicheur } from '../../bandeau-fraicheur.tsx';
import { Selecteur } from '../../selecteur.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Fiche produit · Mes chiffres · SAV Brow.X' };

// Valeur inconnue : un tiret lisible, dit « non connue » au lecteur d'écran (même rendu que le tableau des produits).
function Inconnu() {
  return <span className="vide" title="non connue">–<span className="graph-sr"> non connue</span></span>;
}
const ou = (t: string | null) => (t === null ? <Inconnu /> : t);
// Valeur que la fiche ne calcule pas (pas de comparaison pour la marge, le taux, la part, le rang) : dite « non calculée », jamais « non connue ».
function NonCalcule() {
  return <span className="vide" title="non calculée">–<span className="graph-sr"> non calculée</span></span>;
}
const nomMois = (m: string) => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const ecart = (r: number | null) => (r === null ? null : Math.round(r * 100) === 0 ? 'stable' : `${r > 0 ? '↑ +' : '↓ −'}${pourcent(Math.abs(r))}`);

function Comparaison({ v, b, devise }: { v: VueFiche; b: BaseChiffres; devise: string }) {
  const l = v.fiche.ligne;
  const avecRef = b.reference !== null;
  // `comparee` faux : la mesure n'a pas de valeur comparée calculée (cellules « non calculée »).
  const ligne = (libelle: string, cle: string, courante: string | null, reference: string | null, e: number | null, comparee = true) => (
    <tr data-comparaison-ligne={cle}><th scope="row">{libelle}</th><td className="nombre" data-valeur={cle}>{ou(courante)}</td>{avecRef && <td className="nombre">{comparee ? ou(reference) : <NonCalcule />}</td>}{avecRef && <td className="nombre">{comparee ? ou(ecart(e)) : <NonCalcule />}</td>}</tr>
  );
  return (
    <>
      {v.plagesIncompletes && <p className="cf-message marge-nulle" data-produits-incomplets>{TEXTES.produitsIncomplets}</p>}
      <div className="tableau-cadre" tabIndex={0} role="region" aria-label="Période choisie contre la comparaison">
        <table>
          <thead><tr><th scope="col"><span className="graph-sr">Mesure</span></th><th scope="col" className="nombre">Période choisie</th>{avecRef && <th scope="col" className="nombre">Comparée</th>}{avecRef && <th scope="col" className="nombre">Écart</th>}</tr></thead>
          <tbody>
            {ligne('Unités', 'unites', nombre(l.unites), nombre(l.unitesReference), l.ecartUnitesRelatif)}
            {ligne('Ventes hors taxes (estimées)', 'ca', euros(l.caCentimes, devise), euros(l.caReferenceCentimes, devise), l.ecartCaRelatif)}
            {ligne('Marge', 'marge', euros(l.margeCentimes, devise), null, null, false)}
            {ligne('Taux de marge', 'taux', pourcent(l.tauxMarge), null, null, false)}
            {ligne('Part des ventes de la boutique', 'part', pourcent(l.partCa, 1), null, null, false)}
            {ligne('Rang des ventes', 'rang', `n° ${l.rang}`, null, null, false)}
          </tbody>
        </table>
      </div>
      <p className="marge-nulle" data-verdict={l.verdict?.code ?? 'aucun'}>
        {v.verdicts === 'calcules' ? (l.verdict === null ? 'Verdict saisonnier : aucun écart net par rapport à la boutique.' : `Verdict saisonnier : ${libelleVerdict(l.verdict)}.`) : v.verdicts === 'incomplet' ? 'Verdict saisonnier non calculé : un jour manque dans la période ou sa comparaison.' : TEXTES.verdictNonApplicable}
      </p>
      {v.verdicts === 'calcules' && <p className="secondaire marge-nulle">{TEXTES.produitRemplace}</p>}
      <p className="secondaire marge-nulle">{TEXTES.margeAvertissement}</p>
    </>
  );
}

// Premier mois entier de l'historique lu : un mois commencé après le 1er n'est pas comparable (ses unités sont partielles).
function premierMoisEntier(premierJour: string): string {
  if (premierJour.endsWith('-01')) return premierJour.slice(0, 7);
  const a = Number(premierJour.slice(0, 4)), m = Number(premierJour.slice(5, 7));
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
}

function MoisParMois({ v, devise, mois, premierJour }: { v: VueFiche; devise: string; mois: string; premierJour: string }) {
  const premierMois = premierMoisEntier(premierJour);
  const s = v.fiche.serie;
  if (s.length === 0) return <EtatVide variante="ligne">Aucune vente de ce produit dans l&apos;historique lu.</EtatVide>;
  const parMois = new Map(s.map((m) => [m.mois, m]));
  const avant = (m: string) => `${Number(m.slice(0, 4)) - 1}${m.slice(4)}`;
  const visibles = s.slice(-24);
  const mm = v.fiche.memeMois;
  return (
    <>
      <BarresMensuelles
        id="fiche-mois" titre="Unités vendues, mois par mois" description="Chaque mois contre le même mois de l'année d'avant. Le mois en cours est marqué partiel." unite="nombre"
        legende={{ courante: 'Ce mois', reference: 'Même mois, année d\'avant' }}
        mois={visibles.map((m) => ({ cle: m.mois, valeur: m.unites, reference: parMois.get(avant(m.mois))?.unites ?? null, partiel: m.enCours }))}
      />
      <details className="graph-table" data-ventes-par-mois>
        <summary>Voir les ventes et la marge de chaque mois</summary>
        <div className="graph-table-defile">
          <table>
            <caption>Ventes et marge par mois</caption>
            <thead><tr><th scope="col"><span className="graph-sr">Mois</span></th><th scope="col" className="nombre">Unités</th><th scope="col" className="nombre">Ventes HT</th><th scope="col" className="nombre">Marge</th></tr></thead>
            <tbody>
              {s.map((m) => <tr key={m.mois}><th scope="row">{nomMois(m.mois)}{m.enCours ? ' (en cours)' : ''}{m.mois < premierMois ? ' (incomplet)' : ''}</th><td className="nombre">{ou(nombre(m.unites))}</td><td className="nombre">{ou(euros(m.caCentimes, devise))}</td><td className="nombre">{ou(euros(m.margeCentimes, devise))}</td></tr>)}
            </tbody>
          </table>
        </div>
      </details>
      {mm.length > 0 && (
        <p className="marge-nulle" data-meme-mois>
          Même saison, {MOIS[Number(mois) - 1]} de chaque année : {mm.map((x) => `${x.annee} : ${x.unites === null ? 'non lu' : `${nombre(x.unites)} ${x.unites < 2 ? 'unité' : 'unités'}`}${x.enCours ? ' (en cours)' : ''}${`${x.annee}-${mois}` < premierMois ? ' (mois incomplet : historique lu à partir du ' + jourEnMots(premierJour) + ')' : ''}`).join(' ; ')}.
        </p>
      )}
    </>
  );
}

function AchetesAvec({ v, b }: { v: VueFiche; b: BaseChiffres }) {
  const d = phraseDetail(v.detail);
  if (v.detail.etat === 'absent') return <EtatVide variante="ligne">{d}</EtatVide>;
  const c = v.fiche.coAchats;
  return (
    <>
      {c.length === 0 ? <EtatVide variante="ligne">Aucun produit acheté au moins 10 fois dans la même commande que celui-ci.</EtatVide> : (
        <BarresHorizontales id="fiche-coachats" titre="Achetés dans la même commande" description="Part des commandes de ce produit qui contiennent aussi l'autre produit (10 commandes ensemble au moins)." unite="pourcent"
          lignes={c.map((x) => ({ cle: x.cle, libelle: x.titre, valeur: x.partDesCommandes, note: `${nombre(x.commandesEnsemble)} commandes`, href: hrefFiche(x.cle, b.choix) }))} />
      )}
      {d && <p className="secondaire marge-nulle" data-detail-partiel>{d}</p>}
    </>
  );
}

// « Préparer un e-mail » mène à /business/relances (§K.5 bis) : la carte du réachat y donne le compte de clientes, puis le lien vers /emails.
function Acheteuses({ v, b }: { v: VueFiche; b: BaseChiffres }) {
  const d = phraseDetail(v.detail);
  if (v.detail.etat === 'absent') return <EtatVide variante="ligne">{d}</EtatVide>;
  const r = v.fiche.reachat;
  const g = v.produitId === null ? null : groupeReachatProduit(v.produitId, r.delaiMedianJours);
  const ligne = (libelle: string, cle: string, valeur: string, note?: string) => (
    <div className="compte" data-acheteuses={cle}><dt>{libelle}{note ? <span className="secondaire"> ({note})</span> : null}</dt><dd>{valeur}</dd></div>
  );
  return (
    <>
      <dl className="comptes">
        {ligne('Acheteuses', 'nombre', nombre(r.acheteuses)!, 'clientes distinctes, depuis le début du détail')}
        {ligne('Ont racheté ce produit', 'racheteuses', nombre(r.racheteuses)!)}
        {ligne('Part qui rachète', 'taux', r.tauxReachat === null ? 'pas encore d\'acheteuse de plus de 90 jours' : pourcent(r.tauxReachat)!, `parmi les ${nombre(r.acheteusesMures)} acheteuses de plus de 90 jours`)}
        {ligne('Délai habituel de réachat', 'delai', r.delaiMedianJours === null ? `non calculé : ${nombre(r.echantillon)} réachat${r.echantillon > 1 ? 's' : ''} observé${r.echantillon > 1 ? 's' : ''}, ${MIN_ECHANTILLON_DELAI} au moins` : `${nombre(Math.round(r.delaiMedianJours))} jours`, r.delaiQ1Jours !== null && r.delaiQ3Jours !== null ? `la moitié entre ${nombre(Math.round(r.delaiQ1Jours))} et ${nombre(Math.round(r.delaiQ3Jours))} jours` : undefined)}
        {ligne('À relancer maintenant', 'a-relancer', r.aRelancer === null ? 'non calculé sans délai habituel' : nombre(r.aRelancer)!, 'dernier achat il y a 0,8 à 1,5 fois le délai, sans rachat')}
        {r.sansCompte > 0 && ligne('Unités achetées sans compte', 'sans-compte', nombre(r.sansCompte)!, 'non comptées')}
      </dl>
      {d && <p className="secondaire marge-nulle" data-detail-partiel>{d}</p>}
      {g === null
        ? <p className="secondaire marge-nulle" data-preparer="aucun">{v.produitId === null ? 'Produit retiré du catalogue : pas de groupe d\'e-mail possible.' : 'Préparer un e-mail : il faut d\'abord un délai habituel de réachat.'}</p>
        : <p className="marge-nulle"><Link className="bouton bouton-secondaire" href={hrefChiffres('/business/relances', b.choix, extraReachat(g), 'groupes')} prefetch={false} data-preparer>Préparer un e-mail</Link> <span className="secondaire">aux acheteuses dont le dernier achat date de {nombre(g.filtres.produit!.jusquaJours)} à {nombre(g.filtres.produit!.depuisJours)} jours.</span></p>}
    </>
  );
}

function Sav({ v }: { v: VueFiche }) {
  const s = v.fiche.sav;
  if (v.sav.etat !== 'ok' || s === null) return <EtatVide variante="ligne">{phraseSavLie(v.sav.etat === 'ok' ? { etat: 'indisponible' } : v.sav)}</EtatVide>;
  // Période à cheval sur le premier jour lu en détail : chaque nombre est un minimum, écrit « au moins ».
  const auMoins = v.sav.minimumDepuis === null ? '' : 'au moins ';
  return (
    <>
      <dl className="comptes">
        <div className="compte" data-sav="demandes"><dt>Demandes SAV liées à ce produit</dt><dd>{auMoins}{nombre(s.demandes)}</dd></div>
        <div className="compte" data-sav="pour100"><dt>Pour 100 unités vendues</dt><dd>{s.pour100Unites === null ? `non calculé sous ${MIN_UNITES_VERDICT} unités` : `${auMoins}${tauxPour100(s.pour100Unites)}`}</dd></div>
      </dl>
      <p className="secondaire marge-nulle">{phraseSavLie({ etat: 'ok', rattachees: s.rattachees, sansRattachement: s.sansRattachement, minimumDepuis: v.sav.minimumDepuis })} Les autres demandes ne peuvent pas être liées à un produit.</p>
    </>
  );
}

function Recommandations({ v, devise }: { v: VueFiche; devise: string }) {
  const r = v.fiche.recommandations;
  return (
    <>
      {r.length === 0 ? <EtatVide variante="ligne">Aucune recommandation sur cette période.</EtatVide> : (
        <ul className="cf-recommandations" data-recommandations>
          {r.map((x) => {
            const p = phraseRecommandation(x, devise, x.code === 'reassort' ? v.stock.ruptureLe : null);
            return <li key={x.code} className="carte cf-bloc" data-recommandation={x.code}><p className="marge-nulle">{p.texte}</p>{p.estimation && <p className="secondaire marge-nulle"><span className="marqueur etat-attention">{TEXTES.estimation}</span> {p.estimation}</p>}</li>;
          })}
        </ul>
      )}
      {v.detail.etat === 'absent' && <p className="secondaire marge-nulle" data-recommandations-partielles>Sans le détail des commandes, la relance des acheteuses et le réassort ne sont pas évalués (le stock affiché en tête reste juste).</p>}
      <p className="secondaire marge-nulle">Seuils à valider par la direction ; les montants sont des estimations, pas des promesses.</p>
    </>
  );
}

// Next peut livrer le paramètre encore encodé ou déjà décodé : on essaie les deux, la clé n'est jamais interpolée dans une requête.
function candidats(brut: string): string[] {
  let decode: string | null = null;
  try { decode = decodeURIComponent(brut); } catch { decode = null; }
  return [...new Set([decode, brut].filter((x): x is string => x !== null))];
}

export default async function FicheProduit({ params, searchParams }: { params: Promise<{ cle: string }>; searchParams: Promise<Parametres> }) {
  const [{ cle: brut }, sp] = await Promise.all([params, searchParams]);
  const db = base().db;
  const ariane = (b?: BaseChiffres) => [{ href: b ? hrefChiffres('/business', b.choix) : '/business', libelle: M.titre }, { href: b ? hrefChiffres(CHEMIN_PRODUITS, b.choix) : CHEMIN_PRODUITS, libelle: 'Produits' }];
  let b;
  try {
    b = await chargerBase(db, sp, new Date());
  } catch (e) {
    console.error(`[mes-chiffres] base : ${e instanceof Error ? e.name : 'erreur'}`);
    return (<><EnTeteEquipe titre="Fiche produit" courant="Fiche produit" ariane={ariane()} /><EtatVide>{TEXTES.sourceIllisible}</EtatVide></>);
  }
  if (b.etat === 'vide') {
    return (<><EnTeteEquipe titre="Fiche produit" courant="Fiche produit" ariane={ariane()} /><BandeauFraicheur couverture={b.couverture} dernierJour={null} /><EtatVide>Aucun chiffre enregistré pour le moment.</EtatVide></>);
  }
  let v: VueFiche | null = null;
  let cle = brut;
  for (const c of candidats(brut)) {
    const f = await chargerFiche(db, b, c);
    if (f.etat !== 'ok') return (<><EnTeteEquipe titre="Fiche produit" courant="Fiche produit" ariane={ariane(b)} /><EtatVide>{TEXTES.sourceIllisible}</EtatVide></>);
    if (f.valeur !== null) { v = f.valeur; cle = c; break; }
  }
  if (v === null) notFound();
  const devise = b.courante.devise ?? 'EUR';
  const statut = statutProduit(v.fiche.statut, v.fiche.surCatalogue);
  return (
    <>
      <EnTeteEquipe titre={v.fiche.titre} courant={v.fiche.titre} ariane={ariane(b)} marqueurs={<span className={`marqueur ${statut === 'en vente' ? 'etat-ok' : 'etat-attention'}`} data-statut>{statut}</span>}
        phrase={<span data-stock>{phraseStock(v.stock.disponible, v.stock.couvertureJours, v.stock.ruptureLe)}</span>} />
      <Selecteur chemin={`${CHEMIN_PRODUITS}/${encodeURIComponent(cle)}`} choix={b.choix} periode={b.periode} erreurs={b.erreurs} repetees={b.repetees} dernierJour={b.dernierJour} />
      <BandeauFraicheur couverture={b.couverture} dernierJour={b.dernierJour} />
      <Section titre="Période choisie" id="periode"><Comparaison v={v} b={b} devise={devise} /></Section>
      <Section titre="Mois par mois" id="mois"><MoisParMois v={v} devise={devise} mois={b.periode.courante.a.slice(5, 7)} premierJour={b.couverture.premierJour!} /></Section>
      <Section titre="Achetés avec" id="achetes-avec"><AchetesAvec v={v} b={b} /></Section>
      <Section titre="Acheteuses et réachat" id="acheteuses"><Acheteuses v={v} b={b} /></Section>
      <Section titre="Demandes SAV liées" id="sav"><Sav v={v} /></Section>
      <Section titre="Recommandations" id="recommandations"><Recommandations v={v} devise={devise} /></Section>
    </>
  );
}
