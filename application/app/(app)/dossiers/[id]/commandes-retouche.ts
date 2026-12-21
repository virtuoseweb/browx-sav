'use server';
// Retouche du brouillon (COPILOTE-1218, idée 3 de l'audit IA, « ok » de Brow.X du 2026-12-18) : « Plus court », « Plus chaleureux » et
// « Dites-lui… » réécrivent le texte du champ Répondre. L'action relit la session (équipe et administration) ; elle n'envoie rien : le texte revient
// dans le champ, modifiable, et l'envoi reste le clic Envoyer (lib/envoi-manuel.ts). Le texte réécrit est contrôlé par le code
// (core/retouche.ts controlerRetouche). La signature de l'équipe est retirée avant l'appel et remise après : l'IA ne la touche jamais.
// « Dites-lui… » lit toute la base validée (core/base-validee.ts), en cache ; « Plus court » et « Plus chaleureux » n'en ont pas besoin.
// Coût écrit dans appels_ia sous l'usage `enquete` (« enquête et proposition de réponse », même modèle) : aucune migration.
import Anthropic from '@anthropic-ai/sdk';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { SIGNATURE_EQUIPE } from '../../../../lib/libelles.ts';
import { RETOUCHE } from '../../../../lib/vocabulaire-retouche.ts';
import type { ClientEnquete } from '../../../../../core/enquete.ts';
import { blocBaseValidee } from '../../../../../core/base-validee.ts';
import { CONSIGNE_MAX, MODELE_RETOUCHE, TEXTE_RETOUCHE_MAX, estGenreRetouche, retoucher } from '../../../../../core/retouche.ts';
import { enregistrerAppel } from '../../../../../store/appels-ia.ts';
import { fichesValidees } from '../../../../../store/connaissance.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { separerSignature } from '../../../../lib/retouche.ts';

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

export interface EtatRetouche { statut: 'repos' | 'ok' | 'refus'; texte: string; message: string; version: number }

export async function retoucherReponse(avant: EtatRetouche, f: FormData): Promise<EtatRetouche> {
  await membre();
  const version = avant.version + 1;
  const refus = (message: string): EtatRetouche => ({ statut: 'refus', texte: '', message, version });
  const genre = champ(f, 'genre');
  const consigne = champ(f, 'consigne').slice(0, CONSIGNE_MAX);
  if (!estGenreRetouche(genre)) return refus(RETOUCHE.indisponible);
  const { corps, signature } = separerSignature(champ(f, 'texte'), SIGNATURE_EQUIPE);
  if (genre === 'consigne' && consigne.trim() === '') return refus(RETOUCHE.consigneVide);
  // RETOUCHE-CONSIGNE-1221 : « Dites-lui… » écrit la réponse même quand le champ est vide.
  if (corps.trim() === '' && genre !== 'consigne') return refus(RETOUCHE.vide);
  if ([...corps].length > TEXTE_RETOUCHE_MAX) return refus(RETOUCHE.tropLong);
  const client = clientAnthropic();
  if (client === null) return refus(RETOUCHE.indisponible);
  const { db } = base();
  const fiches = genre === 'consigne' ? await fichesValidees(db).catch(() => []) : [];
  const bloc = blocBaseValidee(fiches);
  const r = await retoucher(client, {
    texte: corps, genre, consigne, base: bloc?.texte ?? null,
    texteBase: bloc === null ? '' : fiches.filter((x) => bloc.ids.includes(x.id)).map((x) => `${x.question}\n${x.reponse}`).join('\n'),
  });
  await enregistrerAppel(db, { usage: 'enquete', modele: MODELE_RETOUCHE, jetons: r.usage }).catch(() => false);
  if (r.issue === 'ok') return { statut: 'ok', texte: `${r.texte}${signature}`, message: RETOUCHE.fait[genre], version };
  return refus(r.issue === 'garde' ? RETOUCHE.gardeRefusee : r.issue === 'delai' ? RETOUCHE.delai : RETOUCHE.indisponible);
}
