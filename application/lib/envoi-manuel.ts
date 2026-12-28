// Envoi manuel depuis l'application (docs/application.md §3, lot L6) : un message écrit par un membre de l'équipe n'est PAS envoyé par l'application.
// Ce module (le seul de l'application qui écrit dans Gmail) : (1) garde le texte dans un brouillon Gmail du fil, adressé à la boîte SAV seule
// et marqué (connectors/gmail-brouillons.ts, LIGNE_MANUEL), (2) enregistre l'intention en base (table envois_manuels : auteur, empreinte du texte,
// identifiants, jamais le texte). Le module d'écriture unique (jobs/actions.ts) l'envoie au passage suivant, avec les mêmes contrôles qu'un envoi
// automatique ; l'application ne peut ni envoyer ni demander un envoi : elle ne connaît que drafts.create et drafts.delete (liste blanche,
// connectors/gmail-brouillons.test.ts). Aucune importation du module d'envoi ni du module d'écriture.
// Ordre des écritures (C16) : ligne `brouillon_prevu` (intention) → drafts.create → ligne `planifie` avec l'id du brouillon. Création sûrement
// refusée : `echec` ; ambiguë : `echec` avec `ambigu:…` (le brouillon éventuel est inoffensif : To = la boîte, filtré, jamais envoyé d'ici).
// Pas de `server-only` ici : le fichier est testé par node --test (lib/envoi-manuel.spec.ts) ; seule la Server Action l'importe.
import { nouveauMessageId } from '../../connectors/gmail-adresses.ts';
import { LIGNE_MANUEL, LIGNE_TEST, creerBrouillonManuel, empreinteTexte, normaliserTexte, sansNosBrouillons, supprimerBrouillonManuel } from '../../connectors/gmail-brouillons.ts';
import type { DemandeManuel, PieceBrouillon } from '../../connectors/gmail-brouillons.ts';
import type { CorrectionFacture, ModeFactures, TypeDocument } from '../../core/facture.ts';
import { ErreurGmail, accessToken } from '../../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../../connectors/gmail.ts';
import { prochainEnvoiManuel } from '../../core/route/calendrier.ts';
import { nosEnvois } from '../../jobs/entree.ts';
import { controlerFilManuel, sansBrouillons } from '../../jobs/envoi-manuel.ts';
import { DOCUMENTS_MAX, FICHIERS_MAX_OCTETS, PIECES_MAX_OCTETS, controlerFichier, nomDuDocument } from '../../core/fichiers-joints.ts';
import { documentAdmis, empreintePiece } from '../../jobs/pieces-manuel.ts';
import { relireFreres } from '../../jobs/freres-gmail.ts';
import { envoiAutoEnAttenteDuFil, envoisDuFil, reglagesEnvoiManuel, requeteEnvoisAutoEnAttenteDuFil, requeteRemplacerEnvoiAuto } from '../../store/db.ts';
import type { Db, ReglagesEnvoiManuel } from '../../store/db.ts';
import {
  piecesDisponibles, requeteAnnulerParEquipe, requeteEchecCreationManuel, requeteEnvoiManuel, requeteLierBrouillonManuel, requeteLierFiche, requeteLierPieces, requeteManuelEnAttenteDuFil, requeteReserverEnvoiManuel,
} from '../../store/envois-manuels.ts';
import type { LigneEnvoiManuel, PieceAdmise } from '../../store/envois-manuels.ts';
import { lireDocumentsEquipe } from '../../store/documents-equipe.ts';
import type { DocumentEquipeLu } from '../../store/documents-equipe.ts';
import { lireFaitsFreres, motifFreres } from '../../store/relance-fil.ts';
import { dossier as vueDossier, lecteurSql } from '../../store/vue-client.ts';
import { accesGmail, boiteSav, lireCommandeDocument, lireFilBrut } from './lecture-directe.ts';
import { construireDocument } from '../../core/facture.ts';
import { dessinerDocument } from '../../core/facture-pdf.ts';
import { SIGNATURE_EQUIPE } from './libelles.ts';
import type { CleAttestation } from './vocabulaire-factures.ts';
import { resoudreFil } from './demandes-base.ts';
import type { Indisponible, Lecture } from './lecture-directe.ts';

export const TEXTE_MAX = 5000;

