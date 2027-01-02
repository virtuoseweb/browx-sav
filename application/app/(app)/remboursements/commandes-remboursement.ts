'use server';
// Server Actions de la fiche de feu vert du remboursement (H9, tranche 5 ; store/remboursements.ts). Session relue côté serveur, ouvertes à toute
// personne autorisée (équipe ou administration) ; hors liste : renvoi vers /connexion avant toute lecture de la base.
// - « Je valide ce remboursement » : case de confirmation exigée, auteur et heure gardés. L'application n'appelle pas Shopify : le service le fait dans le passage lancé au clic, ou la
//   personne le fait elle-même, selon les réglages. La réponse vue part ensuite toute seule (REMBOURSER-ET-PREVENIR-1225, lib/reponse-remboursement.ts).
// - « Rembourser et prévenir la cliente » : montant saisi et validé d'un seul clic (À confirmer).
// - « Je refuse » : motif obligatoire (3 à 500 caractères), auteur et heure gardés.
// - « Je l'ai fait dans Shopify » : seulement après la validation.
// - « Annuler ma validation » (lot C) : seulement une fiche validée pas encore faite, case « rien remboursé » exigée ; journalisé. Réservé à la
//   personne qui l'a validée (celle qui rembourse) ou à l'administration, rôle relu ici (revue adverse du lot C).
// - « Plus lieu d'être » (lot C) : fiche ouverte close sans remboursement, case de confirmation exigée ; journalisé. Une fiche validée : la même
//   réserve que l'annulation.
// - Lot D, REMBOURSEMENT-RELECTURE : « Je valide » et « Je l'ai fait dans Shopify » relisent juste avant ce qui est déjà remboursé sur la commande
//   (lib/lecture-directe.ts lireMontantsShopify, une requête bornée). Somme changée depuis la fiche : `perimee` ; pas de hausse après « Je l'ai fait » :
//   `rien_rembourse` ; hausse : la différence est écrite sur la fiche. Lecture impossible (non configurée, délai, refus, quota, commande introuvable) :
//   le geste passe, avec `validee_non_relue` ou `faite_non_relue`, que l'écran dit. Somme gardée inconnue (fiche sans déjà remboursé) : relue mais
//   rien à comparer, même retour « non relu » (core/remboursement.ts constatRelecture), jamais « validé » ni « fait » vérifiés.
// Chaque geste est une mise à jour conditionnelle sur l'état attendu : un double clic ou deux personnes en même temps n'écrivent qu'une fois, la seconde
// lit « déjà fait ». Une fiche d'essai n'accepte aucun geste. Retour par `?remboursement=<code>` (liste fermée, components/fiche-remboursement.tsx).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { motifRefus, sommeContredite } from '../../../../core/remboursement.ts';
import { journaliserLancementManuel, noterIssueLancement, roleDe } from '../../../../store/reglages.ts';
import { annulationFaiteDeFiche } from '../../../../store/gestes.ts';
import { jetonDeclencheur, lancerPassage } from '../../../lib/declencheur.ts';
import { annulerValidation, classerSansObjet, lireFiche, marquerFaite, refuserFiche, validerFiche } from '../../../../store/remboursements.ts';
import { lireMontantsShopify } from '../../../lib/lecture-directe.ts';
import type { IssueGeste } from '../../../../store/remboursements.ts';
import { parLeService } from '../../../lib/gestes-ecran.ts';
import { modesDesFiches } from '../../../lib/gestes-page.ts';
import { annulerReponseFiche, preparerReponseFiche, reponseEnAttente } from '../../../lib/reponse-remboursement.ts';
import { preparerFicheEquipe } from '../../../lib/rembourser-equipe.ts';

async function membre(): Promise<{ adresse: string; admin: boolean }> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  return { adresse, admin: role === 'admin' };
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const entier = (f: FormData, nom: string): number | null => {
  const v = champ(f, nom);
  return /^\d{1,9}$/.test(v) ? Number(v) : null;
};
// Retour : la liste ou la page d'une demande, jamais une adresse libre.
const retourDe = (f: FormData): string => {
  const r = champ(f, 'retour');
  return /^\/(remboursements|dossiers\/\d{1,9})$/.test(r) ? r : '/remboursements';
};
const codeDe = (r: IssueGeste, ok: string): string => (r.ok ? ok : r.code === 'simulee' ? 'essai' : r.code);

