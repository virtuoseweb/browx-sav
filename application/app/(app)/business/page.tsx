// Mes chiffres, tableau de bord (§K.3 de la spécification, vague 2) : sélecteur de période en tête, phrase « comparé à quoi », fraîcheur et bouton
// « Actualiser », puis une carte par sujet, chacune lien entier vers sa page détaillée avec les paramètres d'URL (l'état de la période reste dans l'URL).
// Rien ne parle à Shopify pour les ventes : la page lit la base (lib/chiffres-donnees.ts) et applique les calculs des lots V, P et S tels quels. Les
// relances comptent les groupes en direct dans Shopify (gardés cinq minutes en mémoire, jamais de nom de cliente dans ce cache) ; « Actualiser » relit les
// commandes dans Shopify ; « Détails de la boutique » (administration) lit Shopify à l'affichage.
// Une valeur absente se dit, jamais 0 ; une source illisible n'efface pas les autres cartes (Suspense par section).
// Administration : « Détails de la boutique » (lot L17) reste sous les cartes, jamais rendu pour l'équipe.
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { lectureChiffres, lectureGardee } from '../../../lib/lecture-gardee-serveur.ts';
import 'server-only';
import { formaterNombre } from '../../../components/crm.tsx';
import { TopClients } from '../../../components/top-clients.tsx';
import { MiniCourbe } from '../../../components/graphiques/mini-courbe.tsx';
import { EnTete, EtatVide, Section, SourceIndisponible, SqueletteTableau, Vide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { QUI_RELANCER, hrefListe, lireEtatListe, nomGroupe } from '../../../lib/business.ts';
import type { Groupe } from '../../../lib/business.ts';
import { lireComptesSegments, lireNombreCommandes, lireSegment } from '../../../lib/lecture-directe.ts';
import { evaluerAxes } from '../../../lib/chiffres-axes.ts';
import type { LienConstat } from '../../../lib/chiffres-axes.ts';
import { chargerBase, chargerClientele, chargerProduits, chargerSav, clienteleLue, derniersMois, groupesAConstater, hrefChiffres, lireConsentementGroupe, lirePaniersPartages, prevision, produits3Mois, vueSav } from '../../../lib/chiffres-donnees.ts';
import type { BaseChiffres, Lu, Parametres, VueClientele, VueProduits } from '../../../lib/chiffres-donnees.ts';
import type { SortieSav } from '../../../lib/chiffres-sav.ts';
import {
  MOIS, NOTES_SAV, TEXTES, compteGroupeEnMots, ecartEnMots, ecartSavEnMots, euros, fourchetteFinDeMois, nombre, phraseClientelePartielle, phraseConstat, phraseDecomposition, phraseEtatPlage, phraseMotifPrevision, phraseSavCarte,
  valeurOuAbsence,
} from '../../../lib/chiffres-textes.ts';
import { LIBELLES_SEGMENT } from '../../../lib/libelles.ts';
import { roleCourant } from '../../../lib/role.ts';
import type { Role } from '../../../lib/role.ts';
import { CHIFFRES_EQUIPE as M } from '../../../lib/vocabulaire-equipe.ts';
import { LISTES } from '../../../lib/vocabulaire-listes.ts';
import type { Segment, Tri } from '../../../../connectors/shopify.ts';
import { BandeauFraicheur } from './bandeau-fraicheur.tsx';
import { Selecteur } from './selecteur.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Mes chiffres · SAV Brow.X' };

const CHEMINS: Record<LienConstat, string> = { ventes: '/business/ventes', produits: '/business/produits', clientele: '/business/clientele', sav: '/business/sav', relances: '/business/relances' };

// --- cartes ---

function CarteLien({ href, titre, cle, children }: { href: string; titre: string; cle: string; children: ReactNode }) {
  return (
    <Link href={href} className="carte carte-lien cf-carte" data-carte={cle}>
      <span className="cf-carte-titre">{titre}</span>
      {children}
    </Link>
  );
}

function Valeur({ texte, mesure, centimes }: { texte: string | null; mesure: string; centimes?: number | null }) {
  return <span className="valeur" data-mesure={mesure} data-centimes={centimes ?? undefined}>{texte ?? <Vide>aucun chiffre</Vide>}</span>;
}