export type CodeRefusManuel =
  | 'texte_vide' | 'texte_trop_long' | 'texte_caracteres' | 'variable_restante' | 'arret_actif' | 'envoi_manuel_coupe' | 'configuration_absente' | 'dossier_inconnu'
  | 'fil_hors_dossier' | 'dossier_sans_demandeur' | 'deja_en_attente' | 'gmail_indisponible' | 'fil_refuse' | 'brouillon_non_cree' | 'ligne_changee'
  | 'ligne_inconnue' | 'plus_annulable' | 'reponse_automatique_en_attente' | 'envoi_manuel_incertain' | 'reponse_en_cours_autre_fil'
  | 'reponse_deja_partie_autre_fil' | 'brouillon_equipe_autre_fil' | 'facture_indisponible' | 'attestation_indisponible'
  | 'fichier_type_refuse' | 'fichier_vide' | 'fichiers_trop_lourds' | 'trop_de_documents' | 'documents_trop_lourds' | 'document_refuse' | 'document_retire' | 'fichiers_pas_prets' | 'fichiers_non_joints';

export type IssueManuelle =
  | { issue: 'accepte'; id: number; departAu: number } // departAu : instant (ms) du premier envoi permis, fenêtre d'envoi comprise
  | { issue: 'refus'; code: CodeRefusManuel; detail: string | null };

type Refus = { issue: 'refus'; code: CodeRefusManuel; detail: string | null };
const refus = (code: CodeRefusManuel, detail: string | null = null): Refus => ({ issue: 'refus', code, detail });

// Texte saisi : fins de ligne unifiées, normalisé comme à l'empreinte (blancs de fin de ligne et extrêmes retirés, NFC), non vide, 5 000 caractères
// au plus, aucun caractère de contrôle (hors saut de ligne et tabulation) ni de format (hors ZWJ et ZWNJ, des émojis composés) : le décodeur de Gmail
// (connectors/gmail.ts, retirerInvisibles) retire les autres à la relecture, l'empreinte ne tiendrait plus ; il garde ZWJ, ZWNJ, les usages privés et
// les non attribués.
// Lot « Répondre » : une variable non remplie (« {prenom} », « {numero_commande} »…) bloque l'envoi, jamais une accolade partie chez la cliente.
export const VARIABLE_RESTANTE = /\{[a-z_]+\}/;
export function validerTexte(brut: string): { ok: true; texte: string } | { ok: false; code: 'texte_vide' | 'texte_trop_long' | 'texte_caracteres' | 'variable_restante' } {
  const unifie = brut.replace(/\r\n?/g, '\n');
  if (/(?![\n\t])\p{Cc}|\p{Cs}|(?![\u200C\u200D])\p{Cf}/u.test(unifie)) return { ok: false, code: 'texte_caracteres' };
  const texte = normaliserTexte(unifie);
  // Lot L15 : le champ est prérempli avec la formule de fin ; un clic sans rien écrire n'envoie pas la formule seule.
  if (texte === '' || texte === normaliserTexte(SIGNATURE_EQUIPE)) return { ok: false, code: 'texte_vide' };
  if ([...texte].length > TEXTE_MAX) return { ok: false, code: 'texte_trop_long' };
  if (VARIABLE_RESTANTE.test(texte)) return { ok: false, code: 'variable_restante' };
  return { ok: true, texte };
}

