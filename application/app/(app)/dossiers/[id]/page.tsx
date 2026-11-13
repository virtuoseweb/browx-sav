// Dossier (docs/application.md §3, docs/design.md §7) lu comme une conversation : un tour par message reçu (lib/conversation.ts), avec sa
// classification A et B, sa décision et ses effets (réponse, brouillon, ticket) ; alertes du flux et actions de l'équipe (envoi manuel,
// campagne) au rang du rail, à leur heure. Tout vient de la base et s'affiche tout de suite ; le corps des messages est lu en direct dans
// Gmail (une lecture pour tout le dossier, sans rien écrire en base) et arrive sur son nœud, en flux (Suspense). Répondre et Relancer le
// flux ferment la conversation, comme un fil d'e-mail ; le bouton Répondre de l'en-tête y mène. Panneau latéral : client, commandes, flux,
// dates, état Futurlog vu par le passage. Pas de loading.tsx sur ce segment ni au-dessus (la liste a le sien dans le groupe (liste)) : un
// notFound() venu après le début du flux partirait avec un statut 200.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { EtatDossier, LiensCommandes, empreinteCourte, hrefClient, hrefCommande } from '../../../../components/crm.tsx';
import { PanneauRepliable, TexteMessage } from '../../../../components/conversation-client.tsx';
import { EnTete, EtatVide, Marqueur, Motif, Section, SourceIndisponible, Vide, dateParis } from '../../../../lib/affichage.tsx';
import type { Famille } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { conversation, exceptionsATraiter, libelleMessageSeul } from '../../../../lib/conversation.ts';
import type { DecisionLue, Effet, Entree, Etape as EtapeRail, HorsTour, Noeud, Tour } from '../../../../lib/conversation.ts';
import { libelleDepart } from '../../../../lib/envoi-manuel.ts';
import { FILS_MAX, boiteSav, lireFils } from '../../../../lib/lecture-directe.ts';
import type { FilsAffiches, Indisponible, Lecture, MessageAffiche } from '../../../../lib/lecture-directe.ts';
import { ETAT_DOSSIER, REFUS_TRAITEMENT, TEXTE_PREREMPLI, TYPE_CAMPAGNE, issueCampagne, libelleFlux, libelleIntention, libelleReponse, minusculeInitiale, statut } from '../../../../lib/libelles.ts';
import { MarqueurCategorie } from '../../../../lib/categorie.tsx';
import { categorieDe } from '../../../../../store/categories.ts';
import { reglagesEnvoiManuel } from '../../../../../store/db.ts';
import { lireFaitsFreres, motifFreres } from '../../../../../store/relance-fil.ts';
import { STATUTS_MANUEL_BLOQUANT } from '../../../../../store/schema.ts';
import { dossier, lecteurSql } from '../../../../../store/vue-client.ts';
import type { ElementChronologie } from '../../../../../store/vue-client.ts';
import { EtatFuturlog } from '../../commandes/etat-futurlog.tsx';
import { annuler, repondre } from './commandes-envoi-manuel.ts';
import { lever, leverEnvoi, relancer } from './commandes-relance.ts';
import { prendre, rendre } from './commandes-main.ts';
import { rouvrir, traiter } from '../../exceptions/commandes-exceptions.ts';
import { lireMessageTraitement } from '../../../../lib/filtres.ts';
import { marqueDeLaDecision } from '../../../../../store/traitement.ts';
import '../../reglages/reglages.css'; // case de confirmation et champ désactivé (rg-case, rg-fieldset), comme la page d'un modèle
import { auth, autorisee } from '../../../../auth.ts';
import { jetonDeclencheur } from '../../../../lib/declencheur.ts';
import { etatsMain, roleDe } from '../../../../../store/reglages.ts';
import type { EtatMain, Role } from '../../../../../store/reglages.ts';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `Dossier ${(await params).id} · SAV Brow.X` };
}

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

