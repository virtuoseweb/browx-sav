// Détails techniques d'une demande (lot U4, docs/ux-equipe.md §3.3) : administration seulement, rendus côté serveur pour elle seule (la page ne
// les appelle pas pour l'équipe : ni le bloc, ni son titre, ni ses formulaires ne partent dans le HTML). Le contenu est celui de l'ancienne page du
// dossier, sans perte : la conversation lue comme un rail (classification A et B, décision, motif, règle, effets, levées des blocages),
// le panneau client et commandes avec l'état Futurlog vu par le passage, la prise de main fil par fil, le marquage décision par décision, les
// messages de retour complets (codes compris) et « Relancer le flux » (passé par la page, où ses textes sont vérifiés par lib/relance-fil.spec.ts).
import { EtiquettePerimetre } from '../../../../components/etiquette-perimetre.tsx';
import { etiquetteFlux } from '../../../../lib/perimetre.ts';
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { EtatDossier, LiensCommandes, empreinteCourte, hrefClient, LienCommande } from '../../../../components/crm.tsx';
import { PiecesJointes } from '../../../../components/pieces-jointes.tsx';
import { LigneTicketPortail } from '../../../../components/ticket-portail.tsx';
import { PanneauRepliable, TexteMessage } from '../../../../components/conversation-client.tsx';
import { Marqueur, Motif, Section, SourceIndisponible, Vide, dateParis } from '../../../../lib/affichage.tsx';
import type { Famille } from '../../../../lib/affichage.tsx';
import { conversation, libelleMessageSeul } from '../../../../lib/conversation.ts';
import type { DecisionLue, Effet, Entree, Etape as EtapeRail, HorsTour, Noeud, Tour } from '../../../../lib/conversation.ts';
import { libelleDepart } from '../../../../lib/envoi-manuel.ts';
import { lireMessageTraitement } from '../../../../lib/filtres.ts';
import { FILS_MAX, boiteSav } from '../../../../lib/lecture-directe.ts';
import type { FilsAffiches, Indisponible, Lecture, MessageAffiche } from '../../../../lib/lecture-directe.ts';
import { ETAT_DOSSIER, REFUS_TRAITEMENT, TYPE_CAMPAGNE, issueCampagne, libelleFlux, libelleIntention, libelleReponse, minusculeInitiale, statut } from '../../../../lib/libelles.ts';
import { MarqueurCategorie } from '../../../../lib/categorie.tsx';
import { DEMANDE } from '../../../../lib/vocabulaire-equipe.ts';
import { categorieDe } from '../../../../../store/categories.ts';
import type { EtatMain, Role } from '../../../../../store/reglages.ts';
import type { DossierResume, ElementChronologie } from '../../../../../store/vue-client.ts';
import { EtatFuturlog } from '../../commandes/etat-futurlog.tsx';
import { annuler } from './commandes-envoi-manuel.ts';
import { lever, leverEnvoi, leverTicket } from './commandes-relance.ts';
import { prendre, rendre } from './commandes-main.ts';
import { rouvrir, traiter } from '../../exceptions/commandes-exceptions.ts';
import type { DonneesDemande } from './vue-equipe.tsx';
import '../../reglages/reglages.css'; // case de confirmation et champ désactivé (rg-case, rg-fieldset), comme la page d'un modèle

// --- Rail de la conversation ---

// Heure du rail : « 07/11 18:24 » (colonne de 96 px) ; la date entière en infobulle et en attribut.
const fmtHeure = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtJour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit' });
const heureCourte = (le: Date): string => fmtHeure.format(le).replace(' ', ' ');
const Heure = ({ le }: { le: Date }) => <time className="heure" dateTime={le.toISOString()} title={dateParis(le)}>{heureCourte(le)}</time>;

// Message lu dans Gmail, avec le fil qui le porte (rattachement d'une réponse envoyée à son envoi).
type MessageFil = MessageAffiche & { filId: string };

// Nœud typé (docs/design.md §7) : toujours accompagné d'un libellé écrit, la forme ne porte jamais l'information seule.
function Etape({ noeud, le, effet = false, id, children, ...data }: { noeud: Noeud; le?: Date; effet?: boolean; id?: string; children: ReactNode; [k: `data-${string}`]: string | number }) {
  return (
    <li className={`etape${effet ? ' etape-effet' : ''}`} data-noeud={noeud} id={id} {...data}>
      {le ? <Heure le={le} /> : <span className="heure" aria-hidden="true" />}
      <span className="noeud" aria-hidden="true" />
      <div className="etape-corps">{children}</div>
    </li>
  );
}
const noeudDe = (f: Famille, sinon: Noeud): Noeud => (f === 'etat-echec' ? 'echec' : sinon);

// État de la lecture Gmail, commun à tous les nœuds « message » : en attente (squelette), indisponible (marqueur), ou lue.
type Gmail = { etat: 'attente' } | { etat: 'indisponible'; lecture: Indisponible } | { etat: 'ok'; lus: FilsAffiches; boite: string | null };

function Corps({ m, nous, lien }: { m: MessageAffiche; nous: boolean; lien?: { dossierId: number; filId: string } }) {
  return (
    <div className="carte corps-message" data-message={m.id}>
      <div className="corps-tete">
        <span className="fort">{nous ? 'Boîte SAV' : m.de}</span>
        <time className="code secondaire" dateTime={new Date(m.date).toISOString()}>{dateParis(m.date)}</time>
        {m.brouillon && <Marqueur famille="etat-brouillon">brouillon</Marqueur>}
        {m.piecesJointes && <Marqueur famille="etat-ombre">pièce jointe</Marqueur>}
      </div>
      {m.objet && <span className="secondaire">{m.objet}</span>}
      <TexteMessage texte={m.texte} id={`texte-${m.id}`} />
      {lien && <PiecesJointes dossierId={lien.dossierId} filId={lien.filId} messageId={m.id} pieces={m.pieces} />}
    </div>
  );
}

