// DOCUMENTS-IA-1223 (Simon, 2026-12-23 : « pourquoi le système lui-même n'utilise pas les documents quand il faut les envoyer et les demander au client […] et
// vérifier qu'il soit complété avant de faire les actions ») : une demande que les règles n'ont pas su classer recevait une réponse de l'IA sans l'attestation que
// T7 et T4 joignent (aucune T4 ni T7 partie depuis le lancement du 2026-12-20). Le CODE choisit le document d'après les faits lus (Futurlog, tickets, échanges) ;
// l'IA ne le choisit pas et ne l'écrit pas. Le paragraphe est ajouté sous son texte à l'envoi, comme le suivi du colis, avec les fichiers. L'envoi pose ensuite la
// même attente que T7 ou T4 (`codeDuDocument`) : la réponse de la cliente est lue comme la pièce demandée. Module pur, sans I/O ni client d'IA.
import { colisEntreSesMains } from './ticket-service.ts';
import { stripQuoted } from './anonymize.ts';
import { ecritAvantLivraison } from './livraison.ts';
import { ATTESTATIONS_MANQUANT, ATTESTATIONS_T4, attestationLivreNonRecu, pieceAttestation } from './modeles.ts';
import type { PieceJointe } from './modeles.ts';
import { DELAI_RECLAMATION_JOURS, articleManquant, articleManquantLu, delaiPasse, documentSeulementAccompagne, formulaireAttendu, pieceContraire } from './route/pieces.ts';
import type { CodesPiece, PhotoRecue } from './route/pieces.ts';
import type { Entree, FaitsReprise, Sortie } from './route/types.ts';

export const FAIT_ATTESTATION = 'attestation_jointe';
export const FAIT_JUSTIFICATIFS = 'justificatifs_joints';
// Article manquant sans n° de commande (décision 47 de Simon, « Oui, un message ») : le n° et les justificatifs dans le même message, comme T183.
export const FAIT_SANS_NUMERO = 'justificatifs_sans_numero';
export const NUMERO_CONNU = 'sans_demande_numero'; // une seule commande connue : son n° n'est pas redemandé (l'attestation le porte)
// Codes gardés avec la rédaction, jamais montrés au rédacteur : ce que la cliente a déjà envoyé n'est pas redemandé.
export const PHOTO_DEJA_LA = 'sans_photo_produit';
export const ETIQUETTE_DEJA_LA = 'sans_photo_etiquette';
// Document demandé, revenu incomplet : une seule nouvelle demande, qui nomme ce qui manque, avec le formulaire vierge ; ensuite l'équipe.
// PRODUIT-MANQUANT-1228 (Brow.X, 2026-12-28) : un article manque : l'attestation de non-détention seule ; livrée depuis plus de sept jours, le délai de réclamation n'est pas
// écrit (il serait déjà passé) et la réponse type, qui le donne, ne part pas à la place de celle de l'IA.
export const FAIT_MANQUANT = 'article_manquant';
export const FAIT_DELAI_PASSE = 'delai_reclamation_passe';
export const FAIT_COMPLEMENT = 'attestation_a_completer';
export const MANQUES = ['manque_champs', 'manque_date', 'manque_signature', 'manque_attestation', 'manque_lisibilite', 'manque_format'] as const;
export type Manque = (typeof MANQUES)[number];
export type CodeDocument = 'T7' | 'T4' | 'T183';
export const FLUX_DU_DOCUMENT: Readonly<Record<CodeDocument, 'flux_3' | 'flux_4'>> = { T4: 'flux_3', T183: 'flux_3', T7: 'flux_4' };
export interface DocumentAJoindre { code: CodeDocument; faits: string[] }

// Règle de la décision F3 née de l'attestation lue conforme (core/route.ts suiteDuDossier, même texte : core/documents-ia.test.ts) : seule elle ouvre un ticket sans clic.
export const REGLE_F3_PIECES_LUES = 'R2.2, flux 4 étape 7 (pièces lues conformes, 2026-11-22)';

// Au-delà, la réclamation n'est plus un cas courant (politique de Brow.X : 7 jours) : l'équipe décide.
export const DOCUMENT_JOURS_MAX = 30;
const MODELES_DE_DEMANDE: readonly string[] = ['T4', 'T7', 'T24', 'T49', 'T73', 'T183'];
// La cliente parle déjà de l'attestation (dossier 759 : « l'attestation sur l'honneur dûment complétée et signée ») : la redemander l'ignorerait.
const DOCUMENT_CITE = /attestation|sur l.honneur|justificatif/iu;
const PRODUIT_EN_MAIN: readonly string[] = ['erreur_preparation', 'produit_defectueux'];
const PAS_UNE_ERREUR: readonly string[] = ['livre_non_recu', 'produit_defectueux'];

