// Mes chiffres > Clientèle (§K.6) : bilan du mois (nouvelles, revenues, sorties, actives, perdues, solde, chacune avec sa définition), évolution, nouvelles
// contre déjà venues sur la période, retour des clientes par mois de première commande, valeur d'une cliente, table et export. Tout dépend du détail des
// commandes : sans lui (VENTES_DETAIL coupé) ou avec un détail partiel, chaque section dit son état en une phrase, jamais 0. Aucune identité de cliente.
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { BarresMensuelles } from '../../../../components/graphiques/barres-mensuelles.tsx';
import { CarteChaleur } from '../../../../components/graphiques/carte-chaleur.tsx';
import { Courbe } from '../../../../components/graphiques/courbe.tsx';
import { TableDonnees } from '../../../../components/graphiques/table-donnees.tsx';
import { libelleMois } from '../../../../lib/graphiques/formats.ts';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { EtatVide, Section, SqueletteTableau } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { chargerBase, chargerClientele, clienteleLue, hrefChiffres } from '../../../../lib/chiffres-donnees.ts';
import type { BaseChiffres, Lu, Parametres, Repartition, VueClientele } from '../../../../lib/chiffres-donnees.ts';
import type { MoisClientele, SortieClientele } from '../../../../lib/chiffres-clientele.ts';
import { DEFINITIONS_CLIENTELE, MOIS, TEXTES, euros, nombre, phraseClientelePartielle, pourcent, valeurClientele } from '../../../../lib/chiffres-textes.ts';
import { CHIFFRES_EQUIPE as M } from '../../../../lib/vocabulaire-equipe.ts';
import { BandeauFraicheur } from '../bandeau-fraicheur.tsx';
import { Selecteur } from '../selecteur.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clientèle · Mes chiffres · SAV Brow.X' };

const CHEMIN = '/business/clientele';
const COHORTES = 12;
const nomMois = (m: string) => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
// Valeur inconnue : un tiret lisible, dit « non connue » au lecteur d'écran (même rendu que les produits).
function Inconnu() {
  return <span className="vide" title="non connue">–<span className="graph-sr"> non connue</span></span>;
}

function Carte({ libelle, cle, valeur, definition }: { libelle: string; cle: string; valeur: string; definition: string }) {
  return (
    <div className="carte carte-synthese" data-carte={cle}>
      <p className="carte-libelle">{libelle}</p>
      <span className="valeur" data-mesure={cle}>{valeur}</span>
      <span className="secondaire">{definition}</span>
    </div>
  );
}

function Bilan({ s, b }: { s: SortieClientele; b: BaseChiffres }) {
  const fin = b.periode.courante.a.slice(0, 7);
  const m = s.mois.find((x) => x.mois === fin) ?? s.mois.at(-1);
  if (m === undefined) return <EtatVide variante="ligne">Pas encore de mois lu.</EtatVide>;
  return (
    <>
      <p className="marge-nulle" data-bilan-mois={m.mois}>Bilan du mois : {nomMois(m.mois)}{m.enCours ? ' (mois en cours : sorties, pertes et solde se calculent à la fin du mois)' : ''}.</p>
      <div className="cartes cartes-mesure cf-resume">
        <Carte libelle="Nouvelles clientes" cle="acquises" valeur={nombre(m.acquises)!} definition={DEFINITIONS_CLIENTELE.acquises} />
        <Carte libelle="Revenues" cle="reactivees" valeur={nombre(m.reactivees)!} definition={DEFINITIONS_CLIENTELE.reactivees} />
        <Carte libelle="Sorties" cle="sorties" valeur={valeurClientele('sorties', m)} definition={DEFINITIONS_CLIENTELE.sorties} />
        <Carte libelle="Solde" cle="solde" valeur={valeurClientele('solde', m)} definition={DEFINITIONS_CLIENTELE.solde} />
        <Carte libelle="Actives sur 12 mois" cle="actives12" valeur={nombre(m.actives12)!} definition={DEFINITIONS_CLIENTELE.actives12} />
        <Carte libelle="Perdues" cle="perdues" valeur={valeurClientele('perdues', m)} definition={DEFINITIONS_CLIENTELE.perdues} />
      </div>
    </>
  );
}

function Evolution({ s }: { s: SortieClientele }) {
  const parMois = new Map(s.mois.map((m) => [m.mois, m]));
  const avant = (m: string) => `${Number(m.slice(0, 4)) - 1}${m.slice(4)}`;
  const derniers = s.mois.slice(-12);
  return (
    <>
      <BarresMensuelles id="clientele-acquises" titre="Nouvelles clientes par mois" description="Chaque mois contre le même mois de l'année d'avant. Le mois en cours est marqué partiel." unite="nombre"
        legende={{ courante: 'Ce mois', reference: 'Même mois, année d\'avant' }}
        mois={derniers.map((m) => ({ cle: m.mois, valeur: m.acquises, reference: parMois.get(avant(m.mois))?.acquises ?? null, partiel: m.enCours }))} />
      <Courbe id="clientele-actives" titre="Clientes actives sur 12 mois" description="Clientes ayant commandé dans les 12 mois précédant la fin de chaque mois." unite="nombre"
        abscisses={s.mois.map((m) => libelleMois(m.mois, { court: true }))} series={[{ cle: 'actives', libelle: 'Actives', valeurs: s.mois.map((m) => m.actives12), role: 'courante' }]} />
    </>
  );
}

