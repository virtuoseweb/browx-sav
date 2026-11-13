// Page d'une demande vue par l'équipe (lot U4, docs/ux-equipe.md §3.3). Rendue pour les deux rôles ; l'administration a en plus les Détails
// techniques (details-techniques.tsx), rendus côté serveur pour elle seule. Tout ce qui vient de la base s'affiche tout de suite ; Gmail (la
// conversation, le prénom) et Shopify (la commande, le nom) arrivent en flux, chacun sous sa propre attente (Suspense), sans bloquer l'autre.
//
// Ordre de lecture : qui et quoi (en-tête), « En bref », la conversation, Répondre ; à droite au bureau, sous Répondre au téléphone, « Ce que j'ai
// vérifié » et « Ce que le service a fait ». Une seule action à l'encre : « Envoyer ». Les gestes (Envoyer, Annuler, Je m'en occupe, Le service
// peut reprendre, C'est réglé, Pas réglé) postent les mêmes actions qu'avant, avec leurs contrôles de rôle et leurs garde-fous : rien n'est
// assoupli ici. Aucun texte de la machine ne passe : refus et retours sont des listes fermées en mots (lib/demandes.ts, notificationDemande).
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { ChampReponse, Notification, PanneauRepliable, TexteMessage } from '../../../../components/conversation-client.tsx';
import { Marqueur, SourceIndisponible } from '../../../../lib/affichage.tsx';
import type { Famille } from '../../../../lib/affichage.tsx';
import { messagesEquipe } from '../../../../lib/conversation.ts';
import type { MessageDeLaConversation } from '../../../../lib/conversation.ts';
import {
  actionsDuService, enBref, faitsVerifies, nomCourt, notificationDemande, quand, quandCourt, raisonLaissee, sujetAffiche, sujetDansTitre,
} from '../../../../lib/demandes.ts';
import type { EntreesVerifiees, Fait } from '../../../../lib/demandes.ts';
import type { ClientShopify, FilsAffiches, Lecture, MessageAffiche } from '../../../../lib/lecture-directe.ts';
import { TEXTE_PREREMPLI } from '../../../../lib/libelles.ts';
import { BOUTONS, DEMANDE, DEMANDES, ETATS_DEMANDE, GROUPES_DEMANDES, REFUS_MAIN, REFUS_MANUEL } from '../../../../lib/vocabulaire-equipe.ts';
import type { GroupeDemandes } from '../../../../lib/vocabulaire-equipe.ts';
import { hacherDemandeur } from '../../../../../store/db.ts';
import type { EtatMain } from '../../../../../store/reglages.ts';
import type { DossierResume, ElementChronologie } from '../../../../../store/vue-client.ts';
import { annuler, repondre } from './commandes-envoi-manuel.ts';
import { prendre, rendre } from './commandes-main.ts';
import { rouvrir, traiter } from '../../exceptions/commandes-exceptions.ts';
import '../demandes.css';

export type MessageFil = MessageAffiche & { filId: string };
export interface Bloquant { id: number; statut: string }
export interface ExceptionDuJour { id: number; le: Date; urgente: boolean; marque: { par: string; le: Date } | null }

export interface DonneesDemande {
  d: DossierResume;
  fils: string[]; // fils proposés à la réponse (au plus FILS_MAX)
  chronologie: ElementChronologie[];
  groupe: GroupeDemandes;
  sujet: string | null; // clé de sujet (lib/demandes.ts)
  reglages: { arret: boolean; actif: boolean; illisible: boolean };
  jeton: boolean; // un passage peut être lancé tout de suite
  mains: EtatMain[];
  aTraiter: ExceptionDuJour[];
  bloques: Map<string, Bloquant>;
  autresFils: Set<string>;
  lecture: Promise<Lecture<FilsAffiches>> | null;
  boite: string | null;
  shopify: Promise<Lecture<ClientShopify>> | null;
  verifiees: Omit<EntreesVerifiees, 'shopify'>;
  recherche: Record<string, string | string[] | undefined>;
  maintenant: Date;
}

