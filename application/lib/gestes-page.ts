import 'server-only';
// Lectures des pages qui montrent les actions préparées (« À confirmer », page d'une demande ; H12 b, lot F) : réglages lus une fois par page, règle du
// clic de chaque fiche (lib/gestes-ecran.ts clicPermis, la même que l'action serveur), réponse à la cliente rendue depuis la version active du modèle
// (comme l'exécuteur), et, pour une fiche de remboursement née d'une annulation du service, la réponse T53 et qui rembourse (H13).
import { DOSSIER_MODELES_APP } from './dossier-modeles.ts';
import { clicDeFiche, modeRemboursement, parLeService, plafondNonFixe, reglagesClicDe, rendreReponseGeste, reponseDeFiche, suiteAnnulation } from './gestes-ecran.ts';
import type { ClicPermis, ModeRemboursement, ReglagesClic, ReponseRendue, SuiteAnnulation } from './gestes-ecran.ts';
import { CONFIRMATION_DE_REGLE, euros } from '../../core/remboursement.ts';
import type { TypeGeste } from '../../core/gestes.ts';
import type { Db } from '../../store/db.ts';
import { reglagesEnvoiManuel } from '../../store/db.ts';
import { and, count, desc, eq, gte, inArray, like, isNotNull } from 'drizzle-orm';
import { intentionsAction, passages } from '../../store/schema.ts';
import { fichesRemboursement } from '../../store/schema-remboursements.ts';
import { gestes } from '../../store/schema-gestes.ts';
import type { GesteLu } from '../../store/gestes.ts';
import { debutJourParis } from '../../store/gestes.ts';
import { filsConnusDesFiches, sommeServiceDuJour } from '../../store/remboursements.ts';
import { lireCouts } from '../../store/appels-ia.ts';
import { appelsReponseBaseDuJour, reponsesBaseAutoDuJour } from '../../store/connaissance.ts';
import type { FaitsReglages } from './actions-reglages.ts';
import { contenuActif } from '../../store/modeles.ts';
import { reglagesAffiches } from '../../store/reglages.ts';
import type { FicheLue } from '../../store/remboursements.ts';

type Lecteur = Pick<Db, 'select'>;
export interface GesteAffiche { g: GesteLu; clic: ClicPermis | null; reponse: ReponseRendue | null; suiteAnnulation: SuiteAnnulation | null }

// Réglages de chaque type ; null : lecture en échec (la fiche dit « je n'arrive pas à lire les réglages », aucun bouton). Revue H13 (M12) : la suite
// d'une annulation (qui annule dans Shopify, qui rembourse) est tirée des mêmes réglages.
async function reglagesDesTypes(db: Lecteur): Promise<{ clic: (t: TypeGeste) => ReglagesClic; suite: SuiteAnnulation } | null> {
  try {
    const [r, m, version] = await Promise.all([reglagesAffiches(db), reglagesEnvoiManuel(db), lireVersionApi(db)]);
    return { clic: (t) => reglagesClicDe(t, r, m), suite: suiteAnnulation(r, m, version?.valeur ?? null) }; // lib/gestes-ecran.ts (H13, correction 16)
  } catch {
    return null;
  }
}

export async function lireGestesAffiches(db: Lecteur, gestes: readonly GesteLu[]): Promise<GesteAffiche[]> {
  if (gestes.length === 0) return [];
  const reglages = await reglagesDesTypes(db);
  const source = (code: string) => contenuActif(db, code as never, DOSSIER_MODELES_APP);
  return Promise.all(gestes.map(async (g) => {
    const clic = clicDeFiche(g, reglages === null ? null : reglages.clic(g.type)); // lib/gestes-ecran.ts, testée en pur (gestes-ecran.spec.ts)
    const attendue = reponseDeFiche(g);
    const reponse = attendue === null ? null : await rendreReponseGeste(attendue, g.commande, source, null, g.lignes);
    return { g, clic, reponse, suiteAnnulation: g.type === 'annulation' ? reglages?.suite ?? null : null };
  }));
}

