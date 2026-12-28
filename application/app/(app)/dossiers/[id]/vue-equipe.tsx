// Page d'une demande vue par l'équipe (lot U4, docs/ux-equipe.md §3.3). Rendue pour les deux rôles ; l'administration a en plus les Détails
// techniques (details-techniques.tsx), rendus côté serveur pour elle seule. Tout ce qui vient de la base s'affiche tout de suite ; Gmail (la
// conversation, le prénom) et Shopify (la commande, le nom) arrivent en flux, chacun sous sa propre attente (Suspense), sans bloquer l'autre.
//
// Ordre de lecture : qui et quoi (en-tête), « En bref », la conversation, Répondre ; à droite au bureau, sous Répondre au téléphone, « Ce que j'ai
// vérifié » et « Ce que le service a fait ». Une seule action à l'encre : « Envoyer ». Les gestes (Envoyer, Annuler, Je m'en occupe, Le service
// peut reprendre, C'est réglé, Pas réglé) postent les mêmes actions qu'avant, avec leurs contrôles de rôle et leurs garde-fous : rien n'est
// assoupli ici. Aucun texte de la machine ne passe : refus et retours sont des listes fermées en mots (lib/demandes.ts, notificationDemande).
import { attendLEquipe, familleEtat } from '../../../../lib/demandes-etat.ts';
import { sensEtat } from '../../../../components/marqueur-etat.tsx';
import { EtiquettePerimetre } from '../../../../components/etiquette-perimetre.tsx';
import { etiquetteSujet } from '../../../../lib/perimetre.ts';
import type { Perimetre } from '../../../../lib/perimetre.ts';
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import 'server-only';
import { BoutonAction, ChampReponse, CiteRepliee, Notification, OrigineFil, PanneauRepliable, TexteMessage } from '../../../../components/conversation-client.tsx';
import { avecGarde, cleActivite, cleNom } from '../../../../lib/lecture-gardee.ts';
import { after } from 'next/server';
import { regler as reglerDemandeAction, rouvrir as rouvrirDemandeAction } from '../../notifications/commandes-notifications.ts';
import { ActualiserDossier } from './bouton-actualiser.tsx';
import { GesteRegle } from '../../../../components/geste-regle.tsx';
import { PiecesJointes } from '../../../../components/pieces-jointes.tsx';
import { DocumentsCommande } from '../../../../components/documents-commande.tsx';
import { listerDocumentsEquipe } from '../../../../../store/documents-equipe.ts';
import { extraireTva } from '../../../../../core/tva.ts';
import { modeFactures } from '../../../../../store/factures.ts';
import { contenuActif } from '../../../../../store/modeles.ts';
import { DOSSIER_MODELES_APP } from '../../../../lib/dossier-modeles.ts';
import { REPONSE_DU_GESTE, texteDuModele } from '../../../../lib/reponses-gestes.ts';
import { EnregistrerDepuisMessage } from '../../../../components/enregistrer-reponse.tsx';
import { resumeDemande, resumeVide } from '../../../../lib/resume-demande.ts';
import type { EnqueteEquipe } from '../../../../lib/enquete-equipe.ts';
import { ReponsesTypes } from '../../../../components/reponses-types.tsx';
import { ReponseSimulee } from '../../../../components/reponse-simulee.tsx';
import { base } from '../../../../lib/base.ts';
import { choixReponses } from '../../../../lib/dossier-reponses.ts';
import { filAvecOrigine } from '../../../../lib/fil-citations.ts';
import type { ElementFil } from '../../../../lib/fil-citations.ts';
import { etatProposition } from '../../../../lib/proposer-reponse.ts';
import { etatBoutonProposer } from '../../../../lib/proposer-base.ts';
import { lirePositionGeste } from '../../../../../store/connaissance.ts';
import type { PositionGeste } from '../../../../../store/connaissance-reglages.ts';
import { texteAEnregistrer, valeursDeLaDemande } from '../../../../lib/reponses-equipe.ts';
import { livraisonDeLaPage } from '../../../../lib/livraison-page.ts';
import { SANS_SUIVI, futurlogDesCommandes, suiviPourReponse } from '../../../../lib/suivi-reponse.ts';
import type { SuiviReponse } from '../../../../lib/suivi-reponse.ts';
import type { Valeurs } from '../../../../lib/variables-reponse.ts';
import { FIL, dateCitee } from '../../../../lib/vocabulaire-fil.ts';
import { RETOUR_FICHE } from '../../../../lib/vocabulaire-logistique.ts';
import { CelluleRetour } from '../../../../components/retour-commande.tsx';
import { AlertesDeLaDemande } from '../../../../components/alertes-futurlog.tsx';
import type { AlerteAffichee } from '../../../../../core/alertes-futurlog.ts';
import type { RetourDeCommande } from '../../../../../store/logistique.ts';
import { Marqueur, SourceIndisponible, Squelette } from '../../../../lib/affichage.tsx';
import { MarqueurUrgente } from '../../../../components/marqueur-etat.tsx';
import { messagesEquipe, reponseDeLEquipe } from '../../../../lib/conversation.ts';
import type { MessageDeLaConversation } from '../../../../lib/conversation.ts';
import {
  actionsDuService, enBref, etatEnMots, faitsVerifies, nomCourt, notificationDemande, quand, filDejaLu, ligneGmail, raisonLaissee, sujetAffiche, sujetDansTitre,
} from '../../../../lib/demandes.ts';
import { valeurFil } from '../../../../lib/demandes-base.ts';
import type { EntreesVerifiees, Fait } from '../../../../lib/demandes.ts';
import { commandeAffichable, hrefCommande } from '../../../../components/crm.tsx';
import { hrefFicheCliente } from '../../../../lib/liaison-demande.ts';
import { lireActiviteClient, lireNomsParIds } from '../../../../lib/lecture-directe.ts';
import type { ClientShopify, FilsAffiches, Lecture, MessageAffiche } from '../../../../lib/lecture-directe.ts';
import { TEXTE_PREREMPLI } from '../../../../lib/libelles.ts';
import { lireReponsePrete } from '../../../../../store/reponses-pretes-lues.ts';
import { remplir } from '../../../../lib/variables-reponse.ts';
import { LivraisonSuivi } from '../../../../components/livraison-suivi.tsx';
import { numerosLivraisonAffichables } from '../../../../lib/livraison.ts';
import { CARTE } from '../../../../lib/vocabulaire-simulations.ts';
import { BOUTONS, DEMANDE, DEMANDES, LIVRAISON, REFUS_MANUEL } from '../../../../lib/vocabulaire-equipe.ts';
import { ReclamationsAReglerEquipe } from '../../../../components/reclamations-a-regler.tsx';
import { reglerReclamationAction } from './commandes-relance.ts';
import type { GroupeDemandes } from '../../../../lib/vocabulaire-equipe.ts';
import { estAdresseBrowX } from '../../../../../jobs/entree.ts';
import { hacherDemandeur } from '../../../../../store/db.ts';
import { PREFIXES_EXECUTEUR } from '../../../../../store/tableau.ts';
import type { EtatMain } from '../../../../../store/reglages.ts';
import { Etiquettes, libelleOuEtiquette } from '../../../../components/etiquettes.tsx';
import { sujetAffine, texteParleDe } from '../../../../lib/vocabulaire-categories.ts';
import type { SousCategorieLue } from '../../../../lib/vocabulaire-categories.ts';
import type { DossierResume, ElementChronologie } from '../../../../../store/vue-client.ts';
import { annuler, repondre } from './commandes-envoi-manuel.ts';
import { traduireMessage } from './commandes-traduction.ts';
import { BrouillonGmail } from './brouillon-gmail.tsx';
import { EchangesFuturlog, MessageFuturlog, lireEchangesFuturlog } from './echanges-futurlog.tsx';
import { intercaler, messagesFuturlogDuFil } from '../../../../lib/fil-futurlog.ts';
import type { EchangesLus, MessageFuturlogDuFil } from '../../../../lib/fil-futurlog.ts';
import { EnvoisProgrammes } from './envoi-programme.tsx';
import { NotesDemande } from './notes.tsx';
import { LiensDirects, ticketsDuDossier } from './liens-directs.tsx';
import { REPONSE_PREVUE, SUIVI_DIRECT } from '../../../../lib/vocabulaire-repondre.ts';
import { numerosAffiches, profilCliente } from '../../../../lib/repere-demande.ts';
import { TeteMessage, dateComplete } from './tete-message.tsx';
import type { Qui } from './tete-message.tsx';
import { cleMessageEnFrancais, texteATraduire } from '../../../../lib/traduction.ts';
import { TRADUCTION } from '../../../../lib/vocabulaire-traduction.ts';
import { lireTraductions, reponsesDansLaLangue } from '../../../../../store/traductions.ts';
import { prendre, rendre } from './commandes-main.ts';
import { rouvrir, traiter } from '../../exceptions/commandes-exceptions.ts';
import '../demandes.css';

