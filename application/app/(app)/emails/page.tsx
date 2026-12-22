// E-mails clientes (docs/ux-equipe.md §3.7, lot U6) : écrire à un groupe de clientes par Shopify Email. L'application choisit le groupe et
// compte ; Shopify Email envoie, gère consentement et désinscriptions, et mesure lui-même les commandes passées après chaque e-mail (rapport
// dans Shopify Email, Apps > Messaging : help.shopify.com, « Shopify Messaging email analytics »). Cette page n'envoie rien, ne crée aucun
// groupe, n'écrit rien dans Shopify et ne calcule aucun résultat : un groupe relu aujourd'hui n'est plus celui du jour de l'envoi (une
// cliente qui commande quitte « À relancer »). Lectures « query » seulement : comptes du groupe et abonnées. Distincte de Campagnes,
// réservé à l'administration. Quatre étapes, une vraie suite, donc numérotées. Paramètre en GET, en liste blanche (lib/business.ts) :
// `groupe`, une clé de GROUPES_EMAIL (ou un segment suivi de `derniere`) ; hors liste, l'écran le dit et ne lit rien.
import { lectureChiffres } from '../../../lib/lecture-gardee-serveur.ts';
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { EnTete, SourceIndisponible } from '../../../lib/affichage.tsx';
import {
  GROUPES_EMAIL, adresseShopify, clientes, definitionGroupe, estGroupeProduit, groupeRefuse, hrefClientesDuGroupe, lireGroupe, nomGroupe, phraseConsentement,
} from '../../../lib/business.ts';
import type { Groupe } from '../../../lib/business.ts';
import { lireComptesSegments } from '../../../lib/lecture-directe.ts';
import { lireConsentementGroupe, lirePaniersPartages } from '../../../lib/chiffres-donnees.ts';
import type { ConsentementSegment, Lecture } from '../../../lib/lecture-directe.ts';
import { roleCourant } from '../../../lib/role.ts';
import type { Role } from '../../../lib/role.ts';
import { ANGLES_GROUPES_EMAIL, EMAILS_EQUIPE as M } from '../../../lib/vocabulaire-equipe.ts';
import { OngletsEmails } from './onglets.tsx';
import './emails.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'E-mails clientes · SAV Brow.X' };

type Parametres = Record<string, string | string[] | undefined>;
const majusculeInitiale = (t: string): string => t.charAt(0).toLocaleUpperCase('fr') + t.slice(1);

function Etape({ n, titre, children, etat }: { n: number; titre: string; children: ReactNode; etat?: 'attente' }) {
  return (
    <li className="em-etape" data-etape={n} data-etat={etat}>
      <span className="em-numero" aria-hidden="true">{n}</span>
      <div className="em-corps">
        <h2 className="em-titre" id={`etape-${n}`}><span className="masque">Étape {n} : </span>{titre}</h2>
        {children}
      </div>
    </li>
  );
}

// Étape 1 : choix du groupe, formulaire GET (aucun script). Le groupe courant est présélectionné.
function ChoixGroupe({ g }: { g: Groupe | null }) {
  // Réachat d'un produit : groupe préparé depuis la fiche d'un produit (identifiant et bornes dans l'adresse), absent de la liste déroulante.
  if (g !== null && estGroupeProduit(g)) {
    return (
      <p className="em-phrase" data-groupe-produit>
        <span className="em-phrase-forte">{nomGroupe(g)}</span> <span className="secondaire">{M.produitChoisi}</span>{' '}
        <Link href="/emails">{M.autreGroupe}</Link>
      </p>
    );
  }
  return (
    <form className="em-choix" method="get" action="/emails" aria-labelledby="etape-1">
      <label className="em-champ">
        <span className="masque">{M.groupe}</span>
        <select className="champ" name="groupe" defaultValue={g === null ? '' : g.cle} required>
          {g === null && <option value="" disabled>{M.optionVide}</option>}
          {GROUPES_EMAIL.map((x) => <option key={x.cle} value={x.cle}>{nomGroupe(x)}</option>)}
        </select>
      </label>
      <button type="submit" className="bouton bouton-secondaire">{M.choisirGroupe}</button>
    </form>
  );
}