// Corps d'une réponse envoyée (notre message lu dans Gmail), rattaché à son envoi : replié, il ne répète pas la conversation.
function ReponseEnvoyee({ m }: { m: MessageAffiche }) {
  return (
    <details className="reponse-envoyee" data-reponse={m.id}>
      <summary><span className="fort">Réponse envoyée</span>{m.objet && <span className="secondaire"> · {m.objet}</span>}</summary>
      <Corps m={m} nous />
    </details>
  );
}

// Corps d'un tour : le message s'il est lu ; sinon ce que Gmail en dit, au même endroit (jamais une section à part).
function CorpsDuTour({ t, gmail, dossierId }: { t: Tour<MessageFil>; gmail: Gmail; dossierId: number }) {
  if (t.message !== null) return <Corps m={t.message} nous={false} lien={{ dossierId, filId: t.message.filId }} />;
  if (gmail.etat === 'attente') return <div className="squelette corps-attente" aria-busy="true" aria-label="Lecture du message dans Gmail" />;
  if (gmail.etat === 'indisponible') {
    return <span className="rangee"><Marqueur famille="etat-attention" titre={gmail.lecture.code ?? undefined}>Gmail indisponible</Marqueur><span className="secondaire">corps du message non lu</span></span>;
  }
  const manquant = gmail.lus.manquants.find((x) => x.id === t.filId);
  if (manquant) return <Marqueur famille="etat-attention" titre={manquant.code ?? undefined}>fil illisible dans Gmail</Marqueur>;
  if (!gmail.lus.fils.some((f) => f.id === t.filId)) return <Vide>fil non lu : au plus {FILS_MAX} fils lus par dossier</Vide>;
  return <Vide>message absent du fil Gmail</Vide>;
}

function Classe({ d }: { d: DecisionLue }) {
  const nom = (i: string | null) => (i === null ? 'aucune' : minusculeInitiale(libelleIntention(i) ?? i));
  const titre = `A : ${d.intentionA ?? 'aucune'} · B : ${d.intentionB ?? 'aucune'}`;
  if (d.intentionA === null && d.intentionB === null) return <span><span className="fort">Classé</span> : <Vide>sans classification</Vide></span>;
  if (d.intentionA === d.intentionB) return <span title={titre}><span className="fort">Classé</span> : {nom(d.intentionA)}, A et B d&apos;accord</span>;
  return (
    <span className="rangee" title={titre}>
      <span><span className="fort">Classé</span> : A {nom(d.intentionA)}, B {nom(d.intentionB)}</span>
      <Marqueur famille="etat-attention">A et B en désaccord</Marqueur>
    </span>
  );
}

// Second rang : le motif et sa règle seulement ; route, modèle et langue en infobulle.
function Decision({ d, relance, etatFil }: { d: DecisionLue; relance: boolean; etatFil: string | null }) {
  const reponse = minusculeInitiale(libelleReponse(d.route, d.codeMessage));
  const titre = [`route ${d.route}`, d.modele && `modèle ${d.modele}`, d.langue && `langue ${d.langue}`].filter(Boolean).join(' · ');
  return (
    <>
      <span className="rangee">
        <span><span className="fort">{relance ? 'Nouvelle décision' : 'Décision'}</span> : <Motif motif={d.motif} />, {reponse}</span>
        {d.urgente && <Marqueur famille="etat-echec">urgente</Marqueur>}
        <MarqueurCategorie categorie={categorieDe({ motif: d.motif, route: d.route, routeAujourdhui: d.routeAujourdhui, codeMessage: d.codeMessage, urgente: d.urgente, intentionA: d.intentionA, intentionB: d.intentionB, etatFil })} />
        {d.routeAujourdhui !== d.route && <Marqueur famille="etat-attention" titre={d.routeAujourdhui}>aujourd&apos;hui : {minusculeInitiale(libelleReponse(d.routeAujourdhui, null))}</Marqueur>}
      </span>
      <span className="code secondaire second-rang" title={titre}>{d.motif} · {d.regle}</span>
    </>
  );
}