export type MessageFil = MessageAffiche & { filId: string };
export interface Bloquant { id: number; statut: string }
export interface ExceptionDuJour { id: number; le: Date; urgente: boolean; marque: { par: string; le: Date } | null }

export interface DonneesDemande {
  d: DossierResume;
  // Réponse de l'équipe (identifiant Gmail, lu côté serveur seulement) → carte « Le service aurait… » de cette réponse (`simulation-12`). Aucun
  // identifiant Gmail n'est écrit dans la page : seule la clé de la carte l'est.
  cartesParReponse?: ReadonlyMap<string, string>;
  fils: string[]; // fils proposés à la réponse (au plus FILS_MAX)
  chronologie: ElementChronologie[];
  groupe: GroupeDemandes;
  recuLe: Date; // date de la demande, la même que la liste (lib/demandes-base.ts dateDemandeEnBase) : le dernier message de la cliente chez Gmail, sinon l'heure de lecture
  recuSource: 'gmail' | 'lecture';
  actionsDesDecisions?: ReadonlyMap<number, readonly string[]>; // codes d'action de chaque décision, pour dire « aurait » au conditionnel
  ombre?: { decision: number; routeAujourdhui: string; codeMessage: string | null; motif: string } | null; // ce que le routeur aurait fait avant la réponse de l'équipe
  clienteAttend?: boolean; // lot L0 : un fil se termine par un message de la cliente, sans réponse de l'équipe depuis (lib/demandes-base.ts, clienteAttendEnBase)
  clienteApresHumain?: boolean; // lot L0 : idem, sur un fil HUMAIN (clienteApresReponseGmailEnBase)
  reponseGmailLe: Date | null; // lot E1 : réponse tapée dans Gmail qui compte pour le groupe (lib/demandes-base.ts, faitsDeLaDemande)
  sujet: string | null; // clé de sujet (lib/demandes.ts)
  etiquettes?: readonly string[]; // tout ce dont elle parle, sujet compris (lib/etiquettes.ts)
  sousCategorie?: SousCategorieLue | null; // détail de « Autre » (IA, route d'ombre ou motif) de la dernière décision du routeur ; absent : le sujet seul
  reglages: { arret: boolean; actif: boolean; illisible: boolean };
  jeton: boolean; // un passage peut être lancé tout de suite
  mains: EtatMain[];
  aTraiter: ExceptionDuJour[];
  bloques: Map<string, Bloquant>;
  autresFils: Set<string>;
  incertainAutreFil: boolean; // une réponse d'issue inconnue (ambigu) sur une autre conversation de la cliente
  lecture: Promise<Lecture<FilsAffiches>> | null;
  boite: string | null;
  shopify: Promise<Lecture<ClientShopify>> | null;
  verifiees: Omit<EntreesVerifiees, 'shopify'>;
  retours?: ReadonlyMap<string, readonly RetourDeCommande[]>; // retours gardés des commandes citées (RETOURS-FICHE-1202), par le seul n° de commande
  alertes?: readonly AlerteAffichee[]; // alertes de Futurlog encore utiles sur ces commandes (ALERTES-FUTURLOG-1224)
  identiteId?: string | null; // client Shopify retrouvé par le passage (decisions.client_shopify_id) : son nom, quand aucune commande citée ne le donne
  recherche: Record<string, string | string[] | undefined>;
  maintenant: Date;
}

// Couleur de l'état : la table unique de lib/demandes-etat.ts (réunion du 17/12), la même que la liste.
const EN_ATTENTE = new Set(['brouillon_prevu', 'planifie', 'prevu']);
export const messagesDe = (lus: FilsAffiches): MessageFil[] => lus.fils.flatMap((f) => f.messages.map((m) => ({ ...m, filId: f.id })));

// Qui écrit pour Brow.X : la boîte SAV et toute adresse de son domaine (jobs/entree.ts estAdresseBrowX, la règle du moteur) ; boîte inconnue : personne.
const deNous = (adresse: string, boite: string | null): boolean => boite !== null && estAdresseBrowX(adresse.trim(), boite);
// Message de la cliente : son adresse a l'empreinte du demandeur de la demande (store/db.ts). Demandeur inconnu, ou clé d'empreinte absente : tout
// message hors Brow.X est le sien (rien de mieux à affirmer).
function deLaCliente(adresse: string, demandeur: string | null): boolean {
  if (demandeur === null) return true;
  try { return hacherDemandeur(adresse) === demandeur; } catch { return true; }
}

// Adresse de la demandeuse, sans repli : demandeur inconnu ou clé d'empreinte absente, personne n'est reconnue (contrairement à deLaCliente).
function estLaDemandeuse(adresse: string, demandeur: string | null): boolean {
  if (demandeur === null) return false;
  try { return hacherDemandeur(adresse) === demandeur; } catch { return false; }
}

// Dernier message de la cliente lu dans Gmail (ni brouillon, ni de Brow.X) : seuls ses messages comptent, une collègue ou un transporteur en copie
// ne donne ni le nom ni l'heure de l'en-tête.
function dernierDeLaCliente(lus: FilsAffiches, boite: string | null, demandeur: string | null): MessageFil | null {
  return messagesDe(lus).filter((m) => !m.brouillon && !deNous(m.adresse, boite) && deLaCliente(m.adresse, demandeur)).sort((a, b) => b.date - a.date)[0] ?? null;
}

// Adresses distinctes des formulaires d'une même conversation Gmail ; plus d'une : deux clientes mêlées.
function clientesDesFormulaires(lus: FilsAffiches, boite: string | null): string[] {
  const parFil = lus.fils.map((f) => [...new Set(f.messages.filter((m) => !m.brouillon && !deNous(m.adresse, boite) && /^(nouveau message de client|new customer message)/i.test(m.objet)).map((m) => m.adresse.toLowerCase()))]);
  return parFil.find((a) => a.length > 1) ?? [];
}

// --- En-tête : qui, quel sujet, quand elle a écrit, combien de commandes ---

function Titre({ nom, sujet, phrase, fiche = null, perimetre = null, profil = null }: { nom: string | null; sujet: string; phrase: ReactNode; fiche?: string | null; perimetre?: Perimetre | null; profil?: ReturnType<typeof profilCliente> }) {
  const h1 = <h1 className="display-md dm-titre" data-titre-demande>{nom === null ? (sujet === DEMANDE.sujetInconnu ? sujet : DEMANDE.titreSansNom(sujetDansTitre(sujet))) : `${nom}, ${sujetDansTitre(sujet)}`}</h1>;
  // Réunion du 21/12 : profil de la cliente en un mot à côté de son nom (lib/repere-demande.ts profilCliente), la raison au survol.
  const badge = profil === null ? null : <span className="dm-profil" data-profil={profil.cle} title={profil.detail}>{profil.libelle}</span>;
  return (
    <div className="dm-titre-bloc">
      {perimetre === null && badge === null ? h1 : <div className="entete-titre">{h1}{badge}{perimetre !== null && <EtiquettePerimetre perimetre={perimetre} />}</div>}
      <p className="secondaire dm-phrase">{phrase}</p>
      {/* Accès direct à la fiche de la cliente : jamais son empreinte à l'écran, seulement l'adresse du lien. */}
      {fiche !== null && <p className="dm-phrase marge-nulle"><Link href={fiche} data-fiche-cliente>{DEMANDE.voirSaFiche}</Link></p>}
    </div>
  );
}