// Étapes 2 à 4 une fois le groupe choisi. Les comptes (total et abonnées) sont lus une fois par la page et partagés avec l'étape 1.
async function Suite({ g, role, comptes }: { g: Groupe; role: Role; comptes: Promise<Lecture<ConsentementSegment>> }) {
  const l = await comptes;
  const nom = nomGroupe(g);
  if (l.etat !== 'ok') {
    return (
      <>
        <Etape n={2} titre={M.etapeQui}><SourceIndisponible source="Shopify" lecture={l} role={role} /></Etape>
        <Etape n={3} titre={M.etapeShopify} etat="attente"><p className="secondaire marge-nulle">{M.apercuShopify}</p></Etape>
        <Etape n={4} titre={M.etapeResultat} etat="attente"><p className="secondaire marge-nulle">{M.apercuResultat}</p></Etape>
      </>
    );
  }
  const c = l.valeur;
  let vide: string | null = null;
  if (c.total === 0) {
    // Pros à 0 : l'étiquette n'est posée sur aucune cliente (question 2 du §7 pour Brow.X), on le dit sans masquer le groupe.
    let prosVides = false;
    if (g.segment === 'pros') {
      const t = Object.keys(g.filtres).length === 0 ? { etat: 'ok' as const, valeur: { pros: 0 } } : await lectureChiffres('comptes:pros', () => lireComptesSegments(process.env, ['pros']));
      prosVides = t.etat === 'ok' && t.valeur.pros === 0;
    }
    vide = prosVides ? M.prosVide : M.groupeVide;
  }
  const lien = adresseShopify(process.env.SHOPIFY_STORE_HANDLE ?? '', { type: 'shopify_email' });
  return (
    <>
      <Etape n={2} titre={M.etapeQui}>
        <p className="em-phrase" data-consentement={`${c.abonnees}/${c.total}`}>{vide ?? phraseConsentement(c)}</p>
        {estGroupeProduit(g) && <p className="secondaire marge-nulle" data-reachat-limite>{M.reachatInclutRacheteuses}</p>}
      </Etape>
      <Etape n={3} titre={M.etapeShopify} etat={vide !== null || c.abonnees === 0 ? 'attente' : undefined}>
        {vide !== null ? <p className="secondaire marge-nulle">{M.rienTantQueVide}</p> : c.abonnees === 0 ? <p className="secondaire marge-nulle">{M.personneNAccepte}</p> : (
          <>
            <p className="em-phrase">{estGroupeProduit(g) ? M.groupeReachatAbsent : <>Ouvrez Shopify Email, puis choisissez le groupe «{'\u00a0'}{nom}{'\u00a0'}».</>}</p>
            {lien === null ? <p className="secondaire marge-nulle" role="status">{M.adresseAbsente}</p> : (
              <p className="em-action">
                <a className="bouton bouton-principal" href={lien} target="_blank" rel="noopener noreferrer" data-shopify-email>
                  {M.ouvrirShopifyEmail}<span className="masque"> {M.nouvelOnglet}</span>
                </a>
              </p>
            )}
            <p className="secondaire marge-nulle">{M.groupeAbsentShopify} {M.rienNePart}</p>
          </>
        )}
      </Etape>
      <Etape n={4} titre={M.etapeResultat} etat={vide !== null ? 'attente' : undefined}>
        {vide !== null ? <p className="secondaire marge-nulle">{M.rienTantQueVide}</p> : (
          <>
            <p className="em-phrase" data-resultat-shopify>{M.resultatShopify}</p>
            {lien !== null && <p className="em-action"><a className="em-lien" href={lien} target="_blank" rel="noopener noreferrer" data-rapports-shopify>{M.voirRapports}<span className="masque"> {M.nouvelOnglet}</span></a></p>}
          </>
        )}
      </Etape>
    </>
  );
}

function SuiteAttente() {
  return (
    <>
      <Etape n={2} titre={M.etapeQui} etat="attente"><div className="squelette em-squelette" aria-busy="true" aria-label="Lecture du groupe" /></Etape>
      <Etape n={3} titre={M.etapeShopify} etat="attente"><p className="secondaire marge-nulle">{M.apercuShopify}</p></Etape>
      <Etape n={4} titre={M.etapeResultat} etat="attente"><p className="secondaire marge-nulle">{M.apercuResultat}</p></Etape>
    </>
  );
}

