// Préparation d'une fiche depuis une décision (H13, lot X, `h12/h13-fonctionnel.md` §4.1) : conclusion PURE, partagée par l'ombre (jobs/ombre-humain.ts,
// fiche SIMULÉE) et le réel (jobs/actions.ts apresDecision, fiche RÉELLE), pour que les deux ne divergent jamais. Aucun appel, aucune base.
//  - gesteDeDecision : sur l'entrée que le routeur a vue et sa sortie SEULE (sortieDuRouteurSeul : un choix du moteur ne fait jamais naître un geste),
//    une annulation ou une modification d'adresse (core/gestes.ts conclureGeste). Le renvoi naît d'un constat d'une personne, jamais d'un message.
//  - ficheDeDecision : un remboursement conclu dû (core/remboursement.ts conclureRemboursement), voie 1 seule, jamais sur le flux 2.
// Identité : voie 1 seule (même adresse que la commande, expéditeur authentifié, sans Reply-To différent, n° fort). Commande lue par le routeur.
import { argentConditionnelSeul } from './exclusions-dures.ts';
import { conclureGeste, ETATS_RETOUR_DEMANDABLE } from './gestes.ts';
import type { TypeGeste, VoieGeste } from './gestes.ts';
import { conclureRemboursement } from './remboursement.ts';
import type { MontantsLus, RegleRemboursement } from './remboursement.ts';
import { lexiqueAdresse, manqueRenvoyable, renvoiContredit } from './route.ts';
import { extraireTva } from './tva.ts';
import { motsPlies } from './connaissance-controle.ts';
import { lire, litigeLu, signalementLu } from './route/lexiques.ts';
import type { CommandeLue, Entree, Sortie } from './route/types.ts';

// MOTEUR-ROUTES-OMBRE : sortie d'un rang sans le choix du moteur. Une étape moteur_* dont la route n'est plus l'exception (choix, valeur à renseigner)
// redevient l'exception d'origine de la reprise (motif, règle §3.1, aucun code) : celle que le routeur rendait seul.
// Recours (2026-11-23) : un modèle choisi en dernier recours (étape recours_modele) redevient de même l'exception qu'il remplaçait (trace.origine) : l'accusé
// T112 d'une annulation avant expédition laisse naître l'annulation « à confirmer », comme sur la sortie du routeur seul. Recours-7 : la clôture
// (étape recours_cloture, route aucune_action) aussi : la ligne de rang 1 de l'ombre ne compte jamais une clôture choisie par l'IA.
export function sortieDuRouteurSeul(s: Sortie): Sortie {
  const o = s.diagnostic.recours?.origine;
  if ((s.diagnostic.etape === 'recours_modele' || s.diagnostic.etape === 'recours_cloture') && s.route !== 'exception' && o !== undefined) {
    return { ...s, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, motif: o.motif, regle: o.regle, prenom: null, actions: [] };
  }
  const r = s.diagnostic.reprise;
  if (!s.diagnostic.etape.startsWith('moteur_') || s.route === 'exception' || r === undefined) return s;
  return { ...s, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, motif: r.exceptionOrigine, regle: '§3.1', prenom: null, actions: [] };
}

