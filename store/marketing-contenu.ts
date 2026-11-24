// Atelier de contenu du module Marketing (lot M2, 2026-11-24 ; docs/application.md §3 ter, core/marketing-contenu.ts) : état en base des contenus,
// des versions de la checklist et des appels à l'agent. Aucune donnée de cliente : un contenu est un texte de marque, son brief et sa checklist.
//  - Toute écriture : administration seule (le module entier l'est), auteur exigé.
//  - Checklist : versions en ajout seul ; aucune ligne = version 0, celle du code (CHECKLIST_DEFAUT). Une nouvelle version exige la version lue
//    (versionAttendue) et passe par validerChecklist (interdits non retirables) ; journal `marketing_checklist`.
//  - Verdicts : toujours recalculés ICI par juger (code souverain, verdicts de l'agent liés à l'empreinte du texte), jamais reçus tout faits.
//  - « Prêt » : recalcul avec la checklist courante ; toute exigence bloquante non respectée ou non vérifiable refuse. Un texte modifié repasse brouillon.
//  - Archivage au lieu de supprimer. Plafond du jour des appels : réservé AVANT l'appel sous un verrou du jour de Paris (comme reserverProchain).
import { and, count, desc, eq, gte, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { journalReglages } from './schema.ts';
import { connaissanceEntrees } from './schema-connaissance.ts';
import { marketingChecklists, marketingContenuAppels, marketingContenus } from './schema-marketing.ts';
import type { IssueAppelContenu, StatutContenuMarketing } from './schema-marketing.ts';
import { exigerAuteur } from './reglages.ts';
import type { Role } from './reglages.ts';
import { lireReglagesMarketing } from './marketing.ts';
import { CLE_JOURNAL_CHECKLIST } from '../core/marketing-reglages.ts';
import {
  CHECKLIST_DEFAUT, LIMITES_CONTENU, TYPES_CONTENU, bloquantesNonRespectees, empreinteTexte, juger, longueur, normaliserTexte, validerChecklist,
} from '../core/marketing-contenu.ts';
import type {
  Brief, Exigence, GesteContenu, RefusChecklist, ResultatChecklist, Sources, TexteContenu, TypeContenu, VerdictAgent,
} from '../core/marketing-contenu.ts';

export type RefusContenu = 'reserve_admin' | 'type_inconnu' | 'titre_invalide' | 'texte_invalide' | 'contenu_inconnu' | 'archive' | 'version_changee'
  | 'bloquantes' | 'module_coupe' | 'plafond_jour' | 'modele_invalide' | RefusChecklist;
export type IssueContenu<T = object> = ({ ok: true } & T) | { ok: false; refus: RefusContenu; codes?: string[] };

const admin = (role: Role): boolean => role === 'admin';

// --- Checklist ---

export interface ChecklistLue { version: number; exigences: Exigence[]; auteur: string | null; creeLe: Date | null }

export async function lireChecklist(db: Pick<Db, 'select'>): Promise<ChecklistLue> {
  const [l] = await db.select().from(marketingChecklists).orderBy(desc(marketingChecklists.version)).limit(1);
  if (l === undefined) return { version: 0, exigences: CHECKLIST_DEFAUT.map((e) => ({ ...e, types: [...e.types] })), auteur: null, creeLe: null };
  return { version: l.version, exigences: l.exigences, auteur: l.auteur, creeLe: l.creeLe };
}

export async function enregistrerChecklist(db: Db, d: { role: Role; auteur: string; versionAttendue: number; exigences: readonly Exigence[] }): Promise<IssueContenu<{ version: number }>> {
  if (!admin(d.role)) return { ok: false, refus: 'reserve_admin' };
  const auteur = exigerAuteur(d.auteur);
  const v = validerChecklist(d.exigences);
  if (!v.ok) return { ok: false, refus: v.refus, ...(v.code === undefined ? {} : { codes: [v.code] }) };
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('browx-sav:marketing-checklist'))`);
    const courante = await lireChecklist(tx);
    if (courante.version !== d.versionAttendue) return { ok: false, refus: 'version_changee' } as const;
    const version = courante.version + 1;
    await tx.insert(marketingChecklists).values({ version, exigences: v.exigences, auteur });
    await tx.insert(journalReglages).values({ auteur, cle: CLE_JOURNAL_CHECKLIST, avant: String(courante.version), apres: String(version), motif: `${v.exigences.length} exigences` });
    return { ok: true, version } as const;
  });
}

// --- Contenus ---

export interface ContenuLu {
  id: number; type: TypeContenu; titre: string; brief: Brief; texte: TexteContenu; resultat: ResultatChecklist | null; checklistVersion: number | null;
  changements: string[] | null; statut: StatutContenuMarketing; auteur: string; creeLe: Date; modifieLe: Date; modifiePar: string; pretLe: Date | null; pretPar: string | null;
}

const colonnes = {
  id: marketingContenus.id, type: marketingContenus.type, titre: marketingContenus.titre, brief: marketingContenus.brief, contenu: marketingContenus.contenu,
  titreSeo: marketingContenus.titreSeo, descriptionSeo: marketingContenus.descriptionSeo, resultat: marketingContenus.resultat, checklistVersion: marketingContenus.checklistVersion,
  changements: marketingContenus.changements, statut: marketingContenus.statut, auteur: marketingContenus.auteur, creeLe: marketingContenus.creeLe,
  modifieLe: marketingContenus.modifieLe, modifiePar: marketingContenus.modifiePar, pretLe: marketingContenus.pretLe, pretPar: marketingContenus.pretPar,
};
type Ligne = Omit<typeof marketingContenus.$inferSelect, 'archiveLe' | 'archivePar'>;
const versLu = (l: Ligne): ContenuLu => ({
  id: l.id, type: l.type as TypeContenu, titre: l.titre, brief: l.brief, texte: { titre: l.titre, corps: l.contenu, titreSeo: l.titreSeo, descriptionSeo: l.descriptionSeo },
  resultat: l.resultat, checklistVersion: l.checklistVersion, changements: l.changements, statut: l.statut, auteur: l.auteur, creeLe: l.creeLe, modifieLe: l.modifieLe,
  modifiePar: l.modifiePar, pretLe: l.pretLe, pretPar: l.pretPar,
});

export async function lireContenu(db: Pick<Db, 'select'>, id: number): Promise<ContenuLu | null> {
  const [l] = await db.select(colonnes).from(marketingContenus).where(eq(marketingContenus.id, id));
  return l === undefined ? null : versLu(l);
}

export async function listerContenus(db: Pick<Db, 'select'>, o: { archives: boolean; limite: number }): Promise<ContenuLu[]> {
  const lignes = await db.select(colonnes).from(marketingContenus)
    .where(o.archives ? eq(marketingContenus.statut, 'archive') : ne(marketingContenus.statut, 'archive'))
    .orderBy(desc(marketingContenus.modifieLe), desc(marketingContenus.id)).limit(o.limite);
  return lignes.map(versLu);
}

const titreValide = (t: string): string | null => {
  const n = t.normalize('NFC').replace(/\s+/g, ' ').trim();
  return n === '' || longueur(n) > LIMITES_CONTENU.titre ? null : n;
};

export async function creerContenu(db: Pick<Db, 'insert'>, d: { role: Role; auteur: string; type: string; titre: string; brief: Brief }): Promise<IssueContenu<{ id: number }>> {
  if (!admin(d.role)) return { ok: false, refus: 'reserve_admin' };
  const auteur = exigerAuteur(d.auteur);
  if (!(TYPES_CONTENU as readonly string[]).includes(d.type)) return { ok: false, refus: 'type_inconnu' };
  const titre = titreValide(d.titre);
  if (titre === null) return { ok: false, refus: 'titre_invalide' };
  const [l] = await db.insert(marketingContenus).values({ type: d.type, titre, brief: d.brief, auteur, modifiePar: auteur }).returning({ id: marketingContenus.id });
  return { ok: true, id: l!.id };
}

export const preparerTexte = (t: TexteContenu, type: TypeContenu): TexteContenu | null => {
  const n = normaliserTexte({ ...t, titreSeo: type === 'email' ? null : t.titreSeo, descriptionSeo: type === 'email' ? null : t.descriptionSeo });
  const L = LIMITES_CONTENU;
  if (n.titre === '' || longueur(n.titre) > L.titre || longueur(n.corps) > L.corps || longueur(n.titreSeo ?? '') > L.titreSeo || longueur(n.descriptionSeo ?? '') > L.descriptionSeo) return null;
  return n;
};

// Enregistre un texte (saisi ou produit par l'agent) et recalcule la checklist. `agent` : verdicts de l'agent sur CE texte (son empreinte), ou null
// pour garder ceux déjà en base (ils ne valent que si le texte n'a pas changé). Un texte changé repasse brouillon ; `brief` remplace le brief si donné.
export async function enregistrerTexte(db: Db, d: {
  role: Role; auteur: string; id: number; texte: TexteContenu; sources: Sources; agent?: { empreinte: string; verdicts: readonly VerdictAgent[] } | null;
  changements?: string[] | null; brief?: Brief;
}): Promise<IssueContenu<{ resultat: ResultatChecklist; statut: StatutContenuMarketing }>> {
  if (!admin(d.role)) return { ok: false, refus: 'reserve_admin' };
  const auteur = exigerAuteur(d.auteur);
  return db.transaction(async (tx) => {
    const [c] = await tx.select(colonnes).from(marketingContenus).where(eq(marketingContenus.id, d.id)).for('update');
    if (c === undefined) return { ok: false, refus: 'contenu_inconnu' } as const;
    if (c.statut === 'archive') return { ok: false, refus: 'archive' } as const;
    const type = c.type as TypeContenu;
    const texte = preparerTexte(d.texte, type);
    if (texte === null) return { ok: false, refus: 'texte_invalide' } as const;
    const checklist = await lireChecklist(tx);
    const agent = d.agent !== undefined && d.agent !== null ? d.agent : c.resultat?.agent ?? null;
    const resultat = juger(checklist.exigences, checklist.version, type, texte, d.sources, agent);
    const change = empreinteTexte(versLu(c).texte) !== resultat.empreinte;
    // Reste prêt seulement si le texte est le même ET que la checklist rejouée (version courante, sources du jour) le permet encore.
    const statut: StatutContenuMarketing = c.statut === 'pret' && !change && bloquantesNonRespectees(checklist.exigences, type, resultat).length === 0 ? 'pret' : 'brouillon';
    await tx.update(marketingContenus).set({
      titre: texte.titre, contenu: texte.corps, titreSeo: texte.titreSeo, descriptionSeo: texte.descriptionSeo, resultat, checklistVersion: checklist.version,
      ...(d.changements === undefined ? {} : { changements: d.changements }), ...(d.brief === undefined ? {} : { brief: d.brief }),
      statut, ...(statut === 'brouillon' ? { pretLe: null, pretPar: null } : {}), modifieLe: sql`now()`, modifiePar: auteur,
    }).where(eq(marketingContenus.id, d.id));
    return { ok: true, resultat, statut } as const;
  });
}

// « Prêt » : la checklist courante est rejouée sur le texte en base ; une seule exigence bloquante non respectée ou non vérifiable refuse (codes rendus).
export async function marquerPret(db: Db, d: { role: Role; auteur: string; id: number; sources: Sources }): Promise<IssueContenu<{ resultat: ResultatChecklist }>> {
  if (!admin(d.role)) return { ok: false, refus: 'reserve_admin' };
  const auteur = exigerAuteur(d.auteur);
  return db.transaction(async (tx) => {
    const [c] = await tx.select(colonnes).from(marketingContenus).where(eq(marketingContenus.id, d.id)).for('update');
    if (c === undefined) return { ok: false, refus: 'contenu_inconnu' } as const;
    if (c.statut === 'archive') return { ok: false, refus: 'archive' } as const;
    const lu = versLu(c);
    if (lu.texte.corps.trim() === '') return { ok: false, refus: 'texte_invalide' } as const;
    const checklist = await lireChecklist(tx);
    const resultat = juger(checklist.exigences, checklist.version, lu.type, lu.texte, d.sources, c.resultat?.agent ?? null);
    const codes = bloquantesNonRespectees(checklist.exigences, lu.type, resultat);
    await tx.update(marketingContenus).set({ resultat, checklistVersion: checklist.version }).where(eq(marketingContenus.id, d.id));
    if (codes.length > 0) return { ok: false, refus: 'bloquantes', codes } as const;
    await tx.update(marketingContenus).set({ statut: 'pret', pretLe: sql`now()`, pretPar: auteur, modifieLe: sql`now()`, modifiePar: auteur }).where(eq(marketingContenus.id, d.id));
    return { ok: true, resultat } as const;
  });
}

export async function archiverContenu(db: Db, d: { role: Role; auteur: string; id: number }): Promise<IssueContenu> {
  if (!admin(d.role)) return { ok: false, refus: 'reserve_admin' };
  const auteur = exigerAuteur(d.auteur);
  const r = await db.update(marketingContenus).set({ statut: 'archive', archiveLe: sql`now()`, archivePar: auteur, pretLe: null, pretPar: null, modifieLe: sql`now()`, modifiePar: auteur })
    .where(and(eq(marketingContenus.id, d.id), ne(marketingContenus.statut, 'archive'))).returning({ id: marketingContenus.id });
  return r.length === 1 ? { ok: true } : { ok: false, refus: 'contenu_inconnu' };
}

// --- Appels à l'agent : plafond du jour (Paris) réservé avant l'appel ---

const debutJourParis = (maintenant: Date) => sql`(date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris')`;

export async function appelsDuJour(db: Pick<Db, 'select'>, maintenant: Date): Promise<number> {
  const [l] = await db.select({ n: count() }).from(marketingContenuAppels).where(gte(marketingContenuAppels.le, debutJourParis(maintenant)));
  return Number(l?.n ?? 0);
}

export async function reserverAppel(db: Db, d: { maintenant: Date; contenuId: number; geste: GesteContenu; modele: string; auteur: string }):
  Promise<IssueContenu<{ id: number; utilises: number; plafond: number }>> {
  const auteur = exigerAuteur(d.auteur);
  if (!/^claude-[a-z0-9-]{1,60}$/.test(d.modele)) return { ok: false, refus: 'modele_invalide' };
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('browx-sav:marketing-contenu:' || (${debutJourParis(d.maintenant)})::text))`);
    const r = await lireReglagesMarketing(tx);
    if (!r.actif) return { ok: false, refus: 'module_coupe' } as const;
    const utilises = await appelsDuJour(tx, d.maintenant);
    if (utilises >= r.contenuMaxJour) return { ok: false, refus: 'plafond_jour' } as const;
    const [l] = await tx.insert(marketingContenuAppels).values({ le: d.maintenant, contenuId: d.contenuId, geste: d.geste, modele: d.modele, auteur }).returning({ id: marketingContenuAppels.id });
    return { ok: true, id: l!.id, utilises: utilises + 1, plafond: r.contenuMaxJour } as const;
  });
}

export async function completerAppel(db: Pick<Db, 'update'>, id: number, issue: Exclude<IssueAppelContenu, 'en_cours'>): Promise<void> {
  await db.update(marketingContenuAppels).set({ issue }).where(and(eq(marketingContenuAppels.id, id), eq(marketingContenuAppels.issue, 'en_cours')));
}

// --- Produits à choisir dans le brief : fiches Shopify déjà relevées par la base de connaissance (aucun appel Shopify pour la liste) ---

export async function produitsDuCatalogue(db: Pick<Db, 'selectDistinctOn'>, limite = 400): Promise<{ id: number; titre: string }[]> {
  const lignes = await db.selectDistinctOn([connaissanceEntrees.produitId], { id: connaissanceEntrees.produitId, titre: connaissanceEntrees.produitTitre })
    .from(connaissanceEntrees)
    .where(and(eq(connaissanceEntrees.origine, 'fiche_shopify'), isNull(connaissanceEntrees.produitRetireLe), isNotNull(connaissanceEntrees.produitId)))
    .orderBy(connaissanceEntrees.produitId).limit(limite);
  return lignes.filter((l): l is { id: number; titre: string } => l.id !== null && l.titre !== null).sort((a, b) => a.titre.localeCompare(b.titre, 'fr'));
}