export interface DepotEnvoiManuel {
  reglages(): Promise<ReglagesEnvoiManuel>;
  dossier(id: number): Promise<{ demandeurHache: string | null; fils: string[] } | null>;
  nos(filId: string): Promise<{ messageIds: string[]; gmailIds: string[]; attente?: string[] }>; // attente : réponses d'attente (lot 5)
  // Ligne manuelle du fil en attente : true ; seulement `ambigu` (peut-être partie, lot L7a) : 'ambigu' ; aucune : false.
  enAttente(filId: string): Promise<boolean | 'ambigu'>;
  autoEnAttente(filId: string): Promise<boolean>; // un envoi automatique du fil (planifie, prevu, ambigu) : jamais deux réponses
  // Lot L12, L14 : règle du dossier, garde `manuel` (store/relance-fil.ts, principe en tête). Frères : ceux du dossier de la demande ET du dossier
  // courant du fil. `depuis` null : seulement ce qui est en cours ; sinon aussi une réponse partie après le message de la cliente. Rend le motif
  // et les frères (relus ensuite dans Gmail). Toujours posé par depotEnvoiManuelReel ; optionnel pour les doublures des tests.
  // `incertain` : la réponse en cours sur l'autre fil est d'issue inconnue (`ambigu`) : on ne la dit pas « en cours » (contre-revue U4).
  autreFil?(filId: string, dossierId: number, depuis: Date | null): Promise<{ motif: 'reponse_en_cours_autre_fil' | 'reponse_deja_partie_autre_fil' | null; fils: string[]; incertain?: boolean }>;
  // REPONSE-REMPLACEE-1223 : la réponse du service encore planifiée (jamais prise par un passage, jamais d'issue inconnue) laisse la place à celle de l'équipe.
  // `remplacable` : rien d'autre qu'une ligne `planifie` ; `annulerAuto` l'annule par compare et échange, vrai si plus rien n'attend sur le fil.
  autoRemplacable?(filId: string): Promise<boolean>;
  annulerAuto?(filId: string): Promise<boolean>;
  reserver(l: LigneEnvoiManuel): Promise<number | null>; // null : une ligne est déjà en attente sur le fil (index unique)
  lierFiche?(id: number, ficheId: number): Promise<boolean>; // REMBOURSER-ET-PREVENIR-1225 : écrit avant le brouillon ; faux ou en échec : aucune réponse
  // DOCUMENTS-EQUIPE-1228 (migration 0108) : tables là ? documents de la liste (null : l'un d'eux a été retiré) ; empreintes écrites avant le brouillon.
  piecesPretes?(): Promise<boolean>;
  documentsEquipe?(ids: readonly number[]): Promise<DocumentEquipeLu[] | null>;
  lierPieces?(id: number, pieces: readonly PieceAdmise[]): Promise<boolean>;
  lier(id: number, brouillonId: string): Promise<boolean>;
  echecCreation(id: number, detail: string): Promise<void>;
  ligne(id: number): Promise<{ filId: string; dossierId: number | null; statut: string } | null>;
  annuler(id: number, auteur: string): Promise<{ brouillonId: string | null; empreinte: string } | null>; // null : plus `planifie`
}

export interface OutilsEnvoiManuel {
  boite: string;
  lireFil(filId: string): Promise<Lecture<FilGmail>>;
  creerBrouillon(d: DemandeManuel): Promise<{ id: string; threadId: string | null }>;
  supprimerBrouillon(id: string, empreinte: string): Promise<'supprime' | 'absent'>;
  // FACTURES-1219 : document de la commande fabriqué en mémoire (Shopify relu), joint au brouillon ; null : commande introuvable ou Shopify muet.
  // Posé par la Server Action (le dossier templates/ du bundle est `server-only`) ; absent : une attestation cochée est un refus, jamais un oubli.
  attestationPdf?(cle: CleAttestation): { nom: string; contenu: Uint8Array };
  documentPdf?(f: DocumentJoint): Promise<{ nom: string; contenu: Uint8Array } | null>;
}

// FACTURES-1219 : document à joindre à la réponse (facture, avoir…), avec la correction saisie par l'équipe. Jamais gardé en base.
export interface DocumentJoint {
  numero: string; // « #19749 »
  type: TypeDocument;
  rang?: number;
  correction: CorrectionFacture;
  mode?: ModeFactures; // réglage relu par la Server Action ; absent : simple
}

export interface DemandeEnvoiManuel {
  auteur: string; // adresse du membre connecté (déjà vérifiée par la Server Action)
  dossierId: number;
  filId: string;
  texte: string; // saisie brute
  maintenant?: Date; // l'instant (horloge injectable pour les tests)
  campagneId?: number; // lot L9 : ligne née d'une campagne `message` (application/lib/campagnes.ts) ; absent : réponse depuis le dossier
  // Contre-revue U4 : date (ms) du dernier message de la cliente que la page montrait. Un message d'elle plus récent dans Gmail refuse
  // (`nouveau_message_cliente`) : elle a écrit entre-temps, l'équipe ne l'a pas lu. Absente (Gmail non lu par la page, campagne) : aucun contrôle de plus.
  vu?: number;
  // SUITE-EQUIPE-1221 : date (ms) du dernier message du fil (tous auteurs, hors brouillons) que la page montrait. Quand notre réponse est déjà le
  // dernier message, l'envoi devient un message de suite, seulement si rien n'est arrivé dans le fil depuis ce que l'équipe a vu. Absente : refus comme avant.
  vuFil?: number;
  // Lot K6 : origine du texte, CALCULÉE par le serveur (lib/proposer-base.ts origineEnvoi), jamais lue du formulaire ; absente : `humain`.
  origine?: 'humain' | 'base_telle_quelle' | 'base_modifiee' | 'ia_telle_quelle' | 'ia_modifiee'; // ia_* : réponse préparée par le passage (REPONSE-PRETE-1216)
  documents?: DocumentJoint[]; // FACTURES-1219 : documents de la commande joints au message
  attestations?: CleAttestation[]; // attestations vierges et guide joints au message (lib/attestations.ts)
  fichiers?: { nom: string; contenu: Uint8Array }[]; // DOCUMENTS-EQUIPE-1228 : fichiers choisis sur l'ordinateur, bruts (contrôlés ici)
  documentsEquipe?: number[]; // documents de la liste de l'équipe (store/documents-equipe.ts)
  ficheId?: number; // REMBOURSER-ET-PREVENIR-1225 : la réponse attend que le remboursement de cette fiche soit fait et relu
}