// Compte du groupe à l'étape 1 (« À relancer : 96 clientes ») : le total de la lecture partagée, même compte que la page Clientes
// (compterSegment, mêmes conditions).
async function CompteGroupe({ g, role, comptes }: { g: Groupe; role: Role; comptes: Promise<Lecture<ConsentementSegment>> }) {
  const l = await comptes;
  if (l.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={l} role={role} />;
  return (
    <p className="em-phrase" data-compte={l.valeur.total}>
      <span className="em-phrase-forte">{nomGroupe(g)}{'\u00a0'}: {clientes(l.valeur.total)}.</span>{' '}
      <span className="secondaire">{majusculeInitiale(definitionGroupe(g))}.</span>{' '}
      {l.valeur.total > 0 && !estGroupeProduit(g) && <Link href={hrefClientesDuGroupe(g)}>Voir ces clientes</Link>}
      {l.valeur.total === 0 && g.segment === 'pros' && <span className="secondaire" data-etiquette-a-confirmer>{M.etiquetteAConfirmer}.</span>}
    </p>
  );
}

// Angle de message du groupe (une suggestion à valider, jamais du texte envoyé) et rappel des groupes qui se recoupent.
function AngleEtChevauchement({ g }: { g: Groupe }) {
  const angle = ANGLES_GROUPES_EMAIL[g.cle];
  return (
    <>
      {angle !== undefined && <p className="secondaire marge-nulle" data-angle><strong>{M.angleTitre}</strong>{'\u00a0'}: {angle}.</p>}
      <p className="secondaire marge-nulle" data-chevauchement>{M.chevauchement}</p>
    </>
  );
}

// Paniers abandonnés (proposition n° 9, compte seul) : un nombre sur 30 jours, sans liste ni bouton « Préparer un e-mail ». « Au moins » si Shopify
// plafonne le compte ; lecture en échec : « indisponible », jamais 0. Montrée avant le choix d'un groupe, à côté de la liste des groupes.
async function CartePaniers({ role }: { role: Role }) {
  const l = await lirePaniersPartages();
  return (
    <section className="carte em-paniers" aria-labelledby="titre-paniers" data-paniers={l.etat === 'ok' ? l.valeur.nombre : 'indisponible'}>
      <h2 className="em-titre" id="titre-paniers">{M.paniersTitre}</h2>
      {l.etat === 'ok' ? (
        <p className="em-phrase">
          <span className="em-phrase-forte">{l.valeur.exact ? '' : 'Au moins '}{l.valeur.nombre.toLocaleString('fr-FR')} panier{l.valeur.nombre > 1 ? 's' : ''}</span>{' '}
          <span className="secondaire">sur les {l.valeur.jours} derniers jours.</span>
        </p>
      ) : <SourceIndisponible source="Shopify" lecture={l} role={role} />}
      <p className="secondaire marge-nulle">{M.paniersPhrase}</p>
    </section>
  );
}

export default async function EmailsClientes({ searchParams }: { searchParams: Promise<Parametres> }) {
  const p = await searchParams;
  const role: Role = (await roleCourant()) ?? 'equipe';
  const g = lireGroupe(p);
  const refuse = groupeRefuse(p);
  const comptes = g === null ? null : lireConsentementGroupe(g);
  return (
    <>
      <EnTete titre={M.titre} phrase={M.phrase} />
      <OngletsEmails actif="groupe" />
      <ol className="em-etapes carte" aria-label="Étapes">
        <Etape n={1} titre={M.etapeGroupe}>
          <ChoixGroupe g={g} />
          {refuse ? <p className="em-refus marge-nulle" role="status" data-groupe-refuse>{M.groupeHorsListe}</p> : g === null ? <p className="secondaire marge-nulle">{M.sansGroupe}</p> : (
            <>
              <Suspense fallback={<div className="squelette em-squelette" aria-busy="true" aria-label="Lecture du groupe" />}><CompteGroupe g={g} role={role} comptes={comptes!} /></Suspense>
              <AngleEtChevauchement g={g} />
            </>
          )}
        </Etape>
        {g === null ? (
          <>
            <Etape n={2} titre={M.etapeQui} etat="attente"><p className="secondaire marge-nulle">{M.apercuQui}</p></Etape>
            <Etape n={3} titre={M.etapeShopify} etat="attente"><p className="secondaire marge-nulle">{M.apercuShopify}</p></Etape>
            <Etape n={4} titre={M.etapeResultat} etat="attente"><p className="secondaire marge-nulle">{M.apercuResultat}</p></Etape>
          </>
        ) : <Suspense fallback={<SuiteAttente />}><Suite g={g} role={role} comptes={comptes!} /></Suspense>}
      </ol>
      {g === null && !refuse && <Suspense fallback={<div className="squelette em-squelette" aria-busy="true" aria-label="Lecture des paniers abandonnés" />}><CartePaniers role={role} /></Suspense>}
    </>
  );
}