function Ecart({ texte, sens, mesure }: { texte: string; sens: string | null; mesure: string }) {
  const fleche = sens === 'hausse' ? '↑ ' : sens === 'baisse' ? '↓ ' : '';
  return <span className="cf-ecart" data-ecart={mesure} data-sens={sens ?? 'aucun'}>{fleche}{texte}</span>;
}

function CarteVentes({ b }: { b: BaseChiffres }) {
  const c = b.courante;
  const e = ecartEnMots(b.comparaison.ventes, 'montant', c.devise);
  const mois = derniersMois(b, 12);
  const etat = phraseEtatPlage(c);
  return (
    <CarteLien href={hrefChiffres('/business/ventes', b.choix)} titre="Ventes TTC" cle="ventes">
      <Valeur texte={valeurOuAbsence(euros(c.ventesCentimes, c.devise), c.etat)} mesure="ventes" centimes={c.ventesCentimes} />
      {etat ? <span className="secondaire">{etat}</span> : <Ecart texte={e.texte} sens={e.sens} mesure="ventes" />}
      {c.provisoire && <span className="marqueur etat-attention" title={TEXTES.provisoireExplication}>{TEXTES.provisoire}</span>}
      <MiniCourbe valeurs={mois.map((m) => m.ventesCentimes)} libelle="Ventes des 12 derniers mois" unite="euros" />
    </CarteLien>
  );
}

function CarteCommandesPanier({ b }: { b: BaseChiffres }) {
  const c = b.courante;
  const ec = ecartEnMots(b.comparaison.commandes, 'nombre', null);
  const ep = ecartEnMots(b.comparaison.panier, 'montant', c.devise);
  return (
    <CarteLien href={hrefChiffres('/business/ventes', b.choix, {}, 'decomposition')} titre="Commandes et panier moyen" cle="commandes">
      <span className="cf-deux-valeurs">
        <span><Valeur texte={valeurOuAbsence(nombre(c.commandes), c.etat)} mesure="commandes" /> <span className="secondaire">commandes</span></span>
        <span><Valeur texte={valeurOuAbsence(euros(c.panierCentimes, c.devise), c.etat)} mesure="panier" centimes={c.panierCentimes} /> <span className="secondaire">de panier moyen</span></span>
      </span>
      {c.etat === 'ok' && <><Ecart texte={`Commandes : ${ec.texte}`} sens={ec.sens} mesure="commandes" /><Ecart texte={`Panier : ${ep.texte}`} sens={ep.sens} mesure="panier" /></>}
      {b.decomposition && <span className="secondaire" data-decomposition>{phraseDecomposition(b.decomposition, c.devise)}</span>}
    </CarteLien>
  );
}

function CartePrevision({ b, clientele }: { b: BaseChiffres; clientele: Lu<VueClientele> }) {
  const f = prevision(b, clientele, null, 0).finDeMois;
  let corps: ReactNode;
  const fourchette = f === null ? null : fourchetteFinDeMois(f, b.courante.devise ?? 'EUR');
  if (f === null) corps = <span className="secondaire" data-prevision-masquee="historique_court">{phraseMotifPrevision('historique_court')}</span>;
  else if (f.etat === 'ok') {
    corps = (
      <>
        <Valeur texte={euros(f.centraleCentimes, b.courante.devise ?? 'EUR')} mesure="prevision" centimes={f.centraleCentimes} />
        <span className="secondaire" data-fourchette={fourchette === null ? 'aucune' : 'mesuree'}>{fourchette === null ? TEXTES.sansFourchette : `${fourchette} à la fin du mois`}</span>
      </>
    );
  } else {
    corps = (
      <>
        <span className="cf-carte-phrase" data-prevision-masquee={f.motif ?? ''}>{phraseMotifPrevision(f.motif ?? 'jour_manquant')}</span>
        {f.reperAnDernierCentimes !== null && <span className="secondaire">Même mois l&apos;an dernier : {euros(f.reperAnDernierCentimes, b.courante.devise ?? 'EUR')}</span>}
      </>
    );
  }
  return <CarteLien href={hrefChiffres('/business/ventes', b.choix, {}, 'prevision')} titre={f === null ? 'Prévision du mois' : `Prévision de ${MOIS[Number(f.mois.slice(5, 7)) - 1]} ${f.mois.slice(0, 4)}`} cle="prevision">{corps}</CarteLien>;
}