// Délai du passage lancé par l'application : le déclencheur met environ deux minutes à démarrer (docs/application.md §6). Lot L15 (Simon,
// 2026-11-13) : un message de l'équipe part dès que possible, sans fenêtre d'envoi ni âge minimal (core/route/calendrier.ts, prochainEnvoiManuel).
// Réunion du 21/12 : texte d'un brouillon de l'équipe en attente d'envoi (marqué par LIGNE_MANUEL), sans la ligne marqueur ; null pour tout autre brouillon.
// Lecture seule, pour l'afficher pendant le délai d'envoi (app/(app)/dossiers/[id]/envoi-programme.tsx).
export const texteDuBrouillonManuel = (texte: string): string | null => (texte.startsWith(LIGNE_MANUEL) ? normaliserTexte(texte.slice(LIGNE_MANUEL.length)) : null);

// Texte de la réponse programmée : le brouillon écrit avec elle, jamais un ancien resté dans le fil (réponse annulée : le brouillon y est gardé pour l'équipe). Le brouillon naît
// juste avant la ligne en base ; une lecture de Gmail plus vieille que lui ne le montre pas encore : rien n'est affiché, plutôt qu'un texte qui ne part pas (826, 2026-12-28).
const MARGE_BROUILLON_MS = 60_000;
export function texteProgramme(messages: readonly { brouillon: boolean; texte: string; date: number }[], programmeLe: Date): string | null {
  const [b] = messages.filter((m) => m.brouillon && m.date >= programmeLe.getTime() - MARGE_BROUILLON_MS && texteDuBrouillonManuel(m.texte) !== null).sort((x, y) => y.date - x.date);
  return b === undefined ? null : texteDuBrouillonManuel(b.texte);
}

// Brouillon écrit par le service (essai, ou réponse de l'équipe en attente de départ), jamais un brouillon tapé par l'équipe dans Gmail (lib/brouillon-gmail.ts).
export const estNotreBrouillon = (texte: string): boolean => texte.startsWith(LIGNE_TEST) || texte.startsWith(LIGNE_MANUEL);

export const DELAI_PASSAGE_MS = 3 * 60_000;
export const departPrevu = (maintenant: Date, _recuLe?: Date): Date => prochainEnvoiManuel(new Date(maintenant.getTime() + DELAI_PASSAGE_MS));

// DOCUMENTS-EQUIPE-1228 : fichiers choisis et documents de la liste, contrôlés et lus avant toute écriture. Une réponse sans eux ne touche jamais aux tables de 0108.
async function fichiersDeLEquipe(d: DepotEnvoiManuel, q: DemandeEnvoiManuel): Promise<PieceBrouillon[] | Refus> {
  const fichiers = q.fichiers ?? [];
  const ids = [...new Set(q.documentsEquipe ?? [])];
  if (fichiers.length === 0 && ids.length === 0) return [];
  if (fichiers.reduce((n, f) => n + f.contenu.length, 0) > FICHIERS_MAX_OCTETS) return refus('fichiers_trop_lourds');
  const pieces: PieceBrouillon[] = [];
  for (const f of fichiers) {
    const c = controlerFichier(f.nom, f.contenu);
    if (!c.ok) return refus(c.code);
    pieces.push({ nom: c.nom, type: c.type, contenu: f.contenu });
  }
  if (!(await d.piecesPretes?.().catch(() => false))) return refus('fichiers_pas_prets');
  const lus = ids.length === 0 ? [] : await d.documentsEquipe?.(ids);
  if (lus == null) return refus('document_retire');
  return [...lus.map((l) => ({ nom: nomDuDocument(l.titre, l.type), type: l.type, contenu: l.contenu })), ...pieces];
}