// Effet d'une décision : `origine`, l'heure de sa décision quand une relance s'est intercalée ; `message`, notre réponse lue dans Gmail.
function EtapeEffet({ e, enTour, origine = null, message = null, levee }: { e: Effet; enTour: boolean; origine?: Date | null; message?: MessageAffiche | null; levee: { dossierId: number; role: Role } }) {
  const suite = origine && <span className="caption secondaire">suite à la décision du {heureCourte(origine)}</span>;
  if (e.genre === 'ticket') {
    const s = statut('ticket', e.statut);
    return (
      <Etape noeud={noeudDe(s.famille, 'effet')} le={e.le} effet={enTour} data-element={`ticket-${e.id}`}>
        <span className="rangee">
          <span><span className="fort">Ticket Futurlog {e.codeAction}</span> : commande <LienCommande numero={e.commande} className="code" />{e.ticketFuturlog && <>, n°&nbsp;<span className="code">{e.ticketFuturlog}</span></>}</span>
          <Marqueur famille={s.famille} titre={e.detail ?? e.statut}>{s.libelle}</Marqueur>
          {suite}
        </span>
        {/* LEVEE-TICKET-AMBIGU (lot C) : un ticket sans issue sûre compte comme réclamation ouverte tant qu'il n'est pas levé ; levée réservée à l'administration. */}
        {(e.statut === 'ambigu' || e.statut === 'prevu') && (levee.role === 'admin' ? (
          <form action={leverTicket} className="form-ligne formulaire" data-levee-ticket={e.id}>
            <input type="hidden" name="dossier" value={levee.dossierId} />
            <input type="hidden" name="id" value={e.id} />
            <label className="rg-case">
              <input type="checkbox" name="verifie" value="oui" required />
              <span>J&apos;ai vérifié dans MyFuturLog qu&apos;aucun ticket n&apos;existe pour cette commande</span>
            </label>
            <button type="submit" className="bouton bouton-secondaire">Lever la réclamation</button>
          </form>
        ) : <span className="secondaire">réclamation à vérifier : levée réservée à l&apos;administration</span>)}
        {/* Réponses de Futurlog à lire et « Réclamation réglée » : sur la page de la demande, pour toute l'équipe (vue-equipe.tsx ReclamationsAReglerEquipe). */}
      </Etape>
    );
  }
  const s = statut(e.genre, e.statut);
  return (
    <Etape noeud={noeudDe(s.famille, 'effet')} le={e.le} effet={enTour} data-element={`${e.genre}-${e.id}`}>
      <span className="rangee">
        <span><span className="fort">{e.genre === 'envoi' ? 'Réponse' : 'Brouillon'}</span> : modèle <span title={e.modele}>{e.codeMessage}</span></span>
        <Marqueur famille={s.famille} titre={e.detail ?? e.statut}>{s.libelle}</Marqueur>
        {suite}
      </span>
      {message && <ReponseEnvoyee m={message} />}
      {/* Lot L14 : réponse automatique d'issue incertaine (jamais retrouvée par la réconciliation) : le fil et ses frères sont bloqués jusqu'à cette levée. */}
      {e.genre === 'envoi' && e.statut === 'ambigu' && (levee.role === 'admin' ? (
        <form action={leverEnvoi} className="form-ligne formulaire" data-levee-envoi={e.id}>
          <input type="hidden" name="dossier" value={levee.dossierId} />
          <input type="hidden" name="id" value={e.id} />
          <label className="rg-case">
            <input type="checkbox" name="verifie" value="oui" required />
            <span>J&apos;ai vérifié dans Gmail, dans les messages envoyés, que cette réponse n&apos;est pas partie</span>
          </label>
          <button type="submit" className="bouton bouton-secondaire">Lever le blocage</button>
        </form>
      ) : <span className="secondaire">fil bloqué : levée réservée à l&apos;administration</span>)}
    </Etape>
  );
}

// Message reçu de chaque tour : heure Gmail, ou heure de la décision quand Gmail n'est pas lu (« reçu avant »).
type MessagesRecus = Map<string, { recu: Date | null; le: Date }>;

// Actions de l'équipe, alertes, effets sans décision lue : à leur heure dans le tour. Les formulaires Annuler l'envoi et Lever le
// blocage gardent leur action, leurs champs et leurs attributs ; seule leur place change.
function HorsDuTour({ e, message, dossierId, role, recus }: { e: HorsTour; message: MessageAffiche | null; dossierId: number; role: Role; recus: MessagesRecus }) {
  switch (e.genre) {
    case 'envoi':
    case 'brouillon':
    case 'ticket':
      return <EtapeEffet e={e} enTour={false} message={message} levee={{ dossierId, role }} />;
    case 'alerte': {
      const s = statut('alerte', e.type);
      return (
        <Etape noeud="alerte" le={e.le} data-element={`alerte-${e.id}`}>
          <span><span className="fort">Alerte</span> : {minusculeInitiale(s.libelle)}{e.flux && <>, {libelleFlux(e.flux)}</>}</span>
          <span className="code secondaire second-rang">{e.detail}</span>
        </Etape>
      );
    }
    case 'ticket_portail':
      return (
        <Etape noeud="systeme" le={e.le} data-element={`ticket-portail-${e.id}`}>
          <LigneTicketPortail e={e} />
        </Etape>
      );
    case 'campagne': {
      const s = issueCampagne(e.issue);
      return (
        <Etape noeud="humain" le={e.le} data-element={`campagne-${e.id}`}>
          <span className="rangee">
            <span><span className="fort">Campagne <Link href={`/campagnes/${e.id}`}>n°&nbsp;{e.id}</Link></span> : {minusculeInitiale(Object.hasOwn(TYPE_CAMPAGNE, e.type) ? TYPE_CAMPAGNE[e.type as keyof typeof TYPE_CAMPAGNE] : e.type)}</span>
            <Marqueur famille={s.famille} titre={e.issue ?? undefined}>{s.libelle}</Marqueur>
          </span>
          <span className="code secondaire second-rang">{e.auteur} · fil {e.filId}</span>
        </Etape>
      );
    }
    case 'envoi_manuel': {
      const s = statut('envoiManuel', e.statut);
      const r = recus.get(e.messageGmail);
      const repond = r === undefined ? null : r.recu !== null ? `en réponse au message du ${heureCourte(r.recu)}` : `en réponse au message reçu avant le ${heureCourte(r.le)}`;
      const second = [e.auteur, e.annulePar && `annulé par ${e.annulePar}`, `fil ${e.filId}`].filter(Boolean).join(' · ');
      return (
        <Etape noeud={noeudDe(s.famille, 'humain')} le={e.le} id={`envoi-manuel-${e.id}`} data-element={`envoi-manuel-${e.id}`}>
          <span className="rangee">
            <span><span className="fort">Message de l&apos;équipe</span>{repond && <> {repond}</>}</span>
            <Marqueur famille={s.famille} titre={e.detail ? `${e.statut} : ${e.detail}` : e.statut}>{s.libelle}</Marqueur>
          </span>
          <span className="code secondaire second-rang">{second}</span>
          {message && <ReponseEnvoyee m={message} />}
          {e.statut === 'planifie' && (
            <form action={annuler} className="form-ligne">
              <input type="hidden" name="dossier" value={dossierId} />
              <input type="hidden" name="id" value={e.id} />
              <button type="submit" className="bouton bouton-secondaire">Annuler l&apos;envoi</button>
            </form>
          )}
          {/* Lot L7a : issue incertaine, le fil est bloqué (ni réponse automatique, ni nouveau message, ni relance) jusqu'à la réconciliation ou cette levée. */}
          {e.statut === 'ambigu' && (role === 'admin' ? (
            <form action={lever} className="form-ligne formulaire" data-levee={e.id}>
              <input type="hidden" name="dossier" value={dossierId} />
              <input type="hidden" name="id" value={e.id} />
              <label className="rg-case">
                <input type="checkbox" name="verifie" value="oui" required />
                <span>J&apos;ai vérifié dans Gmail que ce message n&apos;est pas parti</span>
              </label>
              <button type="submit" className="bouton bouton-secondaire">Lever le blocage</button>
            </form>
          ) : <span className="secondaire">fil bloqué : levée réservée à l&apos;administration</span>)}
        </Etape>
      );
    }
  }
}

