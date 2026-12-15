'use server';
// Traduction (TRADUCTION-1215, demande de Simon du 2026-12-15) : « Traduire en français » d'un message reçu dans une autre langue, quand la
// collecte ne l'a pas déjà fait, et « Traduire en <langue> » de la réponse écrite en français. Chaque action relit la session (équipe et
// administration). Aucune n'envoie : la traduction d'un message est gardée en base pour la page ; celle d'une réponse revient dans le champ, et
// l'envoi reste le clic Envoyer (lib/envoi-manuel.ts). Le texte traduit est contrôlé par le code (core/traduction.ts controlerTraduction).
import Anthropic from '@anthropic-ai/sdk';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { cleMessageEnFrancais, texteATraduire } from '../../../../lib/traduction.ts';
import { TRADUCTION } from '../../../../lib/vocabulaire-traduction.ts';
import type { ClientEnquete } from '../../../../../core/enquete.ts';
import { MODELE_TRADUCTION, TEXTE_TRADUIT_MAX, estCodeLangue, traduire } from '../../../../../core/traduction.ts';
import { enregistrerAppel } from '../../../../../store/appels-ia.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { garderTraduction, lireTraductions } from '../../../../../store/traductions.ts';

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

// « Traduire en français » d'un message de la page. Le texte posté n'est qu'une clé de rangement : la traduction n'est montrée que sous le message
// dont le texte a la même empreinte (la page recalcule la clé depuis Gmail gardé).
export async function traduireMessage(f: FormData): Promise<void> {
  await membre();
  const dossier = champ(f, 'dossier');
  const propre = texteATraduire(champ(f, 'texte').slice(0, TEXTE_TRADUIT_MAX));
  const client = clientAnthropic();
  if (propre !== null && client !== null) {
    const { db } = base();
    const cle = cleMessageEnFrancais(propre);
    if (!(await lireTraductions(db, [cle])).has(cle)) {
      const r = await traduire(client, propre, 'fr');
      await enregistrerAppel(db, { usage: 'traduction', modele: MODELE_TRADUCTION, jetons: r.usage }).catch(() => false);
      if (r.issue === 'ok') await garderTraduction(db, cle, { langueSource: r.langueSource, vers: 'fr', texte: r.texte });
    }
  }
  if (!/^\d{1,9}$/.test(dossier)) redirect('/dossiers');
  // Comme « Je m'en occupe » (commandes-main.ts) : la page est relue, et revient sur le message traduit.
  revalidatePath(`/dossiers/${dossier}`);
  const rang = champ(f, 'rang');
  redirect(`/dossiers/${dossier}${/^\d{1,4}$/.test(rang) ? `#texte-message-${rang}` : ''}`);
}

export interface EtatTraduction { statut: 'repos' | 'ok' | 'refus'; texte: string; message: string; version: number }

// « Traduire en <langue> » de la réponse : le texte du champ, traduit, revient dans le champ (modifiable). Refusé si la traduction perd un n°, un
// lien ou une variable (controlerTraduction) : la personne garde son texte français.
export async function traduireReponse(avant: EtatTraduction, f: FormData): Promise<EtatTraduction> {
  await membre();
  const version = avant.version + 1;
  const vers = champ(f, 'vers');
  const texte = champ(f, 'texte');
  const refus = (message: string): EtatTraduction => ({ statut: 'refus', texte: '', message, version });
  if (!estCodeLangue(vers) || vers === 'fr') return refus(TRADUCTION.indisponible);
  if (texte.trim() === '') return refus(TRADUCTION.reponseVide);
  if ([...texte].length > TEXTE_TRADUIT_MAX) return refus(TRADUCTION.tropLong);
  const client = clientAnthropic();
  if (client === null) return refus(TRADUCTION.indisponible);
  const r = await traduire(client, texte, vers);
  const { db } = base();
  await enregistrerAppel(db, { usage: 'traduction', modele: MODELE_TRADUCTION, jetons: r.usage }).catch(() => false);
  if (r.issue === 'ok') return { statut: 'ok', texte: r.texte, message: TRADUCTION.reponseTraduite(vers), version };
  return refus(r.issue === 'garde' ? TRADUCTION.gardeRefusee : TRADUCTION.indisponible);
}