function Repartitions({ r, comparee, b }: { r: Repartition; comparee: Repartition | null; b: BaseChiffres }) {
  const d = b.courante.devise ?? 'EUR';
  const ligne = (libelle: string, cle: string, x: (q: Repartition) => string | null) => (
    <tr data-repartition={cle}><th scope="row">{libelle}</th><td className="nombre" data-valeur={cle}>{x(r) ?? <Inconnu />}</td>{comparee && <td className="nombre">{x(comparee) ?? <Inconnu />}</td>}</tr>
  );
  return (
    <div className="tableau-cadre" tabIndex={0} role="region" aria-label="Nouvelles clientes contre clientes déjà venues">
      <table>
        <thead><tr><th scope="col"><span className="graph-sr">Mesure</span></th><th scope="col" className="nombre">Période choisie</th>{comparee && <th scope="col" className="nombre">Comparée</th>}</tr></thead>
        <tbody>
          {ligne('Commandes de nouvelles clientes', 'nouvelles', (q) => nombre(q.nouvelles))}
          {ligne('Commandes de clientes déjà venues', 'recurrentes', (q) => nombre(q.recurrentes))}
          {ligne('Part des nouvelles clientes', 'part', (q) => pourcent(q.partNouvelles))}
          {ligne('Ventes des nouvelles clientes', 'ventes-nouvelles', (q) => euros(q.ventesNouvellesCentimes, d))}
          {ligne('Ventes des clientes déjà venues', 'ventes-recurrentes', (q) => euros(q.ventesRecurrentesCentimes, d))}
          {ligne('Commandes sans compte (non classées)', 'sans-compte', (q) => nombre(q.sansCompte))}
        </tbody>
      </table>
    </div>
  );
}

function Cohortes({ s }: { s: SortieClientele }) {
  const c = s.cohortes.slice(-COHORTES);
  if (c.length === 0) return <EtatVide variante="ligne">Pas encore de mois de première commande lu.</EtatVide>;
  const n = Math.min(COHORTES, Math.max(...c.map((x) => x.actifs.length)) - 1);
  return (
    <>
      <CarteChaleur id="clientele-cohortes" titre="Retour des clientes, par mois de première commande" unite="pourcent"
        description="Part des clientes d'un même mois de première commande qui commandent à nouveau 1, 2, … 12 mois plus tard. Une ligne grise : moins de 30 clientes."
        colonnes={Array.from({ length: n + 1 }, (_, k) => (k === 0 ? 'Mois 0' : `+${k}`))}
        lignes={c.map((x) => ({ cle: x.mois, libelle: libelleMois(x.mois, { court: true }), taille: x.taille, petite: x.petite, valeurs: x.actifs.slice(0, n + 1) }))} />
      <p className="secondaire marge-nulle">Une case vide : le mois n&apos;est pas encore écoulé.</p>
    </>
  );
}

function Valeur({ s, b }: { s: SortieClientele; b: BaseChiffres }) {
  const v = s.valeurVie;
  const d = b.courante.devise ?? 'EUR';
  // Moyenne nulle alors que des clientes ont un montant : le lot P n'additionne pas des devises différentes.
  const devises = v.moyenneCentimes === null && v.clientes > v.clientesSansMontant;
  const c = (libelle: string, cle: string, valeur: string | null, note: string) => <Carte libelle={libelle} cle={cle} valeur={valeur ?? (devises && cle !== 'commandes-par-cliente' ? 'plusieurs devises' : 'aucun chiffre')} definition={note} />;
  return (
    <>
      <div className="cartes cartes-mesure cf-resume">
        {c('Valeur moyenne', 'valeur-moyenne', euros(v.moyenneCentimes, d), `Total TTC commandé par cliente, sur ${nombre(v.clientes)} clientes.`)}
        {c('Valeur médiane', 'valeur-mediane', euros(v.medianeCentimes, d), 'La moitié des clientes a commandé moins, l\'autre moitié plus.')}
        {c('Sur sa première année', 'valeur-12-mois', euros(v.moyenne12MoisCentimes, d), `Moyenne des 365 premiers jours, sur les ${nombre(v.clientes12Mois)} clientes venues depuis un an au moins.`)}
        {c('Commandes par cliente', 'commandes-par-cliente', v.commandesParCliente === null ? null : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(v.commandesParCliente), 'En moyenne, depuis la première commande.')}
      </div>
      {devises && <p className="secondaire marge-nulle" data-valeur-devises>Montants non additionnés : les commandes lues sont en plusieurs devises.</p>}
      {v.clientesSansMontant > 0 && <p className="secondaire marge-nulle">{nombre(v.clientesSansMontant)} clientes sans montant connu ne sont pas comptées dans ces moyennes.</p>}
    </>
  );
}