// H13, fin : ce que le formulaire de renvoi d'une demande montre (components/fiche-geste.tsx PreparerRenvoi) ; lecture en échec : null (rien dessiné).
export async function reglagesRenvoi(db: Lecteur): Promise<{ position: 'coupe' | 'confirme' | 'auto' | null; perte: boolean } | null> {
  try {
    const r = await reglagesAffiches(db);
    const p = r.geste_renvoi?.effective ?? null;
    return { position: p === 'coupe' || p === 'confirme' || p === 'auto' ? p : null, perte: r.renvoi_apres_perte?.effective === 'oui' };
  } catch {
    return null;
  }
}

// Fiches réelles ouvertes nées d'une annulation faite par le service (lien `geste_id`, migration 0053) : T53, rendue avec le montant proposé, montrée
// AVANT le clic qui la fait partir. H13 (H12-T53-PLANIFICATION, lot X) : elle part seule quand le remboursement est relu dans Shopify (après « Je l'ai
// fait dans Shopify » ou un remboursement du service), avec le montant relu. Rend fiche → réponse. Périmètre réglé (H13) : une fiche sans annulation
// liée la montre aussi quand le service la remboursera (`modes`, modesDesFiches) : elle partira après son remboursement, jamais sinon.
export async function reponsesT53(db: Lecteur, fiches: readonly FicheLue[], modes?: ReadonlyMap<number, ModeDeFiche>): Promise<Map<number, ReponseRendue>> {
  const m = new Map<number, ReponseRendue>();
  const source = (code: string) => contenuActif(db, code as never, DOSSIER_MODELES_APP);
  const gestes = await gestesDesFiches(db, fiches);
  for (const f of fiches) {
    // Confirmation de la règle (core/remboursement.ts CONFIRMATION_DE_REGLE : T53 pour une annulation, T63 pour un produit endommagé), jamais T53 partout.
    const code = CONFIRMATION_DE_REGLE[f.regle];
    if (f.simulee || code === undefined || (f.etat !== 'a_faire_shopify' && f.etat !== 'a_valider')) continue;
    if ((gestes.get(f.id) ?? null) === null && !parLeService(modes?.get(f.id)?.mode ?? 'personne')) continue;
    m.set(f.id, await rendreReponseGeste({ code, quand: 'remboursement' }, f.commande, source, f.montantProposeCentimes === null ? null : euros(f.montantProposeCentimes)));
  }
  return m;
}

// Annulation du service liée à chaque fiche réelle (colonne `geste_id`) ; null : fiche ordinaire.
export async function gestesDesFiches(db: Lecteur, fiches: readonly FicheLue[]): Promise<Map<number, number | null>> {
  return new Map([...(await serviceDesFiches(db, fiches))].map(([id, s]) => [id, s.gesteId]));
}
// Lien et code laissé par le service (`detail` : fiche rendue à une personne après un refus relu, ou issue d'un remboursement du service).
export async function serviceDesFiches(db: Lecteur, fiches: readonly FicheLue[]): Promise<Map<number, { gesteId: number | null; detail: string | null }>> {
  const ids = fiches.filter((f) => !f.simulee).map((f) => f.id);
  if (ids.length === 0) return new Map();
  const l = await db.select({ id: fichesRemboursement.id, gesteId: fichesRemboursement.gesteId, detail: fichesRemboursement.detail }).from(fichesRemboursement)
    .where(inArray(fichesRemboursement.id, ids));
  return new Map(l.map((x) => [x.id, { gesteId: x.gesteId, detail: x.detail }]));
}

// Version de l'API Shopify écrite par le dernier passage (correction 7) : jamais la variable d'environnement de l'application. null : aucun passage.
export async function lireVersionApi(db: Lecteur): Promise<{ valeur: string | null; le: Date | null } | null> {
  // VERSION-API-LUE-1225 : le dernier passage qui l'a ÉCRITE. Un passage d'essai de la routine ne l'écrit pas : la fiche disait « faites-le dans Shopify » alors que le service l'aurait fait.
  const [p] = await db.select({ valeur: passages.versionApiShopify, le: passages.debut }).from(passages).where(isNotNull(passages.versionApiShopify)).orderBy(desc(passages.id)).limit(1);
  return p === undefined ? null : { valeur: p.valeur, le: p.le };
}

