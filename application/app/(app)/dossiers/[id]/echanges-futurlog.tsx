// Échanges avec Futurlog dans le dossier (FIL-FUTURLOG-1218, Brow.X 2026-12-18 : « voir le fil reconstitué de futurlog comme gmail » et « envoyer
// directement un ticket futurlog ») : chaque ticket du dossier avec ses messages (relevés au portail par le passage), une réponse dans le ticket, et un
// nouveau ticket lié à une commande du dossier. Lu en base : aucun appel à Futurlog depuis la page. Texte des messages affiché en texte seul.
import 'server-only';
import Link from 'next/link';
import { BoutonAction, TexteMessage } from '../../../../components/conversation-client.tsx';
import { AideFuturlog } from '../../../../components/aide-futurlog.tsx';
import { ModeleFuturlogChoix } from '../../../../components/modele-futurlog.tsx';
import type { ValeursCommande } from '../../../../components/modele-futurlog.tsx';
import type { ModeleFuturlog } from '../../../../lib/modeles-futurlog.ts';
import { modelesFuturlog } from '../../../../lib/dossier-reponses.ts';
import { etatsFuturlogDe } from '../../../../../store/etats-futurlog.ts';
import { Marqueur } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { TeteMessage } from './tete-message.tsx';
import { STATUT_TICKET_PORTAIL } from '../../../../lib/libelles.ts';
import { reglagesEnvoiManuel } from '../../../../../store/db.ts';
import { ticketsDuDossier } from '../../../../../store/messages-portail.ts';
import type { TicketDuDossier } from '../../../../../store/messages-portail.ts';
import { manuelsDuTicket, nouveauxTickets, pasEncoreReleves, texteFuturlog } from '../../../../lib/fil-futurlog.ts';
import type { EchangesLus, MessageFuturlogDuFil } from '../../../../lib/fil-futurlog.ts';
import { piecesEnvoyees, ticketsManuelsDuDossier } from '../../../../../store/tickets-manuels.ts';
import type { TicketManuelLu } from '../../../../../store/tickets-manuels.ts';
import { preuveDemandee, texteDesPreuves } from '../../../../../core/preuves-futurlog.ts';
import { PiecesPourFuturlog } from '../../../../components/pieces-futurlog.tsx';
import { lirePiecesDeLaCliente, piecesACocher } from '../../../../lib/pieces-futurlog.ts';
import type { PiecePourFuturlog } from '../../../../lib/pieces-futurlog.ts';
import { annulerMessageFuturlog, ecrireAFuturlog } from './commandes-futurlog.ts';
import { listerModelesFuturlogEquipe } from '../../../../../store/modeles-futurlog-equipe.ts';
import { PREFIXE_MODELE_EQUIPE } from '../../../../lib/modeles-futurlog.ts';
import { dernierMessageCliente, lireProduitsFuturlog } from '../../../../lib/produits-futurlog.ts';
import type { ProduitsLus } from '../../../../lib/produits-futurlog.ts';
import { COMMANDES_MAX } from '../../../../lib/lecture-directe.ts';

