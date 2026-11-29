// Mes chiffres > Ventes (§K.4 de la spécification) : résumé de la période choisie contre sa comparaison, décomposition de l'écart (nombre de commandes,
// panier), mois par mois de l'année, jour par jour (92 jours au plus), prévision avec sa méthode et son erreur mesurée, export CSV. Composant serveur, lit la
// base seulement (lib/chiffres-donnees.ts) ; une valeur absente se dit, jamais 0 ; une comparaison à l'an dernier dit que la boutique a beaucoup grandi.
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { BarresMensuelles } from '../../../../components/graphiques/barres-mensuelles.tsx';
import { Courbe } from '../../../../components/graphiques/courbe.tsx';
import { MiniCourbe } from '../../../../components/graphiques/mini-courbe.tsx';
import { TableDonnees } from '../../../../components/graphiques/table-donnees.tsx';
import { libelleMois } from '../../../../lib/graphiques/formats.ts';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { EtatVide, Section, SqueletteTableau, Vide } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { champsCaches, chargerBase, chargerClientele, chargerLancements, clienteleLue, hrefChiffres, prevision } from '../../../../lib/chiffres-donnees.ts';
import type { BaseChiffres, Lu, Parametres, VueClientele } from '../../../../lib/chiffres-donnees.ts';
import type { MesureGraphique } from '../../../../lib/chiffres-periodes.ts';
import { cumulAnnuel, croissance12Mois, serieJournaliere, serieMensuelle } from '../../../../lib/chiffres-ventes.ts';
import type { EcartMesure, MoisSerie } from '../../../../lib/chiffres-ventes.ts';
import type { Lancements } from '../../../../lib/chiffres-lancements.ts';
import {
  METHODES_PREVISION, MOIS, TEXTES, ecartEnMots, euros, phraseCroissance, fourchetteFinDeMois, nombre, phraseClientelePartielle, phraseDecomposition, phraseErreurPrevision, phraseEtatPlage, phraseMarge,
  NOMS_MOMENTS, effetEnMots, jourEnMots, phraseMoments, phraseMotifPrevision, pourcent, valeurOuAbsence,
} from '../../../../lib/chiffres-textes.ts';
import { CHIFFRES_EQUIPE as M } from '../../../../lib/vocabulaire-equipe.ts';
import { BandeauFraicheur } from '../bandeau-fraicheur.tsx';
import { Selecteur } from '../selecteur.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Ventes · Mes chiffres · SAV Brow.X' };

const CHEMIN = '/business/ventes';
const JOURS_COURBE_MAX = 92;
const LANCEMENTS_MAX = 20;
const MESURES: readonly [MesureGraphique, string][] = [['ventes', 'Ventes'], ['commandes', 'Commandes'], ['panier', 'Panier moyen'], ['marge', 'Marge']];

function Mesure({ libelle, mesure, valeur, centimes, reference, ecart, note }: { libelle: string; mesure: string; valeur: string; centimes?: number | null; reference: string | null; ecart?: { texte: string; sens: string | null }; note?: string }) {
  const fleche = ecart?.sens === 'hausse' ? '↑ ' : ecart?.sens === 'baisse' ? '↓ ' : '';
  return (
    <div className="carte carte-synthese" data-carte={mesure}>
      <p className="carte-libelle">{libelle}{note ? <span className="secondaire"> ({note})</span> : null}</p>
      <span className="valeur" data-mesure={mesure} data-centimes={centimes ?? undefined}>{valeur}</span>
      {ecart && <span className="cf-ecart" data-ecart={mesure} data-sens={ecart.sens ?? 'aucun'}>{fleche}{ecart.texte}</span>}
      {reference !== null && <span className="secondaire">contre {reference}</span>}
    </div>
  );
}

