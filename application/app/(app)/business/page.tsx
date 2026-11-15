// Mes chiffres (docs/ux-equipe.md §3.6, lot U6 ; reprend Business du lot L17) : comprendre comment va la boutique et décider qui relancer.
// Un chiffre qui ne mène à aucune décision n'est pas affiché ; chaque chiffre a sa comparaison avec les 30 jours d'avant dès qu'elle existe.
// Ventes et produits : l'agrégat quotidien en base (jobs/ventes.ts, lecture Shopify incrémentale ; lib/ventes-agregees.ts), deux requêtes SQL, avec la date
// jusqu'où il est à jour ; tant qu'il est vide ou incomplet, la lecture directe de Shopify sert de repli, annoncée comme telle (jamais « calcul partiel » avec l'agrégat).
// Groupes lus en direct dans Shopify (gardés cinq minutes en mémoire), demandes lues en base ; la page n'écrit rien, ni en base ni dans Shopify. Chaque bloc a sa lecture et son Suspense : une source lente ou refusée n'efface pas les autres ; jamais une donnée
// inventée. « Ce qui monte, ce qui baisse » n'est rendu que si les lignes de commande des deux périodes sont lues en entier.
// Administration : les mêmes blocs, plus « Détails de la boutique » (segments, commandes depuis l'ouverture, meilleurs clients, coût de la
// lecture des lignes), jamais rendu côté serveur pour l'équipe.
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { and, asc, eq, gte, lt, notLike } from 'drizzle-orm';
import 'server-only';
import { formaterNombre } from '../../../components/crm.tsx';
import { TopClients } from '../../../components/top-clients.tsx';
import { EnTete, EtatVide, Section, SourceIndisponible, SqueletteTableau, Vide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import {
  QUI_RELANCER, cacheCourt, clientes, lectureCourteShopify, compterDemandes, definitionGroupe, demandesParSujet, ecartEnMots, euros, hrefClientesDuGroupe, hrefEmails, hrefListe,
  lireEtatListe, nombre, nomGroupe, phraseEvolution, phraseVentes,
} from '../../../lib/business.ts';
import type { Groupe, VentesLues } from '../../../lib/business.ts';
import {
  JOURS_VENTES, lireComptesSegments, lireConsentementSegment, lireNombreCommandes, lireSegment,
} from '../../../lib/lecture-directe.ts';
import type { ConsentementSegment, Lecture } from '../../../lib/lecture-directe.ts';
import { jusquauEnMots, lireAgregatEquipe, lignesDetailsTechniques, periodeChiffres, phraseFraicheur, produitsEquipe, ventesEquipe } from '../../../lib/ventes-agregees.ts';
import type { ProduitsEquipe, VentesEquipe } from '../../../lib/ventes-agregees.ts';
import { LIBELLES_SEGMENT } from '../../../lib/libelles.ts';
import { roleCourant } from '../../../lib/role.ts';
import type { Role } from '../../../lib/role.ts';
import { BOUTONS, CHIFFRES_EQUIPE as M, EMAILS_EQUIPE } from '../../../lib/vocabulaire-equipe.ts';
import type { Segment, Tri } from '../../../../connectors/shopify.ts';
import { decisions, dossiers, passages } from '../../../../store/schema.ts';
import { MOTIF_PIECE_NON_DEMANDEE } from '../../../../store/categories.ts';
import { lireSousCategories, sousCategorieDe } from '../../../../store/sous-categories-lues.ts';
import type { SousCategorieLue } from '../../../../store/sous-categories-lues.ts';
import { MOTIF_VERSION_REJEU, categorieEnBase } from '../../../../store/tableau.ts';
import { LISTES } from '../../../lib/vocabulaire-listes.ts';
import './chiffres.css';
import '../clients/listes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Mes chiffres · SAV Brow.X' };

const JOUR_MS = 86_400_000;

// Lectures de REPLI (ventes et lignes de commande en direct) : une lecture sert cinq minutes à tous les affichages (mémoire du processus, jamais
// sur disque ; un échec n'est pas gardé). L'agrégat, lui, se lit en base à chaque affichage (rapide).
const lectureCourte = cacheCourt(5 * 60_000);

// --- Ventes : phrase d'ouverture et quatre cartes de mesure ---

type Demandes = ReturnType<typeof compterDemandes>;