function TableMois({ s }: { s: SortieClientele }) {
  return (
    <TableDonnees legende="Clientèle mois par mois" colonnes={['Nouvelles', 'Revenues', 'Sorties', 'Actives 12 mois', 'Perdues', 'Solde', 'Part des nouvelles']}
      lignes={[...s.mois].reverse().map((m: MoisClientele) => ({
        libelle: `${nomMois(m.mois)}${m.enCours ? ' (en cours)' : ''}`,
        cellules: [nombre(m.acquises), nombre(m.reactivees), valeurClientele('sorties', m), nombre(m.actives12), valeurClientele('perdues', m), valeurClientele('solde', m), pourcent(m.partNouvelles)],
      }))} />
  );
}

const SECTIONS: readonly [string, string][] = [['Bilan du mois', 'bilan'], ['Évolution', 'evolution'], ['Nouvelles clientes et clientes déjà venues', 'nouvelles'], ['Retour des clientes', 'retour'], ['Valeur d\'une cliente', 'valeur'], ['Mois par mois', 'mois']];

async function Contenu({ b, clientele }: { b: BaseChiffres; clientele: Promise<Lu<VueClientele>> }) {
  const l = await clientele;
  const c = clienteleLue(l);
  // Sans clientèle fiable : chaque section garde son titre et dit son état en une phrase.
  if (c.etat !== 'fiable') {
    const phrase = c.etat === 'detail_absent' ? TEXTES.detailAbsent : c.etat === 'partielle' ? phraseClientelePartielle(c.depuis) : TEXTES.sourceIllisible;
    return <>{SECTIONS.map(([t, id]) => <Section key={id} titre={t} id={id}><EtatVide variante="ligne"><span data-clientele-etat={c.etat}>{phrase}</span></EtatVide></Section>)}</>;
  }
  const s = c.sortie;
  const v = l.etat === 'ok' && l.valeur.detail ? l.valeur : null;
  const contenus: Record<string, ReactNode> = {
    bilan: <Bilan s={s} b={b} />,
    evolution: <Evolution s={s} />,
    nouvelles: v?.repartition ? <Repartitions r={v.repartition} comparee={v.repartitionReference ?? null} b={b} /> : <EtatVide variante="ligne">{TEXTES.sourceIllisible}</EtatVide>,
    retour: <Cohortes s={s} />,
    valeur: <Valeur s={s} b={b} />,
    mois: <TableMois s={s} />,
  };
  return <>{SECTIONS.map(([t, id]) => <Section key={id} titre={t} id={id}>{contenus[id]}</Section>)}</>;
}

export default async function Clientele({ searchParams }: { searchParams: Promise<Parametres> }) {
  const params = await searchParams;
  const db = base().db;
  let b;
  try {
    b = await chargerBase(db, params, new Date());
  } catch (e) {
    console.error(`[mes-chiffres] base : ${e instanceof Error ? e.name : 'erreur'}`);
    return (<><EnTeteEquipe titre="Clientèle" courant="Clientèle" ariane={[{ href: '/business', libelle: M.titre }]} /><EtatVide>{TEXTES.sourceIllisible}</EtatVide></>);
  }
  if (b.etat === 'vide') {
    return (<><EnTeteEquipe titre="Clientèle" courant="Clientèle" ariane={[{ href: '/business', libelle: M.titre }]} /><BandeauFraicheur couverture={b.couverture} dernierJour={null} /><EtatVide>Aucun chiffre enregistré pour le moment.</EtatVide></>);
  }
  const clientele = chargerClientele(db, b);
  return (
    <>
      <EnTeteEquipe titre="Clientèle" courant="Clientèle" ariane={[{ href: hrefChiffres('/business', b.choix), libelle: M.titre }]} actions={<Link href={hrefChiffres(`${CHEMIN}/export`, b.choix)} className="bouton bouton-secondaire" data-export prefetch={false}>Télécharger en CSV</Link>} />
      <Selecteur chemin={CHEMIN} choix={b.choix} periode={b.periode} erreurs={b.erreurs} repetees={b.repetees} dernierJour={b.dernierJour} />
      <BandeauFraicheur couverture={b.couverture} dernierJour={b.dernierJour} />
      <Suspense fallback={<SqueletteTableau lignes={6} libelle="Lecture de la clientèle" />}><Contenu b={b} clientele={clientele} /></Suspense>
    </>
  );
}