export function gesteDeDecision(
  entree: Entree | null | undefined, s: Sortie, intentionA: string | null, intentionB: string | null,
): { commande: string; type: TypeGeste; voie: VoieGeste } | null {
  if (entree === null || entree === undefined) return null;
  const r = sortieDuRouteurSeul(s);
  // FACTURE-1201 : la fiche « tva » naît du modèle T170 du routeur SEUL (jamais d'un choix du moteur : sortieDuRouteurSeul), les faits relus sur l'entrée
  // (commande ancrée, voie 1, ni annulée ni remboursée, un seul n° de TVA valide dans le message). Aucune valeur n'en sort : elle est relue du message à l'écriture.
  if (r.codeMessage === 'T170' && r.motif === 'facture_tva_a_ajouter') {
    const nT = s.diagnostic.numeroRetenu;
    const cT = nT === null ? undefined : entree.commandes[nT];
    if (nT === null || cT === undefined || s.diagnostic.numeroFaible) return null;
    if (!(cT.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent)) return null;
    if (cT.annulee || cT.remboursement || cT.articleRembourse || cT.retourExistant) return null;
    if (!extraireTva(entree.messages.map((m) => m.texte).join('\n')).ok) return null;
    return { commande: nT, type: 'tva', voie: 'orderupdate' };
  }
  // F9-TICKET-RETOUR-1202 (décision 28) : la fiche « retour » naît du modèle T180 du routeur SEUL (annulation trop tardive, gardes de T13 et identité par la voie
  // 1, 2 ou 3 jouées par le routeur), sur les faits de l'entrée : commande lue, colisée ou en route, ni annulée, ni remboursée, ni en retour. Le ticket F9 ne
  // porte que le n° de commande (comme F6) ; T180 part après lui (jobs/actions.ts). Coupée dans Réglages, le routeur rend T13 et rien ne naît ici.
  if (r.codeMessage === 'T180' && r.motif === 'annulation_trop_tard_retour') {
    const nR = s.diagnostic.numeroRetenu;
    const cR = nR === null ? undefined : entree.commandes[nR];
    if (nR === null || cR === undefined || !cR.etatRelu || !ETATS_RETOUR_DEMANDABLE.includes(cR.etat)) return null;
    if (cR.annulee || cR.remboursement || cR.articleRembourse || cR.retourExistant) return null;
    return { commande: nR, type: 'retour', voie: 'ticket_f9' };
  }
  const demande = r.route !== 'exception' ? null : r.motif === 'intention_annulation_sans_flux' ? 'annulation' : r.motif === 'intention_modification_sans_flux' ? 'modification' : null;
  return demande === null ? null : conclusionSurCommande(entree, s, demande, r.motif, intentionA, intentionB);
}

function conclusionSurCommande(
  entree: Entree, s: Sortie, demande: 'annulation' | 'modification', motifRouteur: string, intentionA: string | null, intentionB: string | null,
  numeroLu: string | null = s.diagnostic.numeroRetenu,
): { commande: string; type: TypeGeste; voie: VoieGeste } | null {
  const numero = numeroLu;
  const c = numero === null ? undefined : entree.commandes[numero];
  if (numero === null || c === undefined) return null;
  const texte = entree.messages.map((m) => m.texte).join('\n');
  const voie1 = c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent && !s.diagnostic.numeroFaible;
  const conclusion = conclureGeste({
    demande, motifRouteur, voieIdentite: voie1 ? 1 : null, intentionA, intentionB, texte, numero,
    noms: [entree.expediteur.nomAffichage, c.prenom], commandesAncrees: new Set(s.diagnostic.numerosStricts).size, lexiqueAdresse: lexiqueAdresse(texte),
    futurlog: { etat: c.etatRelu ? c.etat : null, colis: c.colise || c.etatsColis.length > 0 },
    shopify: { annulee: c.annulee, expedition: c.fulfillment, financier: c.statutFinancier ?? null, rembourse: c.remboursement || c.articleRembourse, retour: c.retourExistant },
  });
  return 'aucun' in conclusion ? null : { commande: numero, type: conclusion.type, voie: conclusion.voie };
}