const NOTES: Record<string, { texte: string; erreur: boolean }> = {
  planifie: { texte: 'Message enregistré : il part vers Futurlog dans quelques minutes.', erreur: false },
  attente: { texte: 'Message enregistré : il part vers Futurlog au prochain passage du service.', erreur: false },
  annule: { texte: 'Message retiré : rien n’est parti.', erreur: false },
  deja_parti: { texte: 'Trop tard pour le retirer : le message est déjà parti ou en cours d’envoi.', erreur: true },
  texte_vide: { texte: 'Écrivez un message.', erreur: true },
  texte_trop_long: { texte: 'Message trop long (5 000 caractères au plus).', erreur: true },
  texte_caracteres: { texte: 'Le message contient un caractère non permis.', erreur: true },
  sujet_vide: { texte: 'Donnez un titre au ticket.', erreur: true },
  sujet_trop_long: { texte: 'Titre trop long (200 caractères au plus).', erreur: true },
  commande_invalide: { texte: 'Choisissez la commande du ticket.', erreur: true },
  ticket_invalide: { texte: 'Ticket inconnu.', erreur: true },
  a_completer: { texte: 'Remplacez d’abord les passages entre crochets : rien n’est parti.', erreur: true },
  deja_planifie: { texte: 'Un message vers ce ticket attend déjà de partir.', erreur: true },
  trop_de_pieces: { texte: 'Dix pièces au plus par message : rien n’est parti.', erreur: true },
  pieces_trop_lourdes: { texte: 'Ces pièces sont trop lourdes ensemble : envoyez-les en deux messages. Rien n’est parti.', erreur: true },
  piece_introuvable: { texte: 'Une des pièces cochées n’a pas été retrouvée : rien n’est parti. Rechargez la page et réessayez.', erreur: true },
  pieces_pas_encore: { texte: 'Les pièces jointes seront disponibles après le prochain passage du service : rien n’est parti.', erreur: true },
};
const NOTES_MODELE: Record<string, { texte: string; erreur: boolean }> = {
  garde: { texte: 'Gardé comme réponse type Futurlog : vous la retrouvez dans « Réponses types Futurlog ».', erreur: false },
  refuse: { texte: 'Le message part, mais il n’a pas pu être gardé comme réponse type (titre ou texte trop long).', erreur: true },
};

// Réunion du 21/12 : garder le message comme réponse type Futurlog (le n° de commande et le n° de ticket deviennent des variables).
function GarderModele() {
  return (
    <details className="dm-futurlog-garder" data-garder-modele-futurlog>
      <summary className="caption">Garder ce message comme réponse type Futurlog</summary>
      <label className="champ-case"><input type="checkbox" name="garder" value="oui" /> Oui, le garder après l’envoi</label>
      <label className="champ-etiquete">
        <span className="dm-etiquette">Nom de la réponse type (facultatif)</span>
        <input name="titre_modele" className="champ" maxLength={80} />
      </label>
    </details>
  );
}

const ETAT_MANUEL: Record<TicketManuelLu['statut'], string> = {
  planifie: 'part au prochain passage', en_cours: 'en cours d’envoi', envoye: 'envoyé', echec: 'refusé par Futurlog : rien n’est parti',
  ambigu: 'issue incertaine : vérifiez dans MyFuturLog avant de le renvoyer', annule: 'retiré',
};
// Une pièce relue juste avant l'envoi (jobs/tickets-manuels.ts relirePieces) l'a arrêté : Futurlog n'a rien reçu.
const PIECE_REFUSEE: Record<string, string> = {
  'piece:absente': 'une pièce n’est plus dans Gmail', 'piece:illisible': 'une pièce n’a pas pu être relue dans Gmail', 'piece:format': 'une pièce n’est ni une photo JPG ou PNG, ni un PDF',
  'piece:taille': 'une pièce dépasse 10 Mo', 'piece:total': 'les pièces sont trop lourdes ensemble',
};
const etatManuel = (m: Pick<TicketManuelLu, 'statut' | 'detail'>): string => {
  const raison = m.statut === 'echec' && m.detail !== null ? PIECE_REFUSEE[m.detail] : undefined;
  return raison === undefined ? ETAT_MANUEL[m.statut] : `${raison} : rien n’est parti`;
};

// Tickets et messages du dossier, lus une fois pour la conversation et pour cette section. Ne rejette jamais : une lecture en échec donne `tickets`
// null, dit ici, et la conversation de la cliente s'affiche sans eux.
export async function lireEchangesFuturlog(dossierId: number, commandes: readonly string[]): Promise<EchangesLus> {
  try {
    const { db } = base();
    const [tickets, manuels] = await Promise.all([
      ticketsDuDossier(db, dossierId, commandes).catch(() => null),
      ticketsManuelsDuDossier(db, dossierId).catch(() => [] as TicketManuelLu[]),
    ]);
    return { tickets, manuels };
  } catch {
    return { tickets: null, manuels: [] };
  }
}