// Dossiers ouverts sur [maintenant − 60 j, maintenant[, chacun avec la catégorie et le sujet de sa première décision hors rejeu
// (DISTINCT ON du dossier ; categorieEnBase de la File, mêmes règles). compterDemandes écarte spams, notifications, prospects et messages
// sans demande ; un dossier sans décision hors rejeu n'a pas de catégorie lisible et n'est pas compté. Premier passage du service : sans lui,
// pas de comparaison avec la période d'avant.
async function lireDemandes(maintenant: Date): Promise<Demandes | null> {
  try {
    const db = base().db;
    const debut = new Date(maintenant.getTime() - 2 * JOURS_VENTES * JOUR_MS);
    const [lignes, premier] = await Promise.all([
      db.selectDistinctOn([decisions.dossierId], { id: decisions.id, motif: decisions.motif, ouvertLe: dossiers.ouvertLe, categorie: categorieEnBase, intentionA: decisions.intentionA, intentionB: decisions.intentionB })
        .from(decisions).innerJoin(dossiers, eq(dossiers.id, decisions.dossierId))
        .where(and(notLike(decisions.versionRouteur, MOTIF_VERSION_REJEU), gte(dossiers.ouvertLe, debut), lt(dossiers.ouvertLe, maintenant)))
        .orderBy(decisions.dossierId, asc(decisions.decideLe), asc(decisions.id)),
      db.select({ debut: passages.debut }).from(passages).orderBy(asc(passages.debut)).limit(1),
    ]);
    // Détail de « Autre » : sous-catégorie de la première décision (IA, route d'ombre, sinon son motif). Lecture en échec : « Autre » seul.
    const sousLues = await lireSousCategories(db, lignes.map((l) => l.id)).catch(() => new Map<number, SousCategorieLue>());
    const demandes = lignes.map((l) => ({ ouvertLe: l.ouvertLe, categorie: l.categorie, intention: l.motif === MOTIF_PIECE_NON_DEMANDEE ? null : l.intentionA ?? l.intentionB, sous: sousCategorieDe(l.motif, sousLues.get(l.id)) }));
    return compterDemandes(demandes, maintenant, premier[0]?.debut ?? null, JOURS_VENTES);
  } catch {
    return null;
  }
}

function Mesure({ libelle, mesure, valeur, ecart, contre, partiel }: { libelle: string; mesure: string; valeur: string | null; ecart: string | null; contre: string | null; partiel?: boolean }) {
  return (
    <div className="carte carte-synthese" data-carte={mesure}>
      <p className="carte-libelle">{libelle}</p>
      <span className="valeur" data-mesure={mesure}>{valeur ?? <Vide>inconnu</Vide>}</span>
      {partiel ? <span className="marqueur etat-attention" data-partiel>{M.partiel}</span>
        : ecart !== null ? <p className="cf-ecart" data-ecart={mesure}><span className="cf-ecart-valeur">{ecart}</span>{contre && <span className="secondaire"> contre {contre}</span>}</p>
          : <p className="cf-ecart secondaire">{M.sansComparaison}</p>}
    </div>
  );
}

function CarteDemandes({ d, role }: { d: Demandes | null; role: Role }) {
  if (d === null) {
    return <div className="carte carte-synthese" data-carte="demandes"><p className="carte-libelle">{M.demandes}</p><p className="secondaire marge-nulle" role="status">{role === 'equipe' ? M.demandesIllisibles : 'Base illisible : demandes non comptées.'}</p></div>;
  }
  const p = d.precedente;
  return <Mesure libelle={M.demandes} mesure="demandes" valeur={nombre(d.courante)} ecart={p === null ? null : ecartEnMots(d.courante - p)} contre={p === null ? null : nombre(p)} />;
}

function CartesVentes({ c, p }: { c: VentesLues; p: VentesLues }) {
  const comparable = !c.partiel && !p.partiel && c.devise !== null && c.devise === p.devise;
  const montant = (v: VentesLues, x: number | null) => (x === null || v.devise === null ? null : euros(x, v.devise));
  const ecartPct = (a: number | null, b: number | null) => (!comparable || a === null || b === null || b <= 0 ? null : ecartEnMots(((a - b) / b) * 100, '%'));
  return (
    <>
      <Mesure libelle={M.ventes} mesure="ventes" valeur={montant(c, c.total)} ecart={ecartPct(c.total, p.total)} contre={montant(p, p.total)} partiel={c.partiel} />
      <Mesure libelle={M.commandes} mesure="commandes" valeur={nombre(c.commandes)} ecart={comparable ? ecartEnMots(c.commandes - p.commandes) : null} contre={nombre(p.commandes)} partiel={c.partiel} />
      <Mesure libelle={M.panier} mesure="panier" valeur={montant(c, c.panier)} ecart={ecartPct(c.panier, p.panier)} contre={montant(p, p.panier)} partiel={c.partiel} />
    </>
  );
}