// Renvoi sur manque prouvé (lot V2, D-V2) : la sortie du routeur seule (motif `article_manquant_renvoi`, route flux_3) et la commande qu'elle a retenue. Les
// conditions de fait et la voie 1 sont RELUES sur l'entrée (manqueRenvoyable, la même fonction que le routeur) : jamais un renvoi sur la foi du seul motif.
// Rend le n° de la commande et les lignes manquantes (SKU, quantité) à renvoyer ; null sinon. Le constat est `manque_prouve_lignes`, posé par l'exécuteur.
export function renvoiDeDecision(entree: Entree | null | undefined, s: Sortie): { commande: string; lignes: { sku: string; quantite: number }[] } | null {
  if (entree === null || entree === undefined) return null;
  const r = sortieDuRouteurSeul(s);
  const numero = s.diagnostic.numeroRetenu;
  if (r.route !== 'flux_3' || r.motif !== 'article_manquant_renvoi' || numero === null || s.diagnostic.numeroFaible) return null;
  const c = entree.commandes[numero];
  if (c === undefined || !(c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent)) return null;
  if (!manqueRenvoyable(c, entree.messages[0]?.recuLe ?? null) || c.manque == null) return null;
  if (renvoiContredit(entree.messages.map((m) => m.texte).join('\n'))) return null; // demande d'argent ou refus du renvoi : jamais renvoyer contre la demande écrite
  return { commande: numero, lignes: c.manque.map((l) => ({ sku: l.sku, quantite: l.quantite })) };
}

// Montants : le « déjà remboursé » connu du routeur (la conclusion exige une commande sans remboursement, donc 0) ; les autres montants sont lus ensuite
// par l'appelant (lecture Shopify des montants, sous budget en ombre).
// Flux 2 (rétractation avec retour, D-F7 de h12/auto-futurlog.md) : aucune fiche. Le remboursement ne vient qu'après réception et contrôle du colis,
// à la main (docs/flux-retractation.md §4 bis), et une fiche ouverte bloquerait la clôture du dossier (store/dossiers.ts).
// PRODUIT-DEFECTUEUX-SUITE (2026-11-23) : photos lues conformes après T16 (motif `photos_defaut_visibles`, route du jour aucune_action : un flux coupé ou
// une sortie retenue n'en fait jamais naître) : fiche `produit_endommage` (registre, série 4 : « Photos, puis fiche de la ligne et clic »), sans
// demande d'argent écrite. Faits RELUS sur l'entrée, comme renvoiDeDecision : commande ancrée, voie 1, ni annulée, ni remboursée, ni retournée.
export const MOTIF_PHOTOS_DEFAUT_VISIBLES = 'photos_defaut_visibles';
export function ficheDeDecision(entree: Entree | null | undefined, s: Sortie): { commande: string; regle: RegleRemboursement; montants: MontantsLus } | null {
  if (s.route === 'flux_2') return null;
  if (entree === null || entree === undefined) return null;
  const numero = s.diagnostic.numeroRetenu;
  const c = numero === null ? undefined : entree.commandes[numero];
  if (s.motif === MOTIF_PHOTOS_DEFAUT_VISIBLES) {
    if (s.routeAujourdhui !== 'aucune_action' || numero === null || c === undefined || s.diagnostic.numeroFaible) return null;
    if (!(c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent)) return null;
    if (c.annulee || c.remboursement || c.articleRembourse || c.retourExistant) return null;
    return { commande: numero, regle: 'produit_endommage', montants: { dejaRembourse: 0 } };
  }
  // Ouvarg (2026-11-23) : un mot d'argent seulement au conditionnel (« sinon je demanderai un remboursement », core/exclusions-dures.ts) n'est pas une
  // demande : aucune fiche (le suivi reçoit T10 à T12 en ombre, jamais une fiche de remboursement à côté).
  const texte = entree.messages.map((m) => m.texte).join('\n');
  if (argentConditionnelSeul(entree, texte)) return null;
  const conclusion = conclureRemboursement({
    texte, numero,
    voie1: c !== undefined && c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent,
    commande: c === undefined ? null : { annulee: c.annulee, remboursement: c.remboursement, articleRembourse: c.articleRembourse, etat: c.etat, colise: c.colise, fulfillment: c.fulfillment },
  });
  return conclusion === null ? null : { ...conclusion, montants: { dejaRembourse: 0 } };
}

