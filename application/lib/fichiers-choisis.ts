// Fichiers choisis dans la page (DOCUMENTS-EQUIPE-1228) : triés dans le navigateur, avant l'envoi, avec les règles du serveur (core/fichiers-joints.ts). Un fichier
// refusé n'entre jamais dans la réponse : le texte écrit reste, l'équipe lit pourquoi. Aucun import de React ni de la base : testé par node --test.
import { FICHIERS_MAX_OCTETS, controlerFichier } from '../../core/fichiers-joints.ts';
import type { REFUS_FICHIER } from './vocabulaire-factures.ts';

export type CodeRefusChoix = keyof typeof REFUS_FICHIER;
interface FichierLocal { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }
export interface Place { octets: number; nombre: number } // ce que les autres documents cochés laissent libre

const total = (l: readonly { size: number }[]): number => l.reduce((n, f) => n + f.size, 0);

export async function trierFichiers<F extends FichierLocal>(deja: readonly F[], choisis: readonly F[], place: Place): Promise<{ gardes: F[]; refus: { nom: string; code: CodeRefusChoix } | null }> {
  const gardes = [...deja];
  let refus: { nom: string; code: CodeRefusChoix } | null = null;
  for (const f of choisis) {
    if (gardes.some((g) => g.name === f.name && g.size === f.size)) continue; // choisi deux fois
    const code = await juger(f, total(gardes), gardes.length, place);
    if (code === null) gardes.push(f);
    else refus ??= { nom: f.name, code };
  }
  return { gardes, refus };
}

async function juger(f: FichierLocal, dejaOctets: number, dejaNombre: number, place: Place): Promise<CodeRefusChoix | null> {
  // La taille d'abord : un gros fichier n'est pas lu.
  if (dejaOctets + f.size > FICHIERS_MAX_OCTETS) return 'fichiers_trop_lourds';
  if (dejaNombre + 1 > place.nombre) return 'trop_de_documents';
  if (dejaOctets + f.size > place.octets) return 'documents_trop_lourds';
  const octets = await f.arrayBuffer().catch(() => null); // fichier resté dans le nuage, ou déplacé
  if (octets === null) return 'fichier_vide';
  const c = controlerFichier(f.name, new Uint8Array(octets));
  return c.ok ? null : c.code;
}