// Dernier message du fil hors brouillons (la page n'en montre aucun) ; null : fil vide.
export function dernierMessageVisible(fil: FilGmail): MessageGmail | null {
  const visibles = fil.messages.filter((m) => !m.labelIds.includes('DRAFT'));
  return visibles.length === 0 ? null : visibles.reduce((a, b) => (b.date >= a.date ? b : a));
}

export async function preparerEnvoiManuel(d: DepotEnvoiManuel, o: OutilsEnvoiManuel | null, q: DemandeEnvoiManuel): Promise<IssueManuelle> {
  const t = validerTexte(q.texte);
  if (!t.ok) return refus(t.code);
  // Arrêt général et réglage relus côté serveur : l'application n'écrit rien (pas même un brouillon) quand l'envoi manuel est coupé.
  // Valeur de réglage illisible : fermé (l'envoi manuel est coupé), jamais une erreur 500.
  const r = await d.reglages().catch(() => ({ arret: false, actif: false }));
  if (r.arret) return refus('arret_actif');
  if (!r.actif) return refus('envoi_manuel_coupe');
  if (o === null) return refus('configuration_absente');
  // Le fil posté doit appartenir au dossier (une action se poste sans passer par la page), et le dossier doit avoir un demandeur : sans lui,
  // l'adresse du dernier message n'est comparée à aucune identité (fermé par défaut, comme executerUn).
  const dossier = await d.dossier(q.dossierId);
  if (dossier === null) return refus('dossier_inconnu');
  // La page de l'équipe poste l'empreinte de la conversation (jamais son identifiant Gmail) ; résolue parmi les fils de la demande.
  const filId = resoudreFil(dossier.fils, q.filId);
  if (filId === null) return refus('fil_hors_dossier');
  q = { ...q, filId };
  if (dossier.demandeurHache === null) return refus('dossier_sans_demandeur');
  // Lot L7a : un message manuel d'issue incertaine bloque le fil jusqu'à sa réconciliation ou sa levée (« Lever le blocage », admin).
  const attente = await d.enAttente(q.filId);
  if (attente === 'ambigu') return refus('envoi_manuel_incertain');
  if (attente) return refus('deja_en_attente');
  // Jamais deux réponses : un envoi automatique planifié, prévu ou d'issue inconnue sur ce fil passe avant (ou ne se renvoie pas à la main).
  // Exception (réunion du 2026-12-23, « impossible de répondre à la cliente ») : encore planifiée, elle est annulée juste avant la réponse de l'équipe.
  const remplace = await d.autoEnAttente(q.filId);
  if (remplace && ((q.campagneId ?? null) !== null || !(await d.autoRemplacable?.(q.filId)))) return refus('reponse_automatique_en_attente');
  // Lot L12 : jamais deux réponses au niveau du DOSSIER (ses fils, dossiers_fils ; jamais le demandeur : deux commandes, deux dossiers, deux
  // réponses). Envoi automatique planifié, prévu ou ambigu, message manuel en attente ou ambigu, ticket F1 prévu ou ambigu sur un autre fil : refus.
  const enCours = await d.autreFil?.(q.filId, q.dossierId, null);
  if (enCours?.motif) return refus(enCours.motif, enCours.motif === 'reponse_en_cours_autre_fil' && enCours.incertain ? 'incertain' : null);
  // Fil relu en direct dans Gmail, sans nos brouillons (un brouillon From = la boîte compterait comme l'équipe) et avec nos envois (table envois).
  const lu = await o.lireFil(q.filId);
  if (lu.etat !== 'ok') return refus('gmail_indisponible', lu.raison);
  // BROUILLON-PREVENIR-1222 : un brouillon de l'équipe est signalé sur la page, il ne refuse pas ; une campagne le respecte encore.
  const campagne = (q.campagneId ?? null) !== null;
  const filLu = campagne ? sansNosBrouillons(lu.valeur) : sansBrouillons(lu.valeur);
  const nos = nosEnvois(await d.nos(q.filId));
  let c = controlerFilManuel(filLu, o.boite, nos, dossier.demandeurHache, null);
  // SUITE-EQUIPE-1221 : notre réponse est déjà le dernier message (après un ticket Futurlog, par exemple) et la page montrait tout le fil : message de suite,
  // ancré sur ce dernier message. Le passage ne refusera que ce qui arrive ensuite (jobs/envoi-manuel.ts).
  let apres: MessageGmail | null = null;
  if (!c.ok && (c.raison === 'reponse_deja_partie' || c.raison === 'nouveau_message') && q.vuFil !== undefined && Number.isFinite(q.vuFil)) {
    const ancre = dernierMessageVisible(filLu);
    if (ancre !== null && ancre.date <= q.vuFil) {
      const suite = controlerFilManuel(filLu, o.boite, nos, dossier.demandeurHache, null, ancre.id);
      if (suite.ok) { c = suite; apres = ancre; }
    }
  }
  if (!c.ok) return refus('fil_refuse', c.raison);
  if (q.vu !== undefined && Number.isFinite(q.vu) && c.message.date > q.vu) return refus('fil_refuse', 'nouveau_message_cliente');
  // Revue L12, P1 : la règle de controlerFilManuel (`reponse_deja_partie`) portée au dossier. Une réponse partie sur un autre fil du dossier APRÈS
  // le message de la cliente auquel on répond (après le dernier message vu, pour une suite) : refus (une cliente qui récrit ensuite a de nouveau droit à une réponse).
  const depuisMs = apres?.date ?? c.message.date;
  const parti = await d.autreFil?.(q.filId, q.dossierId, new Date(depuisMs));
  if (parti?.motif) return refus(parti.motif);
  // Lot L14 (S2) : les frères relus dans Gmail, sans nos brouillons, par la règle du passage (jobs/freres-gmail.ts, relireFreres) : une réponse
  // de l'équipe tapée dans Gmail après ce message refuse (son brouillon aussi, pour une campagne seulement : BROUILLON-PREVENIR-1222). Un frère supprimé dans Gmail (404, statut porté par borner) n'est
  // pas une panne : aucun signe, comme au passage (contre-revue L14 : sinon le dossier et toute campagne qui le contient restent bloqués pour
  // toujours). 429, 5xx, délai, accès : refus `gmail_indisponible`. Le fil visé lui-même reste strict (plus haut). Confort : la dernière
  // barrière est le passage (executerUnManuel).
  const relu = await relireFreres(parti?.fils ?? [], depuisMs, o.boite, async (id) => {
    const frere = await o.lireFil(id);
    if (frere.etat === 'ok') return sansNosBrouillons(frere.valeur);
    throw frere;
  }, (e) => (e as Partial<Indisponible> | null)?.statut === 404);
  if (relu.issue === 'echec') return refus('gmail_indisponible', (relu.erreur as Partial<Indisponible> | null)?.raison ?? 'erreur');
  if (relu.signe !== null && (campagne || relu.signe !== 'brouillon_equipe_autre_fil')) return refus(relu.signe);
  // FACTURES-1219 : documents fabriqués AVANT toute écriture (aucune réservation ni brouillon si Shopify ne répond pas).
  const pieces: PieceBrouillon[] = [];
  for (const doc of q.documents ?? []) {
    const p = o.documentPdf === undefined ? null : await o.documentPdf(doc).catch(() => null);
    if (p === null) return refus('facture_indisponible', doc.numero);
    pieces.push({ nom: p.nom, type: 'application/pdf', contenu: p.contenu });
  }
  for (const cle of q.attestations ?? []) {
    try {
      const p = o.attestationPdf!(cle);
      pieces.push({ nom: p.nom, type: 'application/pdf', contenu: p.contenu });
    } catch {
      return refus('attestation_indisponible', cle);
    }
  }
  // ATTESTATION-EQUIPE-1228 : ce que le passage refuserait est refusé ici, avant d'écrire : l'équipe le voit tout de suite.
  if (pieces.some((p) => !documentAdmis(p.nom, p.contenu))) return refus('document_refuse');
  const libres = await fichiersDeLEquipe(d, q);
  if (!Array.isArray(libres)) return libres;
  pieces.push(...libres);
  if (pieces.length > DOCUMENTS_MAX) return refus('trop_de_documents');
  if (pieces.reduce((n, p) => n + p.contenu.length, 0) > PIECES_MAX_OCTETS) return refus('documents_trop_lourds');
  if (remplace && !(await d.annulerAuto?.(q.filId))) return refus('reponse_automatique_en_attente'); // prise par un passage entre-temps : elle part
  const empreinte = empreinteTexte(t.texte);
  const id = await d.reserver({
    filId: q.filId, dossierId: q.dossierId, auteur: q.auteur, messageGmail: c.messageGmail, demandeurHache: dossier.demandeurHache, empreinte,
    messageId: nouveauMessageId(o.boite), campagneId: q.campagneId ?? null, origine: q.origine ?? 'humain', apresMessage: apres?.id ?? null,
  });
  if (id === null) return refus('deja_en_attente');
  // Le lien d'abord : une réponse planifiée sans lui partirait avant le remboursement qu'elle annonce.
  if (q.ficheId !== undefined && !(await d.lierFiche?.(id, q.ficheId).catch(() => false))) {
    await d.echecCreation(id, 'refus:remboursement_non_lie');
    return refus('ligne_changee');
  }
  // Les empreintes d'abord : sans elles, le passage refuserait les fichiers et annulerait la réponse.
  if (libres.length > 0 && !(await d.lierPieces?.(id, libres.map((p) => ({ sha256: empreintePiece(p.contenu), type: p.type, taille: p.contenu.length }))).catch(() => false))) {
    await d.echecCreation(id, 'refus:fichiers_non_joints');
    return refus('fichiers_non_joints');
  }
  let brouillonId: string;
  let rendu: { id: string; threadId: string | null };
  try {
    rendu = await o.creerBrouillon({ filId: q.filId, messageIdClient: c.idClient, objetOrigine: c.message.objet, texte: t.texte, ...(pieces.length > 0 ? { pieces } : {}) });
    brouillonId = rendu.id;
  } catch (e) {
    // Même règle que jobs/brouillons.ts : coupure, réponse sans id, 5xx ou erreur inconnue = le brouillon existe peut-être ; un 4xx ou un refus
    // avant l'appel est sûr.
    const ambigu = !(e instanceof ErreurGmail) || e.code === 'creation_ambigue' || e.statut >= 500;
    await d.echecCreation(id, `${ambigu ? 'ambigu' : 'refus'}:${e instanceof ErreurGmail ? e.code : 'inconnu'}`);
    return refus('brouillon_non_cree', ambigu ? 'ambigu' : 'refus');
  }
  // Gmail a rangé le brouillon hors du fil (objet ou références non reconnus) : le passage l'annulerait ; refus tout de suite, brouillon retiré.
  if (rendu.threadId !== null && rendu.threadId !== q.filId) {
    await d.echecCreation(id, 'refus:brouillon_hors_fil');
    await o.supprimerBrouillon(brouillonId, empreinte).catch(() => undefined); // inoffensif sinon : To = la boîte, filtré
    return refus('brouillon_non_cree', 'hors_fil');
  }
  if (!(await d.lier(id, brouillonId))) return refus('ligne_changee');
  return { issue: 'accepte', id, departAu: departPrevu(q.maintenant ?? new Date(), new Date(c.message.date)).getTime() };
}

