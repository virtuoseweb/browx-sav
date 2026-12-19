'use server';
// Server Actions de « Répondre » (lot « Répondre ») : proposer une réponse (IA) et enregistrer une réponse type. Chacune relit la session côté serveur
// (une action se poste sans passer par la page) : l'équipe et l'administration y ont droit (aucun rôle admin exigé, lib/droits-equipe.spec.ts).
// Aucune ne peut envoyer : elles rendent un texte pour le champ, ou écrivent une réponse type (store/reponses-equipe.ts). L'envoi reste
// `repondre` (commandes-envoi-manuel.ts), au clic Envoyer.
// Les valeurs de la demande (prénom, n° de commande…) viennent de la page, qui les a déjà lues pour la personne connectée : elles ne servent
// qu'à remplir et à anonymiser le texte ; les contrôles par motifs (e-mail, téléphone, n° de commande, mots refusés) n'en dépendent pas.
// Une action serveur occupe la file des actions de la page le temps de l'appel (au plus 30 s, lib/proposer-reponse.ts) : voir app/api/agent/route.ts.
import Anthropic from '@anthropic-ai/sdk';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { dernierMessageDeLaCliente, enqueteCodeeDuDossier, modeleActif } from '../../../../lib/dossier-reponses.ts';
import { depotProposerReel, proposerPourLaDemande, simulerReponseDuService } from '../../../../lib/proposer-reponse.ts';
import { VARIABLES_REPONSE, preparerEnregistrement } from '../../../../lib/reponses-equipe.ts';
import type { RefusReponse, Valeurs } from '../../../../lib/reponses-equipe.ts';
import { REPONDRE } from '../../../../lib/vocabulaire-repondre.ts';
import type { ClientEnquete } from '../../../../../core/enquete.ts';
import { creerReponse } from '../../../../../store/reponses-equipe.ts';
import { nonCouverteDe, proposerDepuisLaBase } from '../../../../lib/proposer-base.ts';
import type { DepotProposerBase, InformationUtilisee } from '../../../../lib/proposer-base.ts';
import {
  appelsReponseBaseDuJour, lirePlafondsBase, depotBase, derniereSortieDuDossier, informationsParIds, informationsRelues, lirePositionGeste, lireReponseBase, reponsePreteDuDossier,
  candidateDe,
} from '../../../../../store/connaissance.ts';
import { empreinteEntrees, MODELE_REPONSE_BASE } from '../../../../../core/connaissance-reponse.ts';
import { enregistrerAppel } from '../../../../../store/appels-ia.ts';
import { envoisDuFil } from '../../../../../store/db.ts';
import { dossier as vueDossier, lecteurSql } from '../../../../../store/vue-client.ts';
import { resoudreFil } from '../../../../lib/demandes-base.ts';
import type { Db } from '../../../../../store/db.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { lireEtiquettes } from '../../../../../store/etiquettes.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

// Valeurs postées par la page : seulement les clés connues, en texte court ; tout le reste est ignoré.
function valeursPostees(f: FormData): Valeurs {
  let brut: unknown;
  try { brut = JSON.parse(champ(f, 'valeurs')); } catch { return {}; }
  if (typeof brut !== 'object' || brut === null) return {};
  const sortie: Valeurs = {};
  for (const nom of [...VARIABLES_REPONSE, 'lien_portail'] as const) {
    const v = (brut as Record<string, unknown>)[nom];
    if (typeof v === 'string' && v.length <= 300) sortie[nom] = v;
  }
  return sortie;
}

const clientAnthropic = (): ClientEnquete | null => {
  const cle = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  if (cle === '' || cle.startsWith('REMPLACER_')) return null;
  return new Anthropic({ apiKey: cle, maxRetries: 0 }) as unknown as ClientEnquete;
};

const entier = (f: FormData, nom: string): number | null => (/^\d{1,9}$/.test(champ(f, nom)) ? Number(champ(f, nom)) : null);

// `base` (lot K6) : la réponse vient de ce que le service sait ; son id part avec le formulaire d'envoi (origine recalculée par le serveur).
export interface EtatProposer {
  statut: 'repos' | 'ok' | 'refus'; texte: string; message: string; restantes: string[]; version: number;
  base?: { ligneId: number; informations: InformationUtilisee[] } | null; nonCouverte?: boolean;
}