// Message du fil sans décision ni envoi rattaché (brouillon, message écrit dans Gmail) : à sa place dans le temps.
function MessageSeul({ m, boite, dossierId }: { m: MessageFil; boite: string | null; dossierId: number }) {
  const { noeud, libelle } = libelleMessageSeul(m, boite);
  return (
    <Etape noeud={noeud} le={new Date(m.date)} data-element={`message-${m.id}`}>
      <span className="fort">{libelle}</span>
      <Corps m={m} nous={noeud !== 'message'} lien={{ dossierId, filId: m.filId }} />
    </Etape>
  );
}

function EtapeDuRail({ x, ctx }: { x: EtapeRail<MessageFil>; ctx: { gmail: Gmail; boite: string | null; dossierId: number; role: Role; recus: MessagesRecus; etats: Map<string, string | null> } }) {
  if (x.genre === 'decision') {
    return (
      <>
        <Etape noeud="systeme" le={x.le} data-element={`classe-${x.decision.id}`}><Classe d={x.decision} /></Etape>
        <Etape noeud="systeme" data-element={`decision-${x.decision.id}`}><Decision d={x.decision} relance={x.relance} etatFil={ctx.etats.get(x.decision.filId) ?? null} /></Etape>
      </>
    );
  }
  if (x.genre === 'message') return <MessageSeul m={x.message} boite={ctx.boite} dossierId={ctx.dossierId} />;
  const e = x.element;
  if (x.rattache && (e.genre === 'envoi' || e.genre === 'brouillon' || e.genre === 'ticket')) return <EtapeEffet e={e} enTour origine={x.origine} message={x.message} levee={{ dossierId: ctx.dossierId, role: ctx.role }} />;
  return <HorsDuTour e={e} message={x.message} dossierId={ctx.dossierId} role={ctx.role} recus={ctx.recus} />;
}
const cleEtape = (x: EtapeRail<MessageFil>): string => (x.genre === 'decision' ? `d-${x.decision.id}` : x.genre === 'message' ? `m-${x.message.id}` : `${x.element.genre}-${x.element.id}`);

function TourDeConversation({ t, ctx }: { t: Tour<MessageFil>; ctx: Parameters<typeof EtapeDuRail>[0]['ctx'] }) {
  return (
    <li className="tour" data-tour={t.messageGmail}>
      <ol className="tour-etapes">
        <Etape noeud="message" le={t.recu ?? undefined} data-element={`message-${t.messageGmail}`}>
          <span className="rangee"><span className="fort">Message reçu</span><span className="caption secondaire" title={`message ${t.messageGmail}`}>fil&nbsp;{t.filId}</span></span>
          <CorpsDuTour t={t} gmail={ctx.gmail} dossierId={ctx.dossierId} />
        </Etape>
        {t.etapes.map((x) => <EtapeDuRail key={cleEtape(x)} x={x} ctx={ctx} />)}
      </ol>
    </li>
  );
}

// Ce que Gmail n'a pas pu dire : source indisponible et sa raison (les tours n'en portent que le marqueur), ou fils illisibles sans tour.
function EtatGmail({ gmail, tours }: { gmail: Gmail; tours: Tour<MessageFil>[] }) {
  if (gmail.etat === 'indisponible') return <SourceIndisponible source="Gmail" lecture={gmail.lecture} />;
  if (gmail.etat !== 'ok') return null;
  const orphelins = gmail.lus.manquants.filter((x) => !tours.some((t) => t.filId === x.id));
  if (orphelins.length === 0) return null;
  return (
    <p className="rangee marge-nulle" data-source="gmail-manquants">
      <Marqueur famille="etat-attention" titre={orphelins.map((x) => x.code ?? '').filter(Boolean).join(', ') || undefined}>fil{orphelins.length > 1 ? 's' : ''} illisible{orphelins.length > 1 ? 's' : ''} dans Gmail</Marqueur>
      <span className="code secondaire">{orphelins.map((x) => x.id).join(', ')}</span>
    </p>
  );
}

