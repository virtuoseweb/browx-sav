// Écrans de chiffres et listes (Mes chiffres, Clientes, E-mails clientes) : même garde, la base de l'application et `after` de Next chargés à la
// demande (le fichier reste testable par node --test ; sans base ni Next, la lecture part en direct). La clé brute (segment, filtres, tri, page)
// devient une empreinte : la contrainte de la table n'admet ni virgule ni espace. Valeurs gardées : des nombres, ou des lignes de liste
// (id Shopify, nom, empreinte hachée, nombres), jamais d'adresse, de téléphone ni d'e-mail.
import { createHash } from 'node:crypto';
import { avecGarde } from './lecture-gardee.ts';
import type { Garde } from './lecture-gardee.ts';
import type { Lecture } from './lecture-directe.ts';
export const cleGardee = (famille: 'chiffres' | 'liste', brut: string): string => `shopify:${famille}:${createHash('sha256').update(brut).digest('hex').slice(0, 40)}`;
async function gardeServeur(): Promise<Garde | undefined> {
  if (process.env.DATABASE_URL === undefined || process.env.DATABASE_URL === '') return undefined;
  try {
    const { base } = await import('./base.ts');
    const after = await import('next/server').then((m) => m.after, () => null);
    return { db: base().db, differer: (t) => { try { if (after === null) throw new Error('hors Next'); after(t); } catch { void t().catch(() => {}); } } };
  } catch { return undefined; }
}
export const lectureGardee = async <T>(famille: 'chiffres' | 'liste', brut: string, lire: () => Promise<Lecture<T>>): Promise<Lecture<T>> =>
  avecGarde(await gardeServeur(), cleGardee(famille, brut), lire);

// Chiffres de Shopify (comptes de segments, consentement, nombre de commandes, paniers) : la mémoire de cinq minutes du processus, puis la
// dernière lecture gardée en base ; un processus neuf affiche sans attendre Shopify.
import { lectureCourteShopify } from './business.ts';
export const lectureChiffres = <T>(cle: string, lire: () => Promise<Lecture<T>>): Promise<Lecture<T>> =>
  lectureCourteShopify(cle, () => lectureGardee('chiffres', cle, lire));
