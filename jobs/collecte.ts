// Collecte des fils Gmail en base (FILS-GARDES-1215, demande de Simon du 2026-12-15 : « chaque passage alimente directement la base, pour que
// l'utilisateur n'ait plus de temps de chargement, avec des réessais automatiques si Gmail bloque »). LECTURE SEULE de Gmail : aucune décision, aucun
// appel d'IA, aucun envoi, aucune étiquette. Lancée souvent (.github/workflows/collecte.yml, toutes les 20 minutes en journée) : l'application lit ensuite
// les messages en base (application/lib/lecture-directe.ts lireFils).
//
// Fenêtre : les fils modifiés depuis la dernière collecte réussie (curseur `collecte:fils`), moins une marge, au plus FENETRE_MAX_JOURS jours.
// Réessais : chaque fil est relu jusqu'à ESSAIS fois avec une attente croissante (quota, réseau) ; le connecteur attend déjà le Retry-After de
// Google. Un fil encore en échec laisse le curseur en place : la collecte suivante le relit (réessai automatique, sans perte).
// Codes de sortie : 0 fait (ou rien à faire), 1 configuration manquante, 2 échec partiel (curseur non avancé), 3 échec total.
import { accessToken, getThread, listThreads } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { garderFils } from '../store/fils-gardes.ts';
import { curseurs } from '../store/schema.ts';
import { eq, sql } from 'drizzle-orm';

export const CLE_CURSEUR_COLLECTE = 'collecte:fils';
export const FENETRE_MAX_JOURS = 30;
export const MARGE_MS = 10 * 60_000;
export const ESSAIS = 3;
export const FILS_MAX_PAR_COLLECTE = 500;

export interface SourcesCollecte {
  lister(requete: string): Promise<{ id: string }[]>;
  lire(id: string): Promise<FilGmail>;
  attendre(ms: number): Promise<void>;
}

// Relit un fil jusqu'à `essais` fois (attente 2 s, 8 s, …) ; rend null après le dernier échec.
export async function lireAvecReessais(s: SourcesCollecte, id: string, essais = ESSAIS): Promise<FilGmail | null> {
  for (let i = 0; i < essais; i++) {
    try {
      return await s.lire(id);
    } catch {
      if (i < essais - 1) await s.attendre(2000 * 4 ** i);
    }
  }
  return null;
}

export async function collecter(db: Db, s: SourcesCollecte, maintenant: Date = new Date()):
  Promise<{ lus: number; gardes: number; echecs: number; curseurAvance: boolean }> {
  const [c] = await db.select({ valeur: curseurs.valeur }).from(curseurs).where(eq(curseurs.cle, CLE_CURSEUR_COLLECTE));
  const plancher = maintenant.getTime() - FENETRE_MAX_JOURS * 86_400_000;
  const depuis = Math.max(plancher, (c ? Date.parse(c.valeur) : plancher) - MARGE_MS);
  const liste = (await s.lister(`in:anywhere -in:spam -in:trash after:${Math.floor(depuis / 1000)}`)).slice(0, FILS_MAX_PAR_COLLECTE);
  let gardes = 0;
  let echecs = 0;
  const lot: FilGmail[] = [];
  for (const f of liste) {
    const fil = await lireAvecReessais(s, f.id);
    if (fil === null) { echecs++; continue; }
    lot.push(fil);
    if (lot.length >= 20) gardes += await garderFils(db, lot.splice(0), maintenant);
  }
  gardes += await garderFils(db, lot, maintenant);
  // Le curseur n'avance que si tout a été lu ET gardé : sinon la prochaine collecte reprend la même fenêtre.
  const curseurAvance = echecs === 0 && gardes === liste.length;
  if (curseurAvance) {
    await db.insert(curseurs).values({ cle: CLE_CURSEUR_COLLECTE, valeur: maintenant.toISOString() })
      .onConflictDoUpdate({ target: curseurs.cle, set: { valeur: maintenant.toISOString(), majLe: sql`now()` } });
  }
  return { lus: liste.length, gardes, echecs, curseurAvance };
}

async function principal(): Promise<number> {
  const env = process.env;
  const manque = ['DATABASE_URL', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'].filter((n) => !env[n]?.trim());
  if (manque.length > 0) {
    console.error(`collecte : configuration manquante (${manque.join(', ')})`);
    return 1;
  }
  const base = ouvrir(env.DATABASE_URL!);
  try {
    const jeton = await accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!);
    const r = await collecter(base.db, {
      lister: (q) => listThreads(jeton, q),
      lire: (id) => getThread(jeton, id),
      attendre: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    });
    console.log(`collecte : ${r.lus} fils lus, ${r.gardes} gardés, ${r.echecs} en échec${r.curseurAvance ? '' : ' (curseur gardé, reprise à la prochaine collecte)'}`);
    return r.lus > 0 && r.gardes === 0 ? 3 : r.curseurAvance ? 0 : 2;
  } catch (e) {
    console.error(`collecte : échec (${e instanceof Error ? e.name : 'inconnu'})`);
    return 3;
  } finally {
    await base.fermer();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = await principal();
