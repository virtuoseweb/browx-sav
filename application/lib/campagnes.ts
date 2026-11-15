// Campagnes SAV (docs/application.md §3, lot L9) : règles côté serveur de l'application. Une campagne agit sur une sélection de dossiers
// existants, chacun dans SON fil avec la cliente (store/campagnes.ts). Réservée à l'administration : une campagne peut faire partir des envois.
// - Création : critères validés (listes fermées), sélection RECALCULÉE côté serveur (jamais les ids postés), case de confirmation qui nomme
//   l'effet et le nombre de cibles, revérifiée (nombre posté = nombre recalculé), arrêt général, `envoi_manuel_actif` pour `message`, au plus
//   50 cibles ; campagne, cibles et journal (`campagne`) dans une transaction.
// - `message` : une cible à la fois (une Server Action par cible, appelée en boucle par le navigateur). Chaque appel refait les droits,
//   compare l'empreinte du texte posté à celle de la campagne, prend la cible (atomique), puis fait EXACTEMENT le travail de l'envoi manuel
//   du lot L6 (preparerEnvoiManuel, lib/envoi-manuel.ts : mêmes contrôles, mêmes refus, brouillon marqué, ligne `envois_manuels` avec
//   `campagne_id`). Le texte n'est jamais en base ni dans une réponse.
// - `relance` : la règle d'exclusion est celle de la relance d'un fil (jobs/relance-fil.ts) ; le passage `campagne` la rejoue avant de décider.
// Pas de `server-only` ici : le fichier est testé par node --test (lib/campagnes.spec.ts) ; seules les Server Actions l'importent.
import { empreinteTexte } from '../../connectors/gmail-brouillons.ts';
import { motifRefusRelance } from '../../jobs/relance-fil.ts';
import type { MotifRefusRelance } from '../../jobs/relance-fil.ts';
import { CIBLES_MAX, RefusCritere, creerCampagneEnBase, lireApercu, requeteCampagne, requeteCiblesARelancer, requeteEcrireIssue, requeteLibererCible, requeteManuelDeLaCible, requetePrendreCible, requeteTerminer, APERCU_MAX, ID_CAMPAGNE } from '../../store/campagnes.ts';
import type { Criteres, LigneApercu, NouvelleCampagne } from '../../store/campagnes.ts';
import { reglagesEnvoiManuel } from '../../store/db.ts';
import type { Db, ReglagesEnvoiManuel } from '../../store/db.ts';
import type { Role } from '../../store/reglages.ts';
import type { TypeCampagne } from '../../store/schema.ts';
import { preparerEnvoiManuel, validerTexte } from './envoi-manuel.ts';
import type { DepotEnvoiManuel, OutilsEnvoiManuel } from './envoi-manuel.ts';

export { CIBLES_MAX, APERCU_MAX, ID_CAMPAGNE };

// --- Aperçu ---

export type MotifExclusion = 'sans_fil' | 'sans_demandeur' | 'fil_deja_cible' | 'meme_demandeur' | MotifRefusRelance;

// Exclusion d'un dossier de l'aperçu : pas de fil, pas de demandeur connu (aucune identité à comparer : fermé, comme L6), puis la règle de la
// relance d'un fil sur les blocages lus en base (envoi automatique en cours, ligne manuelle en attente ou incertaine, ticket F1 en cours), sur le fil
// retenu puis sur les autres fils du dossier (lot L12 : `reponse_en_cours_autre_fil`).
// `reponse_deja_partie` exige la lecture du fil dans Gmail : refait par l'envoi manuel (L6) ou par le passage `campagne`, cible par cible.
export function exclusionDe(l: LigneApercu): MotifExclusion | null {
  if (l.filId === null) return 'sans_fil';
  if (!l.avecDemandeur) return 'sans_demandeur';
  return motifRefusRelance({ autos: l.autos, manuels: l.manuels, ticketsF1: l.ticketsF1, autreFil: l.autreFil }, false);
}

export interface Apercu {
  lignes: (LigneApercu & { exclusion: MotifExclusion | null })[];
  cibles: { dossierId: number; filId: string }[];
  trop: boolean; // plus de APERCU_MAX dossiers : affiner les critères
}

