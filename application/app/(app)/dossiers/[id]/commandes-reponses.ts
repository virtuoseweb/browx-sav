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
import { roleDe } from '../../../../../store/reglages.ts';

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

export interface EtatProposer { statut: 'repos' | 'ok' | 'refus'; texte: string; message: string; restantes: string[]; version: number }

export async function proposer(avant: EtatProposer, f: FormData): Promise<EtatProposer> {
  await membre();
  const dossierId = entier(f, 'dossier');
  const version = avant.version + 1;
  if (dossierId === null) return { statut: 'refus', texte: '', message: REPONDRE.indisponible, restantes: [], version };
  const { db } = base();
  const maintenant = new Date();
  const issue = await proposerPourLaDemande(
    depotProposerReel(db, { enquete: (id) => enqueteCodeeDuDossier(id, maintenant), message: dernierMessageDeLaCliente, modele: modeleActif(db) }),
    clientAnthropic(), { dossierId, fil: champ(f, 'fil'), maintenant, valeurs: valeursPostees(f) },
  ).catch(() => ({ ok: false as const, refus: 'indisponible' as const }));
  if (!issue.ok) return { statut: 'refus', texte: '', message: REPONDRE[issue.refus === 'sans_message' ? 'sansMessage' : issue.refus], restantes: [], version };
  return { statut: 'ok', texte: issue.texte, message: REPONDRE.proposee, restantes: issue.restantes, version };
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
    clientAnthropic(), { dossierId, fil: champ(f, 'fil'), maintenant, valeurs: valeursPostees(f) },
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
  return { statut: 'enregistree', apercu: p.texte, messages: [REPONDRE.enregistree], version };
}
