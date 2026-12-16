// « Proposer une réponse » tirée de ce que le service sait (H12 d, lot K6 ; conception connaissance.md §6.3). Quand `geste_reponse_base` vaut
// `confirme` (coupé : le proposeur d'avant, inchangé). `auto` (H13, fin, K8) : le passage répond seul à la première question ; ici, sur la page
// d'une demande, `auto` vaut au moins « à confirmer » (jamais une position plus haute qui coupe la proposition). Ordre :
// 0. l'admissibilité (dernière sortie, dernier message sans l'historique cité, premier message) est jouée d'abord, même pour une réponse prête ;
// 1. une réponse déjà prête pour ce dossier (ligne reponses_base `ok`, non simulée : un clic précédent, aucun producteur du chemin `passage`) encore valable (informations citées inchangées, toujours
//    candidates) est posée telle quelle, sans appel ;
// 2. sinon la base est appelée (core/connaissance-reponse.ts traiterParLaBase, chemin `application`, mêmes gardes que l'ombre) ;
// 3. réponse non couverte : la question est notée, et l'appelant revient au proposeur d'avant s'il est ouvert.
// Le texte posé est le gabarit rempli avec les valeurs de la page ; l'id de la ligne reponses_base part avec le formulaire d'envoi, et le serveur
// recalcule l'origine (origineEnvoi) : la page ne peut jamais déclarer « telle quelle ». Dépôt et client injectés : aucun réseau ici.
import { admissibleBase, compteurBase, traiterParLaBase } from '../../core/connaissance-reponse.ts';
import type { DepotBase } from '../../core/connaissance-reponse.ts';
import type { ClientEnquete, MessageClient } from '../../core/enquete.ts';
import { stripQuoted } from '../../core/anonymize.ts';
import type { PositionGeste } from '../../store/connaissance-reglages.ts';
import type { EtatInformation } from '../../core/connaissance-controle.ts';
import { remplir } from './variables-reponse.ts';
import type { Valeurs } from './variables-reponse.ts';

export interface InformationUtilisee { id: number; question: string; aVerifier: boolean }
export interface LigneBaseLue { id: number; gabarit: string | null; entrees: number[] | null; empreinteEntrees: string | null }

export interface DepotProposerBase {
  geste(): Promise<PositionGeste>;
  sortie(dossierId: number): Promise<{ codeMessage: string | null; motif: string; urgente: boolean } | null>;
  message(dossierId: number, fil: string): Promise<MessageClient | null>;
  premierMessage(dossierId: number, fil: string): Promise<boolean>;
  reponsePrete(dossierId: number): Promise<LigneBaseLue | null>;
  ligne(id: number): Promise<LigneBaseLue | null>;
  // Informations citées, relues : état, et empreinte de l'ensemble (core/connaissance-reponse.ts empreinteEntrees) pour juger une réponse prête.
  informations(ids: readonly number[]): Promise<{ id: number; question: string; etat: EtatInformation; candidate: boolean }[]>;
  empreinte(ids: readonly number[]): Promise<string | null>;
  appelsJour(): Promise<number>;
  // Plafond du jour réglé (`reponse_base_max_par_jour`, store/connaissance.ts lirePlafondsBase) ; une lecture en échec arrête l'appel.
  plafondJour(): Promise<number>;
  base: DepotBase;
}

export type IssueProposerBase =
  | { genre: 'hors' } // pas de ce sujet, ou geste coupé : le proposeur d'avant
  | { genre: 'ok'; texte: string; restantes: string[]; ligneId: number; informations: InformationUtilisee[]; prete: boolean }
  | { genre: 'non_couverte'; question: string | null }
  | { genre: 'refus' };

const utilisees = async (d: DepotProposerBase, ids: readonly number[]): Promise<InformationUtilisee[]> =>
  (await d.informations(ids)).map((i) => ({ id: i.id, question: i.question, aVerifier: i.etat === 'proposee' }));