// ---------- RENVOI-PROPOSE-1219 : préparations SIMULÉES à côté de l'exception (ombre seule, jamais une fiche réelle) ----------
// Mesure du 2026-12-18 : l'équipe renvoie (13 conversations sur 7 jours) ou change l'adresse (4) là où le service n'a jamais préparé de fiche, même
// simulée : le renvoi n'y naît que du constat de Futurlog, l'adresse que de la sortie `intention_modification_sans_flux`, alors que le routeur sort
// avant (pièce jointe, vetos). Ces deux conclusions jouent la même demande SANS ces sorties, pour mesurer en ombre, fiche par fiche contre l'équipe,
// ce qu'une fiche « à confirmer » aurait proposé. Elles ne sont lues que par jobs/ombre-humain.ts (fiche `position: 'ombre'`) ;
// GESTES-REELS-1225 : gesteAConfirmerDeDecision, plus bas, en ouvre deux en réel, à confirmer par une personne.

// N° de la commande : celui du routeur ; quand le routeur est sorti avant de le retenir (pièce jointe, vetos), la seule commande lue dont les chiffres
// sont écrits dans le message, ou, sans n° écrit, la seule commande lue à l'adresse de l'expéditrice (jamais une commande devinée parmi plusieurs).
export function commandeRetenue(entree: Entree, s: Sortie): string | null {
  if (s.diagnostic.numeroRetenu !== null) return s.diagnostic.numeroFaible ? null : s.diagnostic.numeroRetenu;
  const texte = entree.messages.map((m) => m.texte).join('\n') + '\n' + entree.objet;
  const ecrites = Object.keys(entree.commandes).filter((n) => {
    const ch = n.replace(/\D/g, '');
    return ch.length >= 4 && new RegExp(`(?<!\\d)${ch}(?!\\d)`).test(texte);
  });
  if (ecrites.length === 1) return ecrites[0]!;
  // Aucun n° écrit : la seule commande lue, si elle porte l'adresse e-mail de l'expéditrice (l'équipe la retrouve de même par l'e-mail).
  const lues = Object.keys(entree.commandes);
  return ecrites.length === 0 && lues.length === 1 && entree.commandes[lues[0]!]!.emailIdentique ? lues[0]! : null;
}

// Commande de la préparation simulée : celle de commandeRetenue ; sans commande lue, la seule commande de l'expéditrice créée avant son message
// (entree.commandeSeuleDuClient, rejeu seulement).
export function commandeDeLaProposition(entree: Entree, s: Sortie): { numero: string; c: CommandeLue } | null {
  const numero = commandeRetenue(entree, s);
  if (numero !== null) {
    const c = entree.commandes[numero];
    return c === undefined ? null : { numero, c };
  }
  const seule = Object.keys(entree.commandes).length === 0 ? entree.commandeSeuleDuClient : undefined;
  return seule === undefined || !seule.emailIdentique ? null : { numero: seule.numero, c: seule };
}