async function Ouverture({ role, ventes, demandes }: { role: Role; ventes: Promise<Lecture<VentesEquipe>>; demandes: Promise<Demandes | null> }) {
  const [l, d] = await Promise.all([ventes, demandes]);
  return (
    <>
      {l.etat === 'ok'
        ? (
          <>
            <p className="cf-ouverture" data-ouverture>{phraseVentes(l.valeur.courante, l.valeur.precedente, jusquauEnMots(l.valeur.fraicheur) ?? undefined)}</p>
            <p className="secondaire marge-nulle" data-fraicheur={l.valeur.fraicheur.source}>{phraseFraicheur(l.valeur.fraicheur)}</p>
          </>
        )
        : <SourceIndisponible source="Shopify" lecture={l} role={role} />}
      <div className="cartes cartes-mesure">
        {l.etat === 'ok' && <CartesVentes c={l.valeur.courante} p={l.valeur.precedente} />}
        <CarteDemandes d={d} role={role} />
      </div>
    </>
  );
}

const OuvertureAttente = () => (
  <>
    <div className="squelette cf-ouverture-squelette" aria-hidden="true" />
    <div className="cartes cartes-mesure" aria-busy="true" aria-label="Lecture des ventes">
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="carte squelette-carte"><span className="squelette" /><span className="squelette" /></div>)}
    </div>
  </>
);

// --- Qui relancer ---

function LigneGroupe({ g, c, principal, prosVides, role }: { g: Groupe; c: Lecture<ConsentementSegment>; principal: boolean; prosVides: boolean; role: Role }) {
  return (
    <li className="cf-groupe" data-groupe={g.cle}>
      <div className="cf-groupe-nom">
        <span className="fort">{nomGroupe(g)}</span>
        <span className="secondaire">{definitionGroupe(g)}</span>
      </div>
      {c.etat !== 'ok' ? <div className="cf-groupe-compte"><SourceIndisponible source="Shopify" lecture={c} role={role} /></div> : c.valeur.total === 0 ? (
        <p className="cf-groupe-compte cf-groupe-vide secondaire marge-nulle" data-compte="0">
          {g.segment === 'pros' && prosVides ? EMAILS_EQUIPE.prosVide : `Aucune cliente dans ce groupe aujourd’hui.`}
        </p>
      ) : (
        <>
          <div className="cf-groupe-compte">
            <span className="cf-nombre" data-compte={c.valeur.total}>{clientes(c.valeur.total)}</span>
            <span className="secondaire">{c.valeur.abonnees === 0 ? 'aucune n’accepte les e-mails' : `${nombre(c.valeur.abonnees)} ${c.valeur.abonnees > 1 ? 'acceptent' : 'accepte'} les e-mails`}</span>
          </div>
          <div className="cf-groupe-actions">
            <Link href={hrefClientesDuGroupe(g)} className="bouton bouton-secondaire" aria-label={`${M.voir} : ${nomGroupe(g)}`}>{M.voir}</Link>
            <Link href={hrefEmails(g)} className={`bouton ${principal ? 'bouton-principal' : 'bouton-secondaire'}`} data-preparer={g.cle} aria-label={`${BOUTONS.preparerEmail} : ${nomGroupe(g)}`}>{BOUTONS.preparerEmail}</Link>
          </div>
        </>
      )}
    </li>
  );
}

async function QuiRelancer({ role }: { role: Role }) {
  const lectures = await Promise.all(QUI_RELANCER.map((g) => lectureCourteShopify(`consentement:${g.cle}`, () => lireConsentementSegment(process.env, g.segment, g.filtres))));
  // Pros à 0 : est-ce le groupe entier qui est vide (étiquette jamais posée) ou seulement « sans commande depuis 90 jours » ?
  const iPros = QUI_RELANCER.findIndex((g) => g.segment === 'pros');
  const lp = lectures[iPros];
  let prosVides = false;
  if (lp?.etat === 'ok' && lp.valeur.total === 0) {
    const tous = await lectureCourteShopify('comptes:pros', () => lireComptesSegments(process.env, ['pros']));
    prosVides = tous.etat === 'ok' && tous.valeur.pros === 0;
  }
  // Une seule action principale : « Préparer un e-mail » sur la première ligne qui a des clientes.
  const principale = lectures.findIndex((l) => l.etat === 'ok' && l.valeur.total > 0);
  return (
    <ul className="cf-groupes carte" aria-label={M.quiRelancer}>
      {QUI_RELANCER.map((g, i) => <LigneGroupe key={g.cle} g={g} c={lectures[i]!} principal={i === principale} prosVides={prosVides} role={role} />)}
    </ul>
  );
}