async function geste(f: FormData, faire: (id: number, auteur: string, admin: boolean) => Promise<IssueGeste | string> | string, ok: string): Promise<never> {
  const { adresse: auteur, admin } = await membre();
  const retour = retourDe(f);
  const id = entier(f, 'id');
  if (id === null) redirect(`${retour}?remboursement=introuvable`);
  const r = await faire(id, auteur, admin);
  const code = typeof r === 'string' ? r : codeDe(r, ok);
  revalidatePath('/', 'layout');
  redirect(`${retour}?remboursement=${code}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

// Somme déjà remboursée relue dans Shopify pour la commande de la fiche ; null : rien à relire (fiche absente, d'essai, déjà passée) ou lecture impossible.
// Seule la somme (centimes) sort d'ici : aucun autre montant ni aucune donnée de la commande n'est gardé.
async function sommeRelue(id: number): Promise<number | null> {
  const fiche = await lireFiche(base().db, id);
  if (fiche === null || fiche.simulee) return null;
  const l = await lireMontantsShopify(process.env, fiche.commande);
  if (l.etat !== 'ok' || l.valeur === null) return null;
  const v = l.valeur.dejaRembourse;
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
}

// REMBOURSER-ET-PREVENIR-1225 : une fois la fiche validée, la réponse que la personne a vue est préparée et attend le remboursement ; quand le service rembourse, un passage part tout
// de suite (rembourser, relire, puis envoyer). Réponse refusée (conversation changée, Gmail muet…) : le remboursement reste validé, l'écran dit d'écrire à la cliente.
async function valider(f: FormData, id: number, auteur: string): Promise<IssueGeste | string> {
  const { db } = base();
  // Avant tout : un e-mail qui annonce une autre somme n'est jamais préparé, et rien n'est remboursé.
  const montant = champ(f, 'prevenir') === 'oui' ? (await lireFiche(db, id))?.montantProposeCentimes ?? null : null;
  if (montant !== null && sommeContredite(champ(f, 'reponse_texte'), montant)) return 'somme_contredite';
  const relu = await sommeRelue(id);
  const r = await validerFiche(db, { id, auteur, le: new Date(), relu });
  if (!r.ok) return r;
  const reponse = await preparerReponseFiche(db, f, { auteur, ficheId: id, dossierId: r.fiche.dossierId });
  // Revue H13 : fiche que le service rembourse (lib/gestes-ecran.ts modeRemboursement, mêmes réglages que la fiche) : jamais « faites-le dans
  // Shopify », qui ferait rembourser deux fois.
  if (parLeService((await modesDesFiches(db, [r.fiche])).get(id)?.mode ?? 'personne')) {
    await lancerManuels(auteur);
    return reponse === 'prete' ? 'validee_service_reponse' : reponse === 'refusee' ? 'validee_service_sans_reponse' : 'validee_service';
  }
  if (reponse === 'refusee') return 'validee_sans_reponse';
  if (relu === null || r.fiche.dejaRembourseCentimes === null) return 'validee_non_relue';
  return reponse === 'prete' ? 'validee_reponse' : r;
}

export async function validerRemboursement(f: FormData): Promise<void> {
  await geste(f, async (id, auteur) => (champ(f, 'confirme') !== 'oui' ? 'confirmation_requise' : valider(f, id, auteur)), 'validee');
}

// « Rembourser et prévenir la cliente » (À confirmer) : montant et motif saisis, case qui nomme le montant, texte vu ; la fiche est créée puis validée par ce même clic.
export async function rembourserEtPrevenir(f: FormData): Promise<void> {
  const { adresse: auteur } = await membre();
  const retour = retourDe(f);
  const dossierId = entier(f, 'dossier');
  if (dossierId === null) redirect(retour);
  const { code, ficheId } = await preparerFicheEquipe(() => base().db, f, auteur, dossierId);
  if (ficheId === null) redirect(`${retour}?rembourser=${code}`);
  const v = await valider(f, ficheId, auteur);
  revalidatePath('/', 'layout');
  redirect(`${retour}?remboursement=${typeof v === 'string' ? v : codeDe(v, 'validee')}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

export async function refuserRemboursement(f: FormData): Promise<void> {
  await geste(f, async (id, auteur) => {
    const motif = champ(f, 'motif');
    return motifRefus(motif) === null ? 'motif_invalide' : sansReponse(id, auteur, await refuserFiche(base().db, { id, auteur, motif, le: new Date() }));
  }, 'refusee');
}

// H12 b, lot F : une fiche née d'une annulation faite par le service (store/gestes.ts annulationFaiteDeFiche) lance un passage `manuels` une fois
// marquée faite (intention journalisée avant l'appel, comme l'envoi manuel). Le passage lancé relit le remboursement dans Shopify et planifie T53
// avec le montant relu (lot X, jobs/actions.ts), si les envois depuis l'application sont ouverts ; sinon la demande revient à l'équipe. Une fiche
// ordinaire ne lance rien (inchangé). Sans jeton de déclenchement : le créneau suivant.
export async function remboursementFait(f: FormData): Promise<void> {
  await geste(f, async (id, auteur) => {
    const relu = await sommeRelue(id);
    const r = await marquerFaite(base().db, { id, auteur, le: new Date(), relu });
    const attend = r.ok && await reponseEnAttente(base().db, id);
    if (r.ok && (attend || await annulationFaiteDeFiche(base().db, r.fiche) !== null)) await lancerManuels(auteur);
    if (r.ok && (relu === null || r.fiche.dejaRembourseCentimes === null)) return attend ? 'faite_non_relue_reponse' : 'faite_non_relue';
    return attend ? 'faite_reponse' : r;
  }, 'faite');
}

// Plus de remboursement à annoncer : la réponse qui l'attendait est annulée avec lui.
async function sansReponse(id: number, auteur: string, r: IssueGeste): Promise<IssueGeste> {
  if (r.ok) await annulerReponseFiche(base().db, { auteur, ficheId: id });
  return r;
}

async function lancerManuels(auteur: string): Promise<void> {
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) return;
  const { db } = base();
  const id = await journaliserLancementManuel(db, { auteur });
  const issue = await lancerPassage(jeton, 'manuels');
  await noterIssueLancement(db, id, issue);
}

export async function annulerValidationRemboursement(f: FormData): Promise<void> {
  await geste(f, (id, auteur, admin) => (champ(f, 'confirme') !== 'oui' ? 'confirmation_annulation' : annulerValidation(base().db, { id, auteur, admin, le: new Date() }).then((r) => sansReponse(id, auteur, r))), 'validation_annulee');
}

export async function remboursementSansObjet(f: FormData): Promise<void> {
  await geste(f, (id, auteur, admin) => (champ(f, 'confirme') !== 'oui' ? 'confirmation_sans_objet' : classerSansObjet(base().db, { id, auteur, admin, le: new Date() }).then((r) => sansReponse(id, auteur, r))), 'sans_objet');
}
