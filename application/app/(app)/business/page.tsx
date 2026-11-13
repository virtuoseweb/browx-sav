// Business (lot L17, docs/application.md §3) : indicateurs lus en direct dans Shopify, sans historique synchronisé. Clients par segment
// (compteur exact, lien vers la liste), commandes de la boutique, ventes des 30 derniers jours (somme paginée bornée en temps : « partiel »
// si la borne est atteinte), dix meilleurs clients par chiffre d'affaires et par commandes. Chaque bloc a sa lecture et son Suspense :
// une source lente ou refusée n'efface pas les autres ; jamais une donnée inventée.
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { formaterCentimes, formaterMontant, formaterNombre, hrefClientShopify } from '../../../components/crm.tsx';
import { EnTete, EtatVide, Section, SourceIndisponible, SqueletteTableau, Vide } from '../../../lib/affichage.tsx';
import { hrefListe, lireEtatListe } from '../../../lib/business.ts';
import { JOURS_VENTES, lireComptesSegments, lireNombreCommandes, lireSegment, lireVentes } from '../../../lib/lecture-directe.ts';
import { LIBELLES_SEGMENT } from '../../../lib/libelles.ts';
import type { Segment, Tri } from '../../../../connectors/shopify.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Business · SAV Brow.X' };

const SEGMENTS_CARTES: Segment[] = ['acheteurs', 'fideles', 'grands_comptes', 'a_risque', 'nouveaux'];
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

// Cartes en attente, posées directement dans la grille des mesures (un squelette par carte attendue).
const CartesAttente = ({ n }: { n: number }) => <>{Array.from({ length: n }, (_, i) => <div key={i} className="carte squelette-carte" aria-busy="true"><span className="squelette" /><span className="squelette" /></div>)}</>;

async function CartesClients() {
  const l = await lireComptesSegments(process.env, SEGMENTS_CARTES);
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  return (
    <div className="cartes cartes-mesure cartes-business">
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
  const l = await lireNombreCommandes(process.env);
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  return (
    <Carte libelle="Commandes, depuis l'ouverture" mesure="commandes-totales" valeur={`${l.valeur.exact ? '' : 'au moins '}${formaterNombre(l.valeur.nombre)}`}>
      <span className="secondaire">toutes les commandes de la boutique</span>
    </Carte>
  );
}

async function CartesVentes() {
  const l = await lireVentes(process.env, new Date());
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  const v = l.valeur;
  const partiel = v.partiel ? <span className="marqueur etat-attention" data-partiel>partiel : lecture arrêtée à la borne de temps</span> : null;
  return (
    <>
      <Carte libelle={`Commandes, ${JOURS_VENTES} derniers jours`} mesure="commandes-30j" valeur={formaterNombre(v.commandes)}>
        <span className="secondaire">{v.annulees > 0 ? `${v.annulees} annulée${v.annulees > 1 ? 's' : ''} non comptée${v.annulees > 1 ? 's' : ''}` : 'hors commandes annulées'}</span>{partiel}
      </Carte>
      <Carte libelle={`Chiffre d'affaires, ${JOURS_VENTES} jours`} mesure="ca-30j" valeur={v.total === null || v.devise === null ? null : formaterCentimes(v.total, v.devise)}>
        <span className="secondaire">total des commandes, avant remboursements</span>{partiel}
      </Carte>
      <Carte libelle={`Panier moyen, ${JOURS_VENTES} jours`} mesure="panier-30j" valeur={v.panier === null || v.devise === null ? null : formaterCentimes(v.panier, v.devise)}>
        <span className="secondaire">par commande</span>{partiel}
      </Carte>
    </>
  );
}

async function Top({ tri, titre }: { tri: Tri; titre: string }) {
  const l = await lireSegment(process.env, { segment: 'acheteurs', tri, inverse: true, taille: TOP });
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} />;
  if (l.valeur.lignes.length === 0) return <EtatVide variante="ligne">Aucun acheteur.</EtatVide>;
  return (
    <div className="tableau-cadre">
      <table className="empilable compacte" data-top={tri}>
        <caption className="masque">{titre}</caption>
        <thead><tr><th className="nombre">Rang</th><th>Client</th><th className="nombre">Commandes</th><th className="nombre">Dépensé</th></tr></thead>
        <tbody>
          {l.valeur.lignes.map((c, i) => (
            <tr key={c.id} data-client={c.id}>
              <td data-libelle="Rang" data-rang="1" className="nombre code">{i + 1}</td>
              <td data-libelle="Client" data-rang="1" className="td-souple"><Link href={hrefClientShopify(c.id)} className="fort">{c.nom ?? 'sans nom'}</Link></td>
              <td data-libelle="Commandes" data-rang="2" className="nombre">{c.commandes ?? <Vide>inconnu</Vide>}</td>
              <td data-libelle="Dépensé" data-rang="2" className="nombre">{c.depense === null ? <Vide>inconnu</Vide> : formaterMontant(c.depense.montant, c.depense.devise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Business() {
  return (
    <>
      <EnTete titre="Business" phrase="Clients et ventes lus en direct dans Shopify. Rien n'est gardé en base." />
      <Section titre="Clients" id="titre-clients-business" action={<Link href="/clients">Voir la liste</Link>}>
        <Suspense fallback={<div className="cartes cartes-mesure" aria-label="Chargement des segments"><CartesAttente n={5} /></div>}><CartesClients /></Suspense>
      </Section>
      <Section titre="Commandes et ventes" id="titre-ventes" action={<span className="secondaire">CA : total TTC des commandes non annulées</span>}>
        <div className="cartes cartes-mesure">
          <Suspense fallback={<CartesAttente n={1} />}><CarteCommandes /></Suspense>
          <Suspense fallback={<CartesAttente n={3} />}><CartesVentes /></Suspense>
        </div>
      </Section>
      <div className="deux">
        <Section titre="Dix meilleurs clients par chiffre d'affaires" id="titre-top-ca">
          <Suspense fallback={<SqueletteTableau lignes={TOP} libelle="Lecture des meilleurs clients" />}><Top tri="depense" titre="Dix meilleurs clients par montant dépensé" /></Suspense>
        </Section>
        <Section titre="Dix meilleurs clients par commandes" id="titre-top-commandes">
          <Suspense fallback={<SqueletteTableau lignes={TOP} libelle="Lecture des meilleurs clients" />}><Top tri="commandes" titre="Dix meilleurs clients par nombre de commandes" /></Suspense>
        </Section>
      </div>
    </>
  );
}
