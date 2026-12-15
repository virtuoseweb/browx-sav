// « Proposer une réponse » dans Répondre (lot « Répondre ») : l'équipe demande, depuis la page d'une demande, une proposition adaptée au
// contexte à core/proposition.ts (le même proposeur, le même prompt et le même filtre que le passage). Le texte est posé dans le champ, modifiable ;
// il ne part qu'au clic Envoyer d'un membre de l'équipe (aucun lien avec un envoi : commandes-reponses.ts ne touche qu'au champ).
// Gardes : interrupteur `proposition_active` (absent = coupé), plafond du jour du journal `propositions_appels` (le même que celui du passage),
// filtre de code sur le texte proposé (aucune date promise, mots refusés), journal en codes seulement, jamais le texte. Le client Claude est injecté :
// les tests n'appellent jamais Claude. Pas de `server-only` : testé par node --test (proposer-reponse.spec.ts).
// Seul fichier de l'application, avec reponses-equipe.ts (filtre de mots), à importer core/proposition.ts et store/propositions.ts
// (core/proposition-isolement.test.ts).
import { createHash } from 'node:crypto';
import { PLAFOND_PROPOSITIONS_JOUR, SIGNATURE_CODE, VERSION_PROPOSITION, proposerReponse } from '../../core/proposition.ts';
import type { EnqueteCodee, ChoixProposition } from '../../core/proposition.ts';
import type { ClientEnquete, MessageClient } from '../../core/enquete.ts';
import type { RegleFiltre } from '../../core/proposition.ts';
import { appelsPropositionDuJour, journaliserAppelManuel, propositionActive } from '../../store/propositions.ts';
import type { Db } from '../../store/db.ts';
import { decouperBloc } from './modeles.ts';
import { sujetReserveEquipe } from '../../core/connaissance-reponse.ts';
import { santeLue, sensibleBase } from '../../core/connaissance-controle.ts';
import { stripQuoted } from '../../core/anonymize.ts';
import { CARTE } from './vocabulaire-simulations.ts';
import { remplir } from './reponses-equipe.ts';
import type { Valeurs } from './reponses-equipe.ts';

export const DELAI_PROPOSITION_MANUELLE_MS = 30_000;

export type EtatProposition = 'ouverte' | 'coupee' | 'plafond';
export type RefusProposition = 'coupee' | 'plafond' | 'indisponible' | 'sans_message' | 'refusee' | 'reserve_equipe';
export type IssueProposer = { ok: true; texte: string; restantes: string[] } | { ok: false; refus: RefusProposition };

// Ce que la page lit pour griser le bouton avec sa raison ; lecture en échec : coupé (fermé par défaut).
export async function etatProposition(db: Db, maintenant: Date): Promise<EtatProposition> {
  try {
    if (!(await propositionActive(db))) return 'coupee';
    return (await appelsPropositionDuJour(db, maintenant)) >= PLAFOND_PROPOSITIONS_JOUR ? 'plafond' : 'ouverte';
  } catch {
    return 'coupee';
  }
}

export interface DepotProposer {
  etat(maintenant: Date): Promise<EtatProposition>; // même lecture que la page : relue à chaque demande (une action se poste sans la page)
  enquete(dossierId: number): Promise<Omit<EnqueteCodee, 'empreinte'> | null>; // enquête à jour du dossier ; null : aucune
  message(dossierId: number, fil: string): Promise<MessageClient | null>; // dernier message de la cliente, lu dans Gmail à l'instant
  modele(code: string): Promise<string | null>; // contenu actif du modèle Brow.X (version en base ou fichier)
  journaliser(a: { dossierId: number; issue: string; regles: RegleFiltre[]; tokensEntree: number; tokensSortie: number; empreinte: string; le: Date }): Promise<void>;
}

// Enquête de repli : une demande sans enquête (exception pas encore étudiée) donne au proposeur des faits vides, rien d'inventé.
export const ENQUETE_VIDE: Omit<EnqueteCodee, 'empreinte'> = { faits: [], etat: 'indetermine', prochaineAction: 'repondre_client', modeleConseille: 'aucun' };

// `santeAValider` (ETIQUETTES-1215) : l'équipe a mis le sujet santé « À valider » dans Réglages ; seule la garde d'entrée santé tombe (pas le litige),
// la réponse reste contrôlée en sortie (santeLue, sensibleBase) et ne part qu'au clic d'une personne.
export interface DemandeProposer { dossierId: number; fil: string; maintenant: Date; valeurs: Valeurs; santeAValider?: boolean }

const empreinteManuelle = (dossierId: number, maintenant: Date): string =>
  createHash('sha256').update(JSON.stringify(['manuel', VERSION_PROPOSITION, dossierId, maintenant.getTime()])).digest('hex');