const FAMILLE_GROUPE: Record<GroupeDemandes, Famille> = { aVous: 'etat-attention', service: 'etat-envoi', reglees: 'etat-clos' };
const EN_ATTENTE = new Set(['brouillon_prevu', 'planifie', 'prevu']);
export const messagesDe = (lus: FilsAffiches): MessageFil[] => lus.fils.flatMap((f) => f.messages.map((m) => ({ ...m, filId: f.id })));

// Dernier message de la cliente lu dans Gmail (ni brouillon, ni de la boîte SAV). Quand la demande connaît son demandeur, seuls ses messages
// comptent (même empreinte que la base, store/db.ts) : une collègue ou un transporteur en copie ne donne ni le nom ni l'heure de l'en-tête.
// Sans clé d'empreinte ou sans message reconnu, le dernier message hors boîte.
function dernierDeLaCliente(lus: FilsAffiches, boite: string | null, demandeur: string | null): MessageFil | null {
  const recus = messagesDe(lus).filter((m) => !m.brouillon && m.adresse.toLowerCase() !== boite).sort((a, b) => b.date - a.date);
  if (demandeur === null) return recus[0] ?? null;
  const deLui = recus.filter((m) => { try { return hacherDemandeur(m.adresse) === demandeur; } catch { return false; } });
  return deLui[0] ?? recus[0] ?? null;
}

// --- En-tête : qui, quel sujet, quand elle a écrit, combien de commandes ---

function Titre({ nom, sujet, phrase }: { nom: string | null; sujet: string; phrase: ReactNode }) {
  return (
    <div className="dm-titre-bloc">
      <h1 className="display-md dm-titre" data-titre-demande>{nom === null ? DEMANDE.titreSansNom(sujetDansTitre(sujet)) : `${nom}, ${sujetDansTitre(sujet)}`}</h1>
      <p className="secondaire dm-phrase">{phrase}</p>
    </div>
  );
}

async function TitreLu({ sujet, lecture, shopify, boite, demandeur, maintenant }: {
  sujet: string; lecture: DonneesDemande['lecture']; shopify: DonneesDemande['shopify']; boite: string | null; demandeur: string | null; maintenant: Date;
}) {
  const [g, s] = await Promise.all([lecture ?? Promise.resolve(null), shopify ?? Promise.resolve(null)]);
  const derniere = g?.etat === 'ok' ? dernierDeLaCliente(g.valeur, boite, demandeur) : null;
  const client = s?.etat === 'ok' ? s.valeur.client : null;
  const nom = nomCourt(client?.nom) ?? nomCourt(derniere?.de);
  const phrases = [derniere && DEMANDE.aEcrit(quand(new Date(derniere.date), maintenant)), client?.commandes != null && client.commandes > 0 && DEMANDE.commandes(client.commandes)];
  return <Titre nom={nom} sujet={sujet} phrase={phrases.filter(Boolean).join(' ') || null} />;
}

function GestesMain({ dossierId, mains }: { dossierId: number; mains: EtatMain[] }) {
  if (mains.length === 0) return null;
  const libres = mains.filter((m) => m.etat !== 'HUMAIN');
  const prises = mains.filter((m) => m.priseParEquipe);
  const humains = mains.filter((m) => m.etat === 'HUMAIN');
  const geste = (action: typeof prendre, fil: string, libelle: string, attribut: string) => (
    <form action={action} className="form-ligne" data-main={attribut}>
      <input type="hidden" name="dossier" value={dossierId} />
      <input type="hidden" name="fil" value={fil} />
      <button type="submit" className="bouton bouton-secondaire">{libelle}</button>
    </form>
  );
  // « Je m'en occupe » : toutes les conversations de la demande (une déjà prise reste prise). « Le service peut reprendre » : toutes si chacune a été
  // prise ici ; sinon une à la fois, jamais une conversation où l'équipe a répondu dans Gmail (le serveur la refuserait).
  const rendreA = prises.length === 0 ? null : prises.length === humains.length ? (mains.length === 1 ? mains[0]!.filId : 'tous') : prises[0]!.filId;
  return (
    <>
      {libres.length > 0 && geste(prendre, mains.length === 1 ? mains[0]!.filId : 'tous', BOUTONS.jeMenOccupe, 'prendre')}
      {rendreA !== null && geste(rendre, rendreA, BOUTONS.serviceReprend, 'rendre')}
    </>
  );
}

