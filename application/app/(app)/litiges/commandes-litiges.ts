'use server';
// Server Actions de l'écran « Litiges Futurlog » (LITIGES-FUTURLOG-1222). Session et rôle relus côté serveur avant toute lecture de la base, comme
// remboursements/commandes-remboursement.ts : hors liste, renvoi vers /connexion. Valeurs relues et validées ici ; le journal est écrit par le magasin.
// « Ajouter aux litiges » relit la proposition côté serveur : la commande, la demande et le ticket viennent d'elle, jamais du formulaire.
// Rien n'est envoyé à Futurlog ni à la cliente.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { champ, montantFacultatif, montantRecu, ticketFacultatif } from '../../../lib/litiges-saisie.ts';
import { estCause, estEtat } from '../../../../core/litiges.ts';
import { roleDe } from '../../../../store/reglages.ts';
import { ticketsPortail } from '../../../../store/schema.ts';
import { changerEtatLitige, creerLitige, modifierLitige, propositionsLitiges, tableLitigesPresente } from '../../../../store/litiges.ts';
import { hacheurDeLEnvironnement } from '../../../../store/ventes.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}

function revenir(code: string): never {
  revalidatePath('/', 'layout');
  redirect(`/litiges?litige=${code}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

const identifiant = (f: FormData): number | null => (/^\d{1,9}$/.test(champ(f, 'id')) ? Number(champ(f, 'id')) : null);

export async function ajouterAuxLitiges(f: FormData): Promise<void> {
  const auteur = await membre();
  const cause = champ(f, 'cause');
  if (!estCause(cause)) revenir('cause_invalide');
  const montant = montantFacultatif(champ(f, 'montant'));
  if (!montant.ok) revenir('montant_invalide');
  const { db } = base();
  if (!(await tableLitigesPresente(db))) revenir('indisponible');
  const p = (await propositionsLitiges(db, hacheurDeLEnvironnement().commande)).find((x) => x.commande === champ(f, 'commande'));
  if (p === undefined) revenir('plus_propose');
  const r = await creerLitige(db, { commande: p.commande, cause, montantCentimes: montant.centimes, ticketFuturlog: p.ticket, dossierId: p.dossierId, auteur });
  revenir(r.issue === 'cree' ? 'ajoute' : 'existe');
}

// « Noter un litige » depuis la ligne d'un ticket : commande et demande relues dans le relevé du portail, jamais prises du formulaire.
export async function noterDepuisTicket(f: FormData): Promise<void> {
  const auteur = await membre();
  const cause = champ(f, 'cause');
  if (!estCause(cause)) revenir('cause_invalide');
  const montant = montantFacultatif(champ(f, 'montant'));
  if (!montant.ok) revenir('montant_invalide');
  const { db } = base();
  if (!(await tableLitigesPresente(db))) revenir('indisponible');
  const p = ticketsPortail;
  const [t] = await db.select({ numero: p.ticketFuturlog, commande: p.commande, dossierId: p.dossierId }).from(p).where(eq(p.ticketFuturlog, champ(f, 'numero')));
  if (t === undefined || t.commande === null) revenir('ticket_sans_commande');
  const r = await creerLitige(db, { commande: t.commande, cause, montantCentimes: montant.centimes, ticketFuturlog: t.numero, dossierId: t.dossierId, auteur });
  revenir(r.issue === 'cree' ? 'ajoute' : 'existe');
}

// « Pas un litige » : la commande quitte « À vérifier » et reste lisible dans « Réglés ou clos » (sans suite), avec qui et quand.
export async function ecarterProposition(f: FormData): Promise<void> {
  const auteur = await membre();
  const { db } = base();
  if (!(await tableLitigesPresente(db))) revenir('indisponible');
  const p = (await propositionsLitiges(db, hacheurDeLEnvironnement().commande)).find((x) => x.commande === champ(f, 'commande'));
  if (p === undefined) revenir('plus_propose');
  const r = await creerLitige(db, { commande: p.commande, cause: p.cause, montantCentimes: p.montantCentimes, ticketFuturlog: p.ticket, dossierId: p.dossierId, auteur });
  if (r.issue === 'existe') revenir('existe');
  const e = await changerEtatLitige(db, { id: r.id, attendu: 'a_reclamer', vers: 'sans_suite', auteur, le: new Date() });
  revenir(e === 'ok' ? 'ecarte' : e);
}

export async function changerEtat(f: FormData): Promise<void> {
  const auteur = await membre();
  const id = identifiant(f);
  const attendu = champ(f, 'attendu');
  const vers = champ(f, 'vers');
  if (id === null) revenir('introuvable');
  if (!estEtat(attendu) || !estEtat(vers)) revenir('refusee');
  const recu = vers === 'regle' ? montantRecu(champ(f, 'montant_regle')) : null;
  if (vers === 'regle' && recu === null) revenir('montant_requis');
  const { db } = base();
  if (!(await tableLitigesPresente(db))) revenir('indisponible');
  const r = await changerEtatLitige(db, { id, attendu, vers, auteur, le: new Date(), montantRegleCentimes: recu });
  revenir(r === 'ok' ? 'change' : r);
}

export async function corrigerLitige(f: FormData): Promise<void> {
  const auteur = await membre();
  const id = identifiant(f);
  const attendu = champ(f, 'attendu');
  if (id === null) revenir('introuvable');
  if (!estEtat(attendu)) revenir('refusee');
  const montant = montantFacultatif(champ(f, 'montant'));
  if (!montant.ok) revenir('montant_invalide');
  const ticket = ticketFacultatif(champ(f, 'ticket'));
  if (!ticket.ok) revenir('ticket_invalide');
  const { db } = base();
  if (!(await tableLitigesPresente(db))) revenir('indisponible');
  const r = await modifierLitige(db, { id, attendu, montantCentimes: montant.centimes, ticketFuturlog: ticket.ticket, auteur, le: new Date() });
  revenir(r === 'ok' ? 'change' : r);
}