// `deja` : la ligne était déjà annulée (double clic, ou une autre équipière) : c'est ce qui est dit, jamais « déjà parti ».
export type IssueAnnulation = { issue: 'annule'; brouillonSupprime: boolean; deja?: true } | { issue: 'refus'; code: CodeRefusManuel; detail: string | null };

// Annulation depuis l'application, tant que la ligne est `planifie` (UPDATE … WHERE statut = 'planifie' : le passage qui l'a prise la garde) ;
// le brouillon est supprimé au mieux (relu d'abord, supprimé seulement s'il est bien le nôtre).
export async function annulerEnvoiManuel(
  d: DepotEnvoiManuel, o: OutilsEnvoiManuel | null, q: { auteur: string; dossierId: number; id: number },
): Promise<IssueAnnulation> {
  const ligne = await d.ligne(q.id);
  if (ligne === null || ligne.dossierId !== q.dossierId) return refus('ligne_inconnue');
  const r = await d.annuler(q.id, q.auteur);
  if (r === null) {
    // Rien n'a changé : on relit la ligne pour dire la vérité. Annulée : déjà annulée. En cours d'envoi ou d'issue inconnue : en train de partir.
    const apres = await d.ligne(q.id);
    if (apres?.statut === 'annule') return { issue: 'annule', brouillonSupprime: false, deja: true };
    return refus('plus_annulable', apres?.statut === 'prevu' || apres?.statut === 'ambigu' ? 'en_cours' : null);
  }
  let brouillonSupprime = false;
  if (o !== null && r.brouillonId !== null) {
    try {
      await o.supprimerBrouillon(r.brouillonId, r.empreinte);
      brouillonSupprime = true;
    } catch {
      // inoffensif : To = la boîte, filtré par sansNosBrouillons, jamais envoyé d'ici
    }
  }
  return { issue: 'annule', brouillonSupprime };
}

