// Échanges avec Futurlog dans le dossier (FIL-FUTURLOG-1218, Brow.X 2026-12-18 : « voir le fil reconstitué de futurlog comme gmail » et « envoyer
// directement un ticket futurlog ») : chaque ticket du dossier avec ses messages (relevés au portail par le passage), une réponse dans le ticket, et un
// nouveau ticket lié à une commande du dossier. Lu en base : aucun appel à Futurlog depuis la page. Texte des messages affiché en texte seul.
import 'server-only';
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
import { ticketsManuelsDuDossier } from '../../../../../store/tickets-manuels.ts';
import type { TicketManuelLu } from '../../../../../store/tickets-manuels.ts';
import { annulerMessageFuturlog, ecrireAFuturlog, retirerModeleFuturlog } from './commandes-futurlog.ts';
import { listerModelesFuturlogEquipe } from '../../../../../store/modeles-futurlog-equipe.ts';
import { PREFIXE_MODELE_EQUIPE } from '../../../../lib/modeles-futurlog.ts';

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
  modele_retire: { texte: 'Réponse type Futurlog retirée.', erreur: false },
  modele_introuvable: { texte: 'Réponse type déjà retirée.', erreur: true },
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

function MessageManuel({ m, dossierId, maintenant }: { m: TicketManuelLu; dossierId: number; maintenant: Date }) {
  return (
    <li className="dm-message" data-auteur="nous" data-qui="equipe" data-futurlog-manuel={m.statut}>
      <TeteMessage qui="equipe" detail={ETAT_MANUEL[m.statut]} le={m.envoyeLe ?? m.creeLe} maintenant={maintenant} />
      {m.sujet !== null && <p className="fort marge-nulle">{m.sujet}</p>}
      <TexteMessage texte={m.texte} id={`texte-futurlog-manuel-${m.id}`} />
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

function Ticket({ t, manuels, dossierId, ouvert, maintenant, modeles, valeurs }: { t: TicketDuDossier; manuels: TicketManuelLu[]; dossierId: number; ouvert: boolean; maintenant: Date; modeles: ModeleFuturlog[]; valeurs: Record<string, ValeursCommande> }) {
  const statut = STATUT_TICKET_PORTAIL[t.statut as keyof typeof STATUT_TICKET_PORTAIL] ?? STATUT_TICKET_PORTAIL.autre;
  // Nos messages déjà relevés au portail y figurent : seuls ceux qui n'y sont pas encore (en attente, ou envoyés depuis le dernier relevé) s'ajoutent.
  const aAjouter = manuels.filter((m) => m.statut !== 'envoye' || (m.envoyeLe !== null && m.envoyeLe > t.releveLe));
  const fil = [
    ...t.messages.map((m) => ({ le: m.le, cle: `p${m.id}`, portail: m, manuel: null })),
    ...aAjouter.map((m) => ({ le: m.envoyeLe ?? m.creeLe, cle: `m${m.id}`, portail: null, manuel: m })),
  ].sort((a, b) => a.le.getTime() - b.le.getTime());
  const manquants = t.messagesChezFuturlog - t.messages.length;
  const formulaire = (
    <form action={ecrireAFuturlog} className="formulaire dm-formulaire" data-futurlog-repondre={t.ticket}>
      <input type="hidden" name="dossier" value={dossierId} />
      <input type="hidden" name="ticket" value={t.ticket} />
      <ModeleFuturlogChoix modeles={modeles} valeurs={valeurs} ticket={{ numero: t.ticket, commande: t.commande }} />
      <label className="champ-etiquete">
        <span className="dm-etiquette">Répondre à Futurlog dans ce ticket</span>
        <textarea name="texte" className="champ" rows={3} maxLength={5000} required />
      </label>
      <AideFuturlog dossierId={dossierId} ticket={t.ticket} />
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
      {fil.length === 0 ? <p className="caption secondaire marge-nulle">Messages pas encore relevés : ils s’affichent après le prochain passage du service.</p> : (
        <ol className="dm-messages" data-source="futurlog">
          {fil.map((x) => x.manuel !== null ? <MessageManuel key={x.cle} m={x.manuel} dossierId={dossierId} maintenant={maintenant} /> : (
            <li key={x.cle} className="dm-message" data-auteur={x.portail!.auteur === 'futurlog' ? 'futurlog' : 'nous'} data-qui={x.portail!.auteur === 'futurlog' ? 'futurlog' : 'nous'}>
              <TeteMessage qui={x.portail!.auteur === 'futurlog' ? 'futurlog' : 'nous'} le={x.portail!.le} maintenant={maintenant} />
              <TexteMessage texte={x.portail!.texte === '' ? '(message sans texte)' : x.portail!.texte} id={`texte-futurlog-${x.portail!.id}`} />
              {x.portail!.pieces > 0 && <span className="caption secondaire dm-piece-ailleurs" data-piece-jointe>{x.portail!.pieces === 1 ? '1 pièce jointe (dans MyFuturLog)' : `${x.portail!.pieces} pièces jointes (dans MyFuturLog)`}</span>}
            </li>
          ))}
        </ol>
      )}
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

export async function EchangesFuturlog({ dossierId, commandes, recherche, maintenant }: {
  dossierId: number; commandes: readonly string[]; recherche: Record<string, string | string[] | undefined>; maintenant: Date;
}) {
  const { db } = base();
  const [tickets, manuels, reglages, modeles, etats] = await Promise.all([
    ticketsDuDossier(db, dossierId, commandes).catch(() => null),
    ticketsManuelsDuDossier(db, dossierId).catch(() => [] as TicketManuelLu[]),
    reglagesEnvoiManuel(db).catch(() => null),
    modelesFuturlog(db).catch(() => [] as ModeleFuturlog[]),
    etatsFuturlogDe(db, [...commandes]).catch(() => null),
  ]);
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
  // Nouveaux tickets écrits depuis le dossier : affichés à part tant que le relevé ne les a pas encore rattachés.
  const connus = new Set((tickets ?? []).map((t) => t.ticket));
  const nouveaux = manuels.filter((m) => m.ticketCible === null && (m.ticketFuturlog === null || !connus.has(m.ticketFuturlog)) && m.statut !== 'annule');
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
        <Ticket key={t.ticket} t={t} dossierId={dossierId} ouvert={ouvert} maintenant={maintenant} modeles={modeles} valeurs={valeurs}
          manuels={manuels.filter((m) => m.statut !== 'annule' && (m.ticketCible === t.ticket || (m.ticketCible === null && m.ticketFuturlog === t.ticket)))} />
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
            <ModeleFuturlogChoix modeles={modeles} valeurs={valeurs} />
            <label className="champ-etiquete">
              <span className="dm-etiquette">Titre{valides.length === 1 ? ` (commande ${valides[0]} ajoutée)` : ' (n° de commande ajouté)'}</span>
              <input name="sujet" className="champ" maxLength={200} required />
            </label>
            <label className="champ-etiquete">
              <span className="dm-etiquette">Message</span>
              <textarea name="texte" className="champ" rows={4} maxLength={5000} required />
            </label>
            <AideFuturlog dossierId={dossierId} />
            <GarderModele />
            <BoutonAction className="bouton bouton-secondaire" disabled={!ouvert} attributs={{ 'data-creer-ticket-futurlog': '' }}>Envoyer à Futurlog</BoutonAction>
          </form>
        )}
      </details>
      {equipe.length > 0 && (
        <details className="dm-futurlog-nouveau" data-modeles-futurlog-equipe>
          <summary className="caption">Vos réponses types Futurlog ({equipe.length})</summary>
          <ul className="liste-simple">
            {equipe.map((m) => (
              <li key={m.id} className="rangee">
                <span>{m.titre}</span>
                <form action={retirerModeleFuturlog} className="form-ligne">
                  <input type="hidden" name="dossier" value={dossierId} />
                  <input type="hidden" name="id" value={m.id} />
                  <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-retirer-modele-futurlog': String(m.id) }}>Retirer</BoutonAction>
                </form>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