function Conversation({ chronologie, messages, gmail, dossierId, role, etats }: {
  chronologie: ElementChronologie[]; messages: MessageFil[] | null; gmail: Gmail; dossierId: number; role: Role; etats: Map<string, string | null>;
}) {
  const boite = gmail.etat === 'ok' ? gmail.boite : null;
  const entrees: Entree<MessageFil>[] = conversation(chronologie, messages, boite);
  const tours = entrees.filter((e): e is Tour<MessageFil> => e.genre === 'tour');
  const recus: MessagesRecus = new Map(tours.map((t) => [t.messageGmail, { recu: t.recu, le: t.le }]));
  const ctx = { gmail, boite, dossierId, role, recus, etats };
  const nonLus = gmail.etat === 'ok' ? gmail.lus.nonLus : 0;
  return (
    <>
      <ol className="conversation" data-source="base" data-gmail={gmail.etat}>
        {entrees.map((e) => (e.genre === 'tour' ? <TourDeConversation key={`t-${e.messageGmail}`} t={e} ctx={ctx} /> : <EtapeDuRail key={cleEtape(e)} x={e} ctx={ctx} />))}
      </ol>
      <EtatGmail gmail={gmail} tours={tours} />
      {nonLus > 0 && <p className="secondaire marge-nulle">{nonLus} fil{nonLus > 1 ? 's' : ''} non lu{nonLus > 1 ? 's' : ''} : au plus {FILS_MAX} fils lus par dossier.</p>}
    </>
  );
}

const messagesDe = (lus: FilsAffiches): MessageFil[] => lus.fils.flatMap((f) => f.messages.map((m) => ({ ...m, filId: f.id })));

// Une seule lecture Gmail pour tout le dossier, partagée par tous les nœuds ; la conversation se redessine avec les corps.
async function ConversationGmail({ lecture, chronologie, dossierId, role, etats }: {
  lecture: Promise<Lecture<FilsAffiches>>; chronologie: ElementChronologie[]; dossierId: number; role: Role; etats: Map<string, string | null>;
}) {
  const l = await lecture;
  if (l.etat !== 'ok') return <Conversation chronologie={chronologie} messages={null} gmail={{ etat: 'indisponible', lecture: l }} dossierId={dossierId} role={role} etats={etats} />;
  const boite = boiteSav(process.env)?.toLowerCase() ?? null;
  return <Conversation chronologie={chronologie} messages={messagesDe(l.valeur)} gmail={{ etat: 'ok', lus: l.valeur, boite }} dossierId={dossierId} role={role} etats={etats} />;
}


// --- Messages de retour de l'ancienne page (codes compris) ---

