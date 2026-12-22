// Réponses types Futurlog enregistrées par l'équipe (migration 0101, réunion du 21/12 : « permettre la sauvegarde des réponses types et des nouveaux
// tickets Futurlog »). Écrites, modifiées et supprimées dans « Réponses types Futurlog » (/modeles/futurlog, 2026-12-22), ou enregistrées depuis « Échanges avec Futurlog » d'une demande (case « Garder comme réponse type Futurlog »), proposées ensuite dans
// « Réponses types Futurlog » à côté de F1 à F9, remplies pour la commande choisie (application/lib/modeles-futurlog.ts remplirFuturlog), envoyées
// seulement au clic. Le n° de commande et le n° de ticket du message deviennent {numero_commande} et {numero_ticket} : la réponse type sert pour
// une autre commande. Aucun service, aucun job, ni l'IA ne lisent ce module.
import { asc, eq } from 'drizzle-orm';
import type { Db } from './db.ts';
import { modelesFuturlogEquipe } from './schema-fils.ts';

export const TITRE_MODELE_FUTURLOG_MAX = 80;
export interface ModeleFuturlogEquipe { id: number; titre: string; sujet: string | null; texte: string; creePar: string; creeLe: Date }
export type IssueModeleFuturlog = { ok: true; id: number } | { ok: false; code: 'titre_invalide' | 'texte_invalide' | 'introuvable' };

const net = (t: string): string => t.normalize('NFC').replace(/\s+/g, ' ').trim();
const echapper = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Le n° de commande (avec ou sans « # ») et le n° de ticket, mots entiers, deviennent des variables ; rien d'autre n'est changé.
export function generaliser(texte: string, v: { commande: string | null; ticket: string | null }): string {
  let t = texte;
  const numero = (v.commande ?? '').replace(/^#/, '');
  if (/^\d{3,12}$/.test(numero)) t = t.replace(new RegExp(`#?(?<![0-9])${echapper(numero)}(?![0-9])`, 'g'), '{numero_commande}');
  if (v.ticket !== null && /^\d{1,12}$/.test(v.ticket)) t = t.replace(new RegExp(`(?<![0-9])${echapper(v.ticket)}(?![0-9])`, 'g'), '{numero_ticket}');
  return t;
}

// Titre proposé : l'objet du ticket, sinon le début du message (une ligne, 60 caractères au plus).
export function titreDe(sujet: string | null, texte: string): string {
  const base = net(sujet ?? '') !== '' ? net(sujet!) : net(texte.split('\n').find((l) => l.trim() !== '') ?? '');
  const mots = [...base];
  return mots.length <= 60 ? base : `${mots.slice(0, 59).join('').trimEnd()}…`;
}

export function listerModelesFuturlogEquipe(db: Pick<Db, 'select'>): Promise<ModeleFuturlogEquipe[]> {
  return db.select().from(modelesFuturlogEquipe).orderBy(asc(modelesFuturlogEquipe.titre), asc(modelesFuturlogEquipe.id));
}

export async function lireModeleFuturlogEquipe(db: Pick<Db, 'select'>, id: number): Promise<ModeleFuturlogEquipe | null> {
  return (await db.select().from(modelesFuturlogEquipe).where(eq(modelesFuturlogEquipe.id, id)))[0] ?? null;
}

interface SaisieModele { titre: string; sujet: string | null; texte: string }
export function controlerModele(d: SaisieModele): { ok: true; valeurs: SaisieModele } | { ok: false; code: 'titre_invalide' | 'texte_invalide' } {
  const titre = net(d.titre);
  const sujet = d.sujet === null || net(d.sujet) === '' ? null : net(d.sujet);
  const texte = d.texte.replace(/\r\n?/g, '\n').trim();
  if (titre === '' || [...titre].length > TITRE_MODELE_FUTURLOG_MAX) return { ok: false, code: 'titre_invalide' };
  if (texte === '' || [...texte].length > 5000 || (sujet !== null && [...sujet].length > 200)) return { ok: false, code: 'texte_invalide' };
  return { ok: true, valeurs: { titre, sujet, texte } };
}

export async function creerModeleFuturlogEquipe(db: Pick<Db, 'insert'>, d: SaisieModele & { auteur: string }): Promise<IssueModeleFuturlog> {
  const c = controlerModele(d);
  if (!c.ok) return c;
  const [l] = await db.insert(modelesFuturlogEquipe).values({ ...c.valeurs, creePar: d.auteur.slice(0, 200) }).returning({ id: modelesFuturlogEquipe.id });
  return { ok: true, id: l!.id };
}

export async function modifierModeleFuturlogEquipe(db: Pick<Db, 'update'>, id: number, d: SaisieModele): Promise<IssueModeleFuturlog> {
  const c = controlerModele(d);
  if (!c.ok) return c;
  const l = await db.update(modelesFuturlogEquipe).set(c.valeurs).where(eq(modelesFuturlogEquipe.id, id)).returning({ id: modelesFuturlogEquipe.id });
  return l.length === 0 ? { ok: false, code: 'introuvable' } : { ok: true, id };
}

export async function supprimerModeleFuturlogEquipe(db: Pick<Db, 'delete'>, id: number): Promise<IssueModeleFuturlog> {
  const l = await db.delete(modelesFuturlogEquipe).where(eq(modelesFuturlogEquipe.id, id)).returning({ id: modelesFuturlogEquipe.id });
  return l.length === 0 ? { ok: false, code: 'introuvable' } : { ok: true, id };
}