// Une cible par fil (un fil peut appartenir à deux dossiers : la cliente a réécrit après la clôture du premier) et une par cliente (deux dossiers
// ouverts sur deux fils : jamais deux fois le même message). Le premier dans l'ordre de la requête (le plus récent) est le SEUL candidat de son fil
// et de sa cliente, même s'il est bloqué : une cliente qui attend déjà une réponse n'en reçoit pas une autre par un autre fil.
export function apercuDe(lus: LigneApercu[]): Apercu {
  const fils = new Set<string>();
  const demandeurs = new Set<number>();
  const lignes = lus.slice(0, APERCU_MAX).map((l) => {
    let exclusion: MotifExclusion | null;
    if (l.filId === null) exclusion = 'sans_fil';
    else if (!l.avecDemandeur || l.groupeDemandeur === null) exclusion = 'sans_demandeur';
    else if (fils.has(l.filId)) exclusion = 'fil_deja_cible';
    else if (demandeurs.has(l.groupeDemandeur)) exclusion = 'meme_demandeur';
    else exclusion = exclusionDe(l);
    if (l.filId !== null) fils.add(l.filId);
    if (l.avecDemandeur && l.groupeDemandeur !== null) demandeurs.add(l.groupeDemandeur);
    return { ...l, exclusion };
  });
  return {
    lignes, trop: lus.length > APERCU_MAX,
    cibles: lignes.flatMap((l) => (l.exclusion === null && l.filId !== null ? [{ dossierId: l.dossierId, filId: l.filId }] : [])),
  };
}

// --- Création ---

export type CodeRefusCampagne =
  | 'reserve_admin' | 'confirmation_requise' | 'type_inconnu' | 'arret_actif' | 'envoi_manuel_coupe' | 'texte_vide' | 'texte_trop_long'
  | 'texte_caracteres' | 'variable_restante' | 'aucune_cible' | 'plus_de_50_cibles' | 'selection_trop_large' | 'selection_changee' | 'auteur_invalide'
  | 'campagne_inconnue' | 'campagne_terminee' | 'interrompue' | 'texte_different' | 'cible_inconnue' | 'cible_deja_traitee' | 'cibles_restantes'
  | `critere_${string}`;

export type Refus = { ok: false; code: CodeRefusCampagne };
const refus = (code: CodeRefusCampagne): Refus => ({ ok: false, code });

export interface DepotCampagne {
  reglages(): Promise<ReglagesEnvoiManuel>;
  apercu(c: Criteres, maintenant: Date): Promise<LigneApercu[]>;
  creer(n: NouvelleCampagne): Promise<{ id: number; journalId: number }>;
}

export interface DemandeCampagne {
  role: Role;
  auteur: string;
  type: string;
  criteres: Criteres;
  confirme: boolean;
  nombre: number | null; // nombre de cibles nommé par la case de confirmation
  texte: string | null; // `message` seulement : la saisie, jamais gardée
  maintenant?: Date;
}

const AUTEUR = /^[^\s@<>",;]+@[^\s@<>",;]+$/;

