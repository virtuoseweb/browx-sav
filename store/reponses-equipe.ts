// Réponses enregistrées par l'équipe (lot « Répondre », migration 0025) : un titre et un texte à variables, réutilisés À LA MAIN dans la page
// d'une demande et listés dans /modeles (renommer, supprimer). Le texte est déjà anonymisé quand il arrive ici (application/lib/reponses-equipe.ts) ;
// la table n'a que des gardes de forme. Deux usages seulement : manuel (l'application) et, depuis REPONSES-EXEMPLE-IA-1219, exemples de ton de la RÉPONSE
// PRÉPARÉE (store/reponses-pretes.ts, relue et envoyée au clic d'une personne). Ni le routeur (core/), ni le moteur, ni un job d'envoi, ni un connecteur
// n'importent ce module ni ne citent la table (store/reponses-equipe.test.ts, test statique).
import { asc, eq } from 'drizzle-orm';
import type { Db } from './db.ts';
import { reponsesEquipe } from './schema.ts';

export const TITRE_MAX = 80;
export const TEXTE_REPONSE_MAX = 5000;

export interface ReponseEquipe { id: number; titre: string; texte: string; creePar: string; creeLe: Date; modifieLe: Date }

export type IssueReponse = { ok: true; id: number } | { ok: false; code: 'titre_invalide' | 'texte_invalide' | 'introuvable' };

const titreNet = (t: string): string => t.normalize('NFC').replace(/\s+/g, ' ').trim();
const titreValide = (t: string): boolean => t !== '' && [...t].length <= TITRE_MAX;

export function listerReponses(db: Pick<Db, 'select'>): Promise<ReponseEquipe[]> {
  return db.select().from(reponsesEquipe).orderBy(asc(reponsesEquipe.titre), asc(reponsesEquipe.id));
}

export async function creerReponse(db: Pick<Db, 'insert'>, d: { titre: string; texte: string; auteur: string }): Promise<IssueReponse> {
  const titre = titreNet(d.titre);
  const texte = d.texte.replace(/\r\n?/g, '\n').trim();
  if (!titreValide(titre)) return { ok: false, code: 'titre_invalide' };
  if (texte === '' || [...texte].length > TEXTE_REPONSE_MAX) return { ok: false, code: 'texte_invalide' };
  const [l] = await db.insert(reponsesEquipe).values({ titre, texte, creePar: d.auteur }).returning({ id: reponsesEquipe.id });
  return { ok: true, id: l!.id };
}

export async function renommerReponse(db: Pick<Db, 'update'>, id: number, titreBrut: string, maintenant: Date = new Date()): Promise<IssueReponse> {
  const titre = titreNet(titreBrut);
  if (!titreValide(titre)) return { ok: false, code: 'titre_invalide' };
  const l = await db.update(reponsesEquipe).set({ titre, modifieLe: maintenant }).where(eq(reponsesEquipe.id, id)).returning({ id: reponsesEquipe.id });
  return l.length === 0 ? { ok: false, code: 'introuvable' } : { ok: true, id };
}

export async function supprimerReponse(db: Pick<Db, 'delete'>, id: number): Promise<IssueReponse> {
  const l = await db.delete(reponsesEquipe).where(eq(reponsesEquipe.id, id)).returning({ id: reponsesEquipe.id });
  return l.length === 0 ? { ok: false, code: 'introuvable' } : { ok: true, id };
}
