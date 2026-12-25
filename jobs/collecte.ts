// Collecte des fils Gmail en base (FILS-GARDES-1215, demande de Simon du 2026-12-15 : « chaque passage alimente directement la base, pour que
// l'utilisateur n'ait plus de temps de chargement, avec des réessais automatiques si Gmail bloque »). LECTURE SEULE de Gmail : aucune décision, aucun
// appel d'IA hors la traduction des messages reçus dans une autre langue (TRADUCTION-1215) et la lecture des pièces des clientes (AVIS-PIECES-1225), aucun envoi, aucune étiquette. Lancée à la fin de chaque passage planifié ou « Tout actualiser maintenant » (job `collecte` de .github/workflows/passage.yml ; plus de collecte toutes les 20 minutes, décision de Brow.X du 2026-12-15) : l'application lit ensuite
// les messages en base (application/lib/lecture-directe.ts lireFils).
//
// Fenêtre : les fils modifiés depuis la dernière collecte réussie (curseur `collecte:fils`), moins une marge, au plus FENETRE_MAX_JOURS jours.
// Réessais : chaque fil est relu jusqu'à ESSAIS fois avec une attente croissante (quota, réseau) ; le connecteur attend déjà le Retry-After de
// Google. Un fil encore en échec laisse le curseur en place : la collecte suivante le relit (réessai automatique, sans perte).
// Codes de sortie : 0 fait (ou rien à faire), 1 configuration manquante, 2 échec partiel (curseur non avancé), 3 échec total.
import Anthropic from '@anthropic-ai/sdk';
import { accessToken, getAttachment, getThread, listThreads } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { garderFils } from '../store/fils-gardes.ts';
import { purgerLecturesAnciennes } from '../store/lectures-gardees.ts';
import { purgerReponsesPretes } from '../store/reponses-pretes-lues.ts';
import { lireReprisesOuvertes, noterAbandon, noterEchec, noterReussite, prochainPassage } from '../store/reprises-api.ts';
import { ErreurGmail } from '../connectors/gmail.ts';
import { curseurs } from '../store/schema.ts';
import { eq, sql } from 'drizzle-orm';
import type { ClientEnquete } from '../core/enquete.ts';
import type { ClientPieces } from '../core/lecture-pieces.ts';
import { donnerAvisPieces } from './avis-pieces.ts';
import type { SourcesAvis } from './avis-pieces.ts';
import { traduireMessages } from './traduction-messages.ts';
import { purgerTraductions } from '../store/traductions.ts';

export const CLE_CURSEUR_COLLECTE = 'collecte:fils';
export const FENETRE_MAX_JOURS = 30;
export const MARGE_MS = 10 * 60_000;
export const ESSAIS = 3;
export const FILS_MAX_PAR_COLLECTE = 500;
// Fils des demandes jamais gardés (demandes plus anciennes que la fenêtre, ouvertes avant la collecte) : ajoutés à chaque collecte, les plus
// récentes d'abord, jusqu'à ce que toutes les demandes s'ouvrent depuis la base. Un fil supprimé dans Gmail (abandonné) n'est jamais repris.
export const MANQUANTS_PAR_COLLECTE = 200;
export const LECTURES_PARALLELES = 8; // Gmail : 250 unités par seconde et par utilisateur, threads.get en coûte 10

export interface SourcesCollecte {
  lister(requete: string): Promise<{ id: string }[]>;
  lire(id: string): Promise<FilGmail>;
  attendre(ms: number): Promise<void>;
  // Traduction à l'avance des messages reçus dans une autre langue (TRADUCTION-1215) : absente (pas de clé Claude), rien n'est traduit.
  traducteur?: ClientEnquete | null;
  // Avis sur les pièces des clientes (AVIS-PIECES-1225) : absent (pas de clé Claude, ou adresse du SAV inconnue), aucune n'est lue.
  avis?: Pick<SourcesAvis, 'boite' | 'client' | 'lireOctets'> | null;
}

