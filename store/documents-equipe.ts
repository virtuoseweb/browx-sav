// Liste de documents de l'équipe (DOCUMENTS-EQUIPE-1228, migration 0108) : ajoutés, renommés et retirés par n'importe quel membre (/modeles/documents), proposés à
// joindre dans « Répondre ». Le passage ne lit jamais cette table : le brouillon Gmail porte déjà le fichier, la ligne d'envoi son empreinte.
import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { controlerFichier } from '../core/fichiers-joints.ts';
import type { CodeRefusFichier } from '../core/fichiers-joints.ts';
import { documentsEquipe } from './schema-fils.ts';

export const DOCUMENTS_EQUIPE_MAX = 40; // 160 Mo au plus en base
export const TITRE_DOCUMENT_MAX = 80;
export interface DocumentEquipe { id: number; titre: string; type: string; taille: number; ajoutePar: string; ajouteLe: Date }
export interface DocumentEquipeLu { titre: string; type: string; contenu: Uint8Array }
export type IssueDocument = { ok: true; id: number } | { ok: false; code: CodeRefusFichier | 'titre_invalide' | 'liste_pleine' | 'introuvable' };

const titreNet = (t: string): string | null => {
  const net = t.normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  return net === '' || [...net].length > TITRE_DOCUMENT_MAX ? null : net;
};

// Sans les octets : la page ne charge que des noms et des tailles.
export function listerDocumentsEquipe(db: Pick<Db, 'select'>): Promise<DocumentEquipe[]> {
  const t = documentsEquipe;
  return db.select({ id: t.id, titre: t.titre, type: t.type, taille: t.taille, ajoutePar: t.ajoutePar, ajouteLe: t.ajouteLe }).from(t).orderBy(asc(sql`lower(${t.titre})`), asc(t.id));
}

// Dans l'ordre demandé ; null si l'un d'eux a été retiré entre-temps.
export async function lireDocumentsEquipe(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<DocumentEquipeLu[] | null> {
  if (ids.length === 0) return [];
  const t = documentsEquipe;
  const lus = new Map((await db.select({ id: t.id, titre: t.titre, type: t.type, contenu: t.contenu }).from(t).where(inArray(t.id, [...ids]))).map((d) => [d.id, d]));
  return ids.every((id) => lus.has(id)) ? ids.map((id) => lus.get(id)!) : null;
}

export async function ajouterDocumentEquipe(db: Pick<Db, 'insert' | 'select'>, d: { titre: string; nom: string; contenu: Uint8Array; auteur: string }): Promise<IssueDocument> {
  const c = controlerFichier(d.nom, d.contenu);
  if (!c.ok) return c;
  const titre = titreNet(d.titre);
  if (titre === null) return { ok: false, code: 'titre_invalide' };
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(documentsEquipe);
  if (n!.n >= DOCUMENTS_EQUIPE_MAX) return { ok: false, code: 'liste_pleine' };
  const [l] = await db.insert(documentsEquipe).values({ titre, type: c.type, taille: d.contenu.length, contenu: d.contenu, ajoutePar: d.auteur.slice(0, 200) }).returning({ id: documentsEquipe.id });
  return { ok: true, id: l!.id };
}

export async function renommerDocumentEquipe(db: Pick<Db, 'update'>, id: number, titre: string): Promise<IssueDocument> {
  const net = titreNet(titre);
  if (net === null) return { ok: false, code: 'titre_invalide' };
  const l = await db.update(documentsEquipe).set({ titre: net }).where(eq(documentsEquipe.id, id)).returning({ id: documentsEquipe.id });
  return l.length === 0 ? { ok: false, code: 'introuvable' } : { ok: true, id };
}

export async function retirerDocumentEquipe(db: Pick<Db, 'delete'>, id: number): Promise<IssueDocument> {
  const l = await db.delete(documentsEquipe).where(eq(documentsEquipe.id, id)).returning({ id: documentsEquipe.id });
  return l.length === 0 ? { ok: false, code: 'introuvable' } : { ok: true, id };
}