const piecesMyFuturLog = (n: number): string => (n === 1 ? '1 pièce jointe (dans MyFuturLog)' : `${n} pièces jointes (dans MyFuturLog)`);
const piecesDuMessage = (n: number): string => (n === 1 ? '1 pièce jointe' : `${n} pièces jointes`);

// Message échangé avec Futurlog, à sa place dans la conversation (HISTORIQUE-FUTURLOG-1222) : lecture seule ; répondre et retirer se font plus bas.
export function MessageFuturlog({ m, maintenant }: { m: MessageFuturlogDuFil; maintenant: Date }) {
  const detail = [m.ticket === null ? 'nouveau ticket' : `ticket n°\u00a0${m.ticket}`, m.commande === null ? null : `commande ${m.commande}`, m.statut === null || m.statut === 'envoye' ? null : ETAT_MANUEL[m.statut]];
  return (
    <li className="dm-message" data-auteur={m.sens === 'futurlog' ? 'futurlog' : 'nous'} data-qui={m.sens} data-fil-futurlog={m.ticket ?? ''}>
      <TeteMessage qui={m.sens} detail={detail.filter((x) => x !== null).join(' · ')} le={m.le} maintenant={maintenant} />
      {m.sujet !== null && <p className="fort marge-nulle">{m.sujet}</p>}
      <TexteMessage texte={m.texte === '' ? '(message sans texte)' : texteFuturlog(m.texte)} id={`texte-fil-futurlog-${m.cle}`} />
      {m.pieces > 0 && <span className="caption secondaire dm-piece-ailleurs" data-piece-jointe>{m.statut === null ? piecesMyFuturLog(m.pieces) : piecesDuMessage(m.pieces)}</span>}
    </li>
  );
}

function MessageManuel({ m, dossierId, maintenant }: { m: TicketManuelLu; dossierId: number; maintenant: Date }) {
  return (
    <li className="dm-message" data-auteur="nous" data-qui="aFuturlog" data-futurlog-manuel={m.statut}>
      <TeteMessage qui="aFuturlog" detail={etatManuel(m)} le={m.envoyeLe ?? m.creeLe} maintenant={maintenant} />
      {m.sujet !== null && <p className="fort marge-nulle">{m.sujet}</p>}
      <TexteMessage texte={m.texte} id={`texte-futurlog-manuel-${m.id}`} />
      {m.pieces > 0 && <span className="caption secondaire dm-piece-ailleurs" data-piece-jointe>{piecesDuMessage(m.pieces)}</span>}
      {m.statut === 'planifie' && (
        <form action={annulerMessageFuturlog} className="form-ligne">
          <input type="hidden" name="dossier" value={dossierId} />
          <input type="hidden" name="id" value={m.id} />
          <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-annuler-futurlog': String(m.id) }}>Annuler</BoutonAction>
        </form>
      )}
    </li>
  );
}