// Ordre : droits et saisie, puis la base (arrêt, réglage, sélection recalculée), puis l'écriture.
export async function creerCampagne(d: DepotCampagne, q: DemandeCampagne): Promise<{ ok: true; id: number; type: TypeCampagne; cibles: number; journalId: number } | Refus> {
  if (q.role !== 'admin') return refus('reserve_admin');
  if (!q.confirme) return refus('confirmation_requise');
  if (q.type !== 'message' && q.type !== 'relance') return refus('type_inconnu');
  const auteur = q.auteur.trim().toLowerCase();
  if (!AUTEUR.test(auteur) || auteur.length > 200) return refus('auteur_invalide');
  let empreinte: string | null = null;
  if (q.type === 'message') {
    const t = validerTexte(q.texte ?? '');
    if (!t.ok) return refus(t.code);
    empreinte = empreinteTexte(t.texte); // le calcul de L6 (envois_manuels.empreinte) : comparable ligne à ligne
  }
  const r = await d.reglages().catch(() => ({ arret: true, actif: false })); // illisible : fermé
  if (r.arret) return refus('arret_actif');
  if (q.type === 'message' && !r.actif) return refus('envoi_manuel_coupe');
  const a = apercuDe(await d.apercu(q.criteres, q.maintenant ?? new Date()));
  if (a.trop) return refus('selection_trop_large');
  if (a.cibles.length === 0) return refus('aucune_cible');
  if (a.cibles.length > CIBLES_MAX) return refus('plus_de_50_cibles');
  // La case nomme un nombre : s'il n'est plus celui de la sélection recalculée (un dossier a bougé entre l'aperçu et la confirmation), refus.
  if (q.nombre !== a.cibles.length) return refus('selection_changee');
  const c = await d.creer({ type: q.type, auteur, criteres: q.criteres, empreinte, cibles: a.cibles });
  return { ok: true, id: c.id, type: q.type, cibles: a.cibles.length, journalId: c.journalId };
}

export function depotCampagneReel(db: Db): DepotCampagne {
  return {
    reglages: () => reglagesEnvoiManuel(db),
    apercu: (c, maintenant) => lireApercu(db, c, maintenant),
    creer: (n) => creerCampagneEnBase(db, n),
  };
}

export function codeCritere(e: unknown): CodeRefusCampagne | null {
  return e instanceof RefusCritere ? `critere_${e.code}` : null;
}

// --- `message` : une cible ---

export interface CampagneLue { id: number; type: TypeCampagne; empreinte: string | null; statut: string }

export interface DepotCible {
  campagne(id: number): Promise<CampagneLue | null>;
  prendre(campagneId: number, filId: string, maintenant: Date): Promise<{ dossierId: number } | null>; // null : cible inconnue ou déjà traitée
  manuelExistant(campagneId: number, filId: string): Promise<string | null>; // statut de la ligne envois_manuels déjà née de la cible
  ecrireIssue(campagneId: number, filId: string, issue: string): Promise<void>;
  liberer(campagneId: number, filId: string): Promise<void>; // refus passager : la cible redevient à traiter
  terminer(id: number): Promise<boolean>;
}

export interface DemandeCible {
  role: Role;
  auteur: string;
  campagneId: number;
  filId: string;
  texte: string;
  maintenant?: Date;
}

export type IssueCible = { ok: true; issue: string } | { ok: false; code: CodeRefusCampagne; passager?: string } ;

// Refus de l'envoi manuel qui ne disent rien de la cible : la cible reste à traiter et la boucle du navigateur s'arrête (reprise plus tard).
export const REFUS_PASSAGERS = ['arret_actif', 'envoi_manuel_coupe', 'configuration_absente', 'gmail_indisponible'] as const;

// Une cible d'une campagne `message`. Avant toute prise : droits, campagne `message` en cours, texte posté = texte confirmé (empreinte).
export async function traiterCibleMessage(
  d: DepotCible, manuel: DepotEnvoiManuel, o: OutilsEnvoiManuel | null, q: DemandeCible,
): Promise<IssueCible> {
  if (q.role !== 'admin') return refus('reserve_admin');
  const c = await d.campagne(q.campagneId);
  if (c === null || c.type !== 'message') return refus('campagne_inconnue');
  if (c.statut !== 'en_cours') return refus('campagne_terminee');
  const t = validerTexte(q.texte);
  if (!t.ok || c.empreinte === null || empreinteTexte(t.texte) !== c.empreinte) return refus('texte_different');
  const maintenant = q.maintenant ?? new Date();
  const prise = await d.prendre(q.campagneId, q.filId, maintenant);
  if (prise === null) return refus('cible_deja_traitee');
  // Reprise après une coupure : une ligne d'envoi manuel déjà née de cette cible fait l'issue ; aucun second brouillon.
  const existant = await d.manuelExistant(q.campagneId, q.filId);
  let issue: string;
  if (existant !== null) issue = `manuel_${existant}`;
  else {
    const r = await preparerEnvoiManuel(manuel, o, { auteur: q.auteur, dossierId: prise.dossierId, filId: q.filId, texte: q.texte, maintenant, campagneId: q.campagneId });
    if (r.issue === 'refus' && (REFUS_PASSAGERS as readonly string[]).includes(r.code)) {
      await d.liberer(q.campagneId, q.filId);
      return { ok: false, code: 'interrompue', passager: r.code };
    }
    issue = r.issue === 'accepte' ? 'planifie' : `refus_${r.code}${r.detail ? `:${r.detail}` : ''}`;
  }
  await d.ecrireIssue(q.campagneId, q.filId, issue);
  return { ok: true, issue };
}