export function depotEnvoiManuelReel(db: Db): DepotEnvoiManuel {
  return {
    reglages: () => reglagesEnvoiManuel(db),
    async dossier(id) {
      const v = await vueDossier(lecteurSql(db), id);
      return v === null ? null : { demandeurHache: v.dossier.client, fils: v.fils };
    },
    async nos(filId) {
      return (await envoisDuFil(db, filId)).nos;
    },
    async enAttente(filId) {
      const lignes = await requeteManuelEnAttenteDuFil(db, filId);
      return lignes.some((r) => r.statut !== 'ambigu') ? true : lignes.length > 0 ? 'ambigu' : false;
    },
    autoEnAttente: (filId) => envoiAutoEnAttenteDuFil(db, filId),
    autoRemplacable: async (filId) => (await requeteEnvoisAutoEnAttenteDuFil(db, filId)).every((e) => e.statut === 'planifie'),
    async annulerAuto(filId) {
      await requeteRemplacerEnvoiAuto(db, filId);
      return !(await envoiAutoEnAttenteDuFil(db, filId));
    },
    async autreFil(filId, dossierId, depuis) {
      const f = await lireFaitsFreres(db, filId, dossierId, depuis);
      const motif = motifFreres(f, 'manuel');
      const incertain = f.autos.includes('ambigu') || f.manuels.includes('ambigu');
      return { motif: motif === 'reponse_en_cours_autre_fil' || motif === 'reponse_deja_partie_autre_fil' ? motif : null, fils: f.fils, incertain };
    },
    async reserver(l) {
      const [r] = await requeteReserverEnvoiManuel(db, l);
      return r?.id ?? null;
    },
    async lierFiche(id, ficheId) {
      return (await requeteLierFiche(db, id, ficheId)).length > 0;
    },
    piecesPretes: () => piecesDisponibles(db),
    documentsEquipe: (ids) => lireDocumentsEquipe(db, ids),
    async lierPieces(id, pieces) {
      return (await requeteLierPieces(db, id, pieces)).length > 0;
    },
    async lier(id, brouillonId) {
      return (await requeteLierBrouillonManuel(db, id, brouillonId)).length > 0;
    },
    async echecCreation(id, detail) {
      await requeteEchecCreationManuel(db, id, detail);
    },
    async ligne(id) {
      const [r] = await requeteEnvoiManuel(db, id);
      return r ?? null;
    },
    async annuler(id, auteur) {
      const [r] = await requeteAnnulerParEquipe(db, id, auteur);
      return r === undefined ? null : { brouillonId: r.brouillonId, empreinte: r.empreinte };
    },
  };
}