export function Ticket({ t, manuels, dossierId, ouvert, maintenant, modeles, valeurs, produits, pieces = [], envoyees = new Set() }: {
  t: TicketDuDossier; manuels: TicketManuelLu[]; dossierId: number; ouvert: boolean; maintenant: Date; modeles: ModeleFuturlog[]; valeurs: Record<string, ValeursCommande>;
  produits?: Record<string, Promise<ProduitsLus>>; pieces?: readonly PiecePourFuturlog[] | null; envoyees?: ReadonlySet<string>;
}) {
  // Futurlog attend notre réponse et son dernier message demande des preuves (core/preuves-futurlog.ts) : ses photos sont cochées d'office, une attestation se choisit.
  const demandee = t.statut === 'attente_nous' ? preuveDemandee([...t.messages].reverse().find((m) => m.auteur === 'futurlog')?.texte ?? '') : null;
  const cochees = demandee === 'photos' ? piecesACocher(pieces ?? [], envoyees, t.commande) : new Set<string>();
  const statut = STATUT_TICKET_PORTAIL[t.statut as keyof typeof STATUT_TICKET_PORTAIL] ?? STATUT_TICKET_PORTAIL.autre;
  const aAjouter = pasEncoreReleves(t, manuels);
  const releves = t.messages.length === 0 ? null : (
    <ol className="dm-messages" data-source="futurlog">
      {t.messages.map((m) => (
        <li key={m.id} className="dm-message" data-auteur={m.auteur === 'futurlog' ? 'futurlog' : 'nous'} data-qui={m.auteur === 'futurlog' ? 'futurlog' : 'aFuturlog'}>
          <TeteMessage qui={m.auteur === 'futurlog' ? 'futurlog' : 'aFuturlog'} le={m.le} maintenant={maintenant} />
          <TexteMessage texte={m.texte === '' ? '(message sans texte)' : texteFuturlog(m.texte)} id={`texte-futurlog-${m.id}`} />
          {m.pieces > 0 && <span className="caption secondaire dm-piece-ailleurs" data-piece-jointe>{piecesMyFuturLog(m.pieces)}</span>}
        </li>
      ))}
    </ol>
  );
  const manquants = t.messagesChezFuturlog - t.messages.length;
  const formulaire = (
    <form action={ecrireAFuturlog} className="formulaire dm-formulaire" data-futurlog-repondre={t.ticket}>
      <input type="hidden" name="dossier" value={dossierId} />
      <input type="hidden" name="ticket" value={t.ticket} />
      <ModeleFuturlogChoix modeles={modeles} valeurs={valeurs} produits={produits} demande={dossierId}
        ticket={{ numero: t.ticket, commande: t.commande, datePremiere: t.creeLe === null ? null : t.creeLe.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) }} />
      <label className="champ-etiquete">
        <span className="dm-etiquette">Répondre à Futurlog dans ce ticket</span>
        <textarea name="texte" className="champ" rows={cochees.size > 0 ? 6 : 3} maxLength={5000} required defaultValue={cochees.size > 0 ? texteDesPreuves({ commande: t.commande, video: (pieces ?? []).some((p) => p.type.startsWith('video/')) }) : undefined} />
      </label>
      <AideFuturlog dossierId={dossierId} ticket={t.ticket} />
      <PiecesPourFuturlog pieces={pieces} demandee={demandee} cochees={cochees} envoyees={envoyees} maintenant={maintenant} />
      {t.commande !== null && <input type="hidden" name="commande_ticket" value={t.commande} />}
      <GarderModele />
      <BoutonAction className="bouton bouton-secondaire" disabled={!ouvert} attributs={{ 'data-envoyer-futurlog': t.ticket }}>Envoyer à Futurlog</BoutonAction>
    </form>
  );
  return (
    <article className="dm-futurlog-ticket" data-ticket-futurlog={t.ticket}>
      <header className="dm-message-tete">
        <span className="fort">Ticket n°&nbsp;{t.ticket}</span>
        {t.commande !== null && <span className="caption secondaire">commande {t.commande}</span>}
        <Marqueur famille={statut.famille}>{statut.libelle}</Marqueur>
      </header>
      {releves === null && aAjouter.length === 0 && <p className="caption secondaire marge-nulle">Messages pas encore relevés : ils s’affichent après le prochain passage du service.</p>}
      {/* HISTORIQUE-FUTURLOG-1222 : les messages relevés se lisent dans la conversation, à leur date ; repliés ici, sauf quand Futurlog attend notre réponse. */}
      {releves !== null && (t.statut === 'attente_nous' ? releves : (
        <details className="dm-futurlog-nouveau" data-futurlog-replie>
          <summary className="caption">{t.messages.length === 1 ? 'Voir le message du ticket' : `Voir les ${t.messages.length} messages du ticket`}</summary>
          {releves}
        </details>
      ))}
      {aAjouter.length > 0 && <ol className="dm-messages">{aAjouter.map((m) => <MessageManuel key={m.id} m={m} dossierId={dossierId} maintenant={maintenant} />)}</ol>}
      {manquants > 0 && t.messages.length > 0 && <p className="caption secondaire marge-nulle">{manquants} message{manquants > 1 ? 's' : ''} non affiché{manquants > 1 ? 's' : ''} (notes internes ou pas encore relevés).</p>}
      {/* Réunion du 17/12 : le formulaire de réponse est replié derrière un bouton, sauf quand Futurlog attend notre réponse ; le fil se lit d'abord. */}
      {t.statut === 'attente_nous' ? formulaire : (
        <details className="dm-futurlog-nouveau dm-futurlog-repondre">
          <summary className="bouton bouton-secondaire"><span className="dm-futurlog-ferme">Répondre dans ce ticket</span><span className="dm-futurlog-ouvert">Fermer la réponse</span></summary>
          {formulaire}
        </details>
      )}
    </article>
  );
}