export async function proposer(avant: EtatProposer, f: FormData): Promise<EtatProposer> {
  await membre();
  const dossierId = entier(f, 'dossier');
  const version = avant.version + 1;
  if (dossierId === null) return { statut: 'refus', texte: '', message: REPONDRE.indisponible, restantes: [], version };
  const { db } = base();
  const maintenant = new Date();
  // Lot K6 : ce que le service sait d'abord (geste « à confirmer » seulement) ; hors sujet ou coupé, le proposeur d'avant.
  const parBase = await proposerDepuisLaBase(depotProposerBaseReel(db), clientAnthropic(), { dossierId, fil: champ(f, 'fil'), valeurs: valeursPostees(f) })
    .catch(() => ({ genre: 'refus' as const }));
  if (parBase.genre === 'ok') return { statut: 'ok', texte: parBase.texte, message: REPONDRE.baseProposee, restantes: parBase.restantes, version, base: { ligneId: parBase.ligneId, informations: parBase.informations } };
  // « La question est notée » seulement si elle l'a vraiment été (nonCouverteDe) ; sinon « ne sait pas répondre » seul.
  const etatNonCouverte = nonCouverteDe(parBase);
  const nonCouverte = etatNonCouverte !== null;
  const phraseNonCouverte = etatNonCouverte === 'notee' ? REPONDRE.baseNonCouverte : REPONDRE.baseNonCouverteSansNote;
  const issue = await proposerPourLaDemande(
    depotProposerReel(db, { enquete: (id) => enqueteCodeeDuDossier(id, maintenant), message: dernierMessageDeLaCliente, modele: modeleActif(db) }),
    clientAnthropic(), { dossierId, fil: champ(f, 'fil'), maintenant, valeurs: valeursPostees(f), santeAValider: await santeAValider(db) },
  ).catch(() => ({ ok: false as const, refus: 'indisponible' as const }));
  if (!issue.ok) return { statut: 'refus', texte: '', message: nonCouverte ? phraseNonCouverte : REPONDRE[issue.refus === 'sans_message' ? 'sansMessage' : issue.refus === 'reserve_equipe' ? 'reserveEquipe' : issue.refus], restantes: [], version, nonCouverte };
  return { statut: 'ok', texte: issue.texte, message: nonCouverte ? `${phraseNonCouverte} ${REPONDRE.proposee}` : REPONDRE.proposee, restantes: issue.restantes, version, nonCouverte };
}

// ETIQUETTES-1215 : la santé « À valider » dans Réglages lève la seule garde d'entrée santé de la réponse proposée ; lecture en échec : réservée.
const santeAValider = async (db: Db): Promise<boolean> => (await lireEtiquettes(db).catch(() => new Map<string, string>())).get('sante') === 'a_valider';

// Dépôt réel de la réponse tirée de la base (lot K6) : lectures du magasin, coût `reponse_base` dans appels_ia (sans passage).
function depotProposerBaseReel(db: Db): DepotProposerBase {
  const lireLigne = async (id: number) => {
    const l = await lireReponseBase(db, id);
    return l === null ? null : { id: l.id, gabarit: l.gabarit, entrees: l.entrees, empreinteEntrees: l.empreinteEntrees };
  };
  const filDe = async (dossierId: number, fil: string): Promise<string | null> => {
    const v = await vueDossier(lecteurSql(db), dossierId);
    return v === null ? null : resoudreFil(v.fils, fil);
  };
  return {
    geste: () => lirePositionGeste(db),
    sortie: (id) => derniereSortieDuDossier(db, id),
    message: dernierMessageDeLaCliente,
    // Premier message : aucune réponse de notre part sur le fil (sinon la cliente répond à une conversation, la base ne s'en mêle pas).
    premierMessage: async (id, fil) => {
      const filId = await filDe(id, fil);
      return filId !== null && (await envoisDuFil(db, filId)).nos.messageIds.length === 0;
    },
    reponsePrete: async (id) => { const l = await reponsePreteDuDossier(db, id); return l === null ? null : lireLigne(l.id); },
    ligne: lireLigne,
    // Encore candidates : même règle SQL que la recherche (store/connaissance.ts candidatesParIds) ; une information web À vérifier ne l'est jamais.
    informations: (ids) => informationsRelues(db, ids, 'confirme'),
    empreinte: async (ids) => { const lues = await informationsParIds(db, ids); return lues.length === 0 ? null : empreinteEntrees(lues.map(candidateDe)); },
    appelsJour: () => appelsReponseBaseDuJour(db, new Date()),
    plafondJour: async () => (await lirePlafondsBase(db)).parJour,
    base: depotBase(db, (jetons) => enregistrerAppel(db, { usage: 'reponse_base', modele: MODELE_REPONSE_BASE, jetons })),
  };
}