// Outils réels : jeton Gmail demandé à la première utilisation ; null si la boîte ou les accès manquent (refus `configuration_absente`).
export function outilsEnvoiManuelReels(env: Record<string, string | undefined>): OutilsEnvoiManuel | null {
  const acces = accesGmail(env);
  const boite = boiteSav(env);
  if (acces === null || boite === null) return null;
  let jeton: string | null = null;
  const config = async () => ({ token: (jeton ??= await accessToken(acces.refreshToken, acces.clientId, acces.clientSecret)), boite });
  return {
    boite,
    lireFil: (id) => lireFilBrut(env, id),
    async creerBrouillon(d) {
      return creerBrouillonManuel(await config(), d);
    },
    async supprimerBrouillon(id, empreinte) {
      return supprimerBrouillonManuel(await config(), id, empreinte);
    },
    async documentPdf(f) {
      const l = await lireCommandeDocument(env, f.numero);
      if (l.etat !== 'ok' || l.valeur === null) return null;
      const doc = construireDocument(l.valeur, f.type, { correction: f.correction, rang: f.rang, mode: f.mode });
      return { nom: doc.nomFichier, contenu: await dessinerDocument(doc) };
    },
  };
}

// Départ annoncé à l'écran : « le 12/11 à 11 h 07 » (heure de Paris), jamais « dans quelques minutes » quand la fenêtre d'envoi ou l'âge du message de la
// cliente repoussent le départ. `depart` vient de l'adresse de retour (nombre de ms) : une valeur invalide n'affiche rien.
export function libelleDepart(depart: string | null): string | null {
  if (depart === null || !/^\d{10,14}$/.test(depart)) return null;
  const d = new Date(Number(depart));
  if (Number.isNaN(d.getTime())) return null;
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...o }).format(d);
  return `le ${f({ day: '2-digit', month: '2-digit' })} à ${f({ hour: '2-digit', minute: '2-digit' }).replace(':', ' h ')}`;
}
