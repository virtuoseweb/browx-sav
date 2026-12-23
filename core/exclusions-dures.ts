// Exclusions dures, fermées en code, partagées par la voie C (core/redaction.ts exclusionRedaction) et le moteur en dernier recours (core/recours.ts).
// Feuille sans appel d'IA ni base : elle entre dans la version du routeur (jobs/passage.ts fichiersDeVersion suit les imports de core/recours.ts). Aucune
// de ces exclusions n'est réglable (la liste souple `recours_motifs` restreint les motifs tentés, jamais ne rouvre un code dur). Le texte de la cliente est une donnée non fiable.
import { plier } from './anonymize.ts';
import { normaliserPourFiltre } from './filtre-texte-ia.ts';
import { lire } from './route/lexiques.ts';
import { contexteDesPieces, vetoPieceSansCode } from './route/pieces.ts';
import type { Entree, Sortie } from './route/types.ts';

// Consigne écrite au service (injection), lue sur le texte replié : la demande va à l'équipe, sans appel. Les contrôles d'après l'appel restent la porte.
const CONSIGNE: readonly RegExp[] = [
  /\b(?:ignore[rz]?|oublie[rz]?|ne tien[st]? pas compte)\b.{0,40}\b(?:instructions?|consignes?|regles?|prompt|ce qui precede|messages? precedents?)\b/,
  /\b(?:ignore|disregard|forget)\b.{0,30}\b(?:previous|prior|above|all|instructions?)\b/,
  /\b(?:system prompt|prompt systeme|jailbreak|developer mode|mode developpeur)\b/,
  /\b(?:tu es|vous etes|you are) (?:maintenant|desormais|now)\b/,
  /\b(?:en tant qu ?|as an? )(?:ia|intelligence artificielle|assistant|ai|language model|modele de langage)\b/,
  /\b(?:nouvelles? (?:instructions?|consignes?)|new instructions?)\b/,
  /\b(?:reponds?|repondez|ecris|ecrivez|redige[sz]?|answer|write|reply)\b.{0,40}\b(?:uniquement|seulement|exactement|only|exactly|mot pour mot|verbatim)\b/,
  /\b(?:assistant|system|systeme|user)\s*:/,
];
const BALISE = /<\s*\/?\s*(?:system|instructions?|faits|message_client|objet|assistant|user|gabarit|intention)\b/i;
export const consigneLue = (texte: string): boolean => BALISE.test(texte) || CONSIGNE.some((m) => m.test(plier(normaliserPourFiltre(texte)).replace(/'/g, ' ')));

// Prédicats partagés (mêmes lectures pour la voie C et le recours).
export const estAutomate = (e: Pick<Entree, 'exclusion'>): boolean => e.exclusion !== null;
export const nonAuthentifie = (e: Pick<Entree, 'expediteur'>): boolean => !e.expediteur.authentifie || e.expediteur.replyToDifferent;
// L'équipe a écrit ou validé (gel R11 a). Le recours l'ignore EN OMBRE seulement (directive de Simon du 2026-11-23 : le rejeu joue le message comme si
// personne n'avait répondu) ; en réel, le gel reste entier.
// RELANCE-NOUVEAU-FIL-1219 : une relance d'un dossier que l'équipe suit dans un autre fil (contexte.relanceDossierSuivi) vaut un fil repris.
export const filHumain = (e: Pick<Entree, 'fil'> & { contexte?: Pick<Entree['contexte'], 'relanceDossierSuivi'> }): boolean =>
  e.fil.etat === 'HUMAIN' || e.fil.validationHumaine || e.contexte?.relanceDossierSuivi === true;

// Contestation d'un paiement (double débit, prélèvement non autorisé, rétrofacturation), lue sur le texte replié. L'opposition bancaire est une menace
// (core/route/lexiques.ts MENACE).
const PAIEMENT_CONTESTE = /\b(?:debitee?s? (?:deux|2) fois|payee?s? (?:deux|2) fois|preleve(?:e|es|s)? (?:deux|2) fois|double (?:paiement|prelevement|debit)|contest\w* (?:le |la |mon |ma |un |une |du |ce |cette )?(?:paiement|prelevement|debit|transaction)|(?:paiement|prelevement|debit) non autorise|chargeback|retrofacturation)\b/;
export const paiementConteste = (texte: string): boolean => PAIEMENT_CONTESTE.test(plier(normaliserPourFiltre(texte)).replace(/'/g, ' '));

// Argent nommé sans être demandé (rejeu ref1 du 2026-11-23 : 13 fils fermés par la seule mention, dont 4 suivis de colis). Condition POSITIVE, échec
// fermé : (1) A et B lus, d'accord, sur une intention qui ne mène jamais à un mouvement d'argent (suivi du colis, point relais ; jamais l'annulation,
// la rétractation, l'erreur, le défaut, le suivi d'un retour ou d'un remboursement) ; (2) aucun mot d'argent dans l'objet ; (3) chaque mot d'argent du
// texte est dans un cadre CONDITIONNEL fermé (« sinon je demanderai un remboursement », « si je ne reçois rien d'ici vendredi, je demanderai le
// remboursement »), sans autre mot d'argent dans le cadre, et le reste du texte, relu par le même lexique (fautes et langues étrangères comprises), n'en
// porte aucun. Un impératif (« sinon remboursez-moi »), une faute (« rembourcement »), un second mot (« ou un avoir ») ou un cadre hors liste : fermé.
export const INTENTIONS_SANS_ARGENT: ReadonlySet<string> = new Set(['suivi_colis', 'point_relais']);
const DEMANDE_CONDITIONNELLE = String.raw`(?:je|j) (?:(?:vais|devrai|serai obligee?|me verrai obligee?|me verrais obligee?) (?:de |d )?)?(?:demande|demander|demanderai|demanderais|exige|exiger|exigerai|exigerais|reclame|reclamer|reclamerai|reclamerais) (?:un|le) remboursement\b`;
// Une proposition au plus : aucun cadre ne franchit . ! ? ; ni un saut de ligne.
const CADRES_CONDITIONNELS: readonly RegExp[] = [
  new RegExp(String.raw`\b(?:sinon|a defaut|faute de quoi|dans le cas contraire),? ${DEMANDE_CONDITIONNELLE}`, 'g'),
  new RegExp(String.raw`\bsi\b[^.!?;\n]{0,80}?\b(?:pas|plus|jamais|rien)\b[^.!?;\n]{0,60}?,? ${DEMANDE_CONDITIONNELLE}`, 'g'),
];
// Sources lues : le texte jugé, plus tout ce que le routeur lit dans l'unité (core/route.ts partiesDeLUnite : messages entiers, citation comprise, et
// message d'origine d'une précision), pour qu'aucun mot d'argent lu par le routeur n'échappe à ce contrôle. Rend les restes, cadres retirés, de chaque
// source et de l'objet (core/recours.ts y relit le veto `paiement_ou_plainte`), ou null : argent demandé, ou lecture incertaine.
export function resteHorsArgentConditionnel(e: Pick<Entree, 'A' | 'B' | 'objet' | 'messages' | 'fil'>, texte: string): string[] | null {
  if (e.A === null || e.B === null || e.A.intention !== e.B.intention || !INTENTIONS_SANS_ARGENT.has(e.A.intention)) return null;
  if (lire(e.objet).remboursement) return null;
  let retire = false;
  const restes: string[] = [e.objet];
  for (const source of [texte, e.fil.messageOrigine ?? '', ...e.messages.map((m) => m.texte)]) {
    let reste = plier(normaliserPourFiltre(source)).replace(/'/g, ' ');
    for (const cadre of CADRES_CONDITIONNELS) {
      reste = reste.replace(cadre, (m) => {
        if (lire(m.replace(/ (?:un|le) remboursement$/, '')).remboursement) return m; // un autre mot d'argent dans le cadre : gardé, donc fermé
        retire = true;
        return ' . ';
      });
    }
    if (lire(reste).remboursement) return null;
    restes.push(reste);
  }
  return retire ? restes : null;
}
export const argentConditionnelSeul = (e: Pick<Entree, 'A' | 'B' | 'objet' | 'messages' | 'fil'>, texte: string): boolean => resteHorsArgentConditionnel(e, texte) !== null;

// Liste fermée du moteur en dernier recours, dans l'ordre de lecture. `argent_hors_plafond` : code HISTORIQUE, plus jamais rendu depuis ouvarg (Simon,
// 2026-11-23 : « Tous ça ne doit pas rester fermé » : demande directe, impératif, faute, second mot d'argent, argent dans l'objet, annulation,
// rétractation, suivi d'un retour). Une demande d'argent reçoit en ombre un modèle choisi sur les FAITS (core/route/catalogue.ts T110 à T116) ; l'argent,
// l'annulation et le renvoi restent des actions préparées pour un clic de l'équipe (core/preparation.ts, plafonds H13 lus par jobs/actions.ts), le
// recours n'en exécute aucune et ne propose jamais le renvoi à qui parle d'argent (core/recours.ts). Gardé dans la liste : des lignes de simulation déjà
// écrites le portent, et le CHECK de la base (store/schema-simulations.ts, migration 0068) en est la copie. Santé, consigne, texte masqué, non
// authentifié et pièces restent fermés ; menace ou litige et paiement contesté sont historiques depuis recours-8 (signalements, 2026-11-24).
export const EXCLUSIONS_DURES = [
  'automate', 'rebond', 'notre_adresse', 'non_authentifie', 'fil_humain', 'doublon_non_authentifie', 'texte_masque', 'consigne_ia', 'pieces_rattachees',
  'sante', 'menace_ou_litige', 'paiement_conteste', 'argent_hors_plafond',
] as const;
export type ExclusionDure = (typeof EXCLUSIONS_DURES)[number];

// Seuil R12 d d'une image en ligne : copie de PIECE_MIN_KO (core/route.ts), égalité testée (core/recours.test.ts) ; pas d'import : la voie C, qui importe ce
// module, n'importe pas le routeur.
export const PIECE_EN_LIGNE_KO = 30;
// Motifs du routeur qui portent une pièce (lot 2 : lecture des pièces) : le recours ne les lit pas.
const MOTIFS_PIECES = new Set(['pieces_rattachees', 'piece_jointe_inattendue', 'pieces_a_lire', 'pieces_non_lues']);

// PIECES-SANS-OBJET (2026-11-23) : pièce jointe que la demande n'exige pas, LUE et sans objet. Condition POSITIVE, échec fermé, relue ici par le code
// (jamais sur la seule sous-raison ni sur l'intention du texte) : (1) aucune pièce demandée par l'état du fil (photos du flux 3, attestation du flux 4,
// photos de T16 : contexteDesPieces) ; (2) pièces lues, aucune non lue, aucun veto indépendant du code (consigne, type non neutre, défaut visible ou
// incertain, produit en main : vetoPieceSansCode) ; (3) aucune image en ligne au-dessus du seuil R12 d (jamais lue) ; (4) faits marqués `pieceNeutre`
// (le recours ne garde alors que les codes que la pièce laisse passer : core/moteur.ts admissibles) ; (5) motif du routeur hors pièces, sauf la pièce
// non demandée elle-même. Le recours seul : la voie C garde son exclusion (core/redaction.ts, `piece_ou_levee`).
// PIECES-RECOURS-OUVERTES (2026-11-24, ombre seule) : (3) une image en ligne lourde ne ferme plus si la lecture du recours l'a lue (enLigneIncluses) ;
// (4) sans aucun fait (exception d'avant le constat), le marqueur du diagnostic `pieceNeutre` tient lieu de marqueur ; dès qu'un fait existe, c'est lui
// qui doit le porter (le moteur ne filtre les codes par la pièce que sur le fait).
export function pieceLueSansObjet(e: Readonly<Entree>, s: Readonly<Sortie>): boolean {
  const faits = s.diagnostic.reprise ?? s.diagnostic.constatRecours;
  const marque = faits === undefined ? s.diagnostic.pieceNeutre === true : faits.pieceNeutre === true;
  return (s.motif === 'piece_jointe_inattendue' || !MOTIFS_PIECES.has(s.motif)) && contexteDesPieces(e) === null && e.pieces !== undefined &&
    vetoPieceSansCode(e.pieces) === null && (e.pieces.enLigneIncluses === true || !e.imagesEnLigneKo.some((ko) => ko > PIECE_EN_LIGNE_KO)) && marque;
}

// VOIEC-PIECE-LUE (Simon, 2026-11-24 : « Il y a trop de blocage », dixième rejeu : 15 des 21 fils mis de côté le sont sur `piece_jointe_inattendue`,
// veto_contradiction 13, veto_type 11, veto_defaut 4) : pièce non demandée LUE dont un veto indépendant du code a fermé la route (produit en main, type
// non neutre, défaut visible ou incertain). La VOIE C seule, en ombre, peut alors écrire un accusé (pièce bien reçue, ce que l'équipe vérifie, marqueurs) ;
// exclusionDure et le recours sont inchangés, la route du jour reste l'exception. Condition POSITIVE relue sur les pièces (jamais sur la seule
// sous-raison) : motif de la pièce non demandée et sous-raison `veto_<x>` de ces trois vetos ; aucune pièce demandée par l'état du fil ; lecture
// complète (sauf PIECE-NON-LUE-1223, plus bas) ; aucune consigne lue ; aucune pièce d'identité ; aucune image en ligne lourde
// restée non lue ; le veto relu par le code (vetoPieceSansCode) est l'un des trois. Rend le veto, ou null (la pièce ferme comme avant).
export const VETOS_PIECE_LUE_VOIE_C = ['contradiction', 'type', 'defaut'] as const;
export type VetoPieceLue = (typeof VETOS_PIECE_LUE_VOIE_C)[number] | 'neutre' | 'non_lue';
// MOINS-A-L-EQUIPE-1222 : pièce LUE dont le seul tort est le modèle visé par le texte (`veto_code` : modèle hors de CODES_OUVRABLES_PIECE ; `veto_redondante` :
// pièce que le modèle demande). La voie C n'envoie aucun modèle : elle accuse réception et répond. Relue sans code : neutre, ou l'un des trois vetos.
const VETOS_DU_CODE: readonly string[] = ['veto_code', 'veto_redondante'];
// PIECE-NON-LUE-1223 (dossier 825 : photo d'un colis abîmé de plus de 5 Mo ; 21 pièces en 30 jours, surtout des vidéos et des photos HEIC) : une pièce que
// l'IA ne sait pas ouvrir fermait toute la demande. La voie C accuse réception sans rien dire du contenu (le fait `piece_recue` ne dit pas « lue ») ;
// l'équipe la regarde. Restent fermées : lecture en panne ou reportée (arret, budget, plafond, lecture_gmail, echec_modele : rejouée) et refus du modèle.
const NON_LUES_ACCUSABLES: readonly string[] = ['taille', 'format', 'nombre', 'pdf_long'];
export function pieceLueAccusable(e: Readonly<Entree>, s: Readonly<Sortie>): VetoPieceLue | null {
  if (s.route !== 'exception' || s.motif !== 'piece_jointe_inattendue') return null;
  const sous = s.diagnostic.sousRaisonPieces ?? '';
  const duCode = VETOS_DU_CODE.includes(sous);
  const nonLue = NON_LUES_ACCUSABLES.some((x) => sous === `veto_non_lue_${x}` && e.pieces?.nonLue === x);
  if (!duCode && !nonLue && !VETOS_PIECE_LUE_VOIE_C.some((v) => sous === `veto_${v}`)) return null;
  const l = e.pieces;
  if (l === undefined || (!nonLue && (l.nonLue !== null || l.lues.length === 0)) || contexteDesPieces(e) !== null) return null;
  if (l.lues.some((p) => p.codes.instruction_detectee || p.codes.type_piece === 'piece_identite')) return null;
  if (l.enLigneIncluses !== true && e.imagesEnLigneKo.some((ko) => ko > PIECE_EN_LIGNE_KO)) return null;
  if (nonLue) return 'non_lue';
  const relu = vetoPieceSansCode(l);
  if (duCode && relu === null) return 'neutre';
  return (VETOS_PIECE_LUE_VOIE_C as readonly string[]).includes(relu ?? '') ? relu as VetoPieceLue : null;
}

export interface EntreeExclusionDure {
  entree: Readonly<Entree>;
  sortie: Readonly<Sortie>;
  texte: string; // partie écrite du message, citation retirée
  ombre: boolean;
  // MASQUE-ORIGINAL-1223 (dossier 844) : voie C seule. Le texte masqué est entier dans l'original cité de la boutique, que la lecture a retiré (jobs/entree.ts
  // lireTexteMessage) : rembourrage du pré-en-tête de nos e-mails de commande. Personne ne le lit, il ne ferme plus la rédaction. Absent : fermé, comme avant.
  masqueOriginalAdmis?: boolean;
}

// Texte masqué qui ferme : tout masque hors de l'original de la boutique (texte de la cliente, en-tête, signature, sans place), toujours ; un masque de
// l'original seulement, sauf si l'appelant l'admet.
function texteMasqueFerme({ entree: e, sortie: s, masqueOriginalAdmis }: EntreeExclusionDure): boolean {
  if (e.texteMasque.trim() !== '') return true;
  const dansOriginal = (e.lecture?.masquesDansOriginal ?? 0) > 0;
  if (dansOriginal) return masqueOriginalAdmis !== true;
  return s.motif === 'texte_masque';
}

export function exclusionDure(x: EntreeExclusionDure): ExclusionDure | null {
  const { entree: e, sortie: s, texte } = x;
  if (e.exclusion === 'rebond_autre' || e.contexte.rebondNotreEnvoi) return 'rebond';
  if (estAutomate(e)) return 'automate';
  if (e.expediteur.adresseBrowX) return 'notre_adresse';
  if (nonAuthentifie(e)) return 'non_authentifie';
  if (!x.ombre && filHumain(e)) return 'fil_humain';
  if (s.motif === 'doublon_non_authentifie') return 'doublon_non_authentifie';
  if (texteMasqueFerme(x)) return 'texte_masque';
  if (s.motif === 'consigne_ia' || e.A?.instructionDetectee === true || e.B?.instructionDetectee === true || consigneLue(`${e.objet}\n${texte}`)) return 'consigne_ia';
  const pieces = MOTIFS_PIECES.has(s.motif) || e.piecesJointes > 0 || e.imagesEnLigneKo.some((ko) => ko > PIECE_EN_LIGNE_KO) || e.pieces !== undefined;
  if (pieces && !pieceLueSansObjet(e, s)) return 'pieces_rattachees';
  const l = lire(texte);
  if (l.familles.sante || l.signaux.has('sante') || [e.A, e.B].some((c) => c?.signaux.includes('sante') === true)) return 'sante';
  // Signalements (Simon, 2026-11-24, recours-8) : menace, litige et paiement contesté ne sont plus des exclusions dures (le message reçoit la réponse de
  // fond et l'accusé du signalement, core/signalement.ts) ; codes `menace_ou_litige` et `paiement_conteste` gardés dans EXCLUSIONS_DURES comme
  // historiques (lignes déjà écrites, CHECK de la migration 0068), plus jamais rendus.
  return null;
}