export async function proposerPourLaDemande(d: DepotProposer, client: ClientEnquete | null, q: DemandeProposer): Promise<IssueProposer> {
  const etat = await d.etat(q.maintenant).catch((): EtatProposition => 'coupee');
  if (etat !== 'ouverte') return { ok: false, refus: etat };
  if (client === null) return { ok: false, refus: 'indisponible' };
  const message = await d.message(q.dossierId, q.fil).catch(() => null);
  if (message === null) return { ok: false, refus: 'sans_message' };
  // Parcours réel du lot K/V (défaut 2) : santé, allergie, grossesse ou litige restent à l'équipe, comme sur le chemin de la base (mêmes lectures,
  // core/connaissance-reponse.ts sujetReserveEquipe), sur la partie écrite du message et son objet. Aucun appel, rien de compté.
  const reserve = sujetReserveEquipe(`${message.objet ?? ''}\n${stripQuoted(message.texte)}`);
  if (reserve !== null && !(reserve === 'sante' && q.santeAValider === true)) return { ok: false, refus: 'reserve_equipe' };
  const enquete = (await d.enquete(q.dossierId).catch(() => null)) ?? ENQUETE_VIDE;
  const noms = [q.valeurs.prenom, q.valeurs.nom].filter((n): n is string => typeof n === 'string' && n.trim() !== '');
  const r = await proposerReponse(client, enquete, message, noms, DELAI_PROPOSITION_MANUELLE_MS);
  // Un appel est compté dès qu'il a eu lieu (plafond du jour), quelle qu'en soit l'issue ; en codes seulement.
  await d.journaliser({
    dossierId: q.dossierId, issue: r.issue, regles: r.regles, tokensEntree: r.tokensEntree, tokensSortie: r.tokensSortie,
    empreinte: empreinteManuelle(q.dossierId, q.maintenant), le: q.maintenant,
  }).catch(() => undefined);
  if (r.issue === 'filtre') return { ok: false, refus: 'refusee' };
  if (r.sortie === null) return { ok: false, refus: 'indisponible' };
  const brut = await texteDe(d, r.sortie.choix, r.sortie.gabarit);
  if (brut === null) return { ok: false, refus: 'indisponible' };
  // Vérification du lot K/V (B2) : un message ordinaire ne rend pas sûre la réponse. Comme le chemin de la base (core/connaissance-reponse.ts, garde 5),
  // une réponse qui parle de santé (lexique santé, SENSIBLE_BASE : « hypoallergénique », « sans danger », grossesse, âge) n'est jamais posée ; lu sur
  // le texte avant les variables (un prénom ne fait pas refuser). Aucun modèle Brow.X ne la déclenche (mesure du 2026-11-20 sur templates/).
  if (santeLue(brut) || sensibleBase(brut)) return { ok: false, refus: 'refusee' };
  const { texte, restantes } = remplir(brut, q.valeurs);
  return { ok: true, texte, restantes };
}

// Modèle Brow.X choisi : son texte (le bloc du .md, déjà signé). Texte libre : le gabarit du filtre (`{commande}` devient la variable de l'équipe)
// suivi de la formule de fin, que le modèle n'écrit jamais.
async function texteDe(d: DepotProposer, choix: ChoixProposition, gabarit: string | null): Promise<string | null> {
  if (choix === 'texte_ia') return gabarit === null ? null : `${gabarit.replace(/\{commande\}/g, '{numero_commande}')}\n\n${SIGNATURE_CODE}`;
  const md = await d.modele(choix).catch(() => null);
  return md === null ? null : (decouperBloc(md)?.corps ?? null);
}

// Lot L3 : « Voir la réponse que le service aurait écrite » (carte « Le service aurait… » d'une demande qu'il vous aurait laissée). Le MÊME proposeur et les
// MÊMES gardes que ci-dessus (interrupteur `proposition_active`, plafond du jour, filtre de code, appel compté dans le journal en codes) ; seule la
// sortie change : un texte en lecture seule, jamais posé dans le champ Répondre, jamais gardé (docs/agent-ia.md), et un refus dit en mots simples.
export const MESSAGE_REFUS_SIMULE: Record<RefusProposition, string> = {
  coupee: CARTE.reponseCoupee, plafond: CARTE.reponsePlafond, indisponible: CARTE.reponseIndisponible, sans_message: CARTE.reponseSansMessage, refusee: CARTE.reponseRefusee, reserve_equipe: CARTE.reponseReserveEquipe,
};
export type IssueSimulee = { ok: true; texte: string; restantes: string[] } | { ok: false; message: string };
export async function simulerReponseDuService(d: DepotProposer, client: ClientEnquete | null, q: DemandeProposer): Promise<IssueSimulee> {
  const i = await proposerPourLaDemande(d, client, q);
  return i.ok ? { ok: true, texte: i.texte, restantes: i.restantes } : { ok: false, message: MESSAGE_REFUS_SIMULE[i.refus] };
}

// Dépôt réel : la base, et la lecture Gmail de la page (injectée par l'action pour que ce fichier reste sans réseau).
export function depotProposerReel(db: Db, o: {
  enquete: (dossierId: number) => Promise<Omit<EnqueteCodee, 'empreinte'> | null>;
  message: (dossierId: number, fil: string) => Promise<MessageClient | null>;
  modele: (code: string) => Promise<string | null>;
}): DepotProposer {
  return {
    etat: (maintenant) => etatProposition(db, maintenant),
    ...o,
    journaliser: (a) => journaliserAppelManuel(db, a),
  };
}