function Resume({ b }: { b: BaseChiffres }) {
  const c = b.courante;
  const r = b.reference;
  const d = c.devise ?? r?.devise ?? null;
  const v = (x: number | null) => valeurOuAbsence(euros(x, d), c.etat);
  const ref = (x: number | null | undefined) => (r === null || r.etat !== 'ok' ? null : euros(x ?? null, d));
  const e = (x: EcartMesure, g: 'montant' | 'nombre') => ecartEnMots(x, g, d);
  const ht = c.ventesCentimes !== null && c.taxeCentimes !== null ? c.ventesCentimes - c.taxeCentimes : null;
  const htRef = r !== null && r.ventesCentimes !== null && r.taxeCentimes !== null ? r.ventesCentimes - r.taxeCentimes : null;
  const etat = phraseEtatPlage(c);
  let marge: ReactNode;
  if (c.margeCentimes !== null) {
    marge = <Mesure libelle="Marge sur les produits" mesure="marge" valeur={v(c.margeCentimes)} centimes={c.margeCentimes} reference={ref(r?.margeCentimes)} ecart={e(b.comparaison.marge, 'montant')} note={c.tauxMarge === null ? undefined : `taux ${pourcent(c.tauxMarge)}`} />;
  } else {
    const t = phraseMarge(c);
    marge = <div className="carte carte-synthese" data-carte="marge"><p className="carte-libelle">Marge sur les produits</p><p className="secondaire marge-nulle" data-marge-absente>{t}</p></div>;
  }
  return (
    <>
      {etat && <p className="cf-message marge-nulle" role="status" data-etat-plage={c.etat}>{etat}</p>}
      <div className="cartes cartes-mesure cf-resume">
        <Mesure libelle="Ventes TTC" mesure="ventes" valeur={v(c.ventesCentimes)} centimes={c.ventesCentimes} reference={ref(r?.ventesCentimes)} ecart={e(b.comparaison.ventes, 'montant')} />
        <Mesure libelle="Ventes hors taxes" note={TEXTES.horsTaxeEstime} mesure="ventes-ht" valeur={v(ht)} centimes={ht} reference={ref(htRef)} />
        <Mesure libelle="Commandes" mesure="commandes" valeur={valeurOuAbsence(nombre(c.commandes), c.etat)} reference={r === null || r.etat !== 'ok' ? null : nombre(r.commandes)} ecart={e(b.comparaison.commandes, 'nombre')} />
        <Mesure libelle="Panier moyen" mesure="panier" valeur={v(c.panierCentimes)} centimes={c.panierCentimes} reference={ref(r?.panierCentimes)} ecart={e(b.comparaison.panier, 'montant')} />
        <Mesure libelle="Remises" mesure="remises" valeur={v(c.remisesCentimes)} centimes={c.remisesCentimes} reference={ref(r?.remisesCentimes)} note={c.partRemise === null ? undefined : `${pourcent(c.partRemise, 1)} du brut`} />
        <Mesure libelle="Remboursements" mesure="remboursements" valeur={v(c.rembourseCentimes)} centimes={c.rembourseCentimes} reference={ref(r?.rembourseCentimes)} note={c.partRemboursee === null ? undefined : `${pourcent(c.partRemboursee, 1)} des ventes`} />
        {marge}
      </div>
      {c.margeCentimes !== null && <p className="secondaire marge-nulle">{TEXTES.margeAvertissement}</p>}
      {c.provisoire && <p className="secondaire marge-nulle" data-provisoire><span className="marqueur etat-attention">{TEXTES.provisoire}</span> {TEXTES.provisoireExplication}</p>}
    </>
  );
}

