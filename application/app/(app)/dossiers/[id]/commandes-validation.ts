'use server';
// Server Actions de la fiche de validation (migration 0038, lib/validation-dossier.ts), session relue côté serveur, ouvertes à l'équipe :
// - « Valider et envoyer à Futurlog » : contrôles (preparerValidation, dont ceux de « Relancer le flux »), ligne `validations_dossier` réservée
//   (une par demande et par réclamation), intention journalisée (`relance_fil`), puis passage `fil` lancé : c'est le passage qui décide
//   (VALIDE_HUMAIN) et le module d'écriture qui relit tout avant la réclamation, seulement si l'envoi est ouvert pour ce type de demande.
// - « Relancer » : la validation existe mais le passage n'a pas été lancé (issue inconnue ou refus) : même lancement, sans nouvelle ligne.
// - « Annuler la validation » : tant qu'aucune réclamation n'existe ni n'est en cours de réservation (store/validations.ts annulerValidation).
// Le refus reste humain : l'équipe ne valide pas, rien ne part. Retour par `?validation=<code>` (liste fermée, components/fiche-validation.tsx).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../../lib/declencheur.ts';
import { resoudreFil } from '../../../../lib/demandes-base.ts';
import { outilsEnvoiManuelReels } from '../../../../lib/envoi-manuel.ts';
import { lirePieceGmail } from '../../../../lib/lecture-directe.ts';
import { controlerRelance, depotRelanceReel } from '../../../../lib/relance-fil.ts';
import { preparerValidation, refusReservation } from '../../../../lib/validation-dossier.ts';
import type { DepotValidation, OutilsValidation } from '../../../../lib/validation-dossier.ts';
import type { Db } from '../../../../../store/db.ts';
import { RefusReglage, etatsMain, journaliserRelanceFil, noterIssueLancement, roleDe } from '../../../../../store/reglages.ts';
import type { Role } from '../../../../../store/reglages.ts';
import { annulerValidation as annulerValidationEnBase, derniereDecisionDuFil, ficheDeDecision, reserverValidation, validationDuFil } from '../../../../../store/validations.ts';
import { dossier as vueDossier, lecteurSql } from '../../../../../store/vue-client.ts';

async function membre(): Promise<{ adresse: string; role: Role }> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  return { adresse, role };
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const entier = (f: FormData, nom: string): number | null => {
  const v = champ(f, nom);
  return /^\d{1,9}$/.test(v) ? Number(v) : null;
};
const CHAMPS = ['sku', 'quantite', 'produit_et_quantite_commandes', 'produit_et_quantite_recus', 'date_livraison', 'signature_livraison'];

function depotValidationReel(db: Db): DepotValidation {
  return {
    ...depotRelanceReel(db),
    humain: async (filId) => (await etatsMain(db, [filId]))[0]?.etat === 'HUMAIN',
    fiche: async (dossierId, filId) => ficheDeDecision(await derniereDecisionDuFil(db, dossierId, filId)),
  };
}
function outilsValidationReels(): OutilsValidation | null {
  const o = outilsEnvoiManuelReels(process.env);
  return o === null ? null : { boite: o.boite, lireFil: (id) => o.lireFil(id), lirePiece: (m, a, max) => lirePieceGmail(process.env, m, a, max) };
}

// Intention journalisée puis passage `fil` (même ordre que « Relancer le flux », commandes-relance.ts) ; rend l'issue du lancement.
async function lancer(db: Db, adresse: string, role: Role, filId: string): Promise<string> {
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) return 'jeton_absent';
  let id: number;
  try {
    id = await journaliserRelanceFil(db, { auteur: adresse, role, filId });
  } catch (e) {
    if (!(e instanceof RefusReglage)) throw e;
    return e.code;
  }
  const issue = await lancerPassage(jeton, { mode: 'fil', fil: filId });
  await noterIssueLancement(db, id, issue);
  return issue === 'accepte' ? 'lancee' : issue === 'ambigu' ? 'lancement_ambigu' : 'lancement_refuse';
}

export async function valider(f: FormData): Promise<void> {
  const { adresse, role } = await membre();
  const dossierId = entier(f, 'dossier');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  const { db } = base();
  const vue = await vueDossier(lecteurSql(db), dossierId);
  if (vue === null) redirect(`${retour}?validation=dossier_inconnu`);
  const filId = resoudreFil(vue.fils, champ(f, 'fil')) ?? '';
  // Sans de quoi lancer le passage, rien n'est écrit : une validation sans passage resterait sans suite.
  if (jetonDeclencheur(process.env) === null) redirect(`${retour}?validation=jeton_absent`);
  const champs: Record<string, string> = {};
  for (const k of CHAMPS) if (f.has(k)) champs[k] = champ(f, k);
  const prete = await preparerValidation(depotValidationReel(db), outilsValidationReels(), {
    role, auteur: adresse, confirme: champ(f, 'confirme') === 'oui', dossierId, filId, vu: champ(f, 'vu'), champs, cite: champ(f, 'cite'),
    pieces: f.getAll('piece').filter((v): v is string => typeof v === 'string'), maintenant: new Date(),
  });
  if (!prete.ok) redirect(`${retour}?validation=${prete.code}${prete.code === 'saisie_invalide' && prete.detail !== null ? `&champ=${encodeURIComponent(prete.detail)}` : ''}`);
  const reserve = refusReservation(await reserverValidation(db, prete.ligne));
  if (reserve !== null) redirect(`${retour}?validation=${reserve}`);
  const issue = await lancer(db, adresse, role, filId);
  revalidatePath('/', 'layout');
  redirect(`${retour}?validation=${issue}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

export async function relancerValidation(f: FormData): Promise<void> {
  const { adresse, role } = await membre();
  const dossierId = entier(f, 'dossier');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  const { db } = base();
  const vue = await vueDossier(lecteurSql(db), dossierId);
  if (vue === null) redirect(`${retour}?validation=dossier_inconnu`);
  const filId = resoudreFil(vue.fils, champ(f, 'fil')) ?? '';
  const v = filId === '' ? null : await validationDuFil(db, filId);
  if (v === null || v.dossierId !== dossierId || v.dejaTicket) redirect(`${retour}?validation=rien_a_relancer`);
  const controle = await controlerRelance(depotRelanceReel(db), outilsEnvoiManuelReels(process.env), { role, confirme: true, dossierId, filId });
  if (!controle.ok) redirect(`${retour}?validation=${controle.code}`);
  const issue = await lancer(db, adresse, role, filId);
  revalidatePath('/', 'layout');
  redirect(`${retour}?validation=${issue}`);
}

export async function annulerValidation(f: FormData): Promise<void> {
  const { adresse } = await membre();
  const dossierId = entier(f, 'dossier');
  const id = entier(f, 'id');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  if (id === null) redirect(`${retour}?validation=annulation_impossible`);
  // Verrou puis relecture des tickets (store/validations.ts) : jamais annulée pendant qu'une réservation de ticket est en cours.
  const annulee = await annulerValidationEnBase(base().db, { id, dossierId, auteur: adresse });
  revalidatePath('/', 'layout');
  redirect(`${retour}?validation=${annulee ? 'annulee' : 'annulation_impossible'}`);
}
