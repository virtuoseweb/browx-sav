'use server';
// Server Actions des e-mails automatiques (EMAILS-AUTO-1222). Session relue à chaque geste ; hors liste : /connexion avant toute lecture. Écrire, couper et
// retirer : toute l'équipe ; activer : administration (refait dans store/emails-auto.ts). Aucun envoi d'ici : jobs/emails-auto.ts s'en charge.
import Anthropic from '@anthropic-ai/sdk';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { EMAILS_AUTO, REFUS_EMAIL } from '../../../../lib/vocabulaire-emails-auto.ts';
import type { ClientEnquete } from '../../../../../core/enquete.ts';
import { LIMITES_EMAIL, estEvenement } from '../../../../../core/emails-auto.ts';
import { CONSIGNE_MAX, MODELE_EMAIL_AUTO, redigerEmailAuto } from '../../../../../core/redaction-email-auto.ts';
import { enregistrerAppel } from '../../../../../store/appels-ia.ts';
import { basculerEmail, enregistrerEmail, lireEmail, retirerEmail } from '../../../../../store/emails-auto.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import type { Role } from '../../../../../store/reglages.ts';

const PAGE = '/emails/automatiques';
async function membre(): Promise<{ auteur: string; role: Role }> {
  const session = await auth();
  const auteur = (session?.user?.email ?? '').trim().toLowerCase();
  const role = roleDe(auteur, autorisee(auteur), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  return { auteur, role };
}
const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const idDe = (f: FormData): number | null => (/^\d{1,9}$/.test(champ(f, 'id')) ? Number(champ(f, 'id')) : null);
function finir(cible: string, info: string): never {
  revalidatePath('/', 'layout');
  redirect(`${cible}?info=${info}`);
}

export interface EtatEnregistrement { refus: string | null; version: number }
// Refus : le message revient au formulaire, qui garde le texte saisi. Accord : la page de l'e-mail, relue en base.
export async function enregistrerEmailAuto(avant: EtatEnregistrement, f: FormData): Promise<EtatEnregistrement> {
  const { auteur, role } = await membre();
  const id = idDe(f);
  const r = await enregistrerEmail(base().db, {
    id, vuLe: champ(f, 'vu_le') || null, auteur, role,
    saisie: { intitule: champ(f, 'intitule'), evenement: champ(f, 'evenement'), delaiJours: champ(f, 'delai'), sujet: champ(f, 'sujet'), contenu: champ(f, 'contenu'), piece: champ(f, 'piece') },
  });
  if (!r.ok) return { refus: [REFUS_EMAIL[r.refus], r.detail].filter(Boolean).join(' '), version: avant.version + 1 };
  return finir(`${PAGE}/${r.id}`, id === null ? 'cree' : 'enregistre');
}

export async function basculerEmailAuto(f: FormData): Promise<void> {
  const { auteur, role } = await membre();
  const id = idDe(f);
  if (id === null) return finir(PAGE, 'introuvable');
  const ouvrir = champ(f, 'vers') === 'active';
  if (ouvrir && role === 'admin') {
    if (champ(f, 'relu') !== 'oui') return finir(`${PAGE}/${id}`, 'confirmer');
    // La case vaut pour le texte affiché : modifié entre-temps, il se relit avant d'être activé.
    const e = await lireEmail(base().db, id);
    if (e !== null && e.majLe.toISOString() !== champ(f, 'vu_le')) return finir(`${PAGE}/${id}`, 'change');
  }
  const r = await basculerEmail(base().db, { id, ouvrir, auteur, role });
  if (!r.ok) return r.refus === 'introuvable' ? finir(PAGE, 'introuvable') : finir(`${PAGE}/${id}`, 'reserve');
  return finir(`${PAGE}/${id}`, ouvrir ? 'active' : 'coupe');
}

export async function retirerEmailAuto(f: FormData): Promise<void> {
  const { auteur } = await membre();
  const id = idDe(f);
  return finir(PAGE, id !== null && await retirerEmail(base().db, { id, auteur }) ? 'retire' : 'introuvable');
}

export interface EtatRedaction { statut: 'repos' | 'ok' | 'refus'; sujet: string; contenu: string; message: string; version: number }
export async function ecrireEmailAuto(avant: EtatRedaction, f: FormData): Promise<EtatRedaction> {
  await membre();
  const version = avant.version + 1;
  const refus = (message: string): EtatRedaction => ({ statut: 'refus', sujet: '', contenu: '', message, version });
  const evenement = champ(f, 'evenement');
  const consigne = [...champ(f, 'consigne')].slice(0, CONSIGNE_MAX).join('');
  if (consigne.trim() === '') return refus(EMAILS_AUTO.iaVide);
  if (!estEvenement(evenement)) return refus(REFUS_EMAIL.evenement_inconnu);
  const cle = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  if (cle === '' || cle.startsWith('REMPLACER_')) return refus(EMAILS_AUTO.iaIndisponible);
  const client = new Anthropic({ apiKey: cle, maxRetries: 1 }) as unknown as ClientEnquete;
  const r = await redigerEmailAuto(client, {
    evenement, consigne, sujet: champ(f, 'sujet').slice(0, LIMITES_EMAIL.sujet), contenu: champ(f, 'contenu').slice(0, LIMITES_EMAIL.contenu),
  });
  await enregistrerAppel(base().db, { usage: 'enquete', modele: MODELE_EMAIL_AUTO, jetons: r.usage }).catch(() => false);
  if (r.issue === 'ok') return { statut: 'ok', sujet: r.sujet, contenu: r.contenu, message: EMAILS_AUTO.iaFait, version };
  return refus(r.issue === 'garde' ? EMAILS_AUTO.iaGarde : EMAILS_AUTO.iaIndisponible);
}