// --- Pourquoi elles écrivent ---

async function Pourquoi({ demandes }: { demandes: Promise<Demandes | null> }) {
  const d = await demandes;
  if (d === null) return <EtatVide variante="ligne">{M.demandesIllisibles}</EtatVide>;
  const sujets = demandesParSujet(d.intentions, d.sous);
  if (sujets.length === 0) return <EtatVide variante="ligne">{M.pourquoiVide}</EtatVide>;
  const max = Math.max(...sujets.map((s) => s.n));
  return (
    <ul className="cf-barres carte" aria-label={M.pourquoi}>
      {sujets.map((s) => (
        <li key={s.sujet} className="cf-barre" data-sujet={s.sujet}>
          <span className="cf-barre-nom">{s.sujet}</span>
          <span className="cf-barre-piste" aria-hidden="true"><span className="cf-barre-trait" style={{ width: `${Math.max(4, Math.round((s.n / max) * 100))}%` }} /></span>
          <span className="cf-barre-n">{nombre(s.n)}</span>
        </li>
      ))}
    </ul>
  );
}

// --- Ce qui monte, ce qui baisse ---

// Rendu seulement si les lignes des deux périodes sont lues en entier et qu'au moins un produit s'est vendu : sinon rien, sans ligne inventée.
const produitsAffichables = (l: Lecture<ProduitsEquipe>): l is { etat: 'ok'; valeur: ProduitsEquipe & { evolution: NonNullable<ProduitsEquipe['evolution']> } } =>
  l.etat === 'ok' && l.valeur.evolution !== null && l.valeur.courante.produits.length + l.valeur.precedente.produits.length > 0;