// Lot L3 : « Voir la réponse que le service aurait écrite ». Même relecture de la session, mêmes lectures et mêmes gardes que `proposer` (lib/proposer-reponse.ts) ;
// le texte revient en lecture seule (state), il n'est ni posé dans le champ Répondre ni enregistré, et aucun envoi n'en dépend.
export async function simulerReponse(avant: EtatProposer, f: FormData): Promise<EtatProposer> {
  await membre();
  const dossierId = entier(f, 'dossier');
  const version = avant.version + 1;
  if (dossierId === null) return { statut: 'refus', texte: '', message: REPONDRE.indisponible, restantes: [], version };
  const { db } = base();
  const maintenant = new Date();
  const issue = await simulerReponseDuService(
    depotProposerReel(db, { enquete: (id) => enqueteCodeeDuDossier(id, maintenant), message: dernierMessageDeLaCliente, modele: modeleActif(db) }),
    clientAnthropic(), { dossierId, fil: champ(f, 'fil'), maintenant, valeurs: valeursPostees(f), santeAValider: await santeAValider(db) },
  ).catch(() => ({ ok: false as const, message: REPONDRE.indisponible }));
  if (!issue.ok) return { statut: 'refus', texte: '', message: issue.message, restantes: [], version };
  return { statut: 'ok', texte: issue.texte, message: '', restantes: issue.restantes, version };
}

export interface EtatEnregistrement { statut: 'repos' | 'apercu' | 'refus' | 'enregistree'; apercu: string; messages: string[]; version: number }

const messagesDeRefus = (refus: readonly RefusReponse[]): string[] => refus.map((r) => REPONDRE.refus[r]);

// Aperçu : le texte tel qu'il serait enregistré (valeurs de la demande remplacées par des variables), ou les refus. Rien n'est écrit.
export async function apercuReponse(avant: EtatEnregistrement, f: FormData): Promise<EtatEnregistrement> {
  await membre();
  const version = avant.version + 1;
  const p = preparerEnregistrement(champ(f, 'texte'), valeursPostees(f));
  return p.ok ? { statut: 'apercu', apercu: p.texte, messages: [], version } : { statut: 'refus', apercu: p.texte, messages: messagesDeRefus(p.refus), version };
}

// Enregistrement : le serveur refait l'anonymisation et les contrôles sur le texte du champ (il ne fait pas confiance à l'aperçu posté).
export async function enregistrerReponse(avant: EtatEnregistrement, f: FormData): Promise<EtatEnregistrement> {
  const auteur = await membre();
  const version = avant.version + 1;
  const p = preparerEnregistrement(champ(f, 'texte'), valeursPostees(f));
  if (!p.ok) return { statut: 'refus', apercu: p.texte, messages: messagesDeRefus(p.refus), version };
  const issue = await creerReponse(base().db, { titre: champ(f, 'titre'), texte: p.texte, auteur }).catch(() => null);
  if (issue === null) return { statut: 'refus', apercu: p.texte, messages: [REPONDRE.echec], version };
  if (!issue.ok) return { statut: 'refus', apercu: p.texte, messages: [issue.code === 'titre_invalide' ? REPONDRE.titreInvalide : REPONDRE.refus.vide], version };
  revalidatePath('/modeles');
  revalidatePath('/dossiers/[id]', 'page'); // la liste « Réponses types » de chaque demande la montre aussitôt
  return { statut: 'enregistree', apercu: p.texte, messages: [REPONDRE.enregistreeNommee(champ(f, 'titre').replace(/\s+/g, ' ').trim())], version };
}
