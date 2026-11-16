// Mes chiffres > Relances (§K.8) : toutes les propositions d'e-mail (PROPOSITIONS_EMAIL) en cartes, chacune avec son nom, sa définition, le compte
// « n clientes, n acceptent les e-mails » (lu dans Shopify, gardé cinq minutes et partagé avec l'index), l'idée de message, « Préparer un e-mail » vers
// /emails et « Voir les clientes » quand la page Clientes sait montrer le groupe. Paniers abandonnés : un compte seul (lirePaniersAbandonnes), sans bouton.
// Aucun montant potentiel, aucun envoi, aucune création de groupe : l'application ne crée rien dans Shopify. Un compte illisible se dit, jamais 0.
import Link from 'next/link';
import { Suspense } from 'react';
import 'server-only';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { EtatVide, Section, SqueletteTableau } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { QUI_RELANCER, clientes, definitionGroupe, estGroupeProduit, groupesPeuventSeRecouper, hrefClientesDuGroupe, hrefEmails, lireGroupe, nomGroupe, PROPOSITIONS_EMAIL } from '../../../../lib/business.ts';
import type { ButGroupe, Groupe } from '../../../../lib/business.ts';
import { chargerBase, chargerProduits, extraReachat, hrefChiffres, hrefFiche, lireConsentementGroupe, lirePaniersPartages } from '../../../../lib/chiffres-donnees.ts';
import type { BaseChiffres, Lu, Parametres, VueProduits } from '../../../../lib/chiffres-donnees.ts';
import { produitsAPousser } from '../../../../lib/chiffres-produits.ts';
import { TEXTES, nombre, raisonAPousser } from '../../../../lib/chiffres-textes.ts';
import { ANGLES_GROUPES_EMAIL, CHIFFRES_EQUIPE as M, EMAILS_EQUIPE as E, GROUPES_EMAIL_EQUIPE } from '../../../../lib/vocabulaire-equipe.ts';
import { BandeauFraicheur } from '../bandeau-fraicheur.tsx';
import { Selecteur } from '../selecteur.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Relances · Mes chiffres · SAV Brow.X' };

const CHEMIN = '/business/relances';
const BUTS: Record<ButGroupe, string> = { retenir: 'Retenir', relancer: 'Relancer', remercier: 'Remercier' };
const ILLISIBLE = 'Compte illisible pour le moment : réessayez dans quelques minutes.';

function Angle({ cle }: { cle: string }) {
  const a = ANGLES_GROUPES_EMAIL[cle];
  return a === undefined ? null : <p className="secondaire marge-nulle" data-angle><strong>{E.angleTitre}</strong>{' '}: {a}.</p>;
}

// Les autres groupes qui peuvent compter la même cliente (bornes de nombre de commandes et d'ancienneté, lib/business.ts).
function Recoupe({ g }: { g: Groupe }) {
  const autres = QUI_RELANCER.filter((x) => x.cle !== g.cle && groupesPeuventSeRecouper(g, x));
  if (autres.length === 0) return <p className="secondaire marge-nulle" data-recoupe="">Ne recoupe aucun autre groupe de cette page.</p>;
  return <p className="secondaire marge-nulle" data-recoupe={autres.map((x) => x.cle).join(' ')}>Peut recouper : {autres.map((x) => nomGroupe(x)).join(', ')}.</p>;
}