// `numero` : commande ancrée (n° donné ou lu dans la conversation, identité confirmée). Rend null au moindre doute : la réponse part alors comme avant, sans document.
// `raison` reçoit la cause d'un refus, en code (compteur du passage `redaction_sans_document_<cause>`), seulement quand la demande en appelait un.
type FaitsLus = Pick<FaitsReprise, 'intention' | 'numeroRetenu' | 'numerosStricts' | 'numerosNonAncres'>;
export function documentAJoindre(e: Readonly<Entree>, f: FaitsLus, numero: string | null, o: { reprise?: boolean; raison?: (cause: string) => void } = {}): DocumentAJoindre | null {
  const intentions = [f.intention, e.A?.intention, e.B?.intention].filter((x): x is NonNullable<typeof x> => x != null) as string[];
  const nonRecu = intentions.includes('livre_non_recu') && !intentions.some((x) => PRODUIT_EN_MAIN.includes(x));
  const erreur = !nonRecu && intentions.includes('erreur_preparation') && !intentions.some((x) => PAS_UNE_ERREUR.includes(x));
  if (!nonRecu && !erreur) return null;
  const non = (cause: string): null => {
    o.raison?.(cause);
    return null;
  };
  // Conversation reprise par l'équipe : la conversation est gelée, personne ne suivrait la pièce au retour ; l'équipe demande le document elle-même.
  if (o.reprise === true) return non('reprise');
  if (e.messages.some((m) => DOCUMENT_CITE.test(stripQuoted(m.texte)))) return non('document_cite');
  const pieces = piecesDejaLa(e);
  if (numero === null && erreur && f.numeroRetenu === null && f.numerosStricts === 0 && f.numerosNonAncres === 0 && articleManquantLu(e)) return sansNumero(e, pieces, non);
  const c = numero === null ? undefined : e.commandes[numero];
  if (numero === null || c === undefined) return non('commande_inconnue');
  // Livrée à l'instant de la lecture, tous les colis, et rien de déjà fait par l'équipe.
  if (!c.etatRelu) return non('etat_non_relu');
  // RECU-AVANT-LE-RELEVE-1225 (demande 826) : elle décrit ce qu'elle a reçu ; Futurlog peut dire « en route » longtemps après. L'attestation de non-réception, elle, exige « livré ».
  if (erreur ? !colisEntreSesMains(c) : c.etat !== 90 || c.etatsColis.length === 0 || !c.etatsColis.every((x) => x === 90)) return non('pas_livree');
  // PRODUIT-MANQUANT-1228 (926, #19451) : une erreur dans un colis déjà renvoyé se documente comme une autre ; demander n'ouvre ni ticket ni renvoi. Seulement quand ce colis est
  // livré : encore en route, son message parle du premier, et le renvoi est la solution.
  if (erreur && c.renvoi === true && (c.etat !== 90 || !c.etatsColis.every((x) => x === 90))) return non('commande_traitee');
  if ((nonRecu && c.renvoi === true) || c.annulee || c.remboursement || c.retourExistant || c.articleRembourse) return non('commande_traitee');
  if (nonRecu && ecritAvantLivraison(e, c)) return non('livree_apres_message');
  const age = c.livreeIlYaJours ?? c.expedieeIlYaJours;
  if (age === null || age > DOCUMENT_JOURS_MAX) return non('livraison_ancienne');
  // Aucune réclamation en cours ni récente, tickets de l'équipe compris ; relevé illisible : on ne sait pas, donc non.
  const tickets = e.contexte.ticketsFuturlog?.[numero];
  if (tickets === undefined || tickets === 'inconnu') return non('tickets_non_relus');
  // Un ticket sur la commande d'avant le renvoi parle du premier colis : il n'empêche pas de documenter le second.
  if ((tickets !== 'aucun' && !(erreur && c.renvoi === true)) || e.fil.dossierDejaTicket || e.contexte.reclamations?.[numero] !== undefined) return non('ticket_futurlog');
  if (dejaDemande(e)) return non('deja_demande');
  if (typeof pieces === 'string') return non(pieces);
  if (nonRecu) {
    if (pieces.produitEnMain) return non('produit_visible');
    if (formulaireAttendu(c.carrierCode) === null) return non('transporteur_inconnu');
    if (c.etatsColis.length !== 1) return non('plusieurs_colis'); // la réclamation doit nommer le colis (F3 : un seul n° de suivi)
    return { code: 'T7', faits: [FAIT_ATTESTATION] };
  }
  const passe = delaiPasse(c);
  return { code: 'T4', faits: [FAIT_JUSTIFICATIFS, ...(articleManquant(e, e.messages.map((m) => stripQuoted(m.texte)).join('\n')) ? [FAIT_MANQUANT] : []), ...(passe ? [FAIT_DELAI_PASSE] : []), ...photosLues(pieces)] };
}