function Corps({ m, nous }: { m: MessageAffiche; nous: boolean }) {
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
function CorpsDuTour({ t, gmail }: { t: Tour<MessageFil>; gmail: Gmail }) {
  if (t.message !== null) return <Corps m={t.message} nous={false} />;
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
          <span><span className="fort">Ticket Futurlog {e.codeAction}</span> : commande <Link href={hrefCommande(e.commande)} className="code">{e.commande}</Link>{e.ticketFuturlog && <>, n°&nbsp;<span className="code">{e.ticketFuturlog}</span></>}</span>
          <Marqueur famille={s.famille} titre={e.detail ?? e.statut}>{s.libelle}</Marqueur>
          {suite}
        </span>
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
function MessageSeul({ m, boite }: { m: MessageAffiche; boite: string | null }) {
  const { noeud, libelle } = libelleMessageSeul(m, boite);
  return (
    <Etape noeud={noeud} le={new Date(m.date)} data-element={`message-${m.id}`}>
      <span className="fort">{libelle}</span>
      <Corps m={m} nous={noeud !== 'message'} />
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
  if (x.genre === 'message') return <MessageSeul m={x.message} boite={ctx.boite} />;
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
          <CorpsDuTour t={t} gmail={ctx.gmail} />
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


// --- Actions de fin de conversation ---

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
const RELANCE: Record<string, string> = {
  accepte: 'Flux relancé : GitHub a accepté le passage de ce fil. Il attend la fin d\'un passage en cours (10 minutes au plus), puis décide le fil. Si aucune décision n\'apparaît dans la chronologie, voir la page Passages et l\'onglet Actions.',
  ambigu: 'Issue inconnue : GitHub n\'a pas répondu à temps. Vérifier l\'onglet Actions avant de relancer.',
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
  };
};


// Formulaire « Répondre » : le texte ne va jamais en base (brouillon Gmail marqué) ; le message part au prochain passage, jamais d'ici.
// Un fil dont un message de l'équipe attend ou est d'issue incertaine refuserait un second message (deja_en_attente, envoi_manuel_incertain) :
// il sort du choix, et quand aucun fil ne reste, la zone de texte est fermée et renvoie à l'étape qui bloque. Lot L12 : de même pour un fil dont un
// AUTRE fil du dossier a une réponse en cours (reponse_en_cours_autre_fil, la règle du serveur : store/relance-fil.ts) ; zone fermée, raison dite.
type Bloquant = { id: number; statut: string };

// Contre-revue L14 : un envoi d'issue incertaine (`ambigu`) porté par un AUTRE dossier bloque ce fil ; la levée se fait sur la fiche de ce dossier.
function LiensAmbigus({ ambigus }: { ambigus: number[] }) {
  return (
    <span data-dossiers-ambigus={ambigus.join(' ')}>
      Envoi d&apos;issue incertaine sur {ambigus.length > 1 ? 'les dossiers' : 'le dossier'}{' '}
      {ambigus.map((id, i) => <span key={id}>{i > 0 && ', '}<Link href={`/dossiers/${id}`}>n°&nbsp;{id}</Link></span>)} : le vérifier, puis lever le blocage depuis sa fiche.
    </span>
  );
}
// Lot L15 : ce qui bloque est dit tel quel, un état à la fois (arrêt général, envoi manuel coupé, réglage illisible, fil bloqué), avec le geste qui le
// lève. Le champ reste TOUJOURS saisissable (l'équipe prépare son message même coupé) ; seul le bouton d'envoi est désactivé, avec sa raison écrite
// à côté (visible, et en infobulle). Sans jeton de déclenchement, rien ne bloque : le message part au prochain passage planifié (note).
function Repondre({ dossierId, fils, arret, manuelActif, illisible, jeton, bloques, autresFils, ambigus }: {
  dossierId: number; fils: string[]; arret: boolean; manuelActif: boolean; illisible: boolean; jeton: boolean; bloques: Map<string, Bloquant>; autresFils: Set<string>; ambigus: number[];
}) {
  if (fils.length === 0) return null;
  const libres = fils.filter((f) => !bloques.has(f) && !autresFils.has(f));
  const bloque = libres.length === 0 ? (fils.map((f) => bloques.get(f)).find((b) => b !== undefined) ?? null) : null;
  const autreFil = libres.length === 0 && bloque === null;
  const coupure: { code: string; texte: ReactNode } | null = illisible
    ? { code: 'reglage_illisible', texte: <>Réglage illisible : l&apos;envoi est fermé par précaution. Voir <Link href="/reglages">Réglages</Link>.</> }
    : arret
      ? { code: 'arret', texte: <>Arrêt du service actif : aucun message ne part. Seule l&apos;administration peut lever l&apos;arrêt, dans <Link href="/reglages">Réglages</Link>.</> }
      : !manuelActif
        ? { code: 'envoi_manuel_coupe', texte: <>Envoi manuel coupé : l&apos;activer dans <Link href="/reglages">Réglages</Link> (administration). Le texte peut être préparé en attendant.</> }
        : null;
  const ouvert = coupure === null && libres.length > 0;
  const raison = coupure !== null ? (arret ? 'Arrêt du service actif' : illisible ? 'Réglage illisible' : 'Envoi manuel coupé')
    : bloque !== null ? 'Fil bloqué : voir plus haut' : autreFil ? 'Réponse en cours sur un autre fil du dossier' : null;
  return (
    <Section titre="Répondre" id="titre-repondre" action={<span className="secondaire">envoyé par le prochain passage, dès que possible</span>}>
      {coupure !== null && <p className="message-etat etat-attention marge-nulle" role="note" data-coupure={coupure.code}>{coupure.texte}</p>}
      {coupure === null && !jeton && (
        <p className="secondaire marge-nulle" role="note" data-coupure="jeton_absent">
          Pas de jeton de déclenchement sur le serveur (GITHUB_JETON_DECLENCHEUR) : le message ne part pas tout de suite, mais au prochain passage planifié (11 h ou 16 h).
        </p>
      )}
      {bloque !== null && (
        <p className="message-etat etat-attention marge-nulle" role="note" data-bloque={bloque.id}>
          {bloque.statut === 'ambigu'
            ? <>Fil bloqué : un message de l&apos;équipe est d&apos;issue incertaine sur ce fil, <a href={`#envoi-manuel-${bloque.id}`}>le vérifier, puis lever le blocage</a>.</>
            : <>Fil bloqué : un message attend sur ce fil, <a href={`#envoi-manuel-${bloque.id}`}>l&apos;annuler d&apos;abord</a>.</>}
        </p>
      )}
      {autreFil && (
        <p className="message-etat etat-attention marge-nulle" role="note" data-bloque-autre-fil>
          Fil bloqué : une réponse est en cours sur un autre fil de ce dossier (envoi automatique ou message de l&apos;équipe) : attendre qu&apos;elle soit
          réglée. Jamais deux réponses à la même cliente pour un même dossier.
          {ambigus.length > 0 && <> <LiensAmbigus ambigus={ambigus} /></>}
        </p>
      )}
      <form action={repondre} className="formulaire carte" data-envoi-manuel={ouvert ? 'actif' : 'coupe'}>
        <input type="hidden" name="dossier" value={dossierId} />
        {(libres.length > 0 ? libres : fils).length === 1 ? <input type="hidden" name="fil" value={(libres[0] ?? fils[0])!} /> : (
          <label className="champ-etiquete"><span className="caption-mono secondaire">Fil</span>
            <select name="fil" className="champ" required>{(libres.length > 0 ? libres : fils).map((f) => <option key={f} value={f}>{f}</option>)}</select>
          </label>
        )}
        {libres.length > 0 && libres.length < fils.length && (
          <p className="secondaire marge-nulle">{fils.length - libres.length} fil{fils.length - libres.length > 1 ? 's' : ''} retiré{fils.length - libres.length > 1 ? 's' : ''} du choix : un message de l&apos;équipe y attend, ou une réponse est en cours sur un autre fil du dossier.</p>
        )}
        <label className="champ-etiquete"><span className="caption-mono secondaire">Message à la cliente</span>
          <textarea id="reponse-texte" name="texte" className="champ zone" rows={8} maxLength={5000} required defaultValue={TEXTE_PREREMPLI} />
        </label>
        <p className="secondaire marge-nulle">Formule de fin préremplie, modifiable : effacée, rien n&apos;est ajouté. Le texte est gardé dans un brouillon Gmail de la boîte SAV, pas dans la base. Relu avant l&apos;envoi : si la cliente ou l&apos;équipe a écrit entre-temps, il est annulé.</p>
        <span className="rangee">
          <button type="submit" className="bouton bouton-principal" disabled={!ouvert} title={raison ?? undefined} data-raison-bouton={raison === null ? undefined : ''}>Planifier l&apos;envoi</button>
          {raison !== null && <span className="secondaire" data-raison>{raison}</span>}
        </span>
      </form>
    </Section>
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

// « Relancer le flux » (lot L7a) : le service redécide ce fil dans le mode en vigueur, après correction de la cause (modèle, état, réglage).
// Lot L15 : ouvert à l'équipe ; contrôles refaits côté serveur et par le passage.
function Relancer({ dossierId, fils }: { dossierId: number; fils: string[] }) {
  if (fils.length === 0) return null;
  const jeton = jetonDeclencheur(process.env) !== null;
  const raison = !jeton ? 'Indisponible : le serveur n\'a pas de jeton de déclenchement (GITHUB_JETON_DECLENCHEUR).' : null;
  return (
    <Section titre="Relancer le flux" id="titre-relance" action={<span className="secondaire">mode en vigueur</span>}>
      <form action={relancer} className="formulaire carte" data-relance={raison === null ? 'actif' : 'desactive'}>
        <input type="hidden" name="dossier" value={dossierId} />
        <fieldset className="rg-fieldset" disabled={raison !== null}>
          {fils.length === 1 ? <input type="hidden" name="fil" value={fils[0]} /> : (
            <label className="champ-etiquete"><span className="caption-mono secondaire">Fil</span>
              <select name="fil" className="champ" required>{fils.map((f) => <option key={f} value={f}>{f}</option>)}</select>
            </label>
          )}
          <p className="secondaire marge-nulle">Refusé si une réponse est en cours, d&apos;issue incertaine ou déjà partie après le dernier message de la cliente.</p>
          <label className="rg-case">
            <input type="checkbox" name="confirme" value="oui" required />
            <span>Je confirme : le service redécide ce fil maintenant, dans le mode en vigueur ; en envoi, un ticket Futurlog peut être ouvert tout de suite, l&apos;e-mail part au passage suivant</span>
          </label>
          <button type="submit" className="bouton bouton-secondaire">Relancer le flux</button>
        </fieldset>
        {raison !== null && <p className="secondaire marge-nulle" role="note">{raison}</p>}
      </form>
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

function Panneau({ d, fils, lecture }: { d: Awaited<ReturnType<typeof dossier>> extends infer V ? (V extends { dossier: infer D } ? D : never) : never; fils: string[]; lecture: Promise<Lecture<FilsAffiches>> | null }) {
  const resume = [d.commandes.length === 0 ? 'aucune commande' : d.commandes.join(', '), d.flux === null ? null : libelleFlux(d.flux)].filter(Boolean).join(' · ');
  return (
    <PanneauRepliable resume={<><span className="fort">Client et commandes</span><span className="secondaire panneau-apercu">{resume}</span></>}>
      <dl className="paires-ligne">
        <div><dt>Client</dt><dd>{d.client === null ? <Vide>inconnu</Vide> : lecture === null
          ? <Link href={hrefClient(d.client)} className="code" title={d.client}>{empreinteCourte(d.client)}</Link>
          : <Suspense fallback={<Link href={hrefClient(d.client)} className="code" title={d.client}>{empreinteCourte(d.client)}</Link>}><NomCliente lecture={lecture} client={d.client} /></Suspense>}</dd></div>
        <div><dt>Commandes</dt><dd><LiensCommandes numeros={d.commandes} /></dd></div>
        <div><dt>Flux</dt><dd>{d.flux === null ? <Vide /> : <span title={d.flux}>{libelleFlux(d.flux)}</span>}</dd></div>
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

export default async function Dossier({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const brut = (await params).id;
  if (!/^\d{1,9}$/.test(brut)) notFound();
  // Réglage illisible (écriture hors de l'application) : l'envoi manuel est fermé et le dossier reste lisible ; jamais une erreur 500 sur tous les dossiers.
  const lireReglages = reglagesEnvoiManuel(base().db).then((r) => ({ ...r, illisible: false }), () => ({ arret: false, actif: false, illisible: true }));
  const [vue, reglages, q, session] = await Promise.all([dossier(lecteurSql(base().db), Number(brut)), lireReglages, searchParams, auth()]);
  const adresse = session?.user?.email ?? '';
  const role: Role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) ?? 'equipe';
  if (vue === null) notFound();
  const refus = typeof q.refus === 'string' ? q.refus : null;
  const manuel = typeof q.manuel === 'string' ? q.manuel : null;
  const messagesManuel = MANUEL(typeof q.depart === 'string' ? q.depart : null);
  const manuelTexte = manuel !== null && Object.hasOwn(messagesManuel, manuel) ? messagesManuel[manuel]! : null;
  const relance = typeof q.relance === 'string' ? q.relance : null;
  const relanceTexte = relance === null ? null : Object.hasOwn(RELANCE, relance) ? RELANCE[relance]! : `Relance refusée par GitHub (${relance.replace(/^refus_/, '')}).`;
  const { dossier: d, fils, chronologie } = vue;
  const mains = await etatsMain(base().db, fils);
  // Le bandeau ne s'affiche que si l'état relu en base le confirme (jamais sur le seul ?main= : lien partagé, retour arrière, geste d'un autre).
  const mainConfirmee = (v: string) => (v === 'prise' ? mains.some((m) => m.etat === 'HUMAIN') : v === 'rendue' ? !mains.some((m) => m.priseParEquipe) : false);
  const mainTexte = typeof q.main === 'string' && Object.hasOwn(MAIN, q.main) && mainConfirmee(q.main) ? MAIN[q.main]! : null;
  const maintenant = new Date();
  // Lecture lancée ici, attendue sous Suspense : la conversation de la base s'affiche sans l'attendre.
  const lecture = fils.length === 0 ? null : lireFils(process.env, fils);
  const base0 = { chronologie, dossierId: d.id, role, etats: new Map(mains.map((m) => [m.filId, m.etat])) };
  // Ce qui reste à faire, en haut de page : une exception sans réponse depuis attend l'équipe, même si le fil a d'abord été pris en charge.
  // Toutes les exceptions du jour du dossier sans suite, comme la liste et les compteurs (lib/conversation.ts, exceptionsATraiter).
  // Lot L11 : le geste « Marquer traitée » (table exceptions_traitees, lue à part, une marque par décision) ; la suite dérivée (réponse partie) a déjà retiré l'exception.
  const aTraiter = await Promise.all(exceptionsATraiter(chronologie).map(async (x) => ({ ...x, marque: await marqueDeLaDecision(base().db, x.id) })));
  const messageTraitement = lireMessageTraitement(q);
  const bloques = new Map<string, Bloquant>();
  for (const e of chronologie) {
    if (e.genre === 'envoi_manuel' && (STATUTS_MANUEL_BLOQUANT as readonly string[]).includes(e.statut)) bloques.set(e.filId, { id: e.id, statut: e.statut });
  }
  // Lot L12 : la même lecture que le refus du serveur (preparerEnvoiManuel), fil par fil. Contre-revue L14 : et les dossiers qui portent un envoi
  // `ambigu` lié (autres que celui-ci), nommés avec un lien vers leur fiche, où se fait la levée.
  const filsReponse = fils.slice(0, FILS_MAX);
  const faitsParFil = await Promise.all(filsReponse.map(async (f) => ({ f, faits: await lireFaitsFreres(base().db, f, d.id, null) })));
  const autresFils = new Set(faitsParFil.filter((x) => motifFreres(x.faits, 'manuel') !== null).map((x) => x.f));
  const ambigus = [...new Set(faitsParFil.flatMap((x) => x.faits.ambigus))].filter((id) => id !== d.id).sort((a, b) => a - b);
  return (
    <>
      <EnTete
        ariane={[{ href: '/dossiers', libelle: 'Dossiers' }]} titre={`Dossier n°\u00a0${d.id}`}
        marqueurs={<span className="rangee rangee-serree">
          <EtatDossier d={d} maintenant={maintenant} libelle={aTraiter.length > 0 && d.dernierEtat === 'AUTO' ? 'réponse auto envoyée' : undefined} />
          {aTraiter.map((x) => (
            <span key={x.id} className="rangee rangee-serree">
              {x.marque === null
                ? <Marqueur famille={x.urgente ? 'etat-echec' : 'etat-attention'} titre={dateParis(x.le)}>
                  <span data-a-traiter>À traiter : exception{x.urgente ? ' urgente' : ''} du {fmtJour.format(x.le)}</span>
                </Marqueur>
                : <Marqueur famille="etat-clos" titre={`traitée par ${x.marque.par} le ${dateParis(x.marque.le)}`}>
                  <span data-traitee>Exception du {fmtJour.format(x.le)} traitée par {x.marque.par}</span>
                </Marqueur>}
              <form action={x.marque === null ? traiter : rouvrir} className="form-ligne">
                <input type="hidden" name="retour" value="dossier" /><input type="hidden" name="dossier" value={d.id} /><input type="hidden" name="decision" value={x.id} />
                <button type="submit" className="bouton bouton-secondaire" data-geste={x.marque === null ? 'traiter' : 'rouvrir'}>{x.marque === null ? 'Marquer traitée' : 'Rouvrir l\'exception'}</button>
              </form>
            </span>
          ))}
        </span>}
        actions={fils.length > 0 && <a href="#titre-repondre" className="bouton bouton-principal">Répondre</a>}
      />

      {messageTraitement !== null && <p className={`message-etat ${messageTraitement.famille}`} role={messageTraitement.famille === 'etat-echec' ? 'alert' : 'status'}>{messageTraitement.texte}</p>}
      {refus !== null && !Object.hasOwn(REFUS_TRAITEMENT, refus) && (
        <p className="message-etat etat-echec" role="alert">
          {Object.hasOwn(REFUS, refus) ? REFUS[refus] : 'Refusé.'}
          {/reponse_en_cours_autre_fil$/.test(refus) && ambigus.length > 0 && <> <LiensAmbigus ambigus={ambigus} /></>}
        </p>
      )}
      {manuelTexte !== null && <p className="message-etat etat-envoi" role="status">{manuelTexte}</p>}
      {mainTexte !== null && <p className="message-etat etat-envoi" role="status" data-main-message>{mainTexte}</p>}
      {relanceTexte !== null && <p className={`message-etat ${relance === 'accepte' ? 'etat-envoi' : 'etat-attention'}`} role="status">{relanceTexte}</p>}

      <div className="dossier">
        <Panneau d={d} fils={fils} lecture={lecture} />
        <section className="dossier-conversation" aria-labelledby="titre-conversation">
          <h2 id="titre-conversation" className="masque">Conversation</h2>
          {chronologie.length === 0 && fils.length === 0
            ? <EtatVide variante="ligne">Aucun message ni événement enregistré pour ce dossier.</EtatVide>
            : lecture === null
              ? <Conversation {...base0} messages={null} gmail={{ etat: 'ok', lus: { fils: [], manquants: [], nonLus: 0 }, boite: null }} />
              : (
                <Suspense fallback={<Conversation {...base0} messages={null} gmail={{ etat: 'attente' }} />}>
                  <ConversationGmail lecture={lecture} {...base0} />
                </Suspense>
              )}
          <Repondre dossierId={d.id} fils={filsReponse} arret={reglages.arret} manuelActif={reglages.actif} illisible={reglages.illisible} jeton={jetonDeclencheur(process.env) !== null} bloques={bloques} autresFils={autresFils} ambigus={ambigus} />
          <Main dossierId={d.id} mains={mains} />
          <Relancer dossierId={d.id} fils={fils} />
        </section>
      </div>
    </>
  );
}