// Qui rembourse chaque fiche réelle (lib/gestes-ecran.ts modeRemboursement), réglages relus une fois ; lecture en échec : « une personne » (le texte
// d'avant H13, qui ne promet aucun remboursement par le service).
export interface ModeDeFiche { mode: ModeRemboursement; detail: string | null; plafondNonFixe?: boolean }
export async function modesDesFiches(db: Pick<Db, 'select' | 'execute'>, fiches: readonly FicheLue[]): Promise<Map<number, ModeDeFiche>> {
  const m = new Map<number, ModeDeFiche>();
  try {
    const reelles = fiches.filter((f) => !f.simulee).map((f) => f.id);
    const [r, e, service, version, fils] = await Promise.all([reglagesAffiches(db), reglagesEnvoiManuel(db), serviceDesFiches(db, fiches), lireVersionApi(db), filsConnusDesFiches(db, reelles)]);
    for (const f of fiches) {
      const s = service.get(f.id);
      const c = fils.get(f.id) ?? { filConnu: false };
      // `detail` d'une fiche ouverte : rendue à une personne ; sur une fiche close ou en cours, c'est l'issue du service (lue par la fiche elle-même).
      const ouverte = f.etat === 'a_valider' || f.etat === 'a_faire_shopify';
      const detail = ouverte ? s?.detail ?? null : null;
      const lue = { gesteId: s?.gesteId ?? null, regle: f.regle, detail, montantProposeCentimes: f.montantProposeCentimes, valideePar: f.valideePar, filConnu: c.filConnu };
      m.set(f.id, { mode: modeRemboursement(lue, r, e, version?.valeur ?? null), detail, plafondNonFixe: ouverte && plafondNonFixe(lue, r, version?.valeur ?? null) });
    }
  } catch {
    for (const f of fiches) m.set(f.id, { mode: 'personne', detail: null });
  }
  return m;
}

// Faits du jour pour les cartes de /reglages (lib/actions-reglages.ts carteAction) : fiches automatiques réelles d'annulation et d'adresse créées depuis
// minuit à Paris (le compte de store/gestes.ts preparerGesteReel, plafond partagé), renvois réservés depuis minuit (le compte de store/gestes.ts
// reserverIntentionRenvoi : intentions orderCreate), somme remboursée par le service, version de l'API écrite par le dernier passage. Une lecture en échec : null, la page le dit (jamais un compte à zéro inventé).
// H13, fin : réponses tirées de la base du jour (même compte que leur plafond, store/connaissance.ts reponsesBaseAutoDuJour), appels de rédaction du jour
// tout chemin (store/connaissance.ts appelsReponseBaseDuJour, comptés par l'exécuteur contre la limite du jour, revue de H13, fin) et état du plafond mensuel
// de dépense IA (store/appels-ia.ts lireCouts, même lecture que le passage) ; une lecture du plafond en échec rend null : la carte dit que rien ne part seul.
export async function faitsReglages(db: Pick<Db, 'select' | 'execute'>, maintenant: Date): Promise<FaitsReglages | null> {
  const plafondIa = await lireCouts(db, maintenant).then((c) => c.etat, () => null);
  try {
    const debut = debutJourParis(maintenant);
    const [[n], [renvois], somme, versionApi, base, appelsBase] = await Promise.all([
      db.select({ n: count() }).from(gestes).where(and(eq(gestes.simule, false), eq(gestes.position, 'auto'), inArray(gestes.type, ['annulation', 'adresse']), gte(gestes.creeLe, debut))),
      db.select({ n: count() }).from(intentionsAction).where(and(like(intentionsAction.type, 'geste:%:ordercreate'), gte(intentionsAction.creeLe, debut))),
      sommeServiceDuJour(db, debut),
      lireVersionApi(db),
      reponsesBaseAutoDuJour(db, maintenant),
      appelsReponseBaseDuJour(db, maintenant),
    ]);
    const auto = n?.n ?? 0;
    return { aujourdhui: { annulation: auto, adresse: auto, renvoi: renvois?.n ?? 0, remboursement: somme, reponse_base: base }, versionApi, plafondIa, appelsBaseDuJour: appelsBase };
  } catch {
    return null;
  }
}