const REFUS: Record<string, string> = {
  texte_vide: 'Message vide.', texte_trop_long: 'Message trop long (5 000 caractères au plus).',
  texte_caracteres: 'Message refusé : caractères de contrôle ou invisibles. Retaper le texte.',
  arret_actif: 'Refusé : l\'arrêt général est actif.', envoi_manuel_coupe: 'Refusé : l\'envoi manuel est coupé (Réglages).',
  configuration_absente: 'Refusé : la boîte SAV ou les accès Gmail ne sont pas configurés sur le serveur.',
  dossier_inconnu: 'Refusé : dossier inconnu.', fil_hors_dossier: 'Refusé : ce fil n\'appartient pas au dossier.',
  dossier_sans_demandeur: 'Refusé : le dossier n\'a pas de demandeur identifié.',
  deja_en_attente: 'Refusé : un message est déjà en attente sur ce fil. L\'annuler d\'abord.',
  gmail_indisponible: 'Refusé : Gmail n\'a pas pu être lu. Réessayer.',
  fil_refuse: 'Refusé : le fil a changé ou n\'est plus éligible (nouveau message, rebond, réponse automatique, destinataire). Relire le fil.',
  brouillon_non_cree: 'Le brouillon Gmail n\'a pas pu être créé : rien n\'est envoyé. Réessayer.',
  ligne_changee: 'Refusé : la demande a changé entre-temps.', ligne_inconnue: 'Refusé : demande inconnue.',
  plus_annulable: 'Trop tard : le passage a déjà pris ce message en charge.',
  reponse_automatique_en_attente: 'Refusé : une réponse automatique est planifiée ou d\'issue inconnue sur ce fil. Attendre qu\'elle soit réglée.',
  envoi_manuel_incertain: 'Refusé : un message manuel de ce fil est d\'issue incertaine. Vérifier dans Gmail, puis lever le blocage (administration).',
  // Lot L7a : relance du flux et levée d'un blocage.
  reserve_admin: 'Refusé : réservé aux adresses d\'administration.', confirmation_requise: 'Refusé : la case de confirmation n\'était pas cochée.',
  verification_requise: 'Refusé : cocher la vérification dans Gmail.', plus_ambigu: 'Rien à lever : le message n\'est plus d\'issue incertaine.',
  verification_futurlog: 'Refusé : cocher la vérification dans MyFuturLog.', ticket_plus_ambigu: 'Rien à lever : la réclamation n\'est plus incertaine (ou est en cours d\'envoi depuis moins d\'une heure).',
  verification_reclamation: 'Refusé : cocher « J\'ai lu la réponse de Futurlog et la demande est réglée ».',
  reclamation_plus_ouverte: 'Rien à régler : cette réclamation n\'est plus ouverte (déjà réglée ou levée).',
  reclamation_geste_en_cours: 'Pas encore : le changement d\'adresse ou l\'annulation est en cours. Suivez-le sur sa fiche, la réclamation se règle avec lui.',
  fil_invalide: 'Refusé : identifiant de fil invalide.', jeton_absent: 'Refusé : le serveur n\'a pas de jeton de déclenchement (GITHUB_JETON_DECLENCHEUR).',
  fil_ecarte: 'Refusé : ce fil n\'est pas une demande à décider (rebond, réponse automatique, notre adresse).',
  envoi_automatique_en_attente: 'Refusé : une réponse automatique est planifiée, prévue ou d\'issue inconnue sur ce fil.',
  message_manuel_en_attente: 'Refusé : un message manuel attend sur ce fil.',
  message_manuel_incertain: 'Refusé : un message manuel de ce fil est d\'issue incertaine. Vérifier dans Gmail, puis lever le blocage.',
  ticket_f1_en_cours: 'Refusé : un ticket Futurlog de ce fil est en cours ou d\'issue inconnue.',
  reponse_deja_partie: 'Refusé : notre réponse est déjà partie après le dernier message de la cliente.',
  // Lot L12 : jamais deux réponses au niveau du dossier.
  // Contre-revue L14 : le texte suit la garde. Message manuel : un ticket F1 ne bloque pas ; relance du flux (clé à part, commandes-relance.ts) : il bloque.
  reponse_en_cours_autre_fil: 'Refusé : une réponse est en cours sur un autre fil de ce dossier (envoi automatique ou message de l\'équipe). Attendre qu\'elle soit réglée.',
  relance_reponse_en_cours_autre_fil: 'Refusé : une réponse est en cours sur un autre fil de ce dossier (envoi automatique, message de l\'équipe ou ticket Futurlog). Attendre qu\'elle soit réglée.',
  reponse_deja_partie_autre_fil: 'Refusé : une réponse est déjà partie sur un autre fil de ce dossier après le dernier message de la cliente.',
  // Lot L14 : réponse de l'équipe en préparation dans Gmail sur un autre fil du dossier.
  brouillon_equipe_autre_fil: 'Refusé : un brouillon de l\'équipe attend dans Gmail sur un autre fil de ce dossier. L\'envoyer ou le supprimer d\'abord.',
  // Lot L15 : prendre la main, rendre au service.
  main_fil_invalide: 'Refusé : identifiant de fil invalide.', main_fil_hors_dossier: 'Refusé : ce fil n\'appartient pas au dossier.', main_fil_inconnu: 'Refusé : fil inconnu du service.',
  main_pas_prise_par_equipe: 'Refusé : l\'équipe a répondu dans Gmail, le service ne reprend pas ce fil (il resterait pris par l\'équipe).',
  main_reponse_en_cours: 'Refusé : une réponse est en cours (envoi automatique, message de l\'équipe ou ticket Futurlog) : attendre qu\'elle soit réglée avant de rendre le fil au service.',
  valeur_invalide: 'Refusé : valeur invalide.', auteur_invalide: 'Refusé : adresse de session illisible.',
};
const MAIN: Record<string, string> = {
  prise: 'Vous avez la main : le service n\'agit plus sur ce fil (ses nouveaux messages arrivent en exception « pris par l\'équipe »), ses envois automatiques non partis sont annulés. Journalisé.',
  rendue: 'Fil rendu au service : il décidera de nouveau les prochains messages de la cliente. Journalisé.',
};
// Départ (lot L15, Simon 2026-11-13) : un message de l'équipe part dès que possible, sans fenêtre d'envoi ni âge minimal ; `depart` est calculé par
// l'action (departPrevu : le lancement du passage, environ trois minutes).
const MANUEL = (depart: string | null): Record<string, string> => {
  const quand = libelleDepart(depart);
  const au = quand === null ? 'dès que possible' : `dès ${quand} (heure de Paris)`;
  return {
    planifie: `Message enregistré. Il part au prochain passage, lancé maintenant : ${au}, après relecture du fil.`,
    attente_planifie: `Message enregistré. Il part au prochain passage (le lancement immédiat n'a pas abouti : pas de jeton de déclenchement, ou GitHub n'a pas répondu), le plus tôt possible ensuite.`,
    annule: 'Envoi annulé.',
    leve: 'Blocage levé : le message est noté non parti (journalisé). Le fil peut recevoir un nouveau message ou être relancé.',
    leve_envoi: 'Blocage levé : la réponse automatique est notée non partie (journalisé). Le dossier peut recevoir une réponse.',
    leve_ticket: 'Réclamation levée : elle ne compte plus comme ouverte (journalisé). Rien n\'a été envoyé à Futurlog.',
    reclamation_reglee: 'Réclamation réglée : elle ne compte plus comme ouverte (journalisé) ; la demande se fermera 30 jours après ce clic sans nouveau message. Rien n\'a été envoyé à Futurlog ni à la cliente.',
  };
};

// Contre-revue L14 : un envoi d'issue incertaine (`ambigu`) porté par un AUTRE dossier bloque ce fil ; la levée se fait sur la fiche de ce dossier.
function LiensAmbigus({ ambigus }: { ambigus: number[] }) {
  return (
    <span data-dossiers-ambigus={ambigus.join(' ')}>
      Envoi d&apos;issue incertaine sur {ambigus.length > 1 ? 'les dossiers' : 'le dossier'}{' '}
      {ambigus.map((id, i) => <span key={id}>{i > 0 && ', '}<Link href={`/dossiers/${id}`}>n°&nbsp;{id}</Link></span>)} : le vérifier, puis lever le blocage depuis sa fiche.
    </span>
  );
}