// Fin d'une campagne `message` : statut `terminee` une seule fois ; vrai seulement pour l'appel qui l'a posé (lui seul lance le passage `manuels`).
// Refus `cibles_restantes` tant qu'une cible est à traiter ou en cours (onglet fermé en route, autre onglet) : la reprise reste offerte.
export async function terminerCampagne(d: DepotCible, q: { role: Role; campagneId: number }): Promise<{ ok: true; lancer: boolean } | Refus> {
  if (q.role !== 'admin') return refus('reserve_admin');
  const c = await d.campagne(q.campagneId);
  if (c === null || c.type !== 'message') return refus('campagne_inconnue');
  if (await d.terminer(q.campagneId)) return { ok: true, lancer: true };
  return (await d.campagne(q.campagneId))?.statut === 'en_cours' ? refus('cibles_restantes') : { ok: true, lancer: false };
}

// --- `relance` : relancer le passage `campagne` depuis l'application ---

// Une campagne `relance` reste `en_cours` tant qu'une cible n'a pas d'issue : lancement incertain ou refusé, jeton absent, verrou non obtenu,
// échec de lecture passager, exception du passage. L'administration relance alors le passage depuis la page de la campagne.
export interface DepotRelanceCampagne {
  campagne(id: number): Promise<CampagneLue | null>;
  ciblesARelancer(id: number): Promise<number>; // cibles sans issue
  reglages(): Promise<ReglagesEnvoiManuel>;
}

export async function controlerRelanceCampagne(d: DepotRelanceCampagne, q: { role: Role; campagneId: number }): Promise<{ ok: true; restantes: number } | Refus> {
  if (q.role !== 'admin') return refus('reserve_admin');
  const c = await d.campagne(q.campagneId);
  if (c === null || c.type !== 'relance') return refus('campagne_inconnue');
  if (c.statut !== 'en_cours') return refus('campagne_terminee');
  const r = await d.reglages().catch(() => ({ arret: true, actif: false })); // illisible : fermé
  if (r.arret) return refus('arret_actif');
  const restantes = await d.ciblesARelancer(q.campagneId);
  if (restantes === 0) return refus('aucune_cible');
  return { ok: true, restantes };
}

export function depotRelanceCampagneReel(db: Db): DepotRelanceCampagne {
  return {
    campagne: (id) => depotCibleReel(db).campagne(id),
    ciblesARelancer: async (id) => (await requeteCiblesARelancer(db, id)).length,
    reglages: () => reglagesEnvoiManuel(db),
  };
}

export function depotCibleReel(db: Db): DepotCible {
  return {
    async campagne(id) {
      const [c] = await requeteCampagne(db, id);
      return c === undefined ? null : { id: c.id, type: c.type, empreinte: c.empreinte, statut: c.statut };
    },
    async prendre(campagneId, filId, maintenant) {
      const [r] = await requetePrendreCible(db, campagneId, filId, maintenant);
      return r === undefined ? null : { dossierId: r.dossierId };
    },
    async manuelExistant(campagneId, filId) {
      const [r] = await requeteManuelDeLaCible(db, campagneId, filId);
      return r?.statut ?? null;
    },
    async ecrireIssue(campagneId, filId, issue) {
      await requeteEcrireIssue(db, campagneId, filId, issue);
    },
    async liberer(campagneId, filId) {
      await requeteLibererCible(db, campagneId, filId);
    },
    async terminer(id) {
      return (await requeteTerminer(db, id)).length > 0;
    },
  };
}