const dejaDemande = (e: Readonly<Entree>): boolean =>
  [e.fil.modeleDejaEnvoye, ...e.historiqueEnvois.map((h) => h.modele)].some((m) => m !== null && MODELES_DE_DEMANDE.includes(m));
// Une pièce non lue est peut-être le document lui-même ; une attestation ou une pièce d'identité déjà envoyée : une personne regarde.
interface PiecesLa { produitEnMain: boolean; etiquette: boolean }
function piecesDejaLa(e: Readonly<Entree>): PiecesLa | 'piece_non_lue' | 'piece_a_regarder' {
  const lues: CodesPiece[] = (e.pieces?.lues ?? []).map((p) => p.codes);
  if (e.piecesJointes > 0 && (e.pieces === undefined || e.pieces.nonLue !== null)) return 'piece_non_lue';
  if (lues.some((p) => p.instruction_detectee || p.type_piece === 'attestation' || p.type_piece === 'piece_identite' || p.type_piece === 'illisible')) return 'piece_a_regarder';
  return {
    produitEnMain: lues.some((p) => p.type_piece === 'photo_produit' || (p.produit_visible && p.type_piece !== 'capture_ecran')),
    etiquette: lues.some((p) => (p.type_piece === 'photo_produit' || p.type_piece === 'photo_colis_etiquette') && p.etiquette_lisible === 'oui'),
  };
}
const photosLues = (p: PiecesLa): string[] => [...(p.produitEnMain ? [PHOTO_DEJA_LA] : []), ...(p.etiquette ? [ETIQUETTE_DEJA_LA] : [])];

// Aucun n° écrit ni connu : aucune commande n'est retenue par l'adresse (arbitrage 9) et rien n'en est dit. L'historique lu ne sert qu'à se taire : aucune commande
// livrée depuis 30 jours au plus, ce n'est pas un article manquant. Premier message d'une expéditrice authentifiée seulement (gardes de T183).
function sansNumero(e: Readonly<Entree>, pieces: ReturnType<typeof piecesDejaLa>, non: (cause: string) => null): DocumentAJoindre | null {
  if (!e.expediteur.authentifie || e.expediteur.replyToDifferent) return non('non_authentifie');
  if (e.fil.messagesSortants > 0 || e.fil.dossierDejaTicket || dejaDemande(e)) return non('deja_demande');
  if (e.historiqueLu === false) return non('historique_non_lu');
  const connues = e.autresCommandes.filter((a) => a.etat !== 6);
  const age = (a: (typeof connues)[number]): number | null => a.livreeIlYaJours ?? a.expedieeIlYaJours;
  if (connues.length > 0 && !connues.some((a) => a.etat === 90 && (age(a) ?? Infinity) <= DOCUMENT_JOURS_MAX)) return non('pas_livree');
  if (typeof pieces === 'string') return non(pieces);
  return { code: 'T183', faits: [FAIT_SANS_NUMERO, FAIT_MANQUANT, ...(connues.length === 1 ? [NUMERO_CONNU] : []), ...photosLues(pieces)] };
}