// Relit un fil jusqu'à `essais` fois (attente 2 s, 8 s, …) ; rend null après le dernier échec. `panne.code` : code court du dernier échec.
export async function lireAvecReessais(s: SourcesCollecte, id: string, essais = ESSAIS, panne: { code: string | null; definitif?: boolean } = { code: null }): Promise<FilGmail | null> {
  for (let i = 0; i < essais; i++) {
    try {
      return await s.lire(id);
    } catch (e) {
      panne.code = e instanceof ErreurGmail ? e.code : 'reseau';
      // Fil supprimé dans Gmail : définitif, aucun nouvel essai.
      if (e instanceof ErreurGmail && e.statut === 404) { panne.definitif = true; return null; }
      if (i < essais - 1) await s.attendre(2000 * 4 ** i);
    }
  }
  return null;
}

export async function collecter(db: Db, s: SourcesCollecte, maintenant: Date = new Date()):
  Promise<{ lus: number; gardes: number; echecs: number; curseurAvance: boolean; traduits: number; avis: number }> {
  const [c] = await db.select({ valeur: curseurs.valeur }).from(curseurs).where(eq(curseurs.cle, CLE_CURSEUR_COLLECTE));
  const plancher = maintenant.getTime() - FENETRE_MAX_JOURS * 86_400_000;
  const depuis = Math.max(plancher, (c ? Date.parse(c.valeur) : plancher) - MARGE_MS);
  const prochain = prochainPassage(maintenant);
  // La liste elle-même : réessayée comme un fil ; en échec, notée (« Aujourd'hui » le dit) et la collecte s'arrête (le curseur reste).
  const panneListe = { code: null as string | null };
  let listes: { id: string }[] | null = null;
  for (let i = 0; i < ESSAIS && listes === null; i++) {
    try {
      listes = await s.lister(`in:anywhere -in:spam -in:trash after:${Math.floor(depuis / 1000)}`);
    } catch (e) {
      panneListe.code = e instanceof ErreurGmail ? e.code : 'reseau';
      if (i < ESSAIS - 1) await s.attendre(2000 * 4 ** i);
    }
  }
  if (listes === null) {
    await noterEchec(db, { source: 'gmail', operation: 'lecture', objet: 'liste', code: panneListe.code, prochainEssai: prochain }, maintenant);
    throw new Error('collecte : liste Gmail illisible');
  }
  await noterReussite(db, 'gmail', 'lecture', ['liste'], maintenant);
  // Les fils restés en échec (collecte précédente, page de l'application) sont relus d'abord, même hors de la fenêtre.
  const enReprise = (await lireReprisesOuvertes(db, 'gmail').catch(() => [])).filter((r) => r.operation === 'lecture' && r.objet !== 'liste').map((r) => r.objet);
  const manquants = await db.execute<{ fil_id: string }>(sql`
    select df.fil_id from dossiers_fils df join dossiers d on d.id = df.dossier_id
    where not exists (select 1 from fils_gardes g where g.fil_id = df.fil_id)
      and not exists (select 1 from reprises_api r where r.source = 'gmail' and r.operation = 'lecture' and r.objet = df.fil_id and r.abandonnee)
    group by df.fil_id order by max(d.maj_le) desc limit ${MANQUANTS_PAR_COLLECTE}`).then((r) => [...r].map((l) => l.fil_id), () => [] as string[]);
  const liste = [...new Set([...enReprise, ...listes.map((f) => f.id), ...manquants])].slice(0, FILS_MAX_PAR_COLLECTE).map((id) => ({ id }));
  const dejaEnReprise = new Set(enReprise);
  let gardes = 0;
  let echecs = 0;
  let echecsFenetre = 0; // seul un premier échec retient le curseur : un fil déjà en reprise porte son propre réessai (jamais un curseur figé)
  const lot: FilGmail[] = [];
  const lusCeTour: FilGmail[] = [];
  const reussis: string[] = [];
  // Lectures Gmail par paquets de LECTURES_PARALLELES (mesure du 2026-12-15 : 500 fils lus un à un dépassaient les 10 minutes du job, annulé sans
  // rien garder) ; les écritures restent dans l'ordre de la liste.
  const lectures: { f: { id: string }; fil: FilGmail | null; panne: { code: string | null; definitif?: boolean } }[] = [];
  for (let i = 0; i < liste.length; i += LECTURES_PARALLELES) {
    lectures.push(...await Promise.all(liste.slice(i, i + LECTURES_PARALLELES).map(async (f) => {
      const panne: { code: string | null; definitif?: boolean } = { code: null };
      return { f, fil: await lireAvecReessais(s, f.id, ESSAIS, panne), panne };
    })));
  }
  for (const { f, fil, panne } of lectures) {
    if (fil === null) {
      if (panne.definitif) {
        await noterAbandon(db, { source: 'gmail', operation: 'lecture', objet: f.id, code: panne.code }, maintenant);
        continue;
      }
      echecs++;
      if (!dejaEnReprise.has(f.id)) echecsFenetre++;
      await noterEchec(db, { source: 'gmail', operation: 'lecture', objet: f.id, code: panne.code, prochainEssai: prochain }, maintenant);
      continue;
    }
    lot.push(fil);
    lusCeTour.push(fil);
    reussis.push(f.id);
    if (lot.length >= 20) gardes += await garderFils(db, lot.splice(0), maintenant);
  }
  gardes += await garderFils(db, lot, maintenant);
  await noterReussite(db, 'gmail', 'lecture', reussis, maintenant);
  // Le curseur n'avance que si tout a été lu ET gardé : sinon la prochaine collecte reprend la même fenêtre.
  const curseurAvance = echecsFenetre === 0 && gardes === reussis.length;
  if (curseurAvance) {
    await db.insert(curseurs).values({ cle: CLE_CURSEUR_COLLECTE, valeur: maintenant.toISOString() })
      .onConflictDoUpdate({ target: curseurs.cle, set: { valeur: maintenant.toISOString(), majLe: sql`now()` } });
  }
  await purgerLecturesAnciennes(db, maintenant).catch(() => 0);
  // REPONSE-PRETE-1216 : réponses préparées de plus de 30 jours (demande réglée ou oubliée) retirées.
  await purgerReponsesPretes(db, new Date(maintenant.getTime() - 30 * 86_400_000)).catch(() => 0);
  await purgerTraductions(db, maintenant).catch(() => 0);
  // Après la garde des fils : une traduction en échec n'empêche ni la garde ni le curseur.
  const traduction = s.traducteur ? await traduireMessages(db, s.traducteur, lusCeTour, maintenant).catch(() => ({ traduits: 0, echecs: 0 })) : { traduits: 0, echecs: 0 };
  const avis = s.avis ? await donnerAvisPieces(db, { ...s.avis, lireFil: (id) => s.lire(id) }, lusCeTour, maintenant).catch(() => ({ lues: 0, echecs: 0 })) : { lues: 0, echecs: 0 };
  return { lus: liste.length, gardes, echecs, curseurAvance, traduits: traduction.traduits, avis: avis.lues };
}