function GesteRegle({ dossierId, aTraiter }: { dossierId: number; aTraiter: ExceptionDuJour[] }) {
  const ouvertes = aTraiter.filter((x) => x.marque === null);
  const reglees = aTraiter.filter((x) => x.marque !== null);
  // Une décision encore ouverte : « C'est réglé » (toutes d'un geste). Toutes marquées : « Pas réglé » les rouvre.
  const [cibles, action, libelle, attribut] = ouvertes.length > 0 ? [ouvertes, traiter, BOUTONS.regle, 'traiter'] as const
    : reglees.length > 0 ? [reglees, rouvrir, BOUTONS.pasRegle, 'rouvrir'] as const : [null, null, null, null] as const;
  if (cibles === null) return null;
  return (
    <form action={action} className="form-ligne">
      <input type="hidden" name="retour" value="dossier" />
      <input type="hidden" name="dossier" value={dossierId} />
      {cibles.map((x) => <input key={x.id} type="hidden" name="decision" value={x.id} />)}
      <button type="submit" className="bouton bouton-secondaire" data-geste={attribut}>{libelle}</button>
    </form>
  );
}

// --- La conversation ---

function Message({ m, nom, maintenant }: { m: MessageDeLaConversation<MessageFil>; nom: string; maintenant: Date }) {
  const nous = m.auteur.de === 'nous';
  const par = m.auteur.de === 'nous' ? { service: DEMANDE.parService, equipe: DEMANDE.parVous, gmail: DEMANDE.dansGmail }[m.auteur.par] : null;
  const le = new Date(m.message.date);
  return (
    <li className="dm-message" data-auteur={nous ? 'nous' : 'cliente'} data-message={m.message.id}>
      <div className="dm-message-tete">
        {/* Chaque message porte son expéditeur : une autre adresse que la boîte (une collègue en copie, un transporteur) ne prend pas le nom de la cliente. */}
        <span className="fort">{nous ? DEMANDE.nous : nomCourt(m.message.de) ?? nom}</span>
        {par !== null && <span className="caption secondaire">{par}</span>}
        <time className="caption secondaire dm-message-heure" dateTime={le.toISOString()}>{quandCourt(le, maintenant)}</time>
      </div>
      <TexteMessage texte={m.message.texte} id={`texte-${m.message.id}`} />
      {m.message.piecesJointes && <span className="caption secondaire" data-piece-jointe>{DEMANDE.pieceJointe}</span>}
    </li>
  );
}

// Gmail non lu : chaque message reçu reste à sa place, daté par le service, sans corps (jamais un texte supposé).
function MessagesSansCorps({ chronologie, maintenant }: { chronologie: ElementChronologie[]; maintenant: Date }) {
  const recus = chronologie.filter((e) => e.genre === 'decision');
  if (recus.length === 0) return null;
  return (
    <ol className="dm-messages">
      {recus.map((e) => <li key={e.id} className="dm-message" data-auteur="cliente"><p className="secondaire dm-sans-corps">{DEMANDE.texteNonLu(quand(e.le, maintenant))}</p></li>)}
    </ol>
  );
}

async function ConversationLue({ lecture, chronologie, boite, demandeur, maintenant }: {
  lecture: Promise<Lecture<FilsAffiches>>; chronologie: ElementChronologie[]; boite: string | null; demandeur: string | null; maintenant: Date;
}) {
  const l = await lecture;
  if (l.etat !== 'ok') {
    return (
      <>
        <SourceIndisponible source="Gmail" lecture={l} role="equipe" />
        <MessagesSansCorps chronologie={chronologie} maintenant={maintenant} />
      </>
    );
  }
  const messages = messagesEquipe(chronologie, messagesDe(l.valeur), boite);
  const derniere = dernierDeLaCliente(l.valeur, boite, demandeur);
  const nom = nomCourt(derniere?.de) ?? DEMANDE.cliente;
  if (messages.length === 0) return <p className="secondaire marge-nulle">{DEMANDE.conversationVide}</p>;
  return (
    <>
      <ol className="dm-messages" data-source="gmail">
        {messages.map((m) => <Message key={m.message.id} m={m} nom={nom} maintenant={maintenant} />)}
      </ol>
      {l.valeur.nonLus > 0 && <p className="caption secondaire marge-nulle">{DEMANDE.conversationsNonLues(l.valeur.nonLus)}</p>}
    </>
  );
}