// Attestation de non-réception attendue (flux 4), pièces reçues lues et refusées : ce que la nouvelle demande nomme, d'après les seuls codes de la lecture. null : rien
// à redemander ou un doute (autre formulaire rempli et signé, nom contraire, consigne, panne de lecture) : une personne regarde.
export function complementADemander(e: Readonly<Entree>, s: Pick<Sortie, 'route' | 'motif'>): string[] | null {
  if (s.route !== 'exception' || (s.motif !== 'pieces_non_conformes' && s.motif !== 'pieces_non_lues')) return null;
  if (e.fil.etat !== 'ATTESTATION_ATTENDUE' || e.pieces === undefined || e.fil.dossierDejaTicket) return null;
  if (!e.expediteur.authentifie || e.expediteur.replyToDifferent) return null;
  if (!documentSeulementAccompagne(e)) return null; // « c'est bon, j'ai mon colis » : une personne lit
  const cmd = e.fil.numeroDossier === null ? undefined : e.commandes[e.fil.numeroDossier];
  const attendu = formulaireAttendu(cmd?.carrierCode ?? null);
  if (cmd === undefined || attendu === null || cmd.etat !== 90 || cmd.annulee || cmd.remboursement || cmd.retourExistant) return null;
  const codes = e.pieces.lues.map((p) => p.codes);
  if (codes.some((c) => c.instruction_detectee || pieceContraire(c))) return null;
  const attestations = codes.filter((c) => c.type_piece === 'attestation');
  if (attestations.some((c) => c.attestation_remplie === 'oui' && c.attestation_signee === 'oui' && c.attestation_datee !== 'non')) return null;
  const a = attestations[0];
  if (attestations.length > 1) return null;
  if (a === undefined) {
    if (e.pieces.nonLue !== null) return e.pieces.aucuneLisible === true ? [FAIT_COMPLEMENT, 'manque_format'] : null; // un autre fichier est peut-être l'attestation
    return [FAIT_COMPLEMENT, codes.some((c) => c.type_piece === 'illisible') ? 'manque_lisibilite' : 'manque_attestation'];
  }
  if (e.pieces.nonLue !== null) return null; // la page signée est peut-être la pièce non lue
  const manques: Manque[] = [
    ...(a.attestation_remplie === 'non' ? ['manque_champs' as const] : []),
    ...(a.attestation_datee === 'non' ? ['manque_date' as const] : []),
    ...(a.attestation_signee === 'non' ? ['manque_signature' as const] : []),
  ];
  if (manques.length > 0) return [FAIT_COMPLEMENT, ...manques];
  return a.attestation_remplie === 'illisible' || a.attestation_signee === 'illisible' ? [FAIT_COMPLEMENT, 'manque_lisibilite'] : null;
}
const PHRASE_MANQUE: Readonly<Record<Manque, string>> = {
  manque_champs: 'l’attestation n’est pas entièrement complétée (nom, adresse, numéro du colis ou de la commande)',
  manque_date: 'la date de l’attestation n’est pas indiquée',
  manque_signature: 'l’attestation n’est pas signée',
  manque_attestation: 'l’attestation sur l’honneur de non-réception n’est pas dans votre envoi',
  manque_lisibilite: 'le document reçu n’est pas assez lisible',
  manque_format: 'nous n’avons pas pu ouvrir le fichier reçu (merci d’envoyer une photo JPG ou PNG, ou un PDF, de moins de 5 Mo)',
};

// Document gardé avec la rédaction (`redactions.faits_cites`) : le modèle dont l'envoi vaut la demande. Même règle en SQL dans store/document-redaction.ts.
export const codeDuDocument = (faits: readonly string[] | null | undefined): CodeDocument | null =>
  faits?.includes(FAIT_ATTESTATION) === true || faits?.includes(FAIT_COMPLEMENT) === true ? 'T7' : faits?.includes(FAIT_JUSTIFICATIFS) === true ? 'T4' : faits?.includes(FAIT_SANS_NUMERO) === true ? 'T183' : null;