// Clé Claude du service : absente ou provisoire, la collecte ne traduit rien (elle garde les fils quand même).
function clientClaude(cle: string | undefined): (ClientEnquete & ClientPieces) | null {
  const c = cle?.trim() ?? '';
  return c === '' || c.startsWith('REMPLACER_') ? null : new Anthropic({ apiKey: c, maxRetries: 1 }) as unknown as ClientEnquete & ClientPieces;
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
    let jeton: string;
    try {
      jeton = await accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!);
    } catch (e) {
      await noterEchec(base.db, { source: 'gmail', operation: 'lecture', objet: 'acces', code: e instanceof ErreurGmail ? e.code : 'reseau', prochainEssai: prochainPassage(new Date()) });
      throw e;
    }
    await noterReussite(base.db, 'gmail', 'lecture', ['acces']);
    const claude = clientClaude(env.ANTHROPIC_API_KEY);
    const boite = env.SAV_MAILBOX?.trim() ?? '';
    const r = await collecter(base.db, {
      lister: (q) => listThreads(jeton, q),
      lire: (id) => getThread(jeton, id),
      attendre: (ms) => new Promise((ok) => setTimeout(ok, ms)),
      traducteur: claude,
      avis: claude === null || boite === '' ? null : { boite, client: claude, lireOctets: (m, a, max) => getAttachment(jeton, m, a, max) },
    });
    console.log(`collecte : ${r.lus} fils lus, ${r.gardes} gardés, ${r.echecs} en échec, ${r.traduits} traduits, ${r.avis} pièces lues${r.curseurAvance ? '' : ' (curseur gardé, reprise à la prochaine collecte)'}`);
    return r.lus > 0 && r.gardes === 0 ? 3 : r.curseurAvance ? 0 : 2;
  } catch (e) {
    console.error(`collecte : échec (${e instanceof Error ? e.name : 'inconnu'})`);
    return 3;
  } finally {
    await base.fermer();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = await principal();
