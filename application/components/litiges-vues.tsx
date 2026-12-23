// Vues de l'écran « Litiges Futurlog » (LITIGES-FUTURLOG-1222) : composants serveur, aucune lecture ici. Formulaires HTML natifs (utilisables au
// clavier, cibles de 44 px au téléphone par les classes communes). Le seul geste hors du serveur est « Copier le texte » : rien n'est envoyé.
import Link from 'next/link';
import { dateParis, Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/libelles.ts';
import { adresseShopify } from '../lib/business.ts';
import { FAMILLE_GROUPE } from '../lib/demandes-etat.ts';
import { sujetAffiche } from '../lib/demandes.ts';
import { PAR_PAGE } from '../lib/demandes-base.ts';
import type { DemandeLitige, TicketSuivi } from '../lib/litiges-suivi-base.ts';
import { adresseTicketFuturlog } from '../app/(app)/dossiers/[id]/liens-directs.tsx';
import { CAUSES_LITIGE, TRANSITIONS_LITIGE, totauxLitiges } from '../../core/litiges.ts';
import type { CauseLitige, EtatLitige, Proposition } from '../../core/litiges.ts';
import type { LitigeLu } from '../../store/litiges.ts';
import { BOUTONS_ETAT, CAUSES, ETATS, LITIGES, euros } from '../lib/vocabulaire-litiges.ts';
import { Copier } from '../app/(app)/marketing/contenu/copier.tsx';
import { BoutonAction } from './conversation-client.tsx';

type Action = (f: FormData) => void | Promise<void>;
export interface ActionsLitiges { ajouter: Action; ecarter: Action; changer: Action; corriger: Action; noter: Action }

const jour = (d: Date): string => dateParis(d).split(' ')[0]!; // le jour suffit ici : aucune heure
const enSaisie = (centimes: number | null): string => (centimes === null ? '' : euros(centimes).replace(' €', ''));

export function ChoixCause({ defaut }: { defaut: CauseLitige }) {
  return (
    <label className="champ-etiquete">
      <span>{LITIGES.cause}</span>
      <select name="cause" className="champ" defaultValue={defaut}>
        {CAUSES_LITIGE.map((c) => <option key={c} value={c}>{CAUSES[c]}</option>)}
      </select>
    </label>
  );
}

export function TotauxLitiges({ litiges }: { litiges: readonly LitigeLu[] }) {
  const t = totauxLitiges(litiges);
  const cartes: [string, string, string][] = [
    ['a_reclamer', LITIGES.totaux.aReclamer, euros(t.aReclamerCentimes)],
    ['reclame', LITIGES.totaux.reclame, euros(t.reclameCentimes)],
    ['regle', LITIGES.totaux.regle, euros(t.regleCentimes)],
  ];
  return (
    <div className="pile">
      <div className="cartes">
        {cartes.map(([cle, libelle, v]) => (
          <div key={cle} className="carte" data-total={cle}><p className="carte-libelle">{libelle}</p><p className="valeur marge-nulle">{v}</p></div>
        ))}
      </div>
      {t.sansMontant > 0 && <p className="caption secondaire marge-nulle" data-sans-montant={t.sansMontant}>{LITIGES.sansMontant(t.sansMontant)}</p>}
    </div>
  );
}

const A_VERIFIER_VISIBLES = 10;

function LigneProposition({ p, actions }: { p: Proposition; actions: ActionsLitiges }) {
  const cout = [p.rembourse ? (p.montantCentimes === null ? LITIGES.rembourse : LITIGES.rembourseDe(euros(p.montantCentimes))) : null, p.renvoye ? LITIGES.renvoye : null];
  return (
    <li className="carte pile" data-proposition={p.commande}>
      <p className="marge-nulle">
        <strong>{p.commande}</strong>
        <span className="secondaire"> · {[...cout, p.ticket === null ? null : LITIGES.ticketDe(p.ticket), LITIGES.reclamationDu(jour(p.le))].filter((x) => x !== null).join(' · ')}</span>
        {p.dossierId !== null && <> · <Link href={`/dossiers/${p.dossierId}`}>{LITIGES.voirDemande}</Link></>}
      </p>
      <div className="rangee rangee-haut">
        <details>
          <summary className="bouton bouton-principal">{LITIGES.ajouter}</summary>
          <form action={actions.ajouter} className="formulaire">
            <input type="hidden" name="commande" value={p.commande} />
            <ChoixCause defaut={p.cause} />
            <label className="champ-etiquete">
              <span>{LITIGES.montant}</span>
              <input name="montant" className="champ" inputMode="decimal" autoComplete="off" defaultValue={enSaisie(p.montantCentimes)} />
            </label>
            <BoutonAction className="bouton bouton-principal" attributs={{ 'data-ajouter-litige': p.commande }}>{LITIGES.noterEnvoyer}</BoutonAction>
          </form>
        </details>
        <form action={actions.ecarter}>
          <input type="hidden" name="commande" value={p.commande} />
          <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-ecarter-litige': p.commande }}>{LITIGES.ecarter}</BoutonAction>
        </form>
      </div>
    </li>
  );
}

export function ListePropositions({ candidats, actions }: { candidats: readonly Proposition[] | null; actions: ActionsLitiges }) {
  const suite = (candidats ?? []).slice(A_VERIFIER_VISIBLES);
  return (
    <section className="section" aria-labelledby="titre-a-verifier" data-litiges="a_verifier">
      <h2 id="titre-a-verifier" className="display-sm">{LITIGES.aVerifier}{candidats !== null && candidats.length > 0 ? ` (${candidats.length})` : ''}</h2>
      {candidats === null ? <p className="message-etat etat-attention" role="status">{LITIGES.propositionsIllisibles}</p>
        : candidats.length === 0 ? <p className="secondaire" data-vide>{LITIGES.videAVerifier}</p> : (
          <>
            <p className="caption secondaire marge-nulle">{LITIGES.aideAVerifier}</p>
            <ul className="dm-messages">{candidats.slice(0, A_VERIFIER_VISIBLES).map((p) => <LigneProposition key={p.commande} p={p} actions={actions} />)}</ul>
            {suite.length > 0 && (
              <details>
                <summary className="bouton bouton-secondaire">{LITIGES.voirAutres(suite.length)}</summary>
                <ul className="dm-messages">{suite.map((p) => <LigneProposition key={p.commande} p={p} actions={actions} />)}</ul>
              </details>
            )}
          </>
        )}
    </section>
  );
}

function BoutonEtat({ l, vers, changer }: { l: LitigeLu; vers: Exclude<EtatLitige, 'a_reclamer'>; changer: Action }) {
  const caches = (
    <>
      <input type="hidden" name="id" value={l.id} />
      <input type="hidden" name="attendu" value={l.etat} />
      <input type="hidden" name="vers" value={vers} />
    </>
  );
  // « Réglé » demande d'abord le montant reçu.
  if (vers === 'regle') {
    return (
      <details>
        <summary className="bouton bouton-principal">{BOUTONS_ETAT.regle}</summary>
        <form action={changer} className="formulaire">
          {caches}
          <label className="champ-etiquete">
            <span>{LITIGES.montantRegle}</span>
            <input name="montant_regle" className="champ" inputMode="decimal" autoComplete="off" required defaultValue={enSaisie(l.montantCentimes)} />
          </label>
          <BoutonAction className="bouton bouton-principal" attributs={{ 'data-etat-litige': vers }}>{LITIGES.enregistrer}</BoutonAction>
        </form>
      </details>
    );
  }
  return (
    <form action={changer}>
      {caches}
      <BoutonAction className={`bouton ${vers === 'reclame' || vers === 'accepte' ? 'bouton-principal' : 'bouton-secondaire'}`} attributs={{ 'data-etat-litige': vers }}>{BOUTONS_ETAT[vers]}</BoutonAction>
    </form>
  );
}

function GestesLitige({ l, actions }: { l: LitigeLu; actions: ActionsLitiges }) {
  const boutons = TRANSITIONS_LITIGE[l.etat].filter((v): v is Exclude<EtatLitige, 'a_reclamer'> => v !== 'a_reclamer');
  return (
    <div className="rangee rangee-haut">
      {boutons.map((v) => <BoutonEtat key={v} l={l} vers={v} changer={actions.changer} />)}
      {l.etat !== 'regle' && (
        <details>
          <summary className="bouton bouton-secondaire">{LITIGES.corriger}</summary>
          <form action={actions.corriger} className="formulaire">
            <input type="hidden" name="id" value={l.id} />
            <input type="hidden" name="attendu" value={l.etat} />
            <label className="champ-etiquete">
              <span>{LITIGES.montant}</span>
              <input name="montant" className="champ" inputMode="decimal" autoComplete="off" defaultValue={enSaisie(l.montantCentimes)} />
            </label>
            <label className="champ-etiquete">
              <span>{LITIGES.ticket}</span>
              <input name="ticket" className="champ" inputMode="numeric" autoComplete="off" pattern="[0-9]{1,12}" defaultValue={l.ticketFuturlog ?? ''} />
            </label>
            <BoutonAction className="bouton bouton-secondaire">{LITIGES.enregistrer}</BoutonAction>
          </form>
        </details>
      )}
    </div>
  );
}

const montants = (l: LitigeLu): (string | null)[] =>
  [l.montantCentimes === null ? LITIGES.montantInconnu : euros(l.montantCentimes), l.montantRegleCentimes === null ? null : LITIGES.recu(euros(l.montantRegleCentimes))];

function LigneLitige({ l, actions }: { l: LitigeLu; actions: ActionsLitiges }) {
  const date = l.closLe !== null ? LITIGES.closLe(jour(l.closLe)) : l.reclameLe !== null ? LITIGES.reclameLe(jour(l.reclameLe)) : LITIGES.noteLe(jour(l.creeLe));
  return (
    <li className="carte" data-litige={l.id} data-etat={l.etat}>
      <p className="marge-nulle"><strong>{l.commande}</strong><span className="secondaire"> · {CAUSES[l.cause]} · {ETATS[l.etat]}</span></p>
      <p className="marge-nulle secondaire">
        {[...montants(l), l.ticketFuturlog === null ? null : LITIGES.ticketDe(l.ticketFuturlog), date].filter((x) => x !== null).join(' · ')}
      </p>
      {l.dossierId !== null && <p className="marge-nulle"><Link href={`/dossiers/${l.dossierId}`}>{LITIGES.voirDemande}</Link></p>}
      <GestesLitige l={l} actions={actions} />
    </li>
  );
}

export function SectionLitiges({ cle, titre, vide, litiges, actions }: { cle: string; titre: string; vide: string; litiges: readonly LitigeLu[]; actions: ActionsLitiges }) {
  const suite = litiges.slice(PAR_PAGE);
  const liste = (l: readonly LitigeLu[]) => <ul className="dm-messages">{l.map((x) => <LigneLitige key={x.id} l={x} actions={actions} />)}</ul>;
  return (
    <section className="section" aria-labelledby={`titre-${cle}`} data-litiges={cle}>
      <h2 id={`titre-${cle}`} className="display-sm">{titre}</h2>
      {litiges.length === 0 ? <p className="secondaire" data-vide>{vide}</p> : liste(litiges.slice(0, PAR_PAGE))}
      {suite.length > 0 && <details><summary className="bouton bouton-secondaire">{LITIGES.plusAutres(suite.length)}</summary>{liste(suite)}</details>}
    </section>
  );
}

const lienExterne = (href: string | null, libelle: string, attribut: Record<string, string>) =>
  href === null ? <strong>{libelle}</strong>
    : <a href={href} target="_blank" rel="noopener noreferrer" className="bouton bouton-secondaire" {...attribut}>{libelle} ↗</a>;

const FAMILLE_TICKET: Record<TicketSuivi['statut'], Famille> = {
  attente_nous: 'etat-attention', en_cours: 'etat-brouillon', attente_futurlog: 'etat-ombre', resolu: 'etat-clos', autre: 'etat-ombre',
};

function LigneTicket({ t, litiges, maintenant, handle, actions }: { t: TicketSuivi; litiges: readonly LitigeLu[] | null; maintenant: Date; handle: string; actions: ActionsLitiges }) {
  const d = t.demande;
  const jours = Math.floor((maintenant.getTime() - t.creeLe.getTime()) / 86_400_000);
  const message = t.dernierMessageLe === null || t.dernierAuteur === null ? LITIGES.aucunMessage : LITIGES.dernierMessage(t.dernierAuteur, dateParis(t.dernierMessageLe));
  return (
    <li className="carte pile" data-ticket={t.ticketFuturlog}>
      <div className="rangee">
        {lienExterne(adresseTicketFuturlog(t.ticketFuturlog), LITIGES.numeroTicket(t.ticketFuturlog), { 'data-lien-futurlog': t.ticketFuturlog })}
        {t.commande === null ? <span className="secondaire">{LITIGES.commandeInconnue}</span>
          : lienExterne(adresseShopify(handle, { type: 'commande_numero', numero: t.commande }), LITIGES.lienCommande(t.commande), { 'data-lien-shopify': t.commande })}
        {d !== null && <Link href={`/dossiers/${d.id}`} className="bouton bouton-secondaire">{LITIGES.voirDemande}</Link>}
      </div>
      <div className="rangee">
        <span data-etat-ticket={t.statut}><Marqueur famille={FAMILLE_TICKET[t.statut]}>{LITIGES.etatTicket[t.statut]}</Marqueur></span>
        <span data-cliente={d === null ? 'aucune' : d.groupe}>
          <Marqueur famille={d === null ? 'etat-ombre' : FAMILLE_GROUPE[d.groupe]}>{LITIGES.cliente[d === null ? 'aucune' : d.groupe]}</Marqueur>
        </span>
      </div>
      <p className="marge-nulle secondaire">{message} · {t.statut === 'resolu' ? LITIGES.majLe(jour(t.majLe)) : LITIGES.ouvertDepuis(jours)}</p>
      {(litiges ?? []).map((l) => (
        <div key={l.id} className="pile" data-litige-ticket={l.id}>
          <p className="marge-nulle"><strong>{CAUSES[l.cause]}</strong><span className="secondaire"> · {[ETATS[l.etat], ...montants(l)].filter((x) => x !== null).join(' · ')}</span></p>
          <GestesLitige l={l} actions={actions} />
        </div>
      ))}
      {litiges !== null && litiges.length === 0 && t.commande !== null && t.statut !== 'resolu' && (
        <details>
          <summary className="bouton bouton-secondaire">{LITIGES.noterCeTicket}</summary>
          <form action={actions.noter} className="formulaire">
            <input type="hidden" name="numero" value={t.ticketFuturlog} />
            <ChoixCause defaut="autre" />
            <label className="champ-etiquete">
              <span>{LITIGES.montant}</span>
              <input name="montant" className="champ" inputMode="decimal" autoComplete="off" />
            </label>
            <BoutonAction className="bouton bouton-principal" attributs={{ 'data-noter-ticket': t.ticketFuturlog }}>{LITIGES.noterEnvoyer}</BoutonAction>
          </form>
        </details>
      )}
    </li>
  );
}

// Le litige noté suit son ticket ; sans ticket noté, la commande, sur la première ligne seulement : un montant n'est jamais montré deux fois.
export function litigesParTicket(tickets: readonly TicketSuivi[], litiges: readonly LitigeLu[]): Map<string, LitigeLu[]> {
  const poses = new Set<number>();
  return new Map(tickets.map((t) => {
    const siens = litiges.filter((l) => l.ticketFuturlog === t.ticketFuturlog || (l.ticketFuturlog === null && l.commande === t.commande && !poses.has(l.id)));
    for (const l of siens) poses.add(l.id);
    return [t.ticketFuturlog, siens];
  }));
}

export function ListeTickets({ tickets, litiges, maintenant, handle, actions, vide }: {
  tickets: readonly TicketSuivi[]; litiges: readonly LitigeLu[] | null; maintenant: Date; handle: string; actions: ActionsLitiges; vide: string;
}) {
  if (tickets.length === 0) return <p className="secondaire" data-vide>{vide}</p>;
  const par = litiges === null ? null : litigesParTicket(tickets, litiges);
  return (
    <ul className="dm-messages" data-tickets>
      {tickets.map((t) => <LigneTicket key={t.ticketFuturlog} t={t} litiges={par === null ? null : par.get(t.ticketFuturlog)!} maintenant={maintenant} handle={handle} actions={actions} />)}
    </ul>
  );
}

export function ListeDemandesLitige({ demandes, noms, handle }: { demandes: readonly DemandeLitige[]; noms: ReadonlyMap<string, string>; handle: string }) {
  if (demandes.length === 0) return <p className="secondaire" data-vide>{LITIGES.videClientes}</p>;
  return (
    <ul className="dm-messages" data-demandes-litige>
      {demandes.map((d) => {
        const nom = d.client === null ? undefined : noms.get(d.client);
        return (
          <li key={d.id} className="carte pile" data-demande={d.id}>
            <p className="marge-nulle"><strong>{[nom, sujetAffiche(d.sujet)].filter((x) => x !== undefined).join(' · ')}</strong><span className="secondaire"> · {LITIGES.demandeDu(jour(d.recuLe))}</span></p>
            <div className="rangee">
              <Link href={`/dossiers/${d.id}`} className="bouton bouton-secondaire">{LITIGES.voirDemande}</Link>
              {d.commande !== null && lienExterne(adresseShopify(handle, { type: 'commande_numero', numero: d.commande }), LITIGES.lienCommande(d.commande), { 'data-lien-shopify': d.commande })}
              <span data-cliente={d.groupe}><Marqueur famille={FAMILLE_GROUPE[d.groupe]}>{LITIGES.cliente[d.groupe]}</Marqueur></span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export const texteAReclamer = (litiges: readonly LitigeLu[]): string => [
  LITIGES.texte.debut,
  ...litiges.map((l) => LITIGES.texte.ligne({ commande: l.commande, cause: CAUSES[l.cause].toLowerCase(), montant: l.montantCentimes === null ? null : euros(l.montantCentimes), ticket: l.ticketFuturlog })),
  '',
  LITIGES.texte.fin,
].join('\n');

export function TexteFuturlog({ litiges }: { litiges: readonly LitigeLu[] }) {
  if (litiges.length === 0) return null;
  const texte = texteAReclamer(litiges);
  return (
    <section className="section" aria-labelledby="titre-texte" data-litiges="texte">
      <h2 id="titre-texte" className="display-sm">{LITIGES.texteTitre}</h2>
      <p className="caption secondaire marge-nulle">{LITIGES.texteAide}</p>
      <div className="formulaire">
        <textarea className="champ zone" readOnly rows={Math.min(litiges.length + 6, 20)} value={texte} aria-label={LITIGES.texteTitre} data-texte-futurlog />
        <Copier texte={texte} libelle={LITIGES.copier} />
      </div>
    </section>
  );
}