export async function proposerDepuisLaBase(
  d: DepotProposerBase, client: ClientEnquete | null, q: { dossierId: number; fil: string; valeurs: Valeurs },
): Promise<IssueProposerBase> {
  if ((await d.geste().catch((): PositionGeste => 'coupe')) === 'coupe') return { genre: 'hors' };
  // 1. Admissibilité d'abord, sur la dernière sortie du routeur et le dernier message de la cliente (partie écrite seule), AVANT toute réponse
  // prête (revue adverse du lot K) : urgence, santé, litige, autre sujet, ou plus le premier message (une réponse partie, la cliente a réécrit) :
  // jamais de réponse tirée de la base, même déjà rédigée.
  const sortie = await d.sortie(q.dossierId).catch(() => null);
  const brut = await d.message(q.dossierId, q.fil).catch(() => null);
  if (sortie === null || brut === null) return { genre: 'hors' };
  const message = { objet: brut.objet, texte: stripQuoted(brut.texte) };
  const premierMessage = await d.premierMessage(q.dossierId, q.fil).catch(() => false);
  const admissibilite = { chemin: 'application' as const, codeMessage: sortie.codeMessage, motif: sortie.motif, urgente: sortie.urgente, etape: null, reprise: false, texte: message.texte, premierMessage };
  if (admissibleBase(admissibilite) !== 'ok') return { genre: 'hors' };
  // 2. Réponse déjà prête pour ce dossier (clic précédent, version courante), encore valable : posée telle quelle, sans appel.
  const prete = await d.reponsePrete(q.dossierId).catch(() => null);
  if (prete !== null && prete.gabarit !== null && prete.entrees !== null && prete.entrees.length > 0) {
    const infos = await d.informations(prete.entrees);
    const valable = infos.length === prete.entrees.length && infos.every((i) => i.candidate) && (await d.empreinte(prete.entrees)) === prete.empreinteEntrees;
    if (valable) {
      const r = remplir(prete.gabarit, q.valeurs);
      return { genre: 'ok', texte: r.texte, restantes: r.restantes, ligneId: prete.id, informations: await utilisees(d, prete.entrees), prete: true };
    }
  }
  // 3. Appel, chemin `application` (traiterParLaBase rejoue l'admissibilité) ; l'IA ne reçoit que la partie écrite du message.
  if (client === null) return { genre: 'refus' };
  const noms = [q.valeurs.prenom, q.valeurs.nom].filter((n): n is string => typeof n === 'string' && n.trim() !== '');
  const plafondJour = await d.plafondJour().catch(() => 0);
  const compteur = compteurBase(1, await d.appelsJour().catch(() => plafondJour), plafondJour);
  const r = await traiterParLaBase(d.base, client, { chemin: 'application', jeu: 'confirme', message, noms, dossierId: q.dossierId, admissibilite }, compteur, () => {});
  if (r.etat === 'inadmissible') return { genre: 'hors' };
  if (r.etat === 'arret') return { genre: 'refus' };
  if (r.issue === 'ok' && r.gabarit && r.ligneId !== undefined) {
    const f = remplir(r.gabarit, q.valeurs);
    return { genre: 'ok', texte: f.texte, restantes: f.restantes, ligneId: r.ligneId, informations: await utilisees(d, r.citees ?? []), prete: false };
  }
  if (r.issue === 'non_couverte' || r.issue === 'sans_candidate') return { genre: 'non_couverte', question: r.questionId == null ? null : 'notee' };
  return { genre: 'refus' };
}

// État du bouton « Proposer une réponse » : avec le geste « à confirmer », la réponse tirée de la base est possible même quand le proposeur
// d'avant est coupé ou à son plafond (la base a son propre plafond du jour, réglé : `reponse_base_max_par_jour`) ; hors sujet, l'action rend alors le refus d'avant.
export const etatBoutonProposer = <E extends string>(avant: E, geste: PositionGeste): E | 'ouverte' => (geste !== 'coupe' ? 'ouverte' : avant);