async function Compte({ g }: { g: Groupe }) {
  const l = await lireConsentementGroupe(g);
  if (l.etat !== 'ok') return <p className="marge-nulle" data-compte="illisible">{ILLISIBLE}</p>;
  const { total, abonnees } = l.valeur;
  const vide = total === 0;
  const clientesHref = estGroupeProduit(g) ? null : hrefClientesDuGroupe(g);
  return (
    <>
      <p className="marge-nulle" data-compte={`${abonnees}/${total}`}>
        <span className="cf-nombre">{clientes(total)}</span>{vide ? '' : <>, <span className="cf-nombre">{nombre(abonnees)}</span> {abonnees > 1 ? 'acceptent' : 'accepte'} les e-mails</>}.
        {vide && g.segment === 'pros' && <> <span className="secondaire" data-etiquette-a-confirmer>{E.etiquetteAConfirmer}.</span></>}
      </p>
      {!vide && (
        <p className="cf-groupe-actions marge-nulle">
          {/* Nom accessible complet : sept boutons « Préparer un e-mail » ne se distinguent que par le groupe, dit en texte masqué. */}
          <Link href={hrefEmails(g)} className="bouton bouton-principal" data-preparer={g.cle}>Préparer un e-mail<span className="masque"> : {nomGroupe(g)}</span></Link>
          {clientesHref !== null && <Link href={clientesHref} className="bouton bouton-secondaire" data-voir={g.cle}>Voir les clientes<span className="masque"> : {nomGroupe(g)}</span></Link>}
        </p>
      )}
    </>
  );
}

function CarteGroupe({ g, but }: { g: Groupe; but: ButGroupe }) {
  return (
    <li className="carte cf-bloc cf-relance" data-groupe={g.cle} data-but={but}>
      <h3 className="cf-relance-nom">{nomGroupe(g)} <span className="marqueur">{BUTS[but]}</span></h3>
      <p className="secondaire marge-nulle">{definitionGroupe(g).charAt(0).toLocaleUpperCase('fr') + definitionGroupe(g).slice(1)}.</p>
      <Suspense fallback={<span className="squelette" aria-busy="true" aria-label="Lecture du compte" />}><Compte g={g} /></Suspense>
      <Angle cle={g.cle} />
      <Recoupe g={g} />
    </li>
  );
}

// Réachat d'un produit : un groupe propre à un produit. Préparé depuis la fiche du produit (identifiant et bornes dans l'adresse, validés par lireGroupe) ;
// sans produit choisi, la carte dit où le trouver.
function CarteReachat({ g, b }: { g: Groupe | null; b: BaseChiffres }) {
  const d = GROUPES_EMAIL_EQUIPE.reachat_produit!;
  return (
    <li className="carte cf-bloc cf-relance" data-groupe="reachat_produit" data-but="relancer">
      <h3 className="cf-relance-nom">{d.nom} <span className="marqueur">{BUTS.relancer}</span></h3>
      <p className="secondaire marge-nulle">{d.definition.charAt(0).toLocaleUpperCase('fr') + d.definition.slice(1)}.</p>
      {g === null
        ? <p className="marge-nulle" data-reachat="sans-produit">Ce groupe se prépare depuis la fiche d&apos;un produit, quand le délai habituel entre deux achats est connu. <Link href={hrefChiffres('/business/produits', b.choix)} className="lien">Voir les produits</Link></p>
        : <Suspense fallback={<span className="squelette" aria-busy="true" aria-label="Lecture du compte" />}><Compte g={g} /></Suspense>}
      <Angle cle="reachat_produit" />
    </li>
  );
}

async function CartePaniers() {
  const l = await lirePaniersPartages();
  return (
    <li className="carte cf-bloc cf-relance" data-groupe="paniers_abandonnes" data-but="relancer" data-paniers={l.etat === 'ok' ? l.valeur.nombre : 'illisible'}>
      <h3 className="cf-relance-nom">{E.paniersTitre}</h3>
      {l.etat === 'ok'
        ? <p className="marge-nulle"><span className="cf-nombre">{l.valeur.exact ? '' : 'Au moins '}{nombre(l.valeur.nombre)} panier{l.valeur.nombre > 1 ? 's' : ''}</span> <span className="secondaire">sur les {l.valeur.jours} derniers jours.</span></p>
        : <p className="marge-nulle">{ILLISIBLE}</p>}
      <p className="secondaire marge-nulle">{E.paniersPhrase}</p>
    </li>
  );
}

