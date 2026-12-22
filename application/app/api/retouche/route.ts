// Réécriture du champ Répondre (REECRITURE-SANS-BLOCAGE-1222) : ce fichier ne fait que brancher les dépendances réelles ; gardes et appel dans
// lib/route-retouche.ts. Le proxy (proxy.ts) protège déjà la route. Coût écrit dans appels_ia sous l'usage `enquete` : aucune migration.
import Anthropic from '@anthropic-ai/sdk';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { dernierMessageDeLaCliente } from '../../../lib/dossier-reponses.ts';
import { creerPostRetouche } from '../../../lib/route-retouche.ts';
import type { ClientEnquete } from '../../../../core/enquete.ts';
import { MODELE_RETOUCHE } from '../../../../core/retouche.ts';
import { enregistrerAppel } from '../../../../store/appels-ia.ts';
import { fichesValidees } from '../../../../store/connaissance.ts';
import { roleDe } from '../../../../store/reglages.ts';

export const maxDuration = 60; // deux essais de 20 s au plus (core/retouche.ts), lectures comprises

function clientAnthropic(): ClientEnquete | null {
  const cle = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  if (cle === '' || cle.startsWith('REMPLACER_')) return null;
  return new Anthropic({ apiKey: cle, maxRetries: 1 }) as unknown as ClientEnquete;
}

export const POST = creerPostRetouche({
  session: async () => (await auth())?.user?.email ?? '',
  autorise: (a) => roleDe(a, autorisee(a), process.env.ADRESSES_ADMIN) !== null,
  client: clientAnthropic,
  fiches: () => fichesValidees(base().db),
  messageCliente: async (dossierId, fil) => (await dernierMessageDeLaCliente(dossierId, fil))?.texte ?? null,
  noterCout: (jetons) => enregistrerAppel(base().db, { usage: 'enquete', modele: MODELE_RETOUCHE, jetons }),
});
