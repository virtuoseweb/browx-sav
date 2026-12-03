// Marketing, onglet Listes (lot M1, Simon, 2026-11-24 : « campagne marketing avec des listes pré établies pertinentes pour augmenter les ventes de
// Brow.X dans un écran différent des clientes SAV »). Pour chaque liste préétablie : le critère en clair, le nombre de clientes de la liste (Shopify),
// ses abonnées aux e-mails, et le nombre joignable après exclusions (consentement relu, désinscription, demande SAV en cours, fréquence, adresse).
// Chaque liste est lue à part, sous Suspense (une liste lente n'attend pas les autres), gardée cinq minutes. `?liste=<code>` : exclusions par raison.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { base } from '../../../lib/base.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { EnTete, EtatVide, Section, Vide } from '../../../lib/affichage.tsx';
import { RAISONS_EN_CLAIR, apercuDeListe, reglagesMarketing, urlPubliqueMarketing } from '../../../lib/marketing.ts';
import type { ReglagesCourants } from '../../../lib/marketing.ts';
import { LISTES_MARKETING, PLAFOND_DESTINATAIRES, listeDeCode } from '../../../../connectors/shopify-marketing.ts';
import type { ListeMarketing } from '../../../../connectors/shopify-marketing.ts';
import { RAISONS_MARKETING } from '../../../../store/marketing.ts';
import { joursPourQuota } from '../../../../core/marketing.ts';
import { EtatModule, Onglets } from './commun.tsx';
import '../campagnes/campagnes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Marketing · SAV Brow.X' };

const fr = new Intl.NumberFormat('fr-FR');
const INDISPONIBLE = { non_configure: 'Shopify non configuré', delai: 'Shopify trop lent', refus: 'accès Shopify refusé', erreur: 'Shopify en erreur', quota: 'quota Shopify atteint' } as const;

async function Chiffres({ l, r }: { l: ListeMarketing; r: ReglagesCourants }) {
  const a = await apercuDeListe(base().db, l.code, r.frequenceJours, new Date());
  if (a.etat !== 'ok') {
    return <td data-libelle="Clientes" data-rang="1" colSpan={3} className="secondaire" data-indisponible={a.raison}>{INDISPONIBLE[a.raison]}</td>;
  }
  const v = a.valeur;
  return (
    <>
      <td data-libelle="Clientes" data-rang="1" className="nombre" data-clientes={v.totalListe}>{fr.format(v.totalListe)}</td>
      <td data-libelle="Abonnées" data-rang="2" className="nombre" data-abonnees={v.abonnees}>{fr.format(v.abonnees)}{v.partiel ? <span className="secondaire" title={`lues : ${v.lues}`}> (lues : {fr.format(v.lues)})</span> : null}</td>
      <td data-libelle="Joignables" data-rang="1" className="nombre fort" data-joignables={v.joignables}>{fr.format(v.joignables)}</td>
    </>
  );
}

const attente = (
  <>
    <td data-libelle="Clientes" data-rang="1" className="nombre secondaire" aria-busy="true">…</td>
    <td data-libelle="Abonnées" data-rang="2" className="nombre secondaire" aria-busy="true">…</td>
    <td data-libelle="Joignables" data-rang="1" className="nombre secondaire" aria-busy="true">…</td>
  </>
);

async function Detail({ l, r }: { l: ListeMarketing; r: ReglagesCourants }) {
  const a = await apercuDeListe(base().db, l.code, r.frequenceJours, new Date());
  if (a.etat !== 'ok') return <EtatVide variante="ligne">{INDISPONIBLE[a.raison]} : la liste n’a pas pu être lue.</EtatVide>;
  const v = a.valeur;
  return (
    <>
      <dl className="paires-ligne carte" aria-label={`Exclusions de la liste ${l.nom}`}>
        <div><dt>Clientes de la liste</dt><dd className="code">{fr.format(v.totalListe)}</dd></div>
        {RAISONS_MARKETING.map((k) => (
          <div key={k} data-exclu={k}><dt>Exclues · {RAISONS_EN_CLAIR[k]!.toLowerCase()}</dt><dd className="code">{fr.format(v.exclusions[k])}</dd></div>
        ))}
        <div><dt>Joignables</dt><dd className="code fort">{fr.format(v.joignables)}</dd></div>
        <div><dt>Jours au quota actuel</dt><dd className="code">{joursPourQuota(v.joignables, r.quota)}</dd></div>
      </dl>
      {v.partiel && <p className="cp-alerte" role="note">Plus de {fr.format(PLAFOND_DESTINATAIRES)} abonnées : seules les {fr.format(PLAFOND_DESTINATAIRES)} qui ont le plus dépensé sont lues et comptées.</p>}
    </>
  );
}

export default async function Marketing({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigerAdmin(); // réservé à l'administration (lib/role.ts) ; module coupé : introuvable (layout et ci-dessous)
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  const q = await searchParams;
  const choisie = typeof q.liste === 'string' ? listeDeCode(q.liste) : null;
  return (
    <>
      <EnTete
        titre="Marketing"
        phrase="Des listes de clientes abonnées aux e-mails, à part des demandes du SAV. Chaque e-mail est écrit par vous ; le service ne l’envoie qu’aux clientes joignables, au plus le quota du jour."
        marqueurs={<EtatModule r={r} urlPublique={urlPubliqueMarketing()} />}
      />
      <Onglets courant="listes" />
      <Section titre={`${LISTES_MARKETING.length} listes préétablies`} id="titre-listes">
        <div className="tableau-cadre">
          <table className="empilable compacte">
            <caption className="masque">Listes préétablies, critère, clientes, abonnées et joignables</caption>
            <thead><tr><th>Liste</th><th>Critère</th><th className="nombre">Clientes</th><th className="nombre">Abonnées</th><th className="nombre">Joignables</th><th>Campagne</th></tr></thead>
            <tbody>
              {LISTES_MARKETING.map((l) => (
                <tr key={l.code} data-liste={l.code}>
                  <td data-libelle="Liste" data-rang="1" className="td-souple">
                    <Link href={`/marketing?liste=${l.code}`} className="fort">{l.nom}</Link>
                    <span className="secondaire"> · {l.but}</span>
                  </td>
                  {/* Rang 3 : une phrase longue passe à la ligne dans la carte compacte (601 à 1099 px), jamais au-delà de la carte. */}
                  <td data-libelle="Critère" data-rang="3" className="secondaire">{l.critere}</td>
                  <Suspense fallback={attente}><Chiffres l={l} r={r} /></Suspense>
                  <td data-libelle="Campagne" data-rang="2"><Link href={`/marketing/campagnes/nouvelle?liste=${l.code}`} className="bouton bouton-secondaire">Préparer</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="secondaire marge-nulle">
          Joignables : abonnées dont le consentement Shopify est relu, sans désinscription chez nous, sans demande SAV en cours, sans e-mail marketing depuis {r.frequenceJours} jours, avec une adresse valide.
          Les exclusions sont refaites au moment de chaque envoi.
        </p>
      </Section>
      {choisie !== null && (
        <Section titre={`Exclusions · ${choisie.nom}`} id="titre-exclusions">
          <Suspense fallback={<Vide>Lecture de la liste…</Vide>}><Detail l={choisie} r={r} /></Suspense>
        </Section>
      )}
    </>
  );
}