async function CarteProduits({ b, produits }: { b: BaseChiffres; produits: Promise<Lu<VueProduits>> }) {
  const l = await produits;
  const href = hrefChiffres('/business/produits', b.choix);
  if (l.etat !== 'ok') return <CarteLien href={href} titre="Produits" cle="produits"><span className="secondaire">{TEXTES.sourceIllisible}</span></CarteLien>;
  const lignes = l.valeur.lignes;
  const premier = lignes.find((x) => x.rang === 1 && x.caCentimes !== null && x.unites > 0) ?? null;
  // Jours calculés avant la migration 0035 : quantités sans montant. Jamais « aucune vente » quand des unités sont vendues.
  const premierUnites = premier ? null : lignes.filter((x) => x.unites > 0).reduce<(typeof lignes)[number] | null>((m, x) => (m === null || x.unites > m.unites ? x : m), null);
  const recul = lignes.filter((x) => x.verdict !== null && x.verdict.sens === 'baisse' && (x.verdict.code === 'inhabituelle' || x.verdict.code === 'non_vue')).length;
  const avecVerdict = lignes.some((x) => x.verdict !== null);
  const stockCourt = lignes.filter((x) => x.couvertureJours !== null && x.couvertureJours < 21).length;
  const avecStock = lignes.some((x) => x.couvertureJours !== null);
  return (
    <CarteLien href={href} titre="Produits" cle="produits">
      {premier ? <span className="cf-carte-phrase">N° 1 : <span className="fort" data-produit-premier>{premier.titre}</span>, {euros(premier.caCentimes, b.courante.devise ?? 'EUR')}</span>
        : premierUnites ? <span className="cf-carte-phrase">N° 1 en unités : <span className="fort" data-produit-premier>{premierUnites.titre}</span>, {nombre(premierUnites.unites)} unités. {TEXTES.montantsProduitsAbsents}</span>
        : <span className="secondaire">Aucune vente de produit sur cette période.</span>}
      {avecVerdict && <span className="secondaire">{nombre(recul)} produit{recul > 1 ? 's' : ''} en recul inhabituel</span>}
      <span className="secondaire" data-stock-court={avecStock ? stockCourt : ''}>{avecStock ? `${nombre(stockCourt)} produit${stockCourt > 1 ? 's' : ''} à moins de 21 jours de stock` : 'Stock : les 30 derniers jours ne sont pas tous lus.'}</span>
    </CarteLien>
  );
}

async function CarteClientele({ b, clientele }: { b: BaseChiffres; clientele: Promise<Lu<VueClientele>> }) {
  const l = await clientele;
  const href = hrefChiffres('/business/clientele', b.choix);
  const c = clienteleLue(l);
  if (c.etat === 'indisponible') return <CarteLien href={href} titre="Clientèle" cle="clientele"><span className="secondaire">{TEXTES.sourceIllisible}</span></CarteLien>;
  if (c.etat === 'detail_absent') return <CarteLien href={href} titre="Clientèle" cle="clientele"><span className="cf-carte-phrase" data-detail-absent>{TEXTES.detailAbsent}</span></CarteLien>;
  // Détail partiel : les comptes seraient faux (clientes « nouvelles » qui ont commandé avant le détail) ; la date de début est dite, aucun compte.
  if (c.etat === 'partielle') return <CarteLien href={href} titre="Clientèle" cle="clientele"><span className="cf-carte-phrase" data-detail-partiel={c.depuis}>{phraseClientelePartielle(c.depuis)}</span></CarteLien>;
  const mois = c.sortie.mois;
  const dernier = mois[mois.length - 1];
  if (dernier === undefined) return <CarteLien href={href} titre="Clientèle" cle="clientele"><span className="secondaire">Pas encore de mois lu.</span></CarteLien>;
  return (
    <CarteLien href={href} titre="Clientèle" cle="clientele">
      <Valeur texte={nombre(dernier.actives12)} mesure="actives12" />
      <span className="secondaire">clientes actives sur 12 mois</span>
      <span className="secondaire">Ce mois-ci : {nombre(dernier.acquises)} nouvelles, {dernier.perdues === null ? 'pertes calculées en fin de mois' : `${nombre(dernier.perdues)} perdues, solde ${dernier.solde >= 0 ? '+' : '−'}${nombre(Math.abs(dernier.solde))}`}</span>
    </CarteLien>
  );
}