// GESTES-REELS-1225 (Simon, 2026-12-25 : « il fait aucun geste […] je veux qu'il agisse ») : quand le routeur sort avant de conclure (pièce jointe, veto, conversation
// reprise), la même demande donne une fiche RÉELLE, toujours « à confirmer » par une personne, sous la position du geste (coupée : rien). Seulement ce que les faits
// prouvent : article manquant lu dans les colis de Futurlog (T64 dit vrai), annulation avant préparation, changement d'ADRESSE. Un point relais n'est pas dans l'adresse Shopify que porte F7 :
// jamais ici (core/ticket-service.ts le demande avec la capture).
// ANNULATION-A-CONFIRMER-1228 (dossier 934 : cinq messages en espagnol, « commande passée par erreur », aucune fiche et le colis pouvait partir) : le vocabulaire fermé de T13
// et la langue ne comptent que pour agir SEUL. Ici une personne lit le message et clique : il suffit que A et B lisent tous deux une annulation, sur une seule commande de la
// cliente, payée, pas encore préparée (états 1, 25 et 30 sans colis, comme conclureGeste), ni annulée, ni remboursée, ni en retour.
function commandeDeLAnnulation(entree: Entree, s: Sortie, intentionA: string | null, intentionB: string | null): { numero: string; c: CommandeLue } | null {
  if (intentionA !== 'annulation' || intentionB !== 'annulation' || new Set(s.diagnostic.numerosStricts).size > 1) return null;
  const numero = commandeRetenue(entree, s);
  const c = numero === null ? undefined : entree.commandes[numero];
  if (numero === null || c === undefined || !(c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent)) return null;
  if (c.annulee || c.remboursement || c.articleRembourse || c.retourExistant || c.renvoi === true) return null;
  // Deux commandes ouvertes et aucun n° écrit : on ne sait pas laquelle annuler, jamais une fiche sur la seule que nous avons lue.
  const ecrite = new RegExp(`(?<!\\d)${numero.replace(/\D/g, '')}(?!\\d)`).test([entree.objet, ...entree.messages.map((m) => m.texte)].join('\n'));
  // Historique Shopify trop long ou illisible (`historiqueLu` faux) : une autre commande peut exister sans que nous l'ayons vue.
  if (!ecrite && (entree.historiqueLu !== true || entree.autresCommandes.some((a) => a.numero !== numero && a.etat !== 6 && a.etat !== 90))) return null;
  return c.fulfillment === 'UNFULFILLED' && c.statutFinancier === 'PAID' && c.etatRelu ? { numero, c } : null;
}
// ANNULATION-AUTO-1228 : ce qui exige une personne quel que soit l'avis de l'IA. Sorties admises : la conclusion du vocabulaire fermé, « par erreur », une autre langue que celles lues,
// un remboursement demandé avec l'annulation, un mot d'adresse lu par le code seul (662, l'IA dit si elle veut modifier), un extrait mal recopié par A ou B (407). Toute autre (pièce jointe,
// santé, consigne, n° qui diffère, deux demandes…) : un clic. Un ton mécontent n'arrête rien (508 : « je vous demande de procéder à l'annulation ») ; une menace ou un litige, si.
const MOTIFS_SANS_CLIC: readonly string[] = ['intention_annulation_sans_flux', 'veto_autoErreur', 'langue_non_concordante', 'remboursement_demande', 'changement_adresse_ou_relais', 'preuve_invalide'];
export function annulationReserveeAUnePersonne(entree: Entree, s: Sortie): boolean {
  const texte = [entree.objet, ...entree.messages.map((m) => m.texte)].join('\n');
  const lu = lire(texte);
  return !MOTIFS_SANS_CLIC.includes(sortieDuRouteurSeul(s).motif) || entree.piecesJointes > 0 || entree.pieces !== undefined || entree.texteMasque.trim() !== '' || lu.familles.sante || lu.signaux.has('sante') || lu.menace || lu.ia || litigeLu(texte) || signalementLu(texte) === 'menace'
    || [entree.A, entree.B].some((x) => x === null || x.instructionDetectee || x.mixed || x.signaux.includes('sante'));
}
function annulationProuvee(entree: Entree, s: Sortie, intentionA: string | null, intentionB: string | null): string | null {
  const l = commandeDeLAnnulation(entree, s, intentionA, intentionB);
  if (l === null || l.c.colise || l.c.etatsColis.length > 0) return null;
  return l.c.etat === 1 || l.c.etat === 25 || l.c.etat === 30 ? l.numero : null;
}
// RETOUR-COLIS-PRET-1228 (demande 934, commande déjà mise en colis) : Futurlog n'annule jamais un colis prêt, il propose chaque fois son retour (tickets 113329, 112719, 106337,
// 100541, 99693, 99519). La même demande donne donc la fiche « retour » (F9), à confirmer : l'équipe préfère parfois laisser partir le colis (113329). Colis prêt, pas encore parti,
// et aucun ticket sur la commande ; en route, rien ne change (T13 et T180 du routeur).
function retourAvantDepart(entree: Entree, s: Sortie, intentionA: string | null, intentionB: string | null): string | null {
  const l = commandeDeLAnnulation(entree, s, intentionA, intentionB);
  if (l === null || l.c.etat !== 30 || !(l.c.colise || l.c.etatsColis.length > 0) || l.c.etatsColis.some((e) => e >= 40) || l.c.expedieeIlYaJours !== null) return null;
  const t = entree.contexte.ticketsFuturlog?.[l.numero];
  return t === undefined || t === 'aucun' || t === 'ancien' ? l.numero : null;
}