// « Prendre la main » (lot L15) : le service n'agit plus sur le fil ; « Rendre au service » repose l'état d'avant, refusé si une réponse est en cours.
// Ouvert à toute l'équipe : ce qui arrête le service n'est pas réservé. Un fil que l'équipe tient parce qu'elle a répondu dans Gmail reste pris.
function Main({ dossierId, mains }: { dossierId: number; mains: EtatMain[] }) {
  if (mains.length === 0) return null;
  const aPrendre = mains.filter((m) => m.etat !== 'HUMAIN');
  const aRendre = mains.filter((m) => m.priseParEquipe);
  const geste = (action: typeof prendre, fil: string, libelle: string, attribut: string) => (
    <form action={action} className="form-ligne" data-main={attribut}>
      <input type="hidden" name="dossier" value={dossierId} />
      <input type="hidden" name="fil" value={fil} />
      <button type="submit" className="bouton bouton-secondaire">{libelle}</button>
    </form>
  );
  return (
    <Section titre="Prendre la main" id="titre-main" action={<span className="secondaire">ouvert à toute l&apos;équipe</span>}>
      <div className="formulaire carte" data-main-fils>
        <p className="secondaire marge-nulle">
          Prise de main : le service n&apos;agit plus sur le fil, ses messages arrivent en exception et ses envois automatiques non partis sont annulés. Votre message manuel reste possible.
        </p>
        {mains.map((m) => {
          const e = m.etat === null ? null : ETAT_DOSSIER[m.etat as keyof typeof ETAT_DOSSIER] ?? null;
          return (
            <div key={m.filId} className="rangee" data-fil-main={m.filId} data-etat-fil={m.etat ?? 'inconnu'}>
              <span className="code">{m.filId}</span>
              <Marqueur famille={e?.famille ?? 'etat-ombre'}>{e?.libelle ?? m.etat ?? 'inconnu'}</Marqueur>
              {m.etat !== 'HUMAIN' ? geste(prendre, m.filId, 'Prendre la main', 'prendre')
                : m.priseParEquipe ? geste(rendre, m.filId, 'Rendre au service', 'rendre')
                  : <span className="secondaire">l&apos;équipe a répondu dans Gmail : le service ne reprend pas ce fil</span>}
            </div>
          );
        })}
        {mains.length > 1 && (aPrendre.length > 0 || aRendre.length > 0) && (
          <div className="rangee">
            {aPrendre.length > 0 && geste(prendre, 'tous', 'Prendre la main sur tous les fils', 'prendre-tous')}
            {aRendre.length > 0 && geste(rendre, 'tous', 'Rendre tous les fils au service', 'rendre-tous')}
          </div>
        )}
      </div>
    </Section>
  );
}

// --- Panneau latéral ---

// Nom de la cliente : expéditrice du dernier message lu qui n'est pas de la boîte SAV, sur la même lecture Gmail que la conversation ;
// l'empreinte reste le lien vers sa page (entière en infobulle).
async function NomCliente({ lecture, client }: { lecture: Promise<Lecture<FilsAffiches>>; client: string }) {
  const l = await lecture;
  const boite = boiteSav(process.env)?.toLowerCase() ?? null;
  const siens = l.etat === 'ok' ? messagesDe(l.valeur).filter((m) => !m.brouillon && m.adresse.toLowerCase() !== boite).sort((a, b) => b.date - a.date) : [];
  const lien = <Link href={hrefClient(client)} className="code" title={client}>{empreinteCourte(client)}</Link>;
  return siens[0] ? <span className="rangee rangee-serree"><span data-cliente>{siens[0].de}</span>{lien}</span> : lien;
}

function Panneau({ d, fils, lecture }: { d: DossierResume; fils: string[]; lecture: Promise<Lecture<FilsAffiches>> | null }) {
  const resume = [d.commandes.length === 0 ? 'aucune commande' : d.commandes.join(', '), d.flux === null ? null : libelleFlux(d.flux)].filter(Boolean).join(' · ');
  return (
    <PanneauRepliable resume={<><span className="fort">Client et commandes</span><span className="secondaire panneau-apercu">{resume}</span></>}>
      <dl className="paires-ligne">
        <div><dt>Client</dt><dd>{d.client === null ? <Vide>inconnu</Vide> : lecture === null
          ? <Link href={hrefClient(d.client)} className="code" title={d.client}>{empreinteCourte(d.client)}</Link>
          : <Suspense fallback={<Link href={hrefClient(d.client)} className="code" title={d.client}>{empreinteCourte(d.client)}</Link>}><NomCliente lecture={lecture} client={d.client} /></Suspense>}</dd></div>
        <div><dt>Commandes</dt><dd><LiensCommandes numeros={d.commandes} /></dd></div>
        <div><dt>Flux</dt><dd>{d.flux === null ? <Vide /> : <span title={d.flux}>{libelleFlux(d.flux)}</span>}{d.flux !== null && <EtiquettePerimetre perimetre={etiquetteFlux(d.flux)} />}</dd></div>
        <div><dt>Ouvert</dt><dd className="code">{dateParis(d.ouvertLe)}</dd></div>
        <div><dt>Dernier message</dt><dd className="code">{dateParis(d.majLe)}</dd></div>
        <div><dt>Fil{fils.length > 1 ? 's' : ''} Gmail</dt><dd className="code" title={fils.join(', ')}>{fils.length === 0 ? <Vide /> : fils.length === 1 ? fils[0] : `${fils.length} fils`}</dd></div>
      </dl>
      {d.commandes.length > 0 && (
        <section className="panneau-section" aria-labelledby="titre-futurlog">
          <h2 id="titre-futurlog" className="panneau-titre">Futurlog <span className="secondaire">vu par le passage</span></h2>
          <EtatFuturlog numeros={d.commandes} />
        </section>
      )}
    </PanneauRepliable>
  );
}