async function CarteSav({ b, sav }: { b: BaseChiffres; sav: Promise<Lu<SortieSav>> }) {
  const l = await sav;
  const href = hrefChiffres('/business/sav', b.choix);
  if (l.etat !== 'ok') return <CarteLien href={href} titre="SAV" cle="sav"><span className="secondaire">{TEXTES.sourceIllisible}</span></CarteLien>;
  const s = l.valeur;
  if (s.etat === 'absent') return <CarteLien href={href} titre="SAV" cle="sav"><span className="secondaire">Aucune demande enregistrée sur cette période.</span></CarteLien>;
  // Période à cheval sur la première demande : un minimum, dit comme sur la page SAV (vueSav), jamais un total nu.
  const v = vueSav(s);
  return (
    <CarteLien href={href} titre="SAV" cle="sav">
      <Valeur texte={`${v.partielle ? 'au moins ' : ''}${nombre(s.courante.demandes)}`} mesure="demandes" />
      <span className="secondaire">demandes{s.ecart !== null ? `, ${ecartSavEnMots(s.ecart, s.ecartRelatif, true)}` : ''}</span>
      {v.partielle && <span className="secondaire" data-note="historique_court">{NOTES_SAV.historique_court}</span>}
      <span className="secondaire" data-sav-mode={s.modeEnvoi}>{phraseSavCarte(s)}</span>
    </CarteLien>
  );
}

// Groupes à contacter : les sept groupes de QUI_RELANCER, comptés en direct (cinq minutes de cache, mêmes clés que /business/relances) ; les trois qui ont
// le plus de clientes qui acceptent les e-mails.
type Compte = { g: Groupe; abonnees: number | null; total: number | null };
async function lireGroupes(): Promise<Compte[]> {
  const lectures = await Promise.all(QUI_RELANCER.map((g) => lireConsentementGroupe(g)));
  return QUI_RELANCER.map((g, i) => { const l = lectures[i]!; return l.etat === 'ok' ? { g, abonnees: l.valeur.abonnees, total: l.valeur.total } : { g, abonnees: null, total: null }; });
}

async function CarteRelances({ b, groupes }: { b: BaseChiffres; groupes: Promise<Compte[]> }) {
  const [comptes, paniers] = await Promise.all([groupes, lirePaniersPartages()]);
  const lus = comptes.filter((c) => c.abonnees !== null).sort((x, y) => y.abonnees! - x.abonnees! || nomGroupe(x.g).localeCompare(nomGroupe(y.g), 'fr')).slice(0, 3);
  return (
    <CarteLien href={hrefChiffres('/business/relances', b.choix)} titre="Relances" cle="relances">
      {lus.length === 0 ? <span className="secondaire">Groupes illisibles pour le moment.</span> : (
        <span className="cf-liste">
          {lus.map((c) => <span key={c.g.cle} data-groupe={c.g.cle}><span className="fort">{nomGroupe(c.g)}</span> : {c.total === null ? 'compte illisible' : compteGroupeEnMots(c.total, c.abonnees!)}</span>)}
        </span>
      )}
      <span className="secondaire" data-paniers>Paniers abandonnés : {paniers.etat === 'ok' ? `${paniers.valeur.exact ? '' : 'au moins '}${nombre(paniers.valeur.nombre)} sur ${paniers.valeur.jours} jours` : 'compte illisible'}</span>
    </CarteLien>
  );
}