const PARLE_DU_RELAIS = /\b(?:points? (?:de )?(?:relais|retraits?)|relais|mondial relay|lockers?|consignes?)\b/;
export function gesteAConfirmerDeDecision(
  entree: Entree | null | undefined, s: Sortie, intentionA: string | null, intentionB: string | null,
): { type: 'renvoi'; commande: string; lignes: { sku: string; quantite: number }[] } | { type: 'adresse' | 'annulation' | 'retour'; commande: string; voie: VoieGeste } | null {
  if (entree === null || entree === undefined || sortieDuRouteurSeul(s).route !== 'exception') return null;
  const r = renvoiProposeDeDecision(entree, s, intentionA, intentionB);
  if (r !== null) return r.motif === 'manque_prouve' ? { type: 'renvoi', commande: r.commande, lignes: r.lignes } : null;
  const n = annulationProuvee(entree, s, intentionA, intentionB);
  if (n !== null) return { type: 'annulation', commande: n, voie: 'ticket_f6' };
  const rt = retourAvantDepart(entree, s, intentionA, intentionB);
  if (rt !== null) return { type: 'retour', commande: rt, voie: 'ticket_f9' };
  if (PARLE_DU_RELAIS.test(motsPlies(entree.messages.map((m) => m.texte).join('\n'), 2000).join(' '))) return null;
  const a = adresseProposeeDeDecision(entree, s, intentionA, intentionB);
  return a === null ? null : { type: 'adresse', commande: a.commande, voie: a.voie };
}

export type MotifRenvoiPropose = 'manque_prouve' | 'produit_nomme' | 'ligne_unique' | 'defaut_nomme' | 'defaut_ligne_unique';
// Erreur de préparation et produit défectueux : l'équipe renvoie dans les deux cas (mesure du 2026-12-18) ; le défaut est compté à part (motif `defaut_*`).
export const INTENTIONS_RENVOI: readonly string[] = ['erreur_preparation', 'produit_defectueux'];
export const LIMITE_IMAGE_EN_LIGNE_KO = 30; // comme R12 d : une image en ligne de plus de 30 Ko est une pièce

// Renvoi proposé sur une erreur de préparation : commande retenue en voie 1, expédiée, ni annulée, ni remboursée, ni retournée ; la cliente ne demande
// pas l'argent et ne refuse pas le renvoi (renvoiContredit). Lignes : le manque prouvé par les colis de Futurlog s'il existe ; sinon, avec une photo
// (pièce jointe ou image en ligne), le ou les produits de la commande nommés dans le message (tous les mots du titre), ou la seule ligne de la commande.
// Une unité par ligne nommée : la personne corrige la quantité avant le clic. Sans SKU lisible : aucune fiche.
export type RenvoiPropose = { commande: string; lignes: { sku: string; quantite: number }[]; motif: MotifRenvoiPropose };
export function renvoiProposeDeDecision(
  entree: Entree | null | undefined, s: Sortie, intentionA: string | null, intentionB: string | null,
): RenvoiPropose | null {
  const r = conclureRenvoiPropose(entree, s, intentionA, intentionB);
  return 'aucun' in r ? null : r;
}