function Decomposition({ b }: { b: BaseChiffres }) {
  const d = b.decomposition;
  if (d === null) return <EtatVide variante="ligne">L&apos;écart ne se décompose que si les deux périodes sont complètes, dans la même devise.</EtatVide>;
  const dev = b.courante.devise;
  const max = Math.max(Math.abs(d.effetCommandesCentimes), Math.abs(d.effetPanierCentimes), 1);
  const ligne = (cle: string, libelle: string, x: number) => (
    <li className="cf-barre" data-effet={cle}>
      <span className="cf-barre-nom">{libelle}</span>
      <span className="cf-barre-piste" aria-hidden="true"><span className="cf-barre-trait" style={{ width: `${Math.max(2, Math.round((Math.abs(x) / max) * 100))}%` }} /></span>
      <span className="cf-barre-n cf-barre-montant">{x < 0 ? '−' : '+'}{euros(Math.abs(x), dev)}</span>
    </li>
  );
  return (
    <div className="carte cf-bloc">
      <p className="marge-nulle" data-decomposition>{phraseDecomposition(d, dev)}</p>
      <ul className="cf-barres-liste">{ligne('commandes', 'Effet du nombre de commandes', d.effetCommandesCentimes)}{ligne('panier', 'Effet du panier moyen', d.effetPanierCentimes)}</ul>
    </div>
  );
}

const valeurDe = (m: MoisSerie, mesure: MesureGraphique): number | null => (mesure === 'ventes' ? m.ventesCentimes : mesure === 'commandes' ? m.commandes : mesure === 'panier' ? m.panierCentimes : m.margeCentimes);

function MoisParMois({ b, extra }: { b: BaseChiffres; extra: Record<string, string> }) {
  const annee = Number(b.periode.courante.a.slice(0, 4));
  const mesure = b.choix.mesure;
  // Jamais un mois futur dans un graphique (arbitrage G) : l'année s'arrête au mois de D.
  const visibles = (s: MoisSerie[]) => s.filter((m) => m.statut !== 'futur');
  const courante = visibles(serieMensuelle(b.jours, annee, b.maintenant, b.dernierJour));
  const precedente = serieMensuelle(b.jours, annee - 1, b.maintenant, b.dernierJour);
  const unite = mesure === 'commandes' ? 'nombre' : 'euros';
  const croissance = croissance12Mois(b.jours, b.dernierJour);
  const moisHref = (mois: string) => {
    const ancre = `${mois}-01`;
    return ancre >= '2024-10-01' && ancre <= b.dernierJour ? hrefChiffres(CHEMIN, { ...b.choix, periode: 'mois', ancre, du: null, au: null }, extra) : undefined;
  };
  const cumulMesure = mesure === 'panier' ? 'ventes' : mesure;
  const libelleMesure = MESURES.find(([m]) => m === mesure)![1];
  return (
    <>
      <div className="segmente" role="group" aria-label="Mesure du graphique">
        {MESURES.map(([m, l]) => <Link key={m} href={hrefChiffres(CHEMIN, { ...b.choix, mesure: m }, extra, 'mois')} aria-current={mesure === m ? 'page' : undefined} data-mesure-choix={m}>{l}</Link>)}
      </div>
      <p className="secondaire marge-nulle" data-croissance>{croissance === null ? TEXTES.croissanceSansChiffre : TEXTES.croissance(croissance)}</p>
      <BarresMensuelles
        id="ventes-mois" titre={`${libelleMesure}, mois par mois en ${annee}`} description={`Comparé aux mêmes mois de ${annee - 1}. Un mois en cours est marqué partiel.`} unite={unite}
        legende={{ courante: String(annee), reference: String(annee - 1) }}
        mois={courante.map((m, i) => {
          const href = moisHref(m.mois);
          return { cle: m.mois, valeur: valeurDe(m, mesure), reference: valeurDe(precedente[i]!, mesure), partiel: m.statut === 'en_cours', ...(href ? { href } : {}) };
        })}
      />
      <Courbe
        id="ventes-cumul" titre={`Cumul de l'année ${annee}`} description={`${cumulMesure === 'commandes' ? 'Commandes' : cumulMesure === 'marge' ? 'Marge' : 'Ventes'} cumulées, contre ${annee - 1}.`} unite={cumulMesure === 'commandes' ? 'nombre' : 'euros'} cumul
        abscisses={courante.map((m) => libelleMois(m.mois, { court: true }))}
        series={[
          { cle: 'courante', libelle: String(annee), valeurs: cumulAnnuel(courante, cumulMesure), role: 'courante' },
          { cle: 'reference', libelle: String(annee - 1), valeurs: cumulAnnuel(precedente, cumulMesure).slice(0, courante.length), role: 'reference' },
        ]}
      />
    </>
  );
}

