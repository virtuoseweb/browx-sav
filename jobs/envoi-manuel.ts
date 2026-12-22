// Contrôle du fil d'un envoi manuel (lot L6, docs/application.md §3) : une seule fonction pure, appelée par l'application AU MOMENT D'ÉCRIRE le
// message (elle cherche le dernier message client) et par le passage (jobs/actions.ts) JUSTE AVANT l'envoi (elle vérifie que le message client
// auquel on répond est toujours le dernier). Mêmes contrôles qu'un envoi automatique (executerUn) : message présent, aucun message de
// l'équipe arrivé depuis (C4) ni aucun de nos envois, automatiques compris (jamais deux réponses), destinataire relu dans le fil (jamais notre boîte, un no-reply ni une adresse invalide) et même demandeur que
// le dossier, fil retenu par analyserFil (ni rebond, ni réponse automatique, ni fil écarté), dernier message client inchangé, rebond, Message-ID.
// Aucune lecture ni écriture : le fil est fourni, déjà filtré de nos brouillons (sansNosBrouillons) ; `nos` = nos envois du fil (store/db.ts).
// « Fil humain » (docs/application.md §3) : un envoi manuel rend lui-même le fil humain pour le routeur ; le test est donc « aucun message de
// l'équipe après le dernier message client » (C4), pas f.humain : l'équipe peut répondre de nouveau quand la cliente a écrit une autre fois.
import { destinataireDe } from '../connectors/gmail-adresses.ts';
import { ErreurGmail } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { estFormulaire, estRebond } from '../eval/extract.ts';
import { hacherDemandeur } from '../store/db.ts';
import { analyserFil, deLEquipe, estAdresseBrowX, estNotreAttente, estNotreEnvoi } from './entree.ts';
import type { NosEnvois } from './entree.ts';

export type FilManuel =
  | { ok: true; message: MessageGmail; messageGmail: string; destinataire: string; idClient: string }
  | { ok: false; raison: string }; // code court : `fil_<écart>`, `nouveau_message`, `destinataire_refuse:<code>`, …

// SUITE-EQUIPE-1221 (réunion du 21/12 : l'équipe ne pouvait plus tenir la cliente au courant une fois sa propre réponse partie, après un ticket
// Futurlog par exemple) : `apres` = id du DERNIER message du fil que l'équipe avait sous les yeux quand elle a choisi d'écrire de nouveau. Les
// contrôles « jamais deux réponses » portent alors sur ce qui est arrivé APRÈS ce message (une autre réponse partie depuis, un message de
// l'équipe, un nouveau message de la cliente), plus sur ce qui suit le message de la cliente. Un geste humain, jamais un envoi automatique.
// BROUILLON-PREVENIR-1222 (Brow.X, 2026-12-22, « Prévenir sans bloquer ») : un brouillon Gmail de l'équipe, jamais envoyé, ne refuse plus une réponse écrite
// dans l'application ; la page le montre (application/app/(app)/dossiers/[id]/brouillon-gmail.tsx) et il reste dans Gmail. L'appelant retire donc les
// brouillons avant le contrôle, sauf pour une campagne (personne n'a vu l'avertissement de cette demande) et jamais pour un envoi automatique.
export const sansBrouillons = (fil: FilGmail): FilGmail => ({ ...fil, messages: fil.messages.filter((m) => !m.labelIds.includes('DRAFT')) });

export function controlerFilManuel(
  fil: FilGmail, boite: string, nos: NosEnvois, demandeurHache: string | null, messageGmail: string | null, apres: string | null = null,
): FilManuel {
  const refus = (raison: string): FilManuel => ({ ok: false, raison });
  const analyse = analyserFil(fil, boite, nos);
  // Écriture à l'application : le message client est celui que retient analyserFil (dernier message client de l'unité).
  if (messageGmail === null) {
    if (analyse.type !== 'retenu') return refus(`fil_${analyse.raison}`);
    messageGmail = analyse.fil.dernierMessage;
  }
  const i = fil.messages.findIndex((m) => m.id === messageGmail);
  if (i < 0) return refus('message_introuvable');
  const message = fil.messages[i]!;
  // Dérogation bornée (lot 5, 2026-11-16) : une réponse d'attente automatique (MESSAGES_ATTENTE, T15) dit « notre équipe reviendra vers vous » ; la
  // réponse de l'équipe est la réponse promise. Seuls ces envois sont retirés des messages postérieurs, des deux contrôles qui suivent (un vrai envoi
  // porte SENT et l'adresse de la boîte). Tout autre envoi (automatique ou de l'équipe, après l'attente compris) refuse comme avant.
  let debut = i + 1;
  if (apres !== null) {
    const j = fil.messages.findIndex((m) => m.id === apres);
    if (j < i) return refus('suite_introuvable'); // message absent du fil, ou antérieur au message de la cliente
    debut = j + 1;
  }
  const depuis = fil.messages.slice(debut).filter((m) => !estNotreAttente(m, nos));
  // Jamais deux réponses à la même cliente : un envoi de notre part après ce message, NOS ENVOIS AUTOMATIQUES COMPRIS (nosDuFil), est déjà
  // une réponse (relecture du lot L6 : sans cela, une réponse automatique partie entre-temps laissait partir le message manuel aussi).
  if (depuis.some((m) => estNotreEnvoi(m, nos))) return refus('reponse_deja_partie');
  // L'équipe ensuite, comme analyserFil (deLEquipe) : un message de l'équipe, même automatique, rend le fil humain ; un accusé de réception automatique
  // de la boutique (estAccuseAutomatique) n'en est pas un, il n'arrête rien (directive de Simon, 2026-11-23).
  if (depuis.some((m) => deLEquipe(m, boite))) return refus('nouveau_message');
  let destinataire: string;
  try {
    destinataire = destinataireDe(message, boite, estFormulaire(message), (a) => estAdresseBrowX(a, boite));
  } catch (e) {
    return refus(`destinataire_refuse:${e instanceof ErreurGmail ? e.code : 'inconnu'}`);
  }
  // Fermé par défaut : sans demandeur haché, l'adresse du dernier message n'est comparée à aucune identité.
  if (demandeurHache === null) return refus('destinataire_non_verifie');
  if (hacherDemandeur(destinataire) !== demandeurHache) return refus('destinataire_change');
  if (analyse.type !== 'retenu') return refus(`fil_${analyse.raison}`);
  if (analyse.fil.dernierMessage !== messageGmail) return refus('nouveau_message');
  if (depuis.some((m) => estRebond(m))) return refus('rebond');
  const idClient = message.entetes['message-id']?.trim();
  if (!idClient) return refus('message_id_client_absent');
  return { ok: true, message, messageGmail, destinataire, idClient };
}