async function TitreLu({ perimetre = null, sujet, lecture, shopify, boite, demandeur, maintenant, identiteId = null, recuLe, recuSource }: {
  perimetre?: Perimetre | null; sujet: string; lecture: DonneesDemande['lecture']; shopify: DonneesDemande['shopify']; boite: string | null; demandeur: string | null; maintenant: Date; identiteId?: string | null;
  recuLe: Date; recuSource: 'gmail' | 'lecture';
}) {
  const [g, s, parId] = await Promise.all([lecture ?? Promise.resolve(null), shopify ?? Promise.resolve(null), identiteId === null ? Promise.resolve(null) : avecGarde({ db: base().db, differer: after }, cleNom(identiteId), () => lireNomsParIds(process.env, [identiteId]))]);
  const derniere = g?.etat === 'ok' ? dernierDeLaCliente(g.valeur, boite, demandeur) : null;
  const client = s?.etat === 'ok' ? s.valeur.client : null;
  // Nom Shopify (commande citée, puis client retrouvé par le passage), sinon le nom lu dans l'e-mail (en-tête ou champ « Nom » du formulaire).
  const nomRetrouve = parId?.etat === 'ok' && identiteId !== null ? parId.valeur[identiteId] ?? null : null;
  const nom = nomCourt(client?.nom) ?? nomCourt(nomRetrouve) ?? nomCourt(derniere?.de);
  // Même compte que la fiche (lireActiviteClient, annulées retirées et dites à part) ; lecture en échec : aucun nombre plutôt qu'un autre.
  const activite = client?.id ? await avecGarde({ db: base().db, differer: after }, cleActivite(client.id), () => lireActiviteClient(process.env, client.id!)) : null;
  const v = activite?.etat === 'ok' ? activite.valeur?.ventes ?? null : null;
  const partiel = activite?.etat === 'ok' && activite.valeur !== null && activite.valeur.partiel;
  // Même date que la liste, la vue par cliente et l'accueil (une seule source, lib/demandes-base.ts dateDemandeEnBase) : celle de Gmail quand la base la connaît,
  // sinon l'heure où le service a lu le message, dite « lu » ; jamais la lecture directe du fil, qui ferait dire autre chose à la page qu'à la liste.
  const dateEcrit = recuSource === 'gmail' ? DEMANDE.aEcrit(quand(recuLe, maintenant)) : DEMANDE.sonMessageLu(quand(recuLe, maintenant));
  const phrases = [dateEcrit, v !== null && v.commandes > 0 && DEMANDE.commandes(v.commandes, v.annulees, partiel)];
  // Fiche : le client de la commande citée, sinon celui retrouvé par le passage, sinon la fiche par empreinte du demandeur (lib/liaison-demande.ts).
  const fiche = hrefFicheCliente({ shopifyId: client?.id, identiteId, empreinte: demandeur });
  const profil = v === null ? null : profilCliente({ commandes: v.commandes, total: v.total, devise: v.devise, rfm: activite?.etat === 'ok' ? activite.valeur?.rfm ?? null : null });
  return <Titre nom={nom} sujet={sujet} phrase={phrases.filter(Boolean).join(' ') || null} fiche={fiche} perimetre={perimetre} profil={profil} />;
}