async function ARegarder({ b, produits, clientele, groupes }: { b: BaseChiffres; produits: Promise<Lu<VueProduits>>; clientele: Promise<Lu<VueClientele>>; groupes: Promise<Compte[]> }) {
  const [p, c, tous] = await Promise.all([produits, clientele, groupes]);
  // Un seul tableau : celui passé à evaluerAxes est celui qui nomme le groupe par son indice (groupes à relancer seulement, §F.7).
  const g = groupesAConstater(tous);
  const lignes = p.etat === 'ok' ? p.valeur.lignes : null;
  const trois = p.etat === 'ok' ? produits3Mois(b, p.valeur) : null;
  const unites = lignes?.reduce((s, x) => s + x.unites, 0) ?? 0;
  const top5 = lignes ? [...lignes].sort((x, y) => y.unites - x.unites).slice(0, 5).reduce((s, x) => s + x.unites, 0) : 0;
  const lue = clienteleLue(c);
  const mois = lue.etat === 'fiable' ? lue.sortie.mois.filter((m) => !m.enCours && m.perdues !== null) : [];
  const [avant, dernier] = [mois[mois.length - 2], mois[mois.length - 1]];
  const ruptures = lignes ? lignes.filter((x) => x.couvertureJours !== null).map((x) => ({ cle: x.cle, titre: x.titre, couvertureJours: x.couvertureJours!, rang: x.rang })) : null;
  const constats = evaluerAxes({
    periode: { courante: b.courante, reference: b.reference, comparaison: b.comparaison, decomposition: b.decomposition },
    produits3Mois: trois, groupes: g.map((x) => ({ cle: x.g.cle, abonnees: x.abonnees })),
    concentration: lignes && unites > 0 ? { part5Premiers: top5 / unites } : null,
    clientele: avant && dernier ? { perduesCourantes: dernier.perdues!, perduesReference: avant.perdues! } : null,
    ruptures,
  });
  if (constats.length === 0) return <EtatVide variante="ligne">{TEXTES.rienARegarder}</EtatVide>;
  return (
    <ul className="cf-constats">
      {constats.map((k) => {
        const titre = (i: number): string | null => {
          if (k.code === 'groupe_a_relancer') return g[i] ? nomGroupe(g[i].g) : null;
          if (k.code === 'produit_baisse_3_mois') return trois?.[i]?.titre ?? null;
          if (k.code === 'rupture_proche') return ruptures?.[i]?.titre ?? null;
          return null;
        };
        return (
          <li key={k.code} className="carte cf-constat" data-constat={k.code}>
            <span>{phraseConstat(k, titre, b.courante.devise ?? 'EUR')}</span>
            <Link href={hrefChiffres(CHEMINS[k.lien], b.choix)} className="lien">Voir le détail</Link>
          </li>
        );
      })}
    </ul>
  );
}

const SqueletteCarte = () => <div className="carte squelette-carte" aria-busy="true"><span className="squelette" /><span className="squelette" /></div>;

// --- Détails de la boutique (administration seulement : blocs du lot L17) ---

const SEGMENTS_CARTES: Segment[] = ['acheteurs', 'fideles', 'grands_comptes', 'a_risque', 'nouveaux', 'pros'];
const TOP = 10;

async function CartesClients() {
  const l = await lectureChiffres(`comptes:${SEGMENTS_CARTES.join()}`, () => lireComptesSegments(process.env, SEGMENTS_CARTES));
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  return (
    <div className="cartes cartes-business">
      {SEGMENTS_CARTES.map((s) => {
        const n = l.valeur[s];
        return (
          <Link key={s} href={hrefListe({ ...lireEtatListe({}), segment: s })} className="carte carte-synthese carte-lien" data-carte={`segment-${s}`}>
            <p className="carte-libelle">{LIBELLES_SEGMENT[s]?.titre ?? s}</p>
            <span className="valeur" data-mesure={`segment-${s}`}>{n === null || n === undefined ? <Vide>inconnu</Vide> : formaterNombre(n)}</span>
            <span className="secondaire">{LIBELLES_SEGMENT[s]?.definition}</span>
          </Link>
        );
      })}
    </div>
  );
}

async function CarteCommandesTotales() {
  const l = await lectureChiffres('commandes', () => lireNombreCommandes(process.env));
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  return (
    <div className="carte carte-synthese" data-carte="commandes-totales">
      <p className="carte-libelle">Commandes, depuis l&apos;ouverture</p>
      <span className="valeur" data-mesure="commandes-totales">{`${l.valeur.exact ? '' : 'au moins '}${formaterNombre(l.valeur.nombre)}`}</span>
    </div>
  );
}

// Meilleurs clients : les lignes portent le nom des clientes ; jamais dans le cache de processus, gardées en base comme les noms des listes (Simon, 2026-12-15).
async function Top({ tri, titre }: { tri: Tri; titre: string }) {
  const l = await lectureGardee('liste', `top:${tri}:${TOP}`, () => lireSegment(process.env, { segment: 'acheteurs', tri, inverse: true, taille: TOP }));
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  if (l.valeur.lignes.length === 0) return <EtatVide variante="ligne">Aucun acheteur.</EtatVide>;
  return <TopClients lignes={l.valeur.lignes} tri={tri} titre={titre} />;
}