// Même conclusion, avec la raison de l'absence de fiche (code court, compté par l'ombre pour une erreur de préparation ou un défaut).
export function conclureRenvoiPropose(
  entree: Entree | null | undefined, s: Sortie, intentionA: string | null, intentionB: string | null,
): RenvoiPropose | { aucun: string } {
  if (entree === null || entree === undefined) return { aucun: 'sans_entree' };
  const erreurA = INTENTIONS_RENVOI.includes(intentionA ?? '');
  const erreurB = INTENTIONS_RENVOI.includes(intentionB ?? '');
  if (!erreurA && !erreurB) return { aucun: 'intention' };
  const retenue = commandeDeLaProposition(entree, s);
  if (retenue === null) return { aucun: Object.keys(entree.commandes).length === 0 ? 'aucune_commande_lue' : 'commande_non_retenue' };
  const { numero, c } = retenue;
  if (!(c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent)) return { aucun: 'identite_voie' };
  if (c.annulee || c.remboursement || c.articleRembourse || c.retourExistant || c.renvoi === true) return { aucun: 'deja_traitee' }; // `renvoi` : déjà renvoyée (« BIS »)
  if (c.fulfillment === 'UNFULFILLED') return { aucun: 'non_expediee' };
  const texte = entree.messages.map((m) => m.texte).join('\n');
  if (renvoiContredit(texte)) return { aucun: 'argent_ou_refus' };
  if (c.manque != null && c.manque.length > 0) return { commande: numero, lignes: c.manque.map((l) => ({ sku: l.sku, quantite: l.quantite })), motif: 'manque_prouve' };
  if (!(erreurA && erreurB) || intentionA !== intentionB) return { aucun: 'lectures_divergentes' };
  const photo = entree.piecesJointes > 0 || entree.pieceDansLeFil === true || entree.imagesEnLigneKo.some((k) => k > LIMITE_IMAGE_EN_LIGNE_KO);
  if (!photo) return { aucun: 'sans_photo' };
  const lignes = c.lignesSku;
  if (lignes === undefined) return { aucun: 'lignes_non_lues' };
  if (lignes === null || lignes.length === 0) return { aucun: 'lignes_illisibles' };
  const mots = new Set(motsPlies(texte, 2000));
  const nommees = lignes.filter((l) => {
    const sig = motsPlies(l.titre, 50);
    return sig.length > 0 && sig.every((m) => mots.has(m));
  });
  const retenues = nommees.length > 0 && nommees.length <= 3 ? nommees : lignes.length === 1 ? lignes : null;
  if (retenues === null) return { aucun: nommees.length > 3 ? 'trop_de_produits_nommes' : 'produit_non_nomme' };
  if (retenues.some((l) => l.sku === null || l.sku.trim() === '')) return { aucun: 'sku_vide' };
  const skus = [...new Set(retenues.map((l) => l.sku!.trim()))];
  const defaut = intentionA === 'produit_defectueux';
  return { commande: numero, lignes: skus.map((sku) => ({ sku, quantite: 1 })), motif: nommees.length > 0 ? (defaut ? 'defaut_nomme' : 'produit_nomme') : (defaut ? 'defaut_ligne_unique' : 'ligne_unique') };
}

// Changement d'adresse proposé : la même conclusion que gesteDeDecision (core/gestes.ts conclureGeste, demande `modification` : voie 1, A et B
// d'accord, une seule commande, lexique d'adresse, ni argent, ni annulée, ni traitée, non expédiée, avant le colisage), jouée sur TOUTE exception du
// routeur au lieu de la seule sortie `intention_modification_sans_flux` (déjà couverte par gesteDeDecision).
export function adresseProposeeDeDecision(
  entree: Entree | null | undefined, s: Sortie, intentionA: string | null, intentionB: string | null,
): { commande: string; type: TypeGeste; voie: VoieGeste } | null {
  if (entree === null || entree === undefined) return null;
  const r = sortieDuRouteurSeul(s);
  if (r.route !== 'exception' || r.motif === 'intention_modification_sans_flux') return null;
  const retenue = commandeDeLaProposition(entree, s);
  if (retenue === null) return null;
  const numero = retenue.numero;
  const e = entree.commandes[numero] === undefined ? { ...entree, commandes: { ...entree.commandes, [numero]: retenue.c } } : entree;
  const g = conclusionSurCommande(e, { ...s, diagnostic: { ...s.diagnostic, numerosStricts: s.diagnostic.numerosStricts.length > 0 ? s.diagnostic.numerosStricts : [numero] } },
    'modification', 'intention_modification_sans_flux', intentionA, intentionB, numero);
  return g !== null && g.type === 'adresse' ? g : null;
}