async function APousser({ b, produits }: { b: BaseChiffres; produits: Promise<Lu<VueProduits>> }) {
  const l = await produits;
  if (l.etat !== 'ok') return <EtatVide variante="ligne">{TEXTES.sourceIllisible}</EtatVide>;
  const p = produitsAPousser(l.valeur.lignes);
  if (p.length === 0) return <EtatVide variante="ligne">Aucun produit vendu sur cette période.</EtatVide>;
  const parCle = new Map(l.valeur.lignes.map((x) => [x.cle, x]));
  return (
    <ol className="cf-a-pousser" data-a-pousser>
      {p.map((x) => <li key={x.cle}><Link href={hrefFiche(x.cle, b.choix)} prefetch={false}>{x.titre}</Link> <span className="secondaire">: {raisonAPousser(x.raison, parCle.get(x.cle)?.ecartUnitesRelatif ?? null)}</span></li>)}
    </ol>
  );
}

export default async function Relances({ searchParams }: { searchParams: Promise<Parametres> }) {
  const params = await searchParams;
  const db = base().db;
  const ariane = [{ href: '/business', libelle: M.titre }];
  let b;
  try {
    b = await chargerBase(db, params, new Date());
  } catch (e) {
    console.error(`[mes-chiffres] base : ${e instanceof Error ? e.name : 'erreur'}`);
    return (<><EnTeteEquipe titre="Relances" courant="Relances" ariane={ariane} /><EtatVide>{TEXTES.sourceIllisible}</EtatVide></>);
  }
  if (b.etat === 'vide') {
    return (<><EnTeteEquipe titre="Relances" courant="Relances" ariane={ariane} /><BandeauFraicheur couverture={b.couverture} dernierJour={null} /><EtatVide>Aucun chiffre enregistré pour le moment.</EtatVide></>);
  }
  const lu = lireGroupe(params);
  const reachat = lu !== null && estGroupeProduit(lu) ? lu : null;
  const produits = chargerProduits(db, b);
  return (
    <>
      <EnTeteEquipe titre="Relances" courant="Relances" ariane={[{ href: hrefChiffres('/business', b.choix), libelle: M.titre }]} phrase={M.quiRelancerPhrase} />
      <Selecteur chemin={CHEMIN} choix={b.choix} periode={b.periode} erreurs={b.erreurs} repetees={b.repetees} dernierJour={b.dernierJour} extra={reachat === null ? {} : extraReachat(reachat)} />
      <BandeauFraicheur couverture={b.couverture} dernierJour={b.dernierJour} />
      <div className="cf-notes" data-chevauchement>
        <p className="marge-nulle fort">{E.chevauchement}</p>
        <p className="secondaire marge-nulle">Si deux groupes se recoupent, commencez par celles à retenir, puis celles à relancer, puis celles à remercier. Les comptes sont ceux d&apos;aujourd&apos;hui, quelle que soit la période choisie.</p>
      </div>
      <Section titre="Groupes à contacter" id="groupes">
        <ul className="cf-relances">
          {PROPOSITIONS_EMAIL.map((p) => {
            if (p.type === 'groupe') return <CarteGroupe key={p.cle} g={p.groupe} but={p.but} />;
            if (p.type === 'produit') return <CarteReachat key={p.cle} g={reachat} b={b} />;
            return <Suspense key={p.cle} fallback={<li className="carte squelette-carte" aria-busy="true" />}><CartePaniers /></Suspense>;
          })}
        </ul>
        <p className="secondaire marge-nulle">{E.rienNePart} {E.groupeAbsentShopify}</p>
      </Section>
      <Section titre="Produits à mettre en avant" id="a-pousser">
        <Suspense fallback={<SqueletteTableau lignes={3} libelle="Lecture des produits" />}><APousser b={b} produits={produits} /></Suspense>
      </Section>
    </>
  );
}