function ListeEvolution({ titre, cle, lignes, vide }: { titre: string; cle: string; lignes: { titre: string; courante: number; precedente: number; ecart: number }[]; vide: string }) {
  return (
    <div className="cf-evolution" data-evolution={cle}>
      <h3 className="cf-sous-titre">{titre}</h3>
      {lignes.length === 0 ? <p className="secondaire marge-nulle">{vide}</p> : (
        <ul className="cf-produits">
          {lignes.map((p) => (
            <li key={p.titre} className="cf-produit">
              <span className="cf-produit-nom">{p.titre}</span>
              <span className="cf-produit-ecart" data-ecart={p.ecart}>{phraseEvolution(p)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

async function MonteBaisse({ lecture }: { lecture: Promise<Lecture<ProduitsEquipe>> }) {
  const l = await lecture;
  if (!produitsAffichables(l)) return null;
  const { evolution, courante, precedente } = l.valeur;
  return (
    <Section titre={M.monteBaisse} id="titre-monte-baisse">
      <div className="carte cf-monte-baisse">
        <p className="secondaire marge-nulle">{M.monteBaissePhrase}</p>
        <div className="cf-evolutions">
          <ListeEvolution titre={M.monte} cle="monte" lignes={evolution.monte} vide={M.rienNeMonte} />
          <ListeEvolution titre={M.baisse} cle="baisse" lignes={evolution.baisse} vide={M.rienNeBaisse} />
        </div>
        {courante.tronquees + precedente.tronquees > 0 && <p className="secondaire marge-nulle">{M.lignesTronquees}</p>}
      </div>
    </Section>
  );
}

// --- Détails de la boutique (administration seulement : blocs du lot L17, coût de la lecture des lignes) ---

const SEGMENTS_CARTES: Segment[] = ['acheteurs', 'fideles', 'grands_comptes', 'a_risque', 'nouveaux', 'pros'];
const TOP = 10;

function Carte({ libelle, mesure, valeur, children, href }: { libelle: string; mesure: string; valeur: string | null; children?: ReactNode; href?: string }) {
  const corps = (
    <>
      <p className="carte-libelle">{libelle}</p>
      <span className="valeur" data-mesure={mesure}>{valeur ?? <Vide>inconnu</Vide>}</span>
      {children}
    </>
  );
  return href ? <Link href={href} className="carte carte-synthese carte-lien" data-carte={mesure}>{corps}</Link> : <div className="carte carte-synthese" data-carte={mesure}>{corps}</div>;
}

async function CartesClients() {
  const l = await lectureCourteShopify(`comptes:${SEGMENTS_CARTES.join()}`, () => lireComptesSegments(process.env, SEGMENTS_CARTES));
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  return (
    <div className="cartes cartes-business">
      {SEGMENTS_CARTES.map((s) => {
        const n = l.valeur[s];
        return (
          <Carte key={s} libelle={LIBELLES_SEGMENT[s]?.titre ?? s} mesure={`segment-${s}`} valeur={n === null || n === undefined ? null : formaterNombre(n)} href={hrefListe({ ...lireEtatListe({}), segment: s })}>
            <span className="secondaire">{LIBELLES_SEGMENT[s]?.definition}</span>
          </Carte>
        );
      })}
    </div>
  );
}

async function CarteCommandes() {
  const l = await lectureCourteShopify('commandes', () => lireNombreCommandes(process.env));
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  return (
    <Carte libelle="Commandes, depuis l'ouverture" mesure="commandes-totales" valeur={`${l.valeur.exact ? '' : 'au moins '}${formaterNombre(l.valeur.nombre)}`}>
      <span className="secondaire">toutes les commandes de la boutique</span>
    </Carte>
  );
}

// Coût de la lecture directe : seulement en repli (l'agrégat ne fait aucune requête Shopify à l'affichage).
async function CoutLignes({ lecture }: { lecture: Promise<Lecture<ProduitsEquipe>> }) {
  const l = await lecture;
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  const { cout, courante, precedente } = l.valeur;
  if (cout === null) return null;
  const v = (x: number | null) => (x === null ? 'inconnu' : formaterNombre(x));
  return (
    <p className="secondaire marge-nulle" data-cout-lignes>
      Lignes de commande : {courante.commandes} et {precedente.commandes} commandes lues{courante.partiel || precedente.partiel ? ', lecture partielle (évolution non calculée)' : ''}{' · '}
      coût demandé au plus {v(cout.demandeMax)}, réel au plus {v(cout.reelMax)}, plafond {formaterNombre(cout.plafond)}, {cout.requetes} requêtes.
    </p>
  );
}

// Détails techniques (administration seulement, lib/ventes-agregees.ts) : d'où viennent les chiffres, jusqu'à quand ils sont à jour, ce qui reste à refaire,
// ce qui a été remboursé (à part du total).
async function DetailsVentes({ lecture, role }: { lecture: Promise<Lecture<VentesEquipe>>; role: Role }) {
  const l = await lecture;
  if (l.etat !== 'ok') return null;
  const lignes = lignesDetailsTechniques(role, l.valeur);
  if (lignes.length === 0) return null;
  return (
    <div className="secondaire" data-details-techniques>
      <h3 className="cf-sous-titre">{M.detailsTechniques}</h3>
      <ul className="marge-nulle">{lignes.map((x) => <li key={x.cle} data-detail={x.cle}>{x.texte}</li>)}</ul>
    </div>
  );
}

// Ce que les cartes de l'équipe ne disent pas (lot L17 conservé) : commandes annulées écartées, total avant remboursements.
async function NoteVentes({ lecture }: { lecture: Promise<Lecture<VentesEquipe>> }) {
  const l = await lecture;
  if (l.etat !== 'ok') return null;
  const n = (x: number) => `${x} annulée${x > 1 ? 's' : ''}`;
  return (
    <p className="secondaire marge-nulle" data-note-ventes>
      Ventes : {n(l.valeur.courante.annulees)} sur 30 jours et {n(l.valeur.precedente.annulees)} sur les 30 jours d’avant, non comptées ; totaux TTC avant remboursements.
    </p>
  );
}

// Meilleurs clients : le tableau (components/top-clients.tsx) dit la colonne du tri et mène à la liste complète avec le même tri.
async function Top({ tri, titre }: { tri: Tri; titre: string }) {
  // Pas de cache de processus ici : les lignes portent le nom des clientes, qui ne vivent que le temps du rendu (lecture bon marché, moins d'une seconde).
  const l = await lireSegment(process.env, { segment: 'acheteurs', tri, inverse: true, taille: TOP });
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  if (l.valeur.lignes.length === 0) return <EtatVide variante="ligne">Aucun acheteur.</EtatVide>;
  return <TopClients lignes={l.valeur.lignes} tri={tri} titre={titre} />;
}

function DetailsBoutique({ produits, ventes, role }: { produits: Promise<Lecture<ProduitsEquipe>>; ventes: Promise<Lecture<VentesEquipe>>; role: Role }) {
  return (
    <Section titre={M.administration} id="titre-details-boutique" action={<span className="secondaire">CA : total TTC des commandes non annulées</span>}>
      <Suspense fallback={<SqueletteTableau lignes={2} libelle="Lecture des segments" />}><CartesClients /></Suspense>
      <div className="cartes cartes-mesure">
        <Suspense fallback={<div className="carte squelette-carte" aria-busy="true"><span className="squelette" /></div>}><CarteCommandes /></Suspense>
      </div>
      <Suspense fallback={null}><NoteVentes lecture={ventes} /></Suspense>
      <Suspense fallback={null}><DetailsVentes lecture={ventes} role={role} /></Suspense>
      <Suspense fallback={null}><CoutLignes lecture={produits} /></Suspense>
      <div className="deux">
        <Section titre={LISTES.topCa} id="titre-top-ca">
          <Suspense fallback={<SqueletteTableau lignes={TOP} libelle="Lecture des meilleurs clients" />}><Top tri="depense" titre={LISTES.topCa} /></Suspense>
        </Section>
        <Section titre={LISTES.topVolume} id="titre-top-commandes">
          <Suspense fallback={<SqueletteTableau lignes={TOP} libelle="Lecture des meilleurs clients" />}><Top tri="commandes" titre={LISTES.topVolume} /></Suspense>
        </Section>
      </div>
    </Section>
  );
}

// En-tête : la période réellement lue (jusqu'au jour où l'agrégat s'arrête), comme la ligne de fraîcheur ; « 30 derniers jours » en repli ou si la lecture échoue.
async function PeriodeChiffres({ ventes }: { ventes: Promise<Lecture<VentesEquipe>> }) {
  const l = await ventes;
  return <span className="secondaire cf-periode" data-periode>{periodeChiffres(l.etat === 'ok' ? l.valeur.fraicheur : null)}</span>;
}

// --- Page ---

export default async function MesChiffres() {
  const role: Role = (await roleCourant()) ?? 'equipe';
  // L'agrégat quotidien : une lecture (deux requêtes SQL) par affichage, partagée par les ventes et les produits. Sans lui (vide, incomplet, base illisible) :
  // la lecture directe de Shopify, annoncée comme repli, gardée cinq minutes.
  const agregat = lireAgregatEquipe(base().db);
  const produits = agregat.then((a) => (a?.ok ? produitsEquipe(a, process.env, new Date()) : lectureCourte('produits', () => produitsEquipe(a, process.env, new Date()))));
  // Une lecture des demandes, partagée par la carte « Demandes SAV » et « Pourquoi elles écrivent ».
  const demandes = lireDemandes(new Date());
  // Une lecture des ventes des deux périodes, partagée par l'ouverture et la note de l'administration.
  const ventes = agregat.then((a) => (a?.ok ? ventesEquipe(a, process.env, new Date()) : lectureCourte('ventes', () => ventesEquipe(a, process.env, new Date()))));
  return (
    <>
      <EnTete titre={M.titre} actions={<Suspense fallback={<span className="secondaire cf-periode">{M.periode}</span>}><PeriodeChiffres ventes={ventes} /></Suspense>} />
      <Suspense fallback={<OuvertureAttente />}><Ouverture role={role} ventes={ventes} demandes={demandes} /></Suspense>
      <Section titre={M.quiRelancer} id="titre-qui-relancer" action={<span className="secondaire">{M.quiRelancerPhrase}</span>}>
        <Suspense fallback={<SqueletteTableau lignes={3} libelle="Lecture des groupes" />}><QuiRelancer role={role} /></Suspense>
      </Section>
      <div className="deux cf-bas">
        <Section titre={M.pourquoi} id="titre-pourquoi">
          <Suspense fallback={<SqueletteTableau lignes={4} libelle="Lecture des demandes" />}><Pourquoi demandes={demandes} /></Suspense>
        </Section>
        <Suspense fallback={null}><MonteBaisse lecture={produits} /></Suspense>
      </div>
      {role === 'admin' && <DetailsBoutique produits={produits} ventes={ventes} role={role} />}
    </>
  );
}