function JourParJour({ b }: { b: BaseChiffres }) {
  if (b.periode.nbJours > JOURS_COURBE_MAX) return <EtatVide variante="ligne">Le détail jour par jour s&apos;affiche pour une période de {JOURS_COURBE_MAX} jours au plus.</EtatVide>;
  const s = serieJournaliere(b.jours, b.periode.courante);
  return (
    <Courbe id="ventes-jours" titre="Ventes TTC jour par jour" description="Un jour manquant coupe la ligne." unite="euros" abscisses={s.map((p) => `${Number(p.jour.slice(8, 10))}/${p.jour.slice(5, 7)}`)}
      series={[{ cle: 'ventes', libelle: 'Ventes TTC', valeurs: s.map((p) => p.ventesCentimes), role: 'courante' }]} />
  );
}

function lireLancements<T>(v: string | string[] | undefined, defaut: T): number | T {
  if (typeof v !== 'string' || !/^\d{1,2}$/.test(v)) return defaut;
  const n = Number(v);
  return n <= LANCEMENTS_MAX ? n : defaut;
}
// Paramètre propre à la page, porté par tous ses liens internes (§K.1) seulement s'il est donné et valide.
const extraDe = (v: string | string[] | undefined): Record<string, string> => { const n = lireLancements(v, null); return n === null ? {} : { lancements: String(n) }; };

