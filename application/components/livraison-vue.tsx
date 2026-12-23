// Livraison et suivi d'une commande (Lot A, 2026-11-15), partie présentation (sans lecture, testée par lib/livraison.spec.ts) ; la lecture est dans
// livraison-suivi.tsx. Un seul composant serveur, posé sur la page commande et dans le panneau « Ce que j'ai vérifié »
// d'une demande. Shopify est lu en direct (adresse de livraison ou point relais, facturation si elle diffère, contact, suivi des expéditions) et
// l'état des colis vient de la base (Futurlog, tel que le dernier passage l'a vu). Noms, adresses et téléphones ne vivent que le temps du rendu.
//
// Un lien de suivi n'est cliquable que s'il vient de Shopify et passe la règle unique de core/route/lien-suivi.ts (liste fermée de domaines) :
// sinon le n° s'écrit en texte, jamais une adresse fabriquée. Le lien s'ouvre dans un nouvel onglet (rel noopener noreferrer).
// Rôle equipe : transporteur en clair, aucun code Shopify ; administration : le code du mode de livraison et du transporteur en infobulle.
import type { ReactNode } from 'react';
import type { AdresseShopify, LivraisonShopify } from '../../connectors/shopify.ts';
import type { LigneEtatFuturlog } from '../../store/etats-futurlog.ts';
import { Vide } from '../lib/affichage.tsx';
import { dateCourte, dateLue, minusculeInitialeSure } from '../lib/fiche-cliente.ts';
import { adresseEnLignes, lienSuiviAffichable, transporteurShopifyAffichable } from '../lib/livraison.ts';
import type { Role } from '../lib/role.ts';
import { ETAT_EXPEDITION_SHOPIFY, LIVRAISON, transporteurEquipe } from '../lib/vocabulaire-equipe.ts';

const Adresse = ({ a }: { a: AdresseShopify }) => {
  const lignes = adresseEnLignes(a);
  return lignes.length === 0 ? <Vide>{LIVRAISON.nonIndiquee}</Vide> : <ul className="adresses">{lignes.map((l, i) => <li key={i}>{l}</li>)}</ul>;
};

function jour(iso: string | null, maintenant: Date): string | null {
  const d = dateLue(iso);
  return d === null ? null : dateCourte(d, maintenant);
}

function Suivi({ l, role, maintenant }: { l: LivraisonShopify; role: Role; maintenant: Date }) {
  if (l.expeditions.length === 0) return <span className="secondaire" data-suivi-shopify="aucun">{LIVRAISON.aucunSuivi}</span>;
  return (
    <ul className="colis" data-suivi-shopify="oui">
      {l.expeditions.flatMap((e, i) => {
        const etat = e.etat === null ? null : (ETAT_EXPEDITION_SHOPIFY[e.etat] ?? LIVRAISON.etatInconnu);
        const date = jour(e.livreeLe ?? e.creeeLe, maintenant);
        const suivis = e.suivis.length === 0 ? [{ transporteur: null, numero: null, url: null }] : e.suivis;
        return suivis.map((s, j) => {
          const lien = lienSuiviAffichable(s);
          return (
            <li key={`${i}-${j}`}>
              {transporteurShopifyAffichable(s.transporteur) !== null && <span className="fort">{transporteurShopifyAffichable(s.transporteur)}</span>}
              {etat && <span>{etat}</span>}
              {date && <span className="secondaire">{e.livreeLe ? LIVRAISON.livreeLe : LIVRAISON.leDate} {date}</span>}
              {s.numero && <span className="secondaire">{LIVRAISON.numeroSuivi} <span className="code">{s.numero}</span></span>}
              {lien && <a href={lien} target="_blank" rel="noopener noreferrer" data-lien-suivi>{LIVRAISON.suivreColis}</a>}
              {role === 'admin' && e.statut && <span className="code secondaire">{e.statut}</span>}
            </li>
          );
        });
      })}
    </ul>
  );
}