// --- Bloc replié ---

const fmtJourCourt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit' });

// Messages de retour, avec leur code : ce que l'ancienne page disait, pour l'administration (l'équipe a sa notification en mots, vue-equipe.tsx).
function Retours({ q, ambigus, mains }: { q: DonneesDemande['recherche']; ambigus: number[]; mains: EtatMain[] }) {
  const refus = typeof q.refus === 'string' ? q.refus : null;
  const manuel = typeof q.manuel === 'string' ? q.manuel : null;
  const messagesManuel = MANUEL(typeof q.depart === 'string' ? q.depart : null);
  const manuelTexte = manuel !== null && Object.hasOwn(messagesManuel, manuel) ? messagesManuel[manuel]! : null;
  const mainConfirmee = (v: string) => (v === 'prise' ? mains.some((m) => m.etat === 'HUMAIN') : v === 'rendue' ? !mains.some((m) => m.priseParEquipe) : false);
  const mainTexte = typeof q.main === 'string' && Object.hasOwn(MAIN, q.main) && mainConfirmee(q.main) ? MAIN[q.main]! : null;
  const traitement = lireMessageTraitement(q);
  return (
    <>
      {traitement !== null && <p className={`message-etat ${traitement.famille}`} role="status">{traitement.texte}</p>}
      {refus !== null && !Object.hasOwn(REFUS_TRAITEMENT, refus) && (
        <p className="message-etat etat-echec" data-refus-technique={refus}>
          {Object.hasOwn(REFUS, refus) ? REFUS[refus] : 'Refusé.'} <span className="code">({refus})</span>
          {/reponse_en_cours_autre_fil$/.test(refus) && ambigus.length > 0 && <> <LiensAmbigus ambigus={ambigus} /></>}
        </p>
      )}
      {manuelTexte !== null && <p className="message-etat etat-envoi">{manuelTexte}</p>}
      {mainTexte !== null && <p className="message-etat etat-envoi" data-main-message>{mainTexte}</p>}
    </>
  );
}

// `enquete` (lot D1, enquete-verifiee.tsx) : la dernière enquête en codes, sous l'état du dossier.
export function DetailsTechniques({ x, role, mains, ambigus, relance, enquete = null }: {
  x: DonneesDemande; role: Role; mains: EtatMain[]; ambigus: number[]; relance: ReactNode; enquete?: ReactNode;
}) {
  const { d, chronologie, maintenant } = x;
  const tous = [...new Set(chronologie.flatMap((e) => ('filId' in e ? [e.filId] : [])))];
  const base0 = { chronologie, dossierId: d.id, role, etats: new Map(mains.map((m) => [m.filId, m.etat])) };
  return (
    <details className="dm-details" data-details-techniques>
      <summary className="dm-details-resume"><span className="fort">{DEMANDE.detailsTechniques}</span><span className="code secondaire">dossier n° {d.id}</span></summary>
      <div className="dm-details-corps">
        <span className="rangee rangee-serree">
          <EtatDossier d={d} maintenant={maintenant} />
          {x.aTraiter.map((a) => (
            <span key={a.id} className="rangee rangee-serree">
              {a.marque === null
                ? <Marqueur famille={a.urgente ? 'etat-echec' : 'etat-attention'} titre={dateParis(a.le)}><span data-a-traiter>À traiter : exception{a.urgente ? ' urgente' : ''} du {fmtJourCourt.format(a.le)}</span></Marqueur>
                : <Marqueur famille="etat-clos" titre={`traitée par ${a.marque.par} le ${dateParis(a.marque.le)}`}><span data-traitee>Exception du {fmtJourCourt.format(a.le)} traitée par {a.marque.par}</span></Marqueur>}
              <form action={a.marque === null ? traiter : rouvrir} className="form-ligne">
                <input type="hidden" name="retour" value="dossier" /><input type="hidden" name="dossier" value={d.id} /><input type="hidden" name="decision" value={a.id} />
                <button type="submit" className="bouton bouton-secondaire" data-geste={a.marque === null ? 'traiter-une' : 'rouvrir-une'}>{a.marque === null ? 'Marquer traitée' : 'Rouvrir l\'exception'}</button>
              </form>
            </span>
          ))}
        </span>
        <Retours q={x.recherche} ambigus={ambigus} mains={mains} />
        {ambigus.length > 0 && <p className="secondaire marge-nulle"><LiensAmbigus ambigus={ambigus} /></p>}
        {enquete}
        <div className="dossier">
          <Panneau d={d} fils={tous.length > 0 ? tous : x.fils} lecture={x.lecture} />
          <section className="dossier-conversation" aria-labelledby="titre-conversation-technique">
            <h2 id="titre-conversation-technique" className="display-sm">Chronologie technique</h2>
            {chronologie.length === 0 && x.fils.length === 0
              ? <p className="secondaire marge-nulle">Aucun message ni événement enregistré pour ce dossier.</p>
              : x.lecture === null
                ? <Conversation {...base0} messages={null} gmail={{ etat: 'ok', lus: { fils: [], manquants: [], nonLus: 0 }, boite: null }} />
                : (
                  <Suspense fallback={<Conversation {...base0} messages={null} gmail={{ etat: 'attente' }} />}>
                    <ConversationGmail lecture={x.lecture} {...base0} />
                  </Suspense>
                )}
            <Main dossierId={d.id} mains={mains} />
            {relance}
          </section>
        </div>
      </div>
    </details>
  );
}