const ConversationAttente = () => (
  <div className="dm-messages" aria-busy="true" aria-label={DEMANDE.conversation}>
    <div className="squelette dm-squelette-message" />
    <div className="squelette dm-squelette-message dm-squelette-court" />
  </div>
);

// --- Répondre ---

function Repondre({ x }: { x: DonneesDemande }) {
  const { d, fils, reglages, jeton, bloques, autresFils, chronologie, maintenant } = x;
  if (fils.length === 0) return null;
  const libres = fils.filter((f) => !bloques.has(f) && !autresFils.has(f));
  const bloque = libres.length === 0 ? (fils.map((f) => bloques.get(f)).find((b) => b !== undefined) ?? null) : null;
  const autreFil = libres.length === 0 && bloque === null;
  // Ce qui coupe l'envoi, un état à la fois, dans l'ordre du serveur : réglages illisibles, pause, envois de l'équipe pas ouverts.
  const coupure = reglages.illisible ? DEMANDE.reglagesIllisibles : reglages.arret ? REFUS_MANUEL.arret_actif : !reglages.actif ? REFUS_MANUEL.envoi_manuel_coupe : null;
  const ouvert = coupure === null && libres.length > 0;
  const raison = coupure ?? (bloque !== null ? (bloque.statut === 'ambigu' ? DEMANDE.incertain : REFUS_MANUEL.deja_en_attente)
    : autreFil ? REFUS_MANUEL.reponse_en_cours_autre_fil : null);
  // Conversation proposée : celle du dernier message reçu parmi les libres. Chaque conversation se nomme par son dernier message reçu.
  const dernierRecu = new Map<string, Date>();
  for (const e of chronologie) if (e.genre === 'decision') dernierRecu.set(e.filId, e.le);
  const choix = libres.length > 0 ? libres : fils;
  const ordre = [...choix].sort((a, b) => (dernierRecu.get(b)?.getTime() ?? 0) - (dernierRecu.get(a)?.getTime() ?? 0));
  const attente = [...bloques.values()].filter((b) => EN_ATTENTE.has(b.statut));
  return (
    <section className="section dm-repondre" aria-labelledby="titre-repondre">
      <h2 id="titre-repondre" className="display-sm">{DEMANDE.repondre}</h2>
      {attente.map((b) => (
        <div key={b.id} className="dm-attente" data-attente={b.id} role="status">
          <p className="marge-nulle">{jeton ? DEMANDE.enAttente : DEMANDE.enAttenteTournee}</p>
          {b.statut === 'planifie' && (
            <form action={annuler} className="form-ligne">
              <input type="hidden" name="dossier" value={d.id} />
              <input type="hidden" name="id" value={b.id} />
              <button type="submit" className="bouton bouton-secondaire" data-annuler={b.id}>{BOUTONS.annuler}</button>
            </form>
          )}
        </div>
      ))}
      {/* Emplacement réservé à la réponse proposée (lot IA-5) : vide tant qu'il n'y a pas de proposition, et rien n'est annoncé. */}
      <div data-emplacement="proposition" hidden />
      <form action={repondre} className="formulaire dm-formulaire" data-envoi-manuel={ouvert ? 'actif' : 'coupe'}>
        <input type="hidden" name="dossier" value={d.id} />
        {ordre.length === 1 ? <input type="hidden" name="fil" value={ordre[0]} /> : (
          <label className="champ-etiquete">
            <span className="dm-etiquette">{DEMANDE.repondreA}</span>
            <select name="fil" className="champ" required defaultValue={ordre[0]}>
              {ordre.map((f) => {
                const le = dernierRecu.get(f);
                return <option key={f} value={f}>{le === undefined ? DEMANDE.cliente : DEMANDE.sonMessage(quand(le, maintenant))}</option>;
              })}
            </select>
          </label>
        )}
        <ChampReponse cle={`reponse-demande-${d.id}`} id="reponse-texte" nom="texte" etiquette={DEMANDE.champ} defaut={TEXTE_PREREMPLI} max={5000} decrit="reponse-aide" />
        <p id="reponse-aide" className="caption secondaire marge-nulle">{DEMANDE.signature} {jeton ? DEMANDE.departImmediat : DEMANDE.departTournee}</p>
        <div className="dm-envoyer">
          <button type="submit" className="bouton bouton-principal" disabled={!ouvert} aria-describedby={raison === null ? undefined : 'reponse-raison'} data-envoyer>
            {BOUTONS.envoyer}
          </button>
          {raison !== null && <p id="reponse-raison" className="dm-raison marge-nulle" data-raison>{raison}</p>}
        </div>
      </form>
    </section>
  );
}