function GestesMain({ dossierId, mains }: { dossierId: number; mains: EtatMain[] }) {
  if (mains.length === 0) return null;
  const libres = mains.filter((m) => m.etat !== 'HUMAIN');
  const prises = mains.filter((m) => m.priseParEquipe);
  const humains = mains.filter((m) => m.etat === 'HUMAIN');
  const geste = (action: typeof prendre, fil: string, libelle: string, attribut: string) => (
    <form action={action} className="form-ligne" data-main={attribut}>
      <input type="hidden" name="dossier" value={dossierId} />
      <input type="hidden" name="fil" value={fil === 'tous' ? 'tous' : valeurFil(fil)} />
      <BoutonAction className="bouton bouton-secondaire">{libelle}</BoutonAction>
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

// --- La conversation ---

// E-mail de la boutique cité par le premier message (lib/fil-citations.ts) : premier élément du fil, replié, à sa date.
function Origine({ e, rang }: { e: Extract<ElementFil<MessageFil>, { genre: 'origine' }>; rang: number }) {
  const de = e.entete?.expediteur ?? null;
  const date = dateCitee(e.entete, true);
  const detail = [de === null ? null : FIL.deLaPart(de), date === null ? null : FIL.ecritLe(date)].filter((x) => x !== null).join(' · ');
  return <OrigineFil resume={FIL.origine(e.nature, dateCitee(e.entete), e.par === 'nous')} detail={detail === '' ? null : detail} texte={e.texte} id={`texte-origine-${rang}`} />;
}

export function Message({ m, propre, cite, nom, demandeur, maintenant, rang, dossierId, carte, enregistrer = null, traduction = null }: {
  m: MessageDeLaConversation<MessageFil>; propre: string; cite: string | null; nom: string; demandeur: string | null; maintenant: Date; rang: number; dossierId: number;
  carte: string | null; enregistrer?: ReactNode; // le bouton « Enregistrer comme réponse type », posé seulement sur un message de l'équipe
  // TRADUCTION-1215 : message reçu dans une autre langue ; `faite` : le français gardé en base, l'original replié dessous ; sinon le bouton.
  traduction?: { faite: { texte: string; langue: string } | null; source: string } | null;
}) {
  const nous = m.auteur.de === 'nous';
  const cliente = !nous && deLaCliente(m.message.adresse, demandeur);
  // Réunion du 17/12 : qui a écrit se voit d'un coup d'œil, par une pastille de couleur constante (tete-message.tsx). Nos messages : l'équipe (dans
  // l'application ou dans Gmail) ou le service automatique ; la cliente par son nom ; une autre adresse (un transporteur, une copie) par le sien.
  // Réunion du 21/12 : un e-mail de Futurlog dans la conversation prend la couleur de Futurlog (orange), pas celle d'une autre adresse.
  const qui: Qui = nous ? (m.auteur.de === 'nous' ? m.auteur.par : 'equipe') : cliente ? 'cliente' : /@([a-z0-9-]+\.)*futurlog\.(fr|com)$/i.test(m.message.adresse.trim()) ? 'futurlog' : 'autre';
  const auteur = nous ? null : cliente ? nomCourt(m.message.de) ?? nom : nomCourt(m.message.de);
  const le = new Date(m.message.date);
  return (
    <li className="dm-message" data-auteur={nous ? 'nous' : cliente ? 'cliente' : 'autre'} data-qui={qui} id={carte === null ? undefined : `reponse-${carte}`}>
      <TeteMessage qui={qui} nom={auteur} le={le} maintenant={maintenant} />
      {/* Aucun identifiant Gmail dans la page : l'ancre du texte est son rang. */}
      {traduction?.faite != null ? (
        <>
          <p className="caption secondaire marge-nulle" data-traduit={traduction.faite.langue}>{TRADUCTION.traduitDe(traduction.faite.langue)}</p>
          <TexteMessage texte={traduction.faite.texte} id={`texte-message-${rang}`} />
          <details className="dm-original" data-original>
            <summary className="caption">{TRADUCTION.original}</summary>
            <TexteMessage texte={propre} id={`texte-original-${rang}`} />
          </details>
        </>
      ) : (
        <>
          <TexteMessage texte={propre} id={`texte-message-${rang}`} />
          {traduction != null && (
            <form action={traduireMessage} className="form-ligne" data-traduire>
              <input type="hidden" name="dossier" value={dossierId} />
              <input type="hidden" name="texte" value={traduction.source} />
              <input type="hidden" name="rang" value={rang} />
              <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-traduire-message': String(rang) }}>{TRADUCTION.traduire}</BoutonAction>
            </form>
          )}
        </>
      )}
      {cite !== null && <CiteRepliee texte={cite} id={`texte-cite-${rang}`} resume={FIL.voirCite} />}
      {/* Les liens des pièces portent des empreintes (components/pieces-jointes.tsx), jamais un identifiant Gmail. Sans description des pièces
          (fixture ancienne), le simple rappel reste. */}
      {(m.message.pieces?.length ?? 0) > 0
        ? <PiecesJointes dossierId={dossierId} filId={m.message.filId} messageId={m.message.id} pieces={m.message.pieces} />
        : m.message.piecesJointes && <span className="caption secondaire" data-piece-jointe>{DEMANDE.pieceJointe}</span>}
      {/* Réponse de l'équipe simulée par le service : lien court vers sa carte « Le service aurait… ». */}
      {reponseDeLEquipe(m.auteur) && enregistrer}
      {carte !== null && <a className="caption dm-lien-carte" href={`#${carte}`} data-lien-carte>{CARTE.voirCarte}</a>}
    </li>
  );
}

// Gmail non lu : un message de la cliente par message réel lu par le routeur (une décision du routeur par message Gmail, jamais une décision de
// l'exécuteur des envois ni un rejeu en double), sans corps et sans heure de réception (la base ne la garde pas) : jamais un texte supposé.
const EXECUTEUR = new RegExp(`^(${PREFIXES_EXECUTEUR.join('|')}):`);
export function messagesDuRouteur(chronologie: ElementChronologie[]): Extract<ElementChronologie, { genre: 'decision' }>[] {
  const vus = new Set<string>();
  return chronologie.filter((e): e is Extract<ElementChronologie, { genre: 'decision' }> => {
    if (e.genre !== 'decision' || EXECUTEUR.test(e.messageGmail) || vus.has(e.messageGmail)) return false;
    vus.add(e.messageGmail);
    return true;
  });
}
function MessagesSansCorps({ chronologie, supprimee = false }: { chronologie: ElementChronologie[]; supprimee?: boolean }) {
  const recus = messagesDuRouteur(chronologie);
  if (recus.length === 0) return null;
  return (
    <ol className="dm-messages">
      {recus.map((e) => <li key={e.id} className="dm-message" data-auteur="cliente" data-qui="cliente"><p className="secondaire dm-sans-corps">{supprimee ? DEMANDE.texteSupprime : DEMANDE.texteNonLu}</p></li>)}
    </ol>
  );
}

// Une ligne de la conversation déjà rendue, avec son heure : les messages Futurlog s'y intercalent sans changer son ordre ni ses rangs.
interface LigneDuFil { le: Date; premier: boolean; rendu: ReactNode }
function ListeDuFil({ lignes, futurlog, maintenant }: { lignes: LigneDuFil[]; futurlog: MessageFuturlogDuFil[]; maintenant: Date }) {
  return (
    <ol className="dm-messages" data-source="gmail">
      {intercaler(lignes, futurlog).map((e) => (e.de === 'futurlog' ? <MessageFuturlog key={e.x.cle} m={e.x} maintenant={maintenant} /> : e.x.rendu))}
    </ol>
  );
}
async function FilAvecFuturlog({ lignes, echanges, maintenant }: { lignes: LigneDuFil[]; echanges: Promise<EchangesLus>; maintenant: Date }) {
  return <ListeDuFil lignes={lignes} futurlog={messagesFuturlogDuFil(await echanges)} maintenant={maintenant} />;
}

async function ConversationLue({ demande, lecture, chronologie, boite, demandeur, maintenant, dossierId, cartesParReponse, echanges }: {
  demande: DonneesDemande;
  lecture: Promise<Lecture<FilsAffiches>>; chronologie: ElementChronologie[]; boite: string | null; demandeur: string | null; maintenant: Date; dossierId: number;
  cartesParReponse: ReadonlyMap<string, string>; echanges: Promise<EchangesLus>;
}) {
  const l = await lecture;
  // Conversation supprimée dans Gmail (404) : dite comme telle, jamais « réessayez » ; le service ne la redemande plus.
  if (l.etat !== 'ok' && l.statut === 404) {
    return (
      <>
        <p className="message-etat etat-attention" data-conversation-supprimee>{DEMANDE.conversationSupprimee}</p>
        <MessagesSansCorps chronologie={chronologie} supprimee />
      </>
    );
  }
  if (l.etat !== 'ok') {
    return (
      <>
        <SourceIndisponible source="Gmail" lecture={l} role="equipe" />
        <MessagesSansCorps chronologie={chronologie} />
      </>
    );
  }
  const messages = messagesEquipe(chronologie, messagesDe(l.valeur), boite, (a) => deNous(a, boite));
  // TRADUCTION-1215 : messages reçus dans une autre langue (jamais les nôtres), avec leur traduction déjà gardée en base (collecte ou clic).
  const aTraduire = new Map(messages.filter((m) => m.auteur.de !== 'nous').flatMap((m) => {
    const t = texteATraduire(m.message.texte);
    return t === null ? [] : [[m.message.id, t] as const];
  }));
  const traduites = aTraduire.size === 0 ? new Map() : await lireTraductions(base().db, [...aTraduire.values()].map(cleMessageEnFrancais)).catch(() => new Map());
  const traductionDe = (id: string) => {
    const t = aTraduire.get(id);
    if (t === undefined) return null;
    const g = traduites.get(cleMessageEnFrancais(t));
    // Gardé « fr » : le message était déjà en français (le détecteur s'est trompé), rien à montrer.
    if (g !== undefined && g.langueSource === 'fr') return null;
    return { faite: g === undefined ? null : { texte: g.texte, langue: g.langueSource }, source: t };
  };
  const derniere = dernierDeLaCliente(l.valeur, boite, demandeur);
  const nom = nomCourt(derniere?.de) ?? DEMANDE.cliente;
  // Réunion du 21/12 : Gmail range parfois les formulaires de deux clientes dans la même conversation (même objet, même minute) : on le dit.
  const melangees = clientesDesFormulaires(l.valeur, boite);
  if (messages.length === 0) return <p className="secondaire marge-nulle">{DEMANDE.conversationVide}</p>;
  const lignes = filAvecOrigine(messages, (a) => deNous(a, boite) || estLaDemandeuse(a, demandeur)).map((x, i): LigneDuFil => (x.genre === 'origine'
    ? { le: x.le, premier: true, rendu: <Origine key={i} e={x} rang={i + 1} /> }
    : { le: new Date(x.m.message.date), premier: false, rendu: <Message key={i} m={x.m} propre={x.propre} cite={x.cite} nom={nom} demandeur={demandeur} maintenant={maintenant} rang={i + 1} dossierId={dossierId}
      traduction={traductionDe(x.m.message.id)}
      enregistrer={<Suspense fallback={null}><EnregistrerLu x={demande} texte={texteAEnregistrer(x.m.message.texte)} /></Suspense>}
      carte={x.m.auteur.de === 'nous' ? cartesParReponse.get(x.m.message.id) ?? null : null} /> }));
  return (
    <>
      {melangees.length > 1 && <p className="message-etat etat-attention" role="status" data-clientes-melangees>{DEMANDE.clientesMelangees(derniere?.de ?? null)}</p>}
      {/* Les tickets lents ou illisibles ne retiennent jamais la conversation : elle s'affiche d'abord sans eux. */}
      <Suspense fallback={<ListeDuFil lignes={lignes} futurlog={[]} maintenant={maintenant} />}>
        <FilAvecFuturlog lignes={lignes} echanges={echanges} maintenant={maintenant} />
      </Suspense>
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

// Date (ms) du dernier message de la cliente que la page montre, postée avec la réponse : un message d'elle plus récent dans Gmail fait refuser
// l'envoi (« La cliente a écrit entre-temps »). Une date, jamais un identifiant Gmail. Rien tant que Gmail n'a pas répondu (aucun contrôle de plus).
async function VuLe({ lecture, boite, demandeur }: { lecture: DonneesDemande['lecture']; boite: string | null; demandeur: string | null }) {
  const l = lecture === null ? null : await lecture;
  const derniere = l?.etat === 'ok' ? dernierDeLaCliente(l.valeur, boite, demandeur) : null;
  // SUITE-EQUIPE-1221 : dernier message du fil montré (tous auteurs) : permet un message de suite quand notre réponse est déjà la dernière.
  const dates = l?.etat === 'ok' ? messagesDe(l.valeur).filter((m) => !m.brouillon).map((m) => m.date) : [];
  const dernierFil = dates.length === 0 ? null : { date: Math.max(...dates) };
  return (
    <>
      {derniere !== null && <input type="hidden" name="vu" value={derniere.date} />}
      {dernierFil !== null && <input type="hidden" name="vu_fil" value={dernierFil.date} />}
    </>
  );
}

// Réponses types, proposition et enregistrement (lot « Répondre ») : les valeurs de la demande viennent des lectures déjà lancées par la page (Gmail,
// Shopify, Futurlog gardé), attendues ici sous Suspense ; une lecture en échec laisse la valeur vide, donc visible et bloquante, jamais inventée.
type LectureGmailPage = Awaited<NonNullable<DonneesDemande['lecture']>> | null;
type LectureShopifyPage = Awaited<NonNullable<DonneesDemande['shopify']>> | null;
// Suivi du colis (réunion du 2026-12-23) : lu en direct dans Shopify, pour les seules commandes de la cliente ; Futurlog gardé complète.
async function suiviLu(x: DonneesDemande, shopify: LectureShopifyPage): Promise<SuiviReponse & { renvoi?: string }> {
  const fiches = shopify?.etat === 'ok' ? shopify.valeur.fiches.map((f) => ({ numero: f.numero, commande: f.commande, duClient: f.duClient })) : null;
  const numeros = numerosLivraisonAffichables(x.verifiees.numeros.filter(commandeAffichable), fiches, x.verifiees.retrouvee);
  // RENVOI-SUIVI-1223 : une commande renvoyée se suit par le colis de son renvoi (Futurlog), jamais par le premier envoi que Shopify garde.
  const { lignes: futurlog, renvois } = futurlogDesCommandes(x.verifiees.futurlog, numeros);
  if (renvois.length > 1) return SANS_SUIVI;
  const lues = await Promise.all(numeros.filter((n) => renvois.every((r) => r.commande !== n)).map((n) => livraisonDeLaPage(n).catch(() => null)));
  const suivi = suiviPourReponse(
    lues.flatMap((l) => (l?.etat === 'ok' && l.valeur !== null ? [l.valeur] : [])), futurlog.flatMap((l) => l.expeditions.flatMap((e) => e.colis)),
    renvois.length === 0 ? null : renvois[0]!.expeditions.flatMap((e) => e.colis),
  );
  return { ...suivi, ...(renvois[0]?.renvoi === undefined ? {} : { renvoi: renvois[0].renvoi }) };
}
async function valeursLues(x: DonneesDemande, lecture: LectureGmailPage, shopify: LectureShopifyPage): Promise<Valeurs> {
  const derniere = lecture?.etat === 'ok' ? dernierDeLaCliente(lecture.valeur, x.boite, x.d.client) : null;
  return valeursDeLaDemande({
    nomShopify: shopify?.etat === 'ok' ? (shopify.valeur.client?.nom ?? null) : null,
    nomGmail: derniere?.de ?? null, emailGmail: derniere?.adresse ?? null, commandes: x.verifiees.numeros,
    suivis: [], suivi: await suiviLu(x, shopify),
  });
}

// Bouton « Enregistrer comme réponse type » d'un message de l'équipe : mêmes valeurs de la demande que les réponses types, attendues sous leur propre attente.
async function EnregistrerLu({ x, texte }: { x: DonneesDemande; texte: string }) {
  const [lecture, shopify] = await Promise.all([
    x.lecture === null ? null : x.lecture.catch(() => null),
    x.shopify === null ? null : x.shopify.catch(() => null),
  ]);
  return <EnregistrerDepuisMessage texte={texte} valeurs={await valeursLues(x, lecture, shopify)} />;
}

async function ReponsesTypesLues({ x }: { x: DonneesDemande }) {
  const { db } = base();
  const [lecture, shopify, choix, avant, geste] = await Promise.all([
    x.lecture === null ? null : x.lecture.catch(() => null),
    x.shopify === null ? null : x.shopify.catch(() => null),
    choixReponses(db).catch(() => []),
    etatProposition(db, x.maintenant),
    lirePositionGeste(db).catch((): PositionGeste => 'coupe'),
  ]);
  // Lot K6 : avec le geste « à confirmer », la réponse tirée de ce que le service sait reste possible quand le proposeur d'avant est coupé.
  const proposition = etatBoutonProposer(avant, geste);
  const colisLivre = x.verifiees.observations.some((o) => o.etat === 90 && x.verifiees.numeros.includes(o.commande));
  return <ReponsesTypes dossierId={x.d.id} choix={choix} valeurs={await valeursLues(x, lecture, shopify)} proposition={proposition} colisLivre={colisLivre}
    langue={await langueDeLaCliente(x, lecture)} traduireAuto={await reponsesDansLaLangue(db).catch(() => false)} />;
}

// TRADUCTION-1215 : langue du dernier message de la cliente, lue dans sa traduction gardée ; null en français, sans traduction ou langue inconnue.
async function langueDeLaCliente(x: DonneesDemande, lecture: LectureGmailPage): Promise<string | null> {
  const derniere = lecture?.etat === 'ok' ? dernierDeLaCliente(lecture.valeur, x.boite, x.d.client) : null;
  const t = derniere === null ? null : texteATraduire(derniere.texte);
  if (t === null) return null;
  const g = (await lireTraductions(base().db, [cleMessageEnFrancais(t)]).catch(() => new Map())).get(cleMessageEnFrancais(t));
  return g === undefined || g.langueSource === 'fr' || g.langueSource === 'xx' ? null : g.langueSource;
}

// Lot L3 : « Voir la réponse que le service aurait écrite », sous la carte « Le service aurait… » d'une demande qu'il vous aurait laissée. Mêmes valeurs
// (prénom, nom : le filtre de noms du proposeur) et même état de l'interrupteur que « Proposer une réponse » ; le texte revient en lecture seule.
export async function ReponseSimuleeLue({ x, fil }: { x: DonneesDemande; fil: string }) {
  const { db } = base();
  const [lecture, shopify, proposition] = await Promise.all([
    x.lecture === null ? null : x.lecture.catch(() => null),
    x.shopify === null ? null : x.shopify.catch(() => null),
    etatProposition(db, x.maintenant),
  ]);
  return <ReponseSimulee dossierId={x.d.id} fil={fil} valeurs={await valeursLues(x, lecture, shopify)} proposition={proposition} />;
}

// REPONSE-PRETE-1216 : la réponse préparée par le passage (gardée en base, encore valable : aucun message ni envoi depuis) est posée dans le champ,
// variables remplies avec les valeurs de la demande ; les passages à vérifier (date, montant, remboursement…) sont listés juste au-dessus.
// Le n° du dossier part avec le formulaire : le serveur recalcule l'origine (telle quelle ou retouchée). Rien ne part sans le clic Envoyer.
async function ChampAvecReponsePrete({ x }: { x: DonneesDemande }) {
  const d = x.d;
  const prete = await lireReponsePrete(base().db, d.id).catch(() => null);
  const facture = prete === null ? await factureAPreparer(x) : null;
  const modele = facture === null ? null : await contenuActif(base().db, REPONSE_DU_GESTE.facture as never, DOSSIER_MODELES_APP).catch(() => null);
  let defaut = (modele === null ? null : texteDuModele(modele, facture)) ?? TEXTE_PREREMPLI;
  if (prete !== null) {
    const [lecture, shopify] = await Promise.all([
      x.lecture === null ? null : x.lecture.catch(() => null),
      x.shopify === null ? null : x.shopify.catch(() => null),
    ]);
    defaut = `${remplir(prete.gabarit, await valeursLues(x, lecture, shopify)).texte}${TEXTE_PREREMPLI}`;
  }
  const aVerifier = prete === null ? [] : [...new Set(prete.aVerifier.map((a) => a.extrait === null ? (DEMANDE.aVerifierGlobal[a.regle] ?? null) : `« ${a.extrait} »`).filter((t): t is string => t !== null))];
  // GESTES-CONSEILLES-AFFICHES-1219 : les gestes conseillés gardés avec le brouillon, en mots ; un code sans libellé n'est pas montré.
  const gestes = prete === null ? [] : prete.gestes.map((g) => DEMANDE.gesteConseille[g]).filter((t): t is string => t !== undefined);
  return (
    <>
      {prete !== null && (
        <div className="dm-reponse-prete" data-reponse-prete={d.id} role="status">
          <input type="hidden" name="reponse_prete" value={d.id} />
          <p className="caption marge-nulle fort">{DEMANDE.reponsePrete}</p>
          {gestes.length > 0 && <p className="caption marge-nulle" data-gestes-conseilles=""><span className="fort">{DEMANDE.gestesConseilles}</span> {gestes.join(' · ')}</p>}
          {aVerifier.length > 0 && <p className="caption marge-nulle dm-a-verifier" data-a-verifier=""><span className="fort">{DEMANDE.aVerifier}</span> <mark>{aVerifier.join(' · ')}</mark></p>}
        </div>
      )}
      <ChampReponse cle={`reponse-demande-${d.id}`} id="reponse-texte" nom="texte" etiquette={DEMANDE.champ} defaut={defaut} max={5000} decrit="reponse-aide" />
    </>
  );
}

// FACTURE-PREPAREE-1228 (#19988 : « la demande est simple, avec toutes les infos ») : elle parle de facture, la demande attend l'équipe et sa seule commande est nommée (jamais
// trouvée par la seule adresse, arbitrage 9) : la facture est cochée, sa correction se remplit seule et la réponse type est posée. Il reste à relire et envoyer.
const FACTURE_COCHEE = ['facture'] as const; // même référence à chaque rendu
async function factureAPreparer(x: DonneesDemande): Promise<string | null> {
  const numero = x.verifiees.numeros[0];
  if (!attendLEquipe(x.groupe) || x.etiquettes?.includes('facture') !== true || numero === undefined || x.verifiees.numeros.length !== 1 || (x.verifiees.retrouvee ?? null) === 'adresse') return null;
  // La facture porte un nom et une adresse : jamais préparée si Shopify ne dit pas que cette commande est la sienne (un n° mal recopié désigne une autre personne).
  const shopify = x.shopify === null ? null : await x.shopify.catch(() => null);
  return shopify?.etat === 'ok' && shopify.valeur.fiches.some((f) => f.numero === numero && f.duClient) ? numero : null;
}

// FACTURES-1219 : factures et documents des commandes de la demande, à voir, corriger et joindre à la réponse. Le n° de TVA écrit par la cliente
// (core/tva.ts, un seul candidat valide) est proposé dans la correction ; l'équipe le vérifie.
async function DocumentsLus({ x }: { x: DonneesDemande }) {
  const lecture = x.lecture === null ? null : await x.lecture.catch(() => null);
  const derniere = lecture?.etat === 'ok' ? dernierDeLaCliente(lecture.valeur, x.boite, x.d.client) : null;
  const tva = derniere === null ? null : extraireTva(derniere.texte);
  const demande = derniere !== null && /factur|invoice|rechnung|fattura|factura/i.test(derniere.texte);
  const pro = (await modeFactures(base().db).catch(() => 'simple')) === 'pro';
  const documentsEquipe = await listerDocumentsEquipe(base().db).catch(() => null); // migration 0108 pas encore passée : dit dans le bloc
  return <DocumentsCommande documentsEquipe={documentsEquipe?.map(({ id, titre, taille }) => ({ id, titre, taille })) ?? null} dossierId={x.d.id} commandes={x.verifiees.numeros} tvaLue={tva?.ok ? tva.valeur : null} ouvert={demande} dejaCoches={(await factureAPreparer(x)) !== null ? FACTURE_COCHEE : []} pro={pro} />;
}

function Repondre({ x }: { x: DonneesDemande }) {
  const { d, fils, reglages, jeton, bloques, autresFils, chronologie, maintenant } = x;
  if (fils.length === 0) return null;
  const libres = fils.filter((f) => !bloques.has(f) && !autresFils.has(f));
  const bloque = libres.length === 0 ? (fils.map((f) => bloques.get(f)).find((b) => b !== undefined) ?? null) : null;
  const autreFil = libres.length === 0 && bloque === null;
  // Ce qui coupe l'envoi, un état à la fois, dans l'ordre du serveur : réglages illisibles, pause, envois de l'équipe pas ouverts.
  const coupure = reglages.illisible ? DEMANDE.reglagesIllisibles : reglages.arret ? REFUS_MANUEL.arret_actif : !reglages.actif ? REFUS_MANUEL.envoi_manuel_coupe : null;
  const ouvert = coupure === null && libres.length > 0;
  // Une réponse d'issue inconnue (ici ou sur une autre conversation) : on ne sait pas si elle est partie ; jamais « attendez qu'elle parte ».
  const raison = coupure ?? (bloque !== null ? (bloque.statut === 'ambigu' ? DEMANDE.incertain : REFUS_MANUEL.deja_en_attente)
    : autreFil ? (x.incertainAutreFil ? DEMANDE.incertainAutre : REFUS_MANUEL.reponse_en_cours_autre_fil) : null);
  // Conversation proposée : celle du dernier message lu parmi les libres. Chaque conversation se nomme par son dernier message lu par le service.
  const dernierRecu = new Map<string, Date>();
  for (const e of messagesDuRouteur(chronologie)) dernierRecu.set(e.filId, e.le);
  const choix = libres.length > 0 ? libres : fils;
  const ordre = [...choix].sort((a, b) => (dernierRecu.get(b)?.getTime() ?? 0) - (dernierRecu.get(a)?.getTime() ?? 0));
  const attente = [...bloques.values()].filter((b) => EN_ATTENTE.has(b.statut));
  // Délai annoncé seulement s'il est connu : lancement accepté à l'instant (planifie), tournée (attente_planifie) ; sinon aucun délai.
  const prevue = chronologie.some((e) => e.genre === 'envoi' && e.statut === 'planifie' && libres.includes(e.filId));
  const manuel = typeof x.recherche.manuel === 'string' ? x.recherche.manuel : null;
  const enAttente = manuel === 'planifie' ? DEMANDE.enAttente : manuel === 'attente_planifie' ? DEMANDE.enAttenteTournee : DEMANDE.enAttenteSansDelai;
  return (
    <section className="section dm-repondre" aria-labelledby="titre-repondre">
      <h2 id="titre-repondre" className="display-sm">{DEMANDE.repondre}</h2>
      {/* Réunion du 21/12 : statut des réponses programmées (texte visible, « en cours d'envoi », page rafraîchie, marque une fois partie). */}
      <EnvoisProgrammes dossierId={d.id} attente={attente} enAttente={enAttente} chronologie={chronologie} lecture={x.lecture} maintenant={maintenant} annuler={annuler} />
      {/* Emplacement réservé à la réponse proposée (lot IA-5) : vide tant qu'il n'y a pas de proposition, et rien n'est annoncé. */}
      <div data-emplacement="proposition" hidden />
      <Suspense fallback={null}><BrouillonGmail lecture={x.lecture} /></Suspense>
      {fils.length > 0 && <Suspense fallback={null}><ReponsesTypesLues x={x} /></Suspense>}
      <form action={repondre} className="formulaire dm-formulaire" data-envoi-manuel={ouvert ? 'actif' : 'coupe'}>
        <input type="hidden" name="dossier" value={d.id} />
        {/* Lot K6 : posé par « Proposer une réponse » quand la réponse vient de ce que le service sait ; l'origine est recalculée par le serveur. */}
        <input type="hidden" name="proposition_base" defaultValue="" />
        <Suspense fallback={null}><VuLe lecture={x.lecture} boite={x.boite} demandeur={d.client} /></Suspense>
        {ordre.length === 1 ? <input type="hidden" name="fil" value={valeurFil(ordre[0]!)} /> : (
          <label className="champ-etiquete">
            <span className="dm-etiquette">{DEMANDE.repondreA}</span>
            <select name="fil" className="champ" required defaultValue={valeurFil(ordre[0]!)}>
              {ordre.map((f) => {
                const le = dernierRecu.get(f);
                return <option key={valeurFil(f)} value={valeurFil(f)}>{le === undefined ? DEMANDE.cliente : DEMANDE.sonMessage(quand(le, maintenant))}</option>;
              })}
            </select>
          </label>
        )}
        <Suspense fallback={<ChampReponse cle={`reponse-demande-${d.id}`} id="reponse-texte" nom="texte" etiquette={DEMANDE.champ} defaut={TEXTE_PREREMPLI} max={5000} decrit="reponse-aide" />}>
          <ChampAvecReponsePrete x={x} />
        </Suspense>
        <Suspense fallback={null}><DocumentsLus x={x} /></Suspense>
        {prevue && <p className="caption marge-nulle" data-reponse-prevue>{REPONSE_PREVUE}</p>}
        <p id="reponse-aide" className="caption secondaire marge-nulle">{DEMANDE.signature}{ouvert ? ` ${jeton ? DEMANDE.departImmediat : DEMANDE.departTournee}` : ''}</p>
        <div className="dm-envoyer">
          {/* Ce qui manque au texte et coupe « Envoyer » : posé ici par components/reponses-types.tsx, juste au-dessus du bouton. */}
          <div id="reponse-manque" role="status" className="dm-statut" />
          <BoutonAction className="bouton bouton-principal" disabled={!ouvert} decrit={raison === null ? 'reponse-manque-texte' : 'reponse-raison'} attributs={{ 'data-envoyer': '' }}>
            {BOUTONS.envoyer}
          </BoutonAction>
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
          {commandeAffichable(c.commande) && <li className="dm-fait dm-fait-lien"><Link href={hrefCommande(c.commande)} data-lien-commande>{DEMANDE.voirCommande(c.commande)}</Link></li>}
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
  return (
    <>
      <ListeFaits entrees={{ ...x.verifiees, shopify: fiches }} shopify={s} maintenant={x.maintenant} />
      {/* Lot A : le même bloc « Livraison et suivi » que la page commande, une fois par commande de la cliente lue (5 au plus) ; jamais pour la commande d'une autre adresse. Les colis Futurlog sont déjà dans les faits ci-dessus. */}
      {numerosLivraisonAffichables(x.verifiees.numeros.filter(commandeAffichable), fiches, x.verifiees.retrouvee).map((n) => (
        <section key={n} className="dm-autres" data-livraison={n} aria-label={`${LIVRAISON.titre}, commande ${n}`}>
          <h3 className="dm-etiquette">{LIVRAISON.titre} · <span className="code">{n}</span></h3>
          <Suspense fallback={<Squelette lignes={3} hauteur={24} libelle={LIVRAISON.lectureEnCours} />}><LivraisonSuivi numero={n} role="equipe" lectureP={livraisonDeLaPage(n)} avecFuturlog={false} /></Suspense>
        </section>
      ))}
    </>
  );
}

// `enquete` (lot D1, enquete-verifiee.tsx) : l'enquête en mots, en tête du panneau ; avec elle, « rien à vérifier » n'est pas dit.
function Verifie({ x, enquete, autres }: { x: DonneesDemande; enquete: ReactNode; autres: ReactNode }) {
  const sansCommande = x.verifiees.numeros.length === 0;
  return (
    <PanneauRepliable resume={<span className="fort">{DEMANDE.verifie}</span>}>
      <div className="dm-panneau" data-verifie>
        {enquete}
        {sansCommande ? (enquete === null ? <p className="secondaire marge-nulle">{DEMANDE.sansCommande}</p> : null) : (
          <Suspense fallback={<ListeFaits entrees={{ ...x.verifiees, shopify: null }} shopify={null} maintenant={x.maintenant} />}>
            <FaitsLus x={x} />
          </Suspense>
        )}
        {autres !== null && (
          <section className="dm-autres" data-autres-demandes aria-labelledby="titre-autres-demandes">
            <h3 id="titre-autres-demandes" className="dm-etiquette">{DEMANDE.autresDemandes}</h3>
            {autres}
          </section>
        )}
      </div>
    </PanneauRepliable>
  );
}

// Réunion du 21/12 : les colis revenus en tête de la colonne de droite, hors du panneau replié, pour être vus sans chercher.
function ColisRevenus({ x }: { x: DonneesDemande }) {
  const blocs = x.verifiees.numeros.flatMap((n) => {
    const r = x.retours?.get(n);
    return r === undefined || r.length === 0 ? [] : [{ n, r }];
  });
  if (blocs.length === 0) return null;
  return (
    <div className="dm-panneau dm-colis-revenus" data-colis-revenus>
      {blocs.map(({ n, r }) => (
        <section key={n} className="dm-autres" data-retour-demande={n} aria-label={`${RETOUR_FICHE.titre}, commande ${n}`}>
          <h3 className="dm-etiquette">{RETOUR_FICHE.titre} · <span className="code">{n}</span></h3>
          <CelluleRetour numero={n} retours={r} />
        </section>
      ))}
    </div>
  );
}

// Réunion du 2026-12-23 : le suivi du colis et les liens vers Shopify et Futurlog en tête de la colonne de droite, hors du panneau replié.
async function SuiviDirect({ x }: { x: DonneesDemande }) {
  const s = await suiviLu(x, x.shopify === null ? null : await x.shopify.catch(() => null));
  if (s.lien === null && s.numero === null) return null;
  const libelle = [s.renvoi === undefined ? null : `${LIVRAISON.renvoi} ${s.renvoi}`, s.transporteur, s.numero].filter((v) => v !== null).join(' · ');
  return (
    <p className="dm-suivi-direct marge-nulle" data-suivi-direct>
      {s.lien === null ? <span>{SUIVI_DIRECT.titre} : <span className="code">{libelle}</span></span> : (
        <a href={s.lien} target="_blank" rel="noopener noreferrer" className="bouton bouton-secondaire">{SUIVI_DIRECT.suivre}{libelle === '' ? '' : <> · <strong>{libelle}</strong></>} ↗</a>
      )}
    </p>
  );
}

function AccesDirects({ x }: { x: DonneesDemande }) {
  if (x.verifiees.numeros.length === 0 && ticketsDuDossier(x.chronologie).length === 0) return null;
  return (
    <div className="dm-panneau" data-acces-directs>
      <Suspense fallback={null}><SuiviDirect x={x} /></Suspense>
      <LiensDirects commandes={x.verifiees.numeros} chronologie={x.chronologie} />
    </div>
  );
}

function FaitParLeService({ x }: { x: DonneesDemande }) {
  const derniereDecision = [...x.chronologie].reverse().find((e) => e.genre === 'decision' && !EXECUTEUR.test(e.messageGmail));
  const actions = actionsDuService(x.chronologie, x.aTraiter.flatMap((a) => (a.marque === null ? [] : [a.marque])), {
    maintenant: x.maintenant, actionsDesDecisions: x.actionsDesDecisions, ombre: x.ombre ?? null, reponseGmailLe: x.reponseGmailLe, derniereDecision: derniereDecision?.id ?? null,
  });
  return (
    <PanneauRepliable resume={<span className="fort">{DEMANDE.fait}</span>}>
      <div className="dm-panneau" data-service>
        {actions.length === 0 ? <p className="secondaire marge-nulle">{DEMANDE.rienFait}</p> : (
          <ol className="dm-faits">
            {actions.map((a, i) => (
              <li key={i} className="dm-fait" data-alerte={a.alerte ? '' : undefined}>
                <span>{a.texte}</span>
                <time className="caption secondaire" dateTime={a.le.toISOString()} title={dateComplete(a.le)}>{quand(a.le, x.maintenant)}</time>
              </li>
            ))}
          </ol>
        )}
      </div>
    </PanneauRepliable>
  );
}

// --- La page ---

// `enquete` et `demander` : blocs du lot D1 (enquete-verifiee.tsx), construits par la page ; null : rien de rendu. `autres` : ses autres demandes (autres-demandes.tsx).
// `validation` : fiche de validation d'une réclamation Futurlog (components/fiche-validation.tsx, construite par la page), sous la conversation.
// `remboursement` : fiches de feu vert du remboursement de la demande (components/fiche-remboursement.tsx, construites par la page), sous la fiche de validation.
// `marketing` : marques « réponse à la campagne » du lot M3 (components/marques-marketing.tsx), sous l'en-tête ; null : rien de rendu.
// `enqueteEnMots` : la même enquête, pour « En bref » (lib/resume-demande.ts) ; null : la phrase du sujet et la raison seules.
export function VueEquipe({ x, enquete = null, demander = null, autres = null, service = null, validation = null, remboursement = null, marketing = null, enqueteEnMots = null }: {
  x: DonneesDemande; enqueteEnMots?: EnqueteEquipe | null; enquete?: ReactNode; demander?: ReactNode; autres?: ReactNode; service?: ReactNode; validation?: ReactNode; remboursement?: ReactNode; marketing?: ReactNode;
}) {
  const { d, groupe, sujet, chronologie, maintenant } = x;
  const lu = sujetAffine(sujetAffiche(sujet), x.sousCategorie, attendLEquipe(groupe));
  // « Autre » ou aucun sujet : le titre dit la première étiquette connue (la santé seulement s'il n'y a rien d'autre).
  const libelleSujet = libelleOuEtiquette(lu, x.etiquettes ?? []);
  const bref = enBref(sujet);
  // HISTORIQUE-FUTURLOG-1222 : une seule lecture des tickets, pour la conversation et pour « Échanges avec Futurlog » ; ne rejette jamais.
  const commandesFuturlog = [...new Set([...(d.commande === null ? [] : [d.commande]), ...d.commandes, ...(x.verifiees.retrouvee === 'adresse' ? x.verifiees.numeros : [])])];
  const echanges = lireEchangesFuturlog(d.id, commandesFuturlog);
  const numeros = numerosAffiches([...x.verifiees.numeros, d.commande]);
  // Raison du passage de main : la décision ouverte la plus récente.
  const ouverte = [...x.aTraiter].reverse().find((a) => a.marque === null);
  const decision = ouverte === undefined ? undefined : chronologie.find((e) => e.genre === 'decision' && e.id === ouverte.id);
  // Seulement quand la demande attend l'équipe : répondue (dans Gmail ou par le service), la raison du passage de main n'est plus vraie.
  const raison = attendLEquipe(groupe) && decision?.genre === 'decision' ? raisonLaissee(decision.motif, { a: decision.intentionA, b: decision.intentionB, langue: decision.langue, filDejaLu: filDejaLu(decision, chronologie.flatMap((e) => (e.genre === 'decision' ? [e] : []))) }) : null;
  // Pièce jointe non demandée : la pièce n'est jamais lue, le texte l'est ; la ligne dit le sujet quand les deux lectures s'accordent.
  const texteParle = attendLEquipe(groupe) && decision?.genre === 'decision' ? texteParleDe(decision.motif, { a: decision.intentionA, b: decision.intentionB }) : null;
  const resume = resumeDemande({ groupe, sujet, demande: bref, raison, texteParle, enquete: enqueteEnMots, maintenant });
  const priseParVous = x.mains.some((m) => m.priseParEquipe);
  const tousHumains = x.mains.length > 0 && x.mains.every((m) => m.etat === 'HUMAIN');
  // Lot E1 : la réponse tapée dans Gmail, datée ; elle remplace la phrase générale ci-dessous (une seule ligne sur le même fait), et la reprend
  // quand le fil est HUMAIN.
  const reponseGmail = x.reponseGmailLe === null ? null : quand(x.reponseGmailLe, maintenant);
  const ligneEntete = ligneGmail({ priseParVous, tousHumains, groupe, clienteApresHumain: x.clienteApresHumain === true, reponseGmail });
  const planifie = [...chronologie].reverse().find((e) => e.genre === 'envoi_manuel' && e.statut === 'planifie');
  const dernierManuel = [...chronologie].filter((e) => e.genre === 'envoi_manuel').sort((a, b) => b.le.getTime() - a.le.getTime() || b.id - a.id)[0];
  const notification = notificationDemande(x.recherche, {
    planifie: planifie?.id ?? null,
    mainPrise: priseParVous,
    mainRendue: !priseParVous,
    annule: dernierManuel?.genre === 'envoi_manuel' && dernierManuel.statut === 'annule',
    ouvertes: x.aTraiter.filter((a) => a.marque === null).length,
    marquees: x.aTraiter.filter((a) => a.marque !== null).length,
    reglee: chronologie.some((e) => e.genre === 'ticket' && e.statut === 'leve' && e.detail === 'constat_equipe'),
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
        {/* Réunion du 21/12 : le n° de commande en gras, en tête de la demande. */}
        {numeros.length > 0 && <p className="dm-commande-tete marge-nulle" data-commande-tete>{numeros.length > 1 ? 'Commandes' : 'Commande'} {numeros.map((n, i) => <strong key={n}>{i > 0 && ' · '}{n}</strong>)}</p>}
        <Suspense fallback={<Titre nom={null} sujet={libelleSujet} perimetre={etiquetteSujet(sujet)} phrase={<span className="squelette dm-squelette-phrase" aria-hidden="true" />} />}>
          <TitreLu perimetre={etiquetteSujet(sujet)} sujet={libelleSujet} lecture={x.lecture} shopify={x.shopify} boite={x.boite} demandeur={x.d.client} maintenant={maintenant} identiteId={x.identiteId ?? null} recuLe={x.recuLe} recuSource={x.recuSource} />
        </Suspense>
        {(x.etiquettes?.length ?? 0) > 1 && <Etiquettes cles={x.etiquettes!} />}
        <div className="dm-entete-gestes">
          {/* L'état d'abord, puis les gestes ; « Actualiser » (relire Gmail et Shopify) en dernier, c'est le moins utilisé. */}
          <Marqueur famille={familleEtat(groupe, priseParVous)} titre={sensEtat(groupe, priseParVous)}>
            <span data-groupe-demande={groupe}>{etatEnMots(groupe, priseParVous)}</span>
          </Marqueur>
          {/* Relecture du tour 2 : l'étiquette « Urgente » de la liste et d'Aujourd'hui se retrouve ici, tant que la demande attend l'équipe. */}
          {attendLEquipe(groupe) && chronologie.some((e) => e.genre === 'decision' && e.urgente) && <MarqueurUrgente />}
          <GestesMain dossierId={d.id} mains={x.mains} />
          <GesteRegle dossierId={d.id} aTraiter={x.aTraiter} clienteAttend={x.clienteAttend === true} traiter={traiter} rouvrir={rouvrir} />
          {/* NOTIFICATIONS-1215 : sans exception du jour à marquer, « C'est réglé » clôt la demande elle-même ; réglée, « Rouvrir ». */}
          {x.aTraiter.length === 0 && (
            <form action={groupe === 'reglees' ? rouvrirDemandeAction : reglerDemandeAction} className="form-ligne">
              <input type="hidden" name="dossier" value={d.id} />
              <input type="hidden" name="retour" value={`/dossiers/${d.id}`} />
              <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-regler-demande': groupe === 'reglees' ? 'rouvrir' : 'regler' }}>{groupe === 'reglees' ? 'Rouvrir' : 'C’est réglé'}</BoutonAction>
            </form>
          )}
          <ActualiserDossier dossierId={x.d.id} />
        </div>
        {priseParVous && <p className="caption secondaire marge-nulle dm-main" data-main-etat="prise">{DEMANDE.vousVousEnOccupez}</p>}
        {ligneEntete !== null && (ligneEntete.marque === 'reponse-gmail'
          ? <p className="caption secondaire marge-nulle dm-main" data-reponse-gmail>{ligneEntete.texte}</p>
          : <p className="caption secondaire marge-nulle dm-main" data-main-etat={ligneEntete.marque}>{ligneEntete.texte}</p>)}
        {marketing}
      </header>

      {notification !== null && (
        <Notification
          texte={notification.texte} erreur={notification.erreur} fermer={DEMANDE.fermer}
          action={notification.annuler === null ? undefined : (
            <form action={annuler} className="form-ligne">
              <input type="hidden" name="dossier" value={d.id} />
              <input type="hidden" name="id" value={notification.annuler} />
              <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-annuler-notification': '' }}>{BOUTONS.annuler}</BoutonAction>
            </form>
          )}
        />
      )}

      <div className="dm-colonnes">
        <div className="dm-principal">
          {!resumeVide(resume) && (
            <section className="dm-bref" aria-labelledby="titre-bref" data-groupe={groupe}>
              <h2 id="titre-bref" className="dm-etiquette">{DEMANDE.enBref}</h2>
              {bref !== null && <p className="marge-nulle">{bref}</p>}
              {resume.situation !== null && <p className="marge-nulle" data-bref-situation>{resume.situation}</p>}
              {raison !== null && <p className="marge-nulle secondaire" data-raison-laissee>{raison}</p>}
              {texteParle !== null && <p className="marge-nulle secondaire" data-texte-parle-de>{texteParle}</p>}
              {resume.action !== null && <p className="marge-nulle" data-bref-action>{resume.action}</p>}
              {/* Réunion du 21/12 : de la raison au détail étape par étape (mis en évidence plus bas). */}
              {raison !== null && <a href="#service" className="dm-lien-detail">Voir le détail étape par étape</a>}
            </section>
          )}
          <ReclamationsAReglerEquipe dossierId={d.id} chronologie={chronologie} action={reglerReclamationAction} />
          <section className="section" aria-labelledby="titre-conversation">
            <h2 id="titre-conversation" className="display-sm">{DEMANDE.conversation}</h2>
            {x.lecture === null ? <MessagesSansCorps chronologie={chronologie} /> : (
              <Suspense fallback={<ConversationAttente />}>
                <ConversationLue demande={x} lecture={x.lecture} chronologie={chronologie} boite={x.boite} demandeur={x.d.client} maintenant={maintenant} dossierId={d.id} cartesParReponse={x.cartesParReponse ?? new Map()} echanges={echanges} />
              </Suspense>
            )}
          </section>
          {/* FIL-FUTURLOG-1218 : tickets Futurlog du dossier, leurs messages, et l'écriture à Futurlog. */}
          <Suspense fallback={null}>
            <EchangesFuturlog dossierId={d.id} commandes={commandesFuturlog} lus={echanges} recherche={x.recherche} maintenant={maintenant} />
          </Suspense>
          {validation}
          {remboursement}
          <Repondre x={x} />
          {/* « Demander sur cette demande » (lot D1), sous Répondre : rendu seulement si l'agent est ouvert. */}
          {demander}
          {/* Cartes « Le service aurait… » : ce que le service aurait fait avant chaque réponse de l'équipe ; indépendantes de la lecture de Gmail.
              Sous Répondre (lot UI 5) : c'est l'historique et l'avis, pas le geste du moment ; Répondre arrivait après 1 000 px d'étapes. */}
          <div className="dm-alerte-detail" data-alerte-detail={raison !== null ? 'laissee' : 'traitee'}>{service}</div>
        </div>
        <aside className="dm-cote">
          <AccesDirects x={x} />
          <AlertesDeLaDemande alertes={x.alertes ?? []} />
          <ColisRevenus x={x} />
          <Suspense fallback={null}><NotesDemande dossierId={d.id} commandes={x.verifiees.numeros} maintenant={maintenant} /></Suspense>
          <Verifie x={x} enquete={enquete} autres={autres} />
          <FaitParLeService x={x} />
        </aside>
      </div>
    </div>
  );
}
