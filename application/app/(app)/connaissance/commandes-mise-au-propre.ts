'use server';
// « Mettre au propre avec l'IA » (AIDE-FICHE-1219, core/mise-au-propre-fiche.ts) : l'action relit la session (équipe et administration), n'écrit rien en
// base sauf le coût (appels_ia, usage `enquete`, même modèle) et rend le texte au formulaire ; l'information n'est enregistrée qu'au clic de la personne.
import Anthropic from '@anthropic-ai/sdk';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { AIDE_FICHE } from '../../../lib/vocabulaire-aide-fiche.ts';
import type { ClientEnquete } from '../../../../core/enquete.ts';
import { MODELE_MISE_AU_PROPRE, QUESTION_FICHE_MAX, REPONSE_FICHE_MAX, mettreAuPropre } from '../../../../core/mise-au-propre-fiche.ts';
import { enregistrerAppel } from '../../../../store/appels-ia.ts';
import { roleDe } from '../../../../store/reglages.ts';

async function membre(): Promise<void> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
}
const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const clientAnthropic = (): ClientEnquete | null => {
  const cle = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  if (cle === '' || cle.startsWith('REMPLACER_')) return null;
  return new Anthropic({ apiKey: cle, maxRetries: 1 }) as unknown as ClientEnquete;
};

export interface EtatAideFiche { statut: 'repos' | 'ok' | 'refus'; question: string; reponse: string; message: string; version: number }

export async function mettreAuPropreFiche(avant: EtatAideFiche, f: FormData): Promise<EtatAideFiche> {
  await membre();
  const version = avant.version + 1;
  const refus = (message: string): EtatAideFiche => ({ statut: 'refus', question: '', reponse: '', message, version });
  const question = champ(f, 'question').slice(0, QUESTION_FICHE_MAX);
  const reponse = champ(f, 'reponse');
  if (reponse.trim() === '') return refus(AIDE_FICHE.vide);
  if ([...reponse].length > REPONSE_FICHE_MAX) return refus(AIDE_FICHE.tropLong);
  const client = clientAnthropic();
  if (client === null) return refus(AIDE_FICHE.indisponible);
  const r = await mettreAuPropre(client, { question, reponse, produit: champ(f, 'produit').slice(0, 200) || null });
  await enregistrerAppel(base().db, { usage: 'enquete', modele: MODELE_MISE_AU_PROPRE, jetons: r.usage }).catch(() => false);
  if (r.issue === 'ok') return { statut: 'ok', question: r.question, reponse: r.reponse, message: AIDE_FICHE.fait, version };
  return refus(r.issue === 'garde' ? AIDE_FICHE.gardeRefusee : AIDE_FICHE.indisponible);
}