// --- Colonne de droite : ce que j'ai vérifié, ce que le service a fait ---

const SOURCE: Record<Fait['source'], string> = { shopify: DEMANDE.sourceShopify, futurlog: DEMANDE.sourceFuturlog, service: DEMANDE.sourceService };

function ListeFaits({ entrees, shopify, maintenant }: { entrees: EntreesVerifiees; shopify: Lecture<ClientShopify> | null; maintenant: Date }) {
  const parCommande = faitsVerifies(entrees, maintenant);
  return (
    <>
      {shopify !== null && shopify.etat !== 'ok' && <SourceIndisponible source="Shopify" lecture={shopify} role="equipe" />}
      {parCommande.map((c) => (
        <ul key={c.commande} className="dm-faits" data-commande={c.commande}>
          {c.faits.map((f) => (
            <li key={f.texte} className="dm-fait" data-source={f.source} data-alerte={f.alerte ? '' : undefined}>
              <span>{f.texte}</span>
              <span className="caption secondaire">{SOURCE[f.source]}</span>
            </li>
          ))}
        </ul>
      ))}
    </>
  );
}

async function FaitsLus({ x }: { x: DonneesDemande }) {
  const s = x.shopify === null ? null : await x.shopify;
  const fiches = s?.etat === 'ok' ? s.valeur.fiches.map((f) => ({ numero: f.numero, commande: f.commande, duClient: f.duClient })) : null;
  return <ListeFaits entrees={{ ...x.verifiees, shopify: fiches }} shopify={s} maintenant={x.maintenant} />;
}

function Verifie({ x }: { x: DonneesDemande }) {
  const sansCommande = x.verifiees.numeros.length === 0;
  return (
    <PanneauRepliable resume={<span className="fort">{DEMANDE.verifie}</span>}>
      <div className="dm-panneau" data-verifie>
        {sansCommande ? <p className="secondaire marge-nulle">{DEMANDE.sansCommande}</p> : (
          <Suspense fallback={<ListeFaits entrees={{ ...x.verifiees, shopify: null }} shopify={null} maintenant={x.maintenant} />}>
            <FaitsLus x={x} />
          </Suspense>
        )}
      </div>
    </PanneauRepliable>
  );
}

function FaitParLeService({ x }: { x: DonneesDemande }) {
  const actions = actionsDuService(x.chronologie, x.aTraiter.flatMap((a) => (a.marque === null ? [] : [a.marque])));
  return (
    <PanneauRepliable resume={<span className="fort">{DEMANDE.fait}</span>}>
      <div className="dm-panneau" data-service>
        {actions.length === 0 ? <p className="secondaire marge-nulle">{DEMANDE.rienFait}</p> : (
          <ol className="dm-faits">
            {actions.map((a, i) => (
              <li key={i} className="dm-fait" data-alerte={a.alerte ? '' : undefined}>
                <span>{a.texte}</span>
                <time className="caption secondaire" dateTime={a.le.toISOString()}>{quandCourt(a.le, x.maintenant)}</time>
              </li>
            ))}
          </ol>
        )}
      </div>
    </PanneauRepliable>
  );
}

// --- La page ---