export async function EchangesFuturlog({ dossierId, commandes, lus, recherche, maintenant }: {
  dossierId: number; commandes: readonly string[]; lus: Promise<EchangesLus>; recherche: Record<string, string | string[] | undefined>; maintenant: Date;
}) {
  const { db } = base();
  const [{ tickets, manuels }, reglages, modeles, etats, pieces] = await Promise.all([
    lus,
    reglagesEnvoiManuel(db).catch(() => null),
    modelesFuturlog(db).catch(() => [] as ModeleFuturlog[]),
    etatsFuturlogDe(db, [...commandes]).catch(() => null),
    lirePiecesDeLaCliente(db, dossierId, process.env),
  ]);
  const envoyees = await piecesEnvoyees(db, (tickets ?? []).map((t) => t.ticket));
  // Réponses types Futurlog gardées par l'équipe (migration 0101 ; table absente ou illisible : F1 à F9 seuls).
  const equipe = await listerModelesFuturlogEquipe(db).catch(() => []);
  modeles.push(...equipe.map((m): ModeleFuturlog => ({ cle: `${PREFIXE_MODELE_EQUIPE}${m.id}`, titre: m.titre, sujet: m.sujet ?? '', texte: m.texte, relance: m.sujet === null })));
  // Valeurs des réponses types Futurlog, par commande : le premier n° de suivi relevé et son transporteur.
  const valeurs: Record<string, ValeursCommande> = Object.fromEntries((etats?.lignes ?? []).map((l) => {
    const colis = l.expeditions.flatMap((e) => e.colis).find((c) => typeof c.numeroSuivi === 'string' && c.numeroSuivi !== '');
    return [l.commande, { numero_suivi: colis?.numeroSuivi ?? null, transporteur: typeof colis?.transporteur === 'string' ? colis.transporteur : null }];
  }));
  const ouvert = reglages !== null && !reglages.arret && reglages.actif;
  const coupure = reglages === null ? 'Réglages illisibles : rien ne peut partir.' : reglages.arret ? 'Le service est en pause : rien ne part.' : !reglages.actif ? 'Vos envois depuis l’application sont coupés dans les réglages : rien ne peut partir vers Futurlog.' : null;
  const note = typeof recherche.futurlog === 'string' ? NOTES[recherche.futurlog] ?? null : null;
  const noteModele = typeof recherche.modele === 'string' ? NOTES_MODELE[recherche.modele] ?? null : null;
  const valides = commandes.filter((c) => /^#\d{5}$/.test(c));
  // Produits des commandes, lus sans retenir la page : chaque liste s'affiche quand Shopify a répondu.
  const message = dernierMessageCliente(db, dossierId, process.env);
  const produits: Record<string, Promise<ProduitsLus>> = Object.fromEntries([...new Set([...valides, ...(tickets ?? []).flatMap((t) => (t.commande === null ? [] : [t.commande]))])]
    .slice(0, COMMANDES_MAX).map((c) => [c, message.then((m) => lireProduitsFuturlog(process.env, c, m))]));
  // Nouveaux tickets écrits depuis le dossier : affichés à part tant que le relevé ne les a pas encore rattachés.
  const nouveaux = nouveauxTickets(tickets, manuels);
  return (
    <section className="section" aria-labelledby="titre-futurlog" id="futurlog">
      <h2 id="titre-futurlog" className="display-sm">Échanges avec Futurlog</h2>
      {/* Dit avant les boutons grisés, pas après tout le fil. */}
      {coupure !== null && <p className="dm-raison marge-nulle" data-futurlog-coupe>{coupure}</p>}
      {note !== null && <p className={`message-etat ${note.erreur ? 'etat-attention' : 'etat-envoi'}`} role="status" data-note-futurlog>{note.texte}</p>}
      {noteModele !== null && <p className={`message-etat ${noteModele.erreur ? 'etat-attention' : 'etat-envoi'}`} role="status" data-note-modele-futurlog>{noteModele.texte}</p>}
      {tickets === null && <p className="message-etat etat-attention">Les tickets Futurlog n’ont pas pu être lus. Réessayez dans un instant.</p>}
      {tickets !== null && tickets.length === 0 && nouveaux.length === 0 && <p className="secondaire marge-nulle">Aucun ticket Futurlog pour cette demande.</p>}
      {(tickets ?? []).map((t) => (
        <Ticket key={t.ticket} t={t} dossierId={dossierId} ouvert={ouvert} maintenant={maintenant} modeles={modeles} valeurs={valeurs} produits={produits}
          manuels={manuelsDuTicket(t.ticket, manuels)} pieces={pieces} envoyees={envoyees.get(t.ticket)} />
      ))}
      {nouveaux.length > 0 && <ol className="dm-messages">{nouveaux.map((m) => <MessageManuel key={m.id} m={m} dossierId={dossierId} maintenant={maintenant} />)}</ol>}
      {/* Replié par défaut, même sans ticket (réunion du 17/12) : le formulaire ouvert repoussait « Répondre » de 500 px ; un clic l'ouvre. */}
      <details className="dm-futurlog-nouveau">
        <summary className="bouton bouton-secondaire"><span className="dm-futurlog-ferme">Ouvrir un ticket Futurlog</span><span className="dm-futurlog-ouvert">Ne pas ouvrir de ticket</span></summary>
        {valides.length === 0 ? <p className="secondaire marge-nulle">Aucune commande dans cette demande  : un ticket Futurlog porte toujours une commande.</p> : (
          <form action={ecrireAFuturlog} className="formulaire dm-formulaire" data-futurlog-nouveau>
            <input type="hidden" name="dossier" value={dossierId} />
            {valides.length === 1 ? <input type="hidden" name="commande" value={valides[0]} /> : (
              <label className="champ-etiquete">
                <span className="dm-etiquette">Commande</span>
                <select name="commande" className="champ" required defaultValue={valides[0]}>
                  {valides.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            )}
            <ModeleFuturlogChoix modeles={modeles} valeurs={valeurs} produits={produits} commandeInitiale={valides[0]} demande={dossierId} />
            <label className="champ-etiquete">
              <span className="dm-etiquette">Titre{valides.length === 1 ? ` (commande ${valides[0]} ajoutée)` : ' (n° de commande ajouté)'}</span>
              <input name="sujet" className="champ" maxLength={200} required />
            </label>
            <label className="champ-etiquete">
              <span className="dm-etiquette">Message</span>
              <textarea name="texte" className="champ" rows={4} maxLength={5000} required />
            </label>
            <AideFuturlog dossierId={dossierId} />
            <PiecesPourFuturlog pieces={pieces} demandee={null} cochees={new Set()} envoyees={new Set()} maintenant={maintenant} />
            <GarderModele />
            <BoutonAction className="bouton bouton-secondaire" disabled={!ouvert} attributs={{ 'data-creer-ticket-futurlog': '' }}>Envoyer à Futurlog</BoutonAction>
          </form>
        )}
      </details>
      <p className="caption marge-nulle"><Link href={`/modeles/futurlog?demande=${dossierId}`} data-gerer-modeles-futurlog>Créer ou modifier une réponse type Futurlog</Link></p>
    </section>
  );
}