// Ce que l'écran dit quand la base ne couvre pas la demande : « notée » seulement si une question a vraiment été écrite dans la file (une question
// qui recopie le message, porte un nom ou parle de santé n'est pas notée).
export const nonCouverteDe = (i: IssueProposerBase): 'notee' | 'non_notee' | null =>
  i.genre !== 'non_couverte' ? null : i.question === 'notee' ? 'notee' : 'non_notee';

// --- Origine d'un envoi (calculée par le serveur) ---

// Espaces d'une ligne réduites, lignes vides retirées : une variable ne peut jamais avaler un retour à la ligne (un paragraphe ajouté).
const normaliser = (t: string): string => t.normalize('NFC').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t\u00a0\u202f]+/g, ' ').trim()).filter((l) => l !== '').join('\n');
const echapper = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Forme permise de la valeur de chaque variable (revue adverse du lot K) : un prénom est fait de un à trois mots de lettres, sans ponctuation de
// phrase ; un numéro, de lettres, de chiffres et de tirets. Une phrase ajoutée par l'équipe ne peut donc jamais passer pour une valeur.
const MOT_NOM = "\\p{L}[\\p{L}'’\\-]{0,30}";
const FORMES: Record<string, string> = {
  prenom: `${MOT_NOM}(?: ${MOT_NOM}){0,2}`,
  nom: `${MOT_NOM}(?: ${MOT_NOM}){0,2}`,
  commande: '#?[\\p{L}\\p{N}\\-]{1,30}',
  numero_commande: '#?[\\p{L}\\p{N}\\-]{1,30}',
};
const FORME_AUTRE = '[^\\s,.;:!?]{1,120}';

// Le texte envoyé est-il le gabarit rempli, sans autre changement ? Chaque variable vaut une valeur de sa forme (FORMES), jamais une phrase.
export function texteTelQuel(gabarit: string, texte: string): boolean {
  const g = normaliser(gabarit);
  const noms = [...g.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!);
  const morceaux = g.split(/\{[a-z_]+\}/);
  const motif = new RegExp(`^${morceaux.map((m, i) => echapper(m) + (i < noms.length ? `(?:${FORMES[noms[i]!] ?? FORME_AUTRE})` : '')).join('')}$`, 'u');
  return motif.test(normaliser(texte));
}

export type OrigineEnvoi = 'humain' | 'base_telle_quelle' | 'base_modifiee';

// `propose` : id posté par le formulaire. Ligne absente, simulée, d'un autre dossier ou sans gabarit : `humain`, jamais une origine déclarée.
export async function origineEnvoi(
  lire: (id: number) => Promise<{ dossierId: number | null; simulee: boolean; issue: string; gabarit: string | null } | null>,
  propose: string, dossierId: number, texte: string,
): Promise<OrigineEnvoi> {
  if (!/^\d{1,9}$/.test(propose)) return 'humain';
  const l = await lire(Number(propose)).catch(() => null);
  if (l === null || l.simulee || l.dossierId !== dossierId || l.issue !== 'ok' || l.gabarit === null) return 'humain';
  return texteTelQuel(l.gabarit, texte) ? 'base_telle_quelle' : 'base_modifiee';
}

// REPONSE-PRETE-1216 : origine d'un envoi parti de la réponse préparée par le passage (store/reponses-pretes-lues.ts), recalculée contre son gabarit
// gardé (signature de l'équipe comprise) : `ia_telle_quelle` ou `ia_modifiee`. Le formulaire ne poste que le n° du dossier, jamais l'origine.
export async function origineReponsePrete(
  lireGabarit: (dossierId: number) => Promise<string | null>, propose: string, dossierId: number, texte: string, signature: string,
): Promise<'humain' | 'ia_telle_quelle' | 'ia_modifiee'> {
  if (propose !== String(dossierId)) return 'humain';
  const g = await lireGabarit(dossierId).catch(() => null);
  if (g === null) return 'humain';
  return texteTelQuel(`${g}${signature}`, texte) ? 'ia_telle_quelle' : 'ia_modifiee';
}