export function VueEquipe({ x }: { x: DonneesDemande }) {
  const { d, groupe, sujet, chronologie, maintenant } = x;
  const libelleSujet = sujetAffiche(sujet);
  const bref = enBref(sujet);
  // Raison du passage de main : la décision ouverte la plus récente.
  const ouverte = [...x.aTraiter].reverse().find((a) => a.marque === null);
  const decision = ouverte === undefined ? undefined : chronologie.find((e) => e.genre === 'decision' && e.id === ouverte.id);
  const raison = decision?.genre === 'decision' ? raisonLaissee(decision.motif) : null;
  const priseParVous = x.mains.some((m) => m.priseParEquipe);
  const repondueDansGmail = !priseParVous && x.mains.length > 0 && x.mains.every((m) => m.etat === 'HUMAIN');
  const planifie = [...chronologie].reverse().find((e) => e.genre === 'envoi_manuel' && e.statut === 'planifie');
  const notification = notificationDemande(x.recherche, {
    planifie: planifie?.id ?? null,
    mainPrise: x.mains.some((m) => m.etat === 'HUMAIN'),
    mainRendue: !priseParVous,
  });
  return (
    <div className="dm" data-vue="equipe">
      <nav aria-label={DEMANDE.ici} className="ariane">
        <ol>
          <li><Link href="/dossiers">{DEMANDES.titre}</Link></li>
          <li aria-current="page">{libelleSujet}</li>
        </ol>
      </nav>
      <header className="dm-entete">
        <Suspense fallback={<Titre nom={null} sujet={libelleSujet} phrase={<span className="squelette dm-squelette-phrase" aria-hidden="true" />} />}>
          <TitreLu sujet={libelleSujet} lecture={x.lecture} shopify={x.shopify} boite={x.boite} demandeur={x.d.client} maintenant={maintenant} />
        </Suspense>
        <div className="dm-entete-gestes">
          <Marqueur famille={FAMILLE_GROUPE[groupe]}>
            <span data-groupe-demande={groupe}>{groupe === 'service' && priseParVous ? ETATS_DEMANDE.HUMAIN : GROUPES_DEMANDES[groupe]}</span>
          </Marqueur>
          <GestesMain dossierId={d.id} mains={x.mains} />
          <GesteRegle dossierId={d.id} aTraiter={x.aTraiter} />
        </div>
        {priseParVous && <p className="caption secondaire marge-nulle dm-main" data-main-etat="prise">{DEMANDE.vousVousEnOccupez}</p>}
        {repondueDansGmail && <p className="caption secondaire marge-nulle dm-main" data-main-etat="gmail">{REFUS_MAIN.pas_prise_par_equipe}</p>}
      </header>

      {notification !== null && (
        <Notification
          texte={notification.texte} erreur={notification.erreur} fermer={DEMANDE.fermer}
          action={notification.annuler === null ? undefined : (
            <form action={annuler} className="form-ligne">
              <input type="hidden" name="dossier" value={d.id} />
              <input type="hidden" name="id" value={notification.annuler} />
              <button type="submit" className="bouton bouton-secondaire" data-annuler-notification>{BOUTONS.annuler}</button>
            </form>
          )}
        />
      )}

      <div className="dm-colonnes">
        <div className="dm-principal">
          {(bref !== null || raison !== null) && (
            <section className="dm-bref" aria-labelledby="titre-bref">
              <h2 id="titre-bref" className="dm-etiquette">{DEMANDE.enBref}</h2>
              {bref !== null && <p className="marge-nulle">{bref}</p>}
              {raison !== null && <p className="marge-nulle secondaire" data-raison-laissee>{raison}</p>}
            </section>
          )}
          <section className="section" aria-labelledby="titre-conversation">
            <h2 id="titre-conversation" className="display-sm">{DEMANDE.conversation}</h2>
            {x.lecture === null ? <MessagesSansCorps chronologie={chronologie} maintenant={maintenant} /> : (
              <Suspense fallback={<ConversationAttente />}>
                <ConversationLue lecture={x.lecture} chronologie={chronologie} boite={x.boite} demandeur={x.d.client} maintenant={maintenant} />
              </Suspense>
            )}
          </section>
          <Repondre x={x} />
          {/* Emplacement réservé à « Demander sur cette demande » (lot IA-7), sous Répondre : vide ici. */}
          <div data-emplacement="demander" hidden />
        </div>
        <aside className="dm-cote">
          <Verifie x={x} />
          <FaitParLeService x={x} />
        </aside>
      </div>
    </div>
  );
}