async function Prevision({ b, clientele, lancements, lancementsParam }: { b: BaseChiffres; clientele: Promise<Lu<VueClientele>>; lancements: Promise<Lu<Lancements | null>>; lancementsParam: string | string[] | undefined }) {
  const [c, l] = await Promise.all([clientele, lancements]);
  const lanc = l.etat === 'ok' ? l.valeur : null;
  const defaut = Math.min(LANCEMENTS_MAX, Math.round(lanc?.moyenneMensuelle12Mois ?? 0));
  const prevus = lireLancements(lancementsParam, defaut);
  const p = prevision(b, c, lanc, prevus);
  const dev = b.courante.devise ?? 'EUR';
  const f = p.finDeMois;
  const nomMois = (m: string) => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const lue = clienteleLue(c);
  const dernierClos = lue.etat === 'fiable' ? lue.sortie.mois.filter((m) => !m.enCours).at(-1) ?? null : null;
  const fourchette = f === null ? null : fourchetteFinDeMois(f, dev);
  return (
    <>
      <div className="carte cf-bloc" data-fin-de-mois={f?.etat ?? 'aucune'}>
        <h3 className="cf-sous-titre">Fin du mois{f ? ` (${nomMois(f.mois)})` : ''}</h3>
        {f === null ? <p className="secondaire marge-nulle">Pas assez d&apos;historique pour prévoir.</p> : f.etat === 'ok' ? (
          <>
            <p className="marge-nulle"><span className="valeur" data-mesure="prevision" data-centimes={f.centraleCentimes ?? undefined}>{euros(f.centraleCentimes, dev)}</span> <span className="secondaire" data-fourchette={fourchette === null ? 'aucune' : 'mesuree'}>{fourchette === null ? '' : `${fourchette}, `}dont {euros(f.realiseCentimes, dev) ?? <Vide>aucun chiffre</Vide>} déjà réalisés, {nombre(f.joursRestants)} jours restants</span></p>
            <p className="secondaire marge-nulle">Méthode : {METHODES_PREVISION[f.methode]}. {phraseErreurPrevision(f.erreur)}</p>
          </>
        ) : <p className="marge-nulle" data-motif={f.motif ?? ''}>{phraseMotifPrevision(f.motif ?? 'jour_manquant')}</p>}
        {f?.reperAnDernierCentimes != null && <p className="secondaire marge-nulle">Même mois l&apos;an dernier : {euros(f.reperAnDernierCentimes, dev)}. {phraseCroissance(croissance12Mois(b.jours, b.dernierJour))}</p>}
      </div>
      <TableDonnees
        legende="Les trois mois suivants"
        colonnes={['Prudent', 'Central', 'Optimiste', 'Méthode', 'Même mois l\'an dernier']}
        lignes={p.mois.map((m) => ({
          libelle: nomMois(m.mois),
          cellules: m.etat === 'masquee'
            ? [phraseMotifPrevision(m.motif ?? 'jour_manquant'), null, null, null, euros(m.reperAnDernierCentimes, dev)]
            : [m.prudentCentimes !== null && m.optimisteCentimes !== null ? euros(m.prudentCentimes, dev) : null, euros(m.centralCentimes, dev), m.prudentCentimes !== null && m.optimisteCentimes !== null ? euros(m.optimisteCentimes, dev) : null, `${METHODES_PREVISION[m.methode]}. ${phraseErreurPrevision(m.erreur)}`, euros(m.reperAnDernierCentimes, dev)],
        }))}
      />
      <TableDonnees
        legende="Moments forts : ce qui a été observé, ce qui est attendu"
        colonnes={['Prochaines dates', 'Effet observé', 'Ventes la dernière fois', 'D\'une année à l\'autre', 'Attendu la prochaine fois', 'Dont gain sur le rythme ordinaire']}
        lignes={p.moments.map((m) => {
          const derniere = m.mesures.at(-1) ?? null;
          return {
            libelle: NOMS_MOMENTS[m.id],
            cellules: [
              `${m.enCours ? 'en cours, ' : ''}du ${jourEnMots(m.prochaine.de)} au ${jourEnMots(m.prochaine.a)}`,
              [...m.mesures.map((x) => `${x.annee} : ${effetEnMots(x.effet)}`), ...(m.effetEnCours === null ? [] : [`${m.prochaine.annee}, en cours : ${effetEnMots(m.effetEnCours)}`])].join(' ; ') || 'pas encore observé',
              derniere ? `${euros(derniere.ventesCentimes, dev)} (${derniere.annee})` : null,
              m.progression === null ? null : `${m.progression >= 0 ? '+' : '−'}${pourcent(Math.abs(m.progression))}`,
              euros(m.attenduCentimes, dev),
              m.attenduCentimes !== null && m.ordinaireCentimes !== null ? euros(m.attenduCentimes - m.ordinaireCentimes, dev) : null,
            ],
          };
        })}
      />
      <p className="secondaire" data-moments-forts>{phraseMoments}</p>
      <div className="carte cf-bloc" data-decomposition-prevision>
        <h3 className="cf-sous-titre">D&apos;où vient la prévision</h3>
        <p className="marge-nulle">Base : {p.mois[0]?.centralCentimes != null ? `${euros(p.mois[0].centralCentimes, dev)} prévus en ${nomMois(p.mois[0].mois)} (${METHODES_PREVISION[p.mois[0].methode]})` : 'non calculée'}.</p>
        <p className="marge-nulle" data-prevision-clientele={lue.etat}>Clientèle : {dernierClos ? `solde de ${dernierClos.solde >= 0 ? '+' : '−'}${nombre(Math.abs(dernierClos.solde))} clientes en ${nomMois(dernierClos.mois)}` : lue.etat === 'partielle' ? phraseClientelePartielle(lue.depuis) : lue.etat === 'indisponible' ? TEXTES.sourceIllisible : lue.etat === 'detail_absent' ? TEXTES.detailAbsent : 'pas encore de mois clos.'}</p>
        <p className="marge-nulle">Nouveaux produits : {p.lancements === null ? 'pas assez de lancements observés pour estimer un apport' : p.lancements.map((a) => `${euros(a.centralCentimes, dev)} au mois ${a.h}`).join(', ')}{p.lancements ? ` (${TEXTES.apportNonMesure}, jamais ajouté au chiffre principal)` : ''}.</p>
        <form method="get" action={CHEMIN} className="cf-form" aria-label="Nouveaux produits prévus">
          {champsCaches(b.choix, ['lancements']).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <label className="cf-champ">Nouveaux produits prévus par mois <input type="number" name="lancements" min={0} max={LANCEMENTS_MAX} step={1} defaultValue={prevus} /></label>
          <button type="submit" className="bouton bouton-secondaire">Recalculer</button>
        </form>
        {lanc?.courbe && <MiniCourbe valeurs={lanc.courbe.parMois.map((x) => x.caMoyenCentimes)} libelle="Ventes moyennes d'un nouveau produit, mois après mois" unite="euros" />}
      </div>
      {p.suivi.length > 0 && (
        <TableDonnees legende="Prévu contre réel (prévision faite au 15 du mois)" colonnes={['Prévu', 'Réel', 'Écart']}
          lignes={p.suivi.map((s) => ({ libelle: nomMois(s.mois), cellules: [euros(s.prevuCentimes, dev), euros(s.reelCentimes, dev), `${s.erreurRelative >= 0 ? '+' : '−'}${pourcent(Math.abs(s.erreurRelative))}`] }))} />
      )}
    </>
  );
}

export default async function Ventes({ searchParams }: { searchParams: Promise<Parametres> }) {
  const params = await searchParams;
  const maintenant = new Date();
  const db = base().db;
  let b;
  try {
    b = await chargerBase(db, params, maintenant);
  } catch (e) {
    console.error(`[mes-chiffres] base : ${e instanceof Error ? e.name : 'erreur'}`);
    return (<><EnTeteEquipe titre="Ventes" courant="Ventes" ariane={[{ href: '/business', libelle: M.titre }]} /><EtatVide>{TEXTES.sourceIllisible}</EtatVide></>);
  }
  if (b.etat === 'vide') {
    return (<><EnTeteEquipe titre="Ventes" courant="Ventes" ariane={[{ href: '/business', libelle: M.titre }]} /><BandeauFraicheur couverture={b.couverture} dernierJour={null} /><EtatVide>Aucun chiffre enregistré pour le moment.</EtatVide></>);
  }
  const clientele = chargerClientele(db, b);
  const lancements = chargerLancements(db, b);
  const extra = extraDe(params.lancements);
  return (
    <>
      <EnTeteEquipe titre="Ventes" courant="Ventes" ariane={[{ href: hrefChiffres('/business', b.choix, extra), libelle: M.titre }]} actions={<Link href={hrefChiffres(`${CHEMIN}/export`, b.choix, extra)} className="bouton bouton-secondaire" data-export prefetch={false}>Télécharger en CSV</Link>} />
      <Selecteur chemin={CHEMIN} choix={b.choix} periode={b.periode} erreurs={b.erreurs} repetees={b.repetees} dernierJour={b.dernierJour} extra={extra} />
      <BandeauFraicheur couverture={b.couverture} dernierJour={b.dernierJour} />
      {b.choix.contre === 'an-dernier' && <p className="cf-message marge-nulle" data-croissance-avertissement>{phraseCroissance(croissance12Mois(b.jours, b.dernierJour))}</p>}
      <Section titre="Résumé" id="titre-resume"><Resume b={b} /></Section>
      <Section titre="Pourquoi ça bouge" id="decomposition"><Decomposition b={b} /></Section>
      <Section titre="Mois par mois" id="mois"><MoisParMois b={b} extra={extra} /></Section>
      <Section titre="Jour par jour" id="jours"><JourParJour b={b} /></Section>
      <Section titre="Prévision" id="prevision">
        <Suspense fallback={<SqueletteTableau lignes={4} libelle="Calcul de la prévision" />}><Prevision b={b} clientele={clientele} lancements={lancements} lancementsParam={params.lancements} /></Suspense>
      </Section>
    </>
  );
}
