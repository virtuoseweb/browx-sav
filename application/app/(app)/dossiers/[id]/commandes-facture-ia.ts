'use server';
// « Remplir avec l'IA » de la facture (FACTURES-1219, core/facture-ia.ts) : relit la session et la conversation gardée du dossier, lit les derniers
// messages de la cliente avec Haiku 5.5 et rend la correction (nom, société, adresse, n° de TVA) au formulaire. Rien n'est écrit sauf le coût
// (appels_ia, usage `enquete`, même modèle : aucune migration) ; rien n'est envoyé.
import Anthropic from '@anthropic-ai/sdk';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { boiteSav } from '../../../../lib/lecture-directe.ts';
import type { ClientEnquete } from '../../../../../core/enquete.ts';
import { MESSAGE_FACTURE_MAX, MODELE_FACTURE_IA, lireCorrectionIa } from '../../../../../core/facture-ia.ts';
import type { CorrectionFacture } from '../../../../../core/facture.ts';
import { stripQuoted } from '../../../../../core/anonymize.ts';
import { enregistrerAppel } from '../../../../../store/appels-ia.ts';
import { lireFilsGardes } from '../../../../../store/fils-gardes.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { dossier, lecteurSql } from '../../../../../store/vue-client.ts';

export interface EtatFactureIa { statut: 'repos' | 'ok' | 'rien' | 'refus'; correction: CorrectionFacture; version: number }

export async function remplirFactureIa(avant: EtatFactureIa, f: FormData): Promise<EtatFactureIa> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  const version = avant.version + 1;
  const refus: EtatFactureIa = { statut: 'refus', correction: {}, version };
  const brut = f.get('dossier');
  if (typeof brut !== 'string' || !/^\d{1,9}$/.test(brut)) return refus;
  const cle = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  if (cle === '' || cle.startsWith('REMPLACER_')) return refus;
  const client = new Anthropic({ apiKey: cle, maxRetries: 1 }) as unknown as ClientEnquete;
  const { db } = base();
  try {
    const vue = await dossier(lecteurSql(db), Number(brut));
    if (vue === null) return refus;
    const nous = (boiteSav(process.env) ?? '').trim().toLowerCase();
    const gardes = await lireFilsGardes(db, vue.fils.slice(0, 10)).catch(() => new Map());
    const messages = [...gardes.values()].flatMap((g) => g.fil.messages)
      .filter((m) => !m.labelIds.includes('DRAFT') && m.de.adresse.trim().toLowerCase() !== nous)
      .sort((a, b) => a.date - b.date)
      .slice(-3)
      .map((m) => stripQuoted(m.texte));
    const texte = messages.join('\n---\n').slice(-MESSAGE_FACTURE_MAX);
    if (texte.trim() === '') return { statut: 'rien', correction: {}, version };
    const r = await lireCorrectionIa(client, texte);
    await enregistrerAppel(db, { usage: 'enquete', modele: MODELE_FACTURE_IA, jetons: r.usage }).catch(() => false);
    if (r.issue !== 'ok') return refus;
    const vide = Object.values(r.correction).every((v) => v == null);
    return { statut: vide ? 'rien' : 'ok', correction: r.correction, version };
  } catch {
    return refus;
  }
}