function DetailsBoutique() {
  return (
    <Section titre={M.administration} id="titre-details-boutique">
      <Suspense fallback={<SqueletteTableau lignes={2} libelle="Lecture des segments" />}><CartesClients /></Suspense>
      <div className="cartes cartes-mesure"><Suspense fallback={<SqueletteCarte />}><CarteCommandesTotales /></Suspense></div>
      <div className="deux">
        <Section titre={LISTES.topCa} id="titre-top-ca"><Suspense fallback={<SqueletteTableau lignes={TOP} libelle="Lecture des meilleurs clients" />}><Top tri="depense" titre={LISTES.topCa} /></Suspense></Section>
        <Section titre={LISTES.topVolume} id="titre-top-commandes"><Suspense fallback={<SqueletteTableau lignes={TOP} libelle="Lecture des meilleurs clients" />}><Top tri="commandes" titre={LISTES.topVolume} /></Suspense></Section>
      </div>
    </Section>
  );
}

// --- Page ---

export default async function MesChiffres({ searchParams }: { searchParams: Promise<Parametres> }) {
  const role: Role = (await roleCourant()) ?? 'equipe';
  const maintenant = new Date();
  const db = base().db;
  let b;
  try {
    b = await chargerBase(db, await searchParams, maintenant);
  } catch (e) {
    console.error(`[mes-chiffres] base : ${e instanceof Error ? e.name : 'erreur'}`);
    return (<><EnTete titre={M.titre} /><EtatVide>{TEXTES.sourceIllisible}</EtatVide></>);
  }
  if (b.etat === 'vide') {
    return (
      <>
        <EnTete titre={M.titre} />
        <BandeauFraicheur couverture={b.couverture} dernierJour={null} />
        <EtatVide>Aucun chiffre enregistré pour le moment : la première mise à jour remplira cette page.</EtatVide>
      </>
    );
  }
  const produits = chargerProduits(db, b);
  const clientele = chargerClientele(db, b);
  const sav = chargerSav(db, b);
  const groupes = lireGroupes();
  return (
    <>
      <EnTete titre={M.titre} />
      <Selecteur chemin="/business" choix={b.choix} periode={b.periode} erreurs={b.erreurs} repetees={b.repetees} dernierJour={b.dernierJour} />
      <BandeauFraicheur couverture={b.couverture} dernierJour={b.dernierJour} />
      <div className="cf-cartes">
        <CarteVentes b={b} />
        <CarteCommandesPanier b={b} />
        <Suspense fallback={<SqueletteCarte />}><CartePrevisionAttente b={b} clientele={clientele} /></Suspense>
        <Suspense fallback={<SqueletteCarte />}><CarteProduits b={b} produits={produits} /></Suspense>
        <Suspense fallback={<SqueletteCarte />}><CarteClientele b={b} clientele={clientele} /></Suspense>
        <Suspense fallback={<SqueletteCarte />}><CarteSav b={b} sav={sav} /></Suspense>
        <Suspense fallback={<SqueletteCarte />}><CarteRelances b={b} groupes={groupes} /></Suspense>
        <CarteLien href="/business/mois" titre="Par mois" cle="mois"><span className="secondaire">Marge mois par mois, export CSV et rapport TVA en Excel.</span></CarteLien>
        <CarteLien href="/business/revendeuses" titre="Revendeuses" cle="revendeuses"><span className="secondaire">Professionnelles qualifiées, commandes et chiffre d&apos;affaires.</span></CarteLien>
      </div>
      <Section titre="À regarder" id="titre-a-regarder">
        <Suspense fallback={<SqueletteTableau lignes={3} libelle="Lecture des constats" />}><ARegarder b={b} produits={produits} clientele={clientele} groupes={groupes} /></Suspense>
      </Section>
      {role === 'admin' && <DetailsBoutique />}
    </>
  );
}

async function CartePrevisionAttente({ b, clientele }: { b: BaseChiffres; clientele: Promise<Lu<VueClientele>> }) {
  return <CartePrevision b={b} clientele={await clientele} />;
}