function ColisFuturlog({ l, role, maintenant }: { l: LigneEtatFuturlog | undefined; role: Role; maintenant: Date }) {
  const colis = l?.expeditions.flatMap((e) => e.colis) ?? [];
  if (colis.length === 0) return <span className="secondaire" data-colis-futurlog="aucun">{LIVRAISON.aucunColis}</span>;
  return (
    <ul className="colis" data-colis-futurlog="oui">
      {l?.renvoi !== undefined && <li data-renvoi={l.renvoi}><span className="fort">{LIVRAISON.renvoi} {l.renvoi}</span></li>}
      {colis.map((c, i) => {
        const envoi = jour(c.dateExpedition, maintenant);
        return (
          <li key={i} data-transporteur={transporteurEquipe(c.transporteur)}>
            <span className="fort" title={role === 'admin' && c.transporteur ? `code ${c.transporteur}` : undefined}>{transporteurEquipe(c.transporteur)}</span>
            <span>{c.etat ? minusculeInitialeSure(c.etat) : LIVRAISON.etatInconnu}</span>
            {envoi && <span className="secondaire">{LIVRAISON.expedieLe} {envoi}</span>}
            {c.numeroSuivi && <span className="secondaire">{LIVRAISON.numeroSuivi} <span className="code">{c.numeroSuivi}</span></span>}
          </li>
        );
      })}
    </ul>
  );
}

function Paire({ titre, children, ...attrs }: { titre: string; children: ReactNode; 'data-point-relais'?: string; 'data-adresse-livraison'?: string; 'data-facturation'?: string }) {
  return <div {...attrs}><dt>{titre}</dt><dd>{children}</dd></div>;
}

export function LivraisonVue({ l, role, maintenant, futurlog }: { l: LivraisonShopify; role: Role; maintenant: Date; futurlog: { lue: boolean; ligne: LigneEtatFuturlog | undefined } | null }) {
  const modes = l.modes.flatMap((m) => (m.titre === null ? [] : [m]));
  const relais = l.pointRelais;
  return (
    <div className="carte" data-source="livraison">
      <dl className="paires-ligne">
        <Paire titre={LIVRAISON.mode}>
          {modes.length === 0 ? <Vide>{LIVRAISON.modeInconnu}</Vide> : modes.map((m, i) => (
            <span key={i} title={role === 'admin' ? [m.code, m.source].filter(Boolean).join(' · ') || undefined : undefined}>{i > 0 && ', '}{m.titre}</span>
          ))}
        </Paire>
        {relais !== null ? (
          <Paire titre={LIVRAISON.pointRelais} data-point-relais={relais.indice}>
            <span className="fort">{relais.nom ?? LIVRAISON.pointRelaisSansNom}</span>
            <Adresse a={{ ...relais.adresse, societe: null, destinataire: null, telephone: null }} />
          </Paire>
        ) : (
          <Paire titre={LIVRAISON.adresse} data-adresse-livraison="oui">
            {l.adresse === null ? <Vide>{LIVRAISON.aucuneAdresse}</Vide> : <Adresse a={l.adresse} />}
          </Paire>
        )}
        {relais !== null && relais.adresse.destinataire !== null && <Paire titre={LIVRAISON.pour}>{relais.adresse.destinataire}</Paire>}
        {l.facturation !== null && <Paire titre={LIVRAISON.facturation} data-facturation="differente"><Adresse a={l.facturation} /></Paire>}
        <Paire titre={LIVRAISON.contact}>
          {l.email === null && l.telephone === null ? <Vide>{LIVRAISON.aucunContact}</Vide> : (
            <ul className="adresses">
              {l.email !== null && <li>{LIVRAISON.email} : <span className="code">{l.email}</span></li>}
              {l.telephone !== null && <li>{LIVRAISON.telephone} : <span className="code">{l.telephone}</span></li>}
            </ul>
          )}
        </Paire>
        <Paire titre={LIVRAISON.suiviShopify}><Suivi l={l} role={role} maintenant={maintenant} /></Paire>
        {futurlog !== null && (
          <Paire titre={LIVRAISON.suiviFuturlog}>
            {futurlog.lue ? <ColisFuturlog l={futurlog.ligne} role={role} maintenant={maintenant} /> : <span className="secondaire">{LIVRAISON.futurlogIllisible}</span>}
          </Paire>
        )}
      </dl>
    </div>
  );
}