const enumerer = (x: readonly string[]): string => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} et ${x.at(-1)}`);

// Photos reçues avant la demande de justificatifs, d'après les codes gardés avec la rédaction : le contrôle au retour ne les exige pas une seconde fois.
export const FAITS_PHOTO: readonly string[] = [PHOTO_DEJA_LA, ETIQUETTE_DEJA_LA];
export const photosDejaRecues = (faits: readonly string[] | null | undefined): PhotoRecue[] =>
  [...(faits?.includes(PHOTO_DEJA_LA) === true ? ['photo_produit' as const] : []), ...(faits?.includes(ETIQUETTE_DEJA_LA) === true ? ['photo_etiquette' as const] : [])];

// Faits que le code seul écrit sur la ligne : le rédacteur connaît la famille du document, pas le document (`justificatifs_joints` cité pour T183 donnait T4).
export const FAITS_DOCUMENT: readonly string[] = [FAIT_ATTESTATION, FAIT_JUSTIFICATIFS, FAIT_SANS_NUMERO, FAIT_COMPLEMENT];

// Mots de T7 (docs/flux-livre-non-recu.md) et de T4 (docs/flux-erreur-produit.md), raccourcis ; aucune date promise.
export function paragrapheDocument(faits: readonly string[]): string | null {
  const code = codeDuDocument(faits);
  if (faits.includes(FAIT_COMPLEMENT)) {
    const manques = MANQUES.filter((m) => faits.includes(m));
    if (manques.length === 0) return null;
    return [
      `Il manque encore ${manques.length === 1 ? 'un point' : `${['', '', 'deux', 'trois', 'quatre', 'cinq'][manques.length]} points`} pour ouvrir la réclamation : ${enumerer(manques.map((m) => PHRASE_MANQUE[m]))}.`,
      'Vous trouverez de nouveau l’attestation jointe à cet e-mail. Merci de nous la renvoyer, en réponse à cet e-mail, complétée, datée et signée. Une photo lisible suffit.',
      'Dès réception, nous ouvrons la réclamation auprès de notre service logistique et du transporteur.',
    ].join('\n\n');
  }
  if (code === 'T7') {
    return [
      'Le transporteur indique votre colis comme livré. Avant d’ouvrir une réclamation, pensez à vérifier auprès de vos voisins, de votre entourage et dans votre boîte aux lettres.',
      'Si le colis reste introuvable, merci de nous renvoyer, en réponse à cet e-mail, l’attestation sur l’honneur de non-réception jointe, complétée, datée et signée. Une photo lisible suffit.',
      'Dès réception de ce document, nous ouvrons la réclamation auprès de notre service logistique et du transporteur. Leur réponse peut prendre de 1 à 3 semaines.',
    ].join('\n\n');
  }
  if (code === 'T4' || code === 'T183') {
    const demandes = [
      ...(code === 'T183' && !faits.includes(NUMERO_CONNU) ? ['le numéro de votre commande'] : []),
      ...(faits.includes(PHOTO_DEJA_LA) ? [] : ['une photo de l’ensemble des articles reçus, dans le colis d’origine']),
      ...(faits.includes(ETIQUETTE_DEJA_LA) ? [] : ['une photo de l’étiquette d’expédition présente sur le colis']),
      faits.includes(FAIT_MANQUANT) ? 'une photo ou un scan de l’attestation sur l’honneur de non-détention du produit, complétée et signée (document en pièce jointe)'
        : 'les deux attestations sur l’honneur jointes, complétées et signées (non-détention des produits et non-conformité de la commande)',
    ];
    return [
      `Afin de nous permettre d’ouvrir une réclamation et de trouver une solution dans les meilleurs délais, merci de nous transmettre, en réponse à cet e-mail :\n${demandes.map((d, i) => `• ${d}${i === demandes.length - 1 ? '.' : ' ;'}`).join('\n')}`,
      ...(faits.includes(FAIT_DELAI_PASSE) ? [] : [`Ces pièces justificatives doivent nous être envoyées dans un délai de ${DELAI_RECLAMATION_JOURS} jours à compter de la date de livraison de votre commande.`]),
      'Dès réception de ces documents, nous procéderons aux vérifications nécessaires et reviendrons vers vous pour vous apporter une solution adaptée.',
    ].join('\n\n');
  }
  return null;
}

// PRODUIT-MANQUANT-1228 (Simon, 2026-12-28 : « la bonne réponse a été enregistrée […] mais elle n'en tient pas compte ») : quand la demande ne contient que cette erreur, la réponse
// est la réponse type de l'équipe, mot pour mot (T200, T4 ou T183, version active), et non un texte de l'IA. Pas si elle redemanderait ce que la cliente a déjà donné (T200 seule
// sait retirer une ligne).
export function reponseTypeDuDocument(faits: readonly string[]): 'T200' | 'T4' | 'T183' | null {
  const code = codeDuDocument(faits);
  if (code !== 'T4' && code !== 'T183') return null;
  if (code === 'T4' && faits.includes(FAIT_MANQUANT)) return 'T200';
  return [NUMERO_CONNU, PHOTO_DEJA_LA, ETIQUETTE_DEJA_LA].some((x) => faits.includes(x)) ? null : code;
}
// Le message ne parle-t-il QUE de cette erreur ? Liste fermée, au moindre doute l'IA répond et le juge relit (relecture du 2026-12-28 : « combien de temps se conserve la teinture ? »,
// « annulez l'autre commande », « remboursée sinon je dépose plainte » partaient avec la seule réponse type). `levees` : ce que la préparation a déjà vu (core/redaction.ts).
const AUTRE_DEMANDE = /annul|modif|rembours|[ée]chang|factur|adresse|plainte|avocat|litige|juridi|tribunal|justice|arnaque|escro|honte|inadmissible|inacceptable|paypal|banque|avis (?:n[ée]gatif|google|trust)|promo|r[ée]duction|remise|formation|revend|partenari|conserv|utilis|allerg|br[uû]l|irrit|gonfl|naus[ée]e|douleur|autre commande|prochaine commande|(?:deux|2|mes) commandes|relance|sans r[ée]ponse|toujours pas|d[ée]j[àa] (?:[ée]crit|contact|demand|signal)|t[ée]l[ée]phon|\bappel(?:er|ez)?\b|whatsapp|cass[ée]|d[ée]fectu|(?:fonctionn|march)\p{L}* (?:pas|plus|mal)|p[ée]rim[ée]|fuite|protocole|mode d[’' ]?emploi|\bguide\b/iu;
const QUESTION_PERMISE = /renvo[iy]|envo[iy]|exp[ée]di|\bfaire\b|proc[ée]d|solution|manqu|possible/iu;
const QUESTION_AUTRE = /combien|quand|d[ée]lai|pourquoi|(?:^|\s)o[uù]\s/iu;
const LEVEES_AUTRE: readonly string[] = ['urgence', 'mixte', 'remboursement', 'paiement', 'paiement_facture', 'plainte', 'litige', 'menace', 'langue_etrangere', 'langue_discordante', 'divergence_relue', 'divergence_reprise', 'identite'];
const SEULE_DEMANDE_MAX = 600;
export function seulementCetteErreur(texte: string, levees: readonly string[]): boolean {
  if (levees.some((l) => LEVEES_AUTRE.includes(l))) return false;
  // Formulaire du site : ses étiquettes (« Quel est le sujet de votre demande ? : … ») et le sujet choisi ne sont pas des phrases de la cliente.
  const net = texte.replace(/quel est le sujet de votre demande\s*\?\s*:?[^\n]*?(?=produit manquant ou erreur de commande|livraison \/ suivi de colis|\n|$)/giu, ' ')
    .replace(/produit manquant ou erreur de commande|livraison \/ suivi de colis/giu, ' ');
  if (net.trim().length > SEULE_DEMANDE_MAX || AUTRE_DEMANDE.test(net)) return false;
  return (net.match(/[^.!?\n]*\?/gu) ?? []).every((q) => QUESTION_PERMISE.test(q) && !QUESTION_AUTRE.test(q));
}
// Lignes de T200 déjà satisfaites, retirées, et phrase du délai s'il est passé ; un texte modifié où elles ne se reconnaissent pas reste entier.
const PHRASE_DELAI = /\bd[ée]lai de \d+ (?:jours?|semaines?)\b/iu;
export function sansDejaRecu(corps: string, faits: readonly string[]): string {
  const deja = [...(faits.includes(PHOTO_DEJA_LA) ? [/articles reçus|produits? reçus?/i] : []), ...(faits.includes(ETIQUETTE_DEJA_LA) ? [/étiquette/i] : [])];
  return corps.split('\n').filter((l) => !(l.startsWith('•') && !/attestation/i.test(l) && deja.some((r) => r.test(l))) && !(faits.includes(FAIT_DELAI_PASSE) && PHRASE_DELAI.test(l)))
    .join('\n').replace(/\n{3,}/g, '\n\n');
}

// Fichiers vierges à joindre (empreintes contrôlées à la lecture, core/modeles.ts lirePiece). Transporteur inconnu : ErreurModele, rien n'est envoyé.
export function piecesDuDocument(code: CodeDocument, transporteur: string | null, colis: number, faits: readonly string[] = []): PieceJointe[] {
  return code === 'T7' ? [attestationLivreNonRecu(transporteur, colis)] : (faits.includes(FAIT_MANQUANT) ? ATTESTATIONS_MANQUANT : ATTESTATIONS_T4).map((n) => pieceAttestation(n));
}
