// Veille du passage manquant (docs/routage.md R15 d, §6, §8.4) : `node --env-file=.env jobs/veille.ts [--force]`, lancé par
// .github/workflows/veille.yml à 19 h 50 (Paris, dimanche à vendredi). Pour chaque créneau du jour (11 h et 19 h 30 du lundi au vendredi, 19 h 30 seul le dimanche) dont l'heure de contrôle (début + 20 min)
// est passée : aucun passage RÉUSSI démarré dans [début - 10 min, début + 2 h] = alerte `passage_manquant` (absent, non terminé ou
// en échec ; interrupteur d'arrêt actif noté dans le détail, car un passage arrêté par l'interrupteur n'écrit aucune ligne). L'alerte est
// écrite dans `alertes` quoi qu'il arrive, résumée dans GITHUB_STEP_SUMMARY ; l'e-mail ne part que par jobs/actions.ts (alertes_actives,
// alertes_destinataires). Un même créneau n'alerte qu'une fois sur 12 h (relancement manuel du workflow). Aucune donnée client.
// Code de sortie : 0 (une alerte n'est pas une panne de la veille) ; 1 configuration ou base en échec.
// Limites : la veille tourne sur le même planificateur GitHub que le passage (R15 d demande un contrôle indépendant, question 27) ;
// un passage encore en cours à 19 h 50 est attendu jusqu'à 20 minutes après SON démarrage (durée maximale 20 minutes), puis signalé « non terminé ».
import { instantParis, partiesParis, passagesDuJour } from '../core/route/calendrier.ts';
import { FLUX_DU_CODE, erreurCourte, exigerTables, lireInterrupteur, ouvrir, requeteAlerteRecente, requeteEcrireAlerte, requeteEnvoisEnAttente, requetePassagesDepuis } from '../store/db.ts';
import type { Db, NouvelleAlerte } from '../store/db.ts';
import { accesDiffusion, diffuserAlertes, diffusionReelle } from './actions.ts';
import { joursOuvresEntre } from './entree.ts';
import { ecrireResume } from './resume.ts';

export const CONTROLE_APRES_MIN = 20; // 19 h 50 pour le créneau de 19 h 30
export const TOLERANCE_AVANT_MIN = 10;
export const FENETRE_CRENEAU_MIN = 120;
export const REPETITION_ALERTE_HEURES = 12;
const MIN_MS = 60_000;
const JOUR_MS = 86_400_000;
export const ATTENTE_ENVOI_ALERTE_JOURS_OUVRES = 1; // une ligne planifie plus ancienne que cela (après son au_plus_tot) alerte, une fois
const FENETRE_DOUBLON_ENVOI_JOURS = 60; // une alerte déjà écrite pour cette ligne (id, échéance) depuis lors n'est jamais doublée

export interface Creneau {
  nom: string;
  debut: Date;
}

// Créneaux du jour (heure de Paris : 11 h et 19 h 30 du lundi au vendredi, 19 h 30 seul le dimanche, rien le samedi) dont l'heure de contrôle est passée.
export function creneauxAttendus(maintenant: Date): Creneau[] {
  const p = partiesParis(maintenant);
  return passagesDuJour(p.annee, p.mois, p.jour).map((c) => ({ nom: c.nom, debut: instantParis(p.annee, p.mois, p.jour, c.heure, c.minute) }))
    .filter((c) => maintenant.getTime() >= c.debut.getTime() + CONTROLE_APRES_MIN * MIN_MS);
}

export interface PassageVeille {
  debut: Date;
  statut: 'en_cours' | 'reussi' | 'echec';
}

// null : un passage réussi couvre le créneau. Sinon l'alerte, avec l'état du dernier passage du créneau.
export function verifierCreneau(c: Creneau, passages: PassageVeille[], interrupteur: boolean): NouvelleAlerte | null {
  const du = passages.filter((p) => p.debut.getTime() >= c.debut.getTime() - TOLERANCE_AVANT_MIN * MIN_MS
    && p.debut.getTime() < c.debut.getTime() + FENETRE_CRENEAU_MIN * MIN_MS);
  if (du.some((p) => p.statut === 'reussi')) return null;
  const dernier = [...du].sort((a, b) => b.debut.getTime() - a.debut.getTime())[0];
  const etat = dernier === undefined ? 'absent' : dernier.statut === 'en_cours' ? 'non termine' : 'en echec';
  return { type: 'passage_manquant', flux: null, detail: `creneau ${c.nom} ${etat}${interrupteur ? ', interrupteur d\'arret actif' : ''}` };
}

export interface DepotVeille {
  passagesDepuis(depuis: Date): Promise<PassageVeille[]>;
  interrupteur(): Promise<boolean>;
  dejaAlerte(a: NouvelleAlerte, depuis: Date): Promise<boolean>;
  ecrire(a: NouvelleAlerte): Promise<void>;
}

// ALERTES-1219 (production, 2 au 14 décembre 2026 : six alertes « creneau 19h30 non termine » pour des passages réussis) : le passage planifié démarre
// vers 19 h 35 à 19 h 37 et dure de 5 à 16 minutes ; à 19 h 50 il tournait encore, sans retard. « Non terminé » se juge donc sur la durée du passage
// lui-même : tant que le dernier passage du créneau est en cours depuis moins de DUREE_MAX_PASSAGE_MIN (le délai du job, passage.yml), la veille attend
// (relecture toutes les PAS_ATTENTE_MS) au lieu d'alerter. Au-delà, ou sans `attendre` (tests, lancement sans attente) : l'alerte d'avant.
export const DUREE_MAX_PASSAGE_MIN = 20;
export const PAS_ATTENTE_MS = 30_000;
const enCoursDuCreneau = (c: Creneau, passages: PassageVeille[]): PassageVeille | null => {
  const du = passages.filter((p) => p.debut.getTime() >= c.debut.getTime() - TOLERANCE_AVANT_MIN * MIN_MS && p.debut.getTime() < c.debut.getTime() + FENETRE_CRENEAU_MIN * MIN_MS);
  if (du.some((p) => p.statut === 'reussi')) return null;
  const dernier = [...du].sort((x, y) => y.debut.getTime() - x.debut.getTime())[0];
  return dernier !== undefined && dernier.statut === 'en_cours' ? dernier : null;
};

// Contrôle de tous les créneaux dus ; rend les alertes écrites (jamais une déjà écrite pour ce créneau depuis 12 h).
export async function veiller(depot: DepotVeille, maintenant: Date, attendre?: (ms: number) => Promise<void>): Promise<NouvelleAlerte[]> {
  const creneaux = creneauxAttendus(maintenant);
  if (creneaux.length === 0) return [];
  const premier = Math.min(...creneaux.map((c) => c.debut.getTime())) - TOLERANCE_AVANT_MIN * MIN_MS;
  let passages = await depot.passagesDepuis(new Date(premier));
  const interrupteur = await depot.interrupteur();
  const ecrites: NouvelleAlerte[] = [];
  let attendu = 0; // temps déjà attendu par cette veille, tous créneaux confondus
  for (const c of creneaux) {
    if (attendre !== undefined) {
      for (let p = enCoursDuCreneau(c, passages); p !== null; p = enCoursDuCreneau(c, passages)) {
        const reste = p.debut.getTime() + DUREE_MAX_PASSAGE_MIN * MIN_MS - (maintenant.getTime() + attendu);
        if (reste <= 0) break;
        const pas = Math.min(PAS_ATTENTE_MS, reste);
        await attendre(pas);
        attendu += pas;
        passages = await depot.passagesDepuis(new Date(premier));
      }
    }
    const a = verifierCreneau(c, passages, interrupteur);
    if (a === null) continue;
    if (await depot.dejaAlerte(a, new Date(maintenant.getTime() - REPETITION_ALERTE_HEURES * 3_600_000))) continue;
    await depot.ecrire(a);
    ecrites.push(a);
  }
  return ecrites;
}

export function depotVeilleReel(db: Db): DepotVeille {
  return {
    async passagesDepuis(depuis) {
      return (await requetePassagesDepuis(db, depuis, 50)) as PassageVeille[];
    },
    interrupteur: () => lireInterrupteur(db),
    async dejaAlerte(a, depuis) {
      return (await requeteAlerteRecente(db, a, depuis)).length > 0;
    },
    async ecrire(a) {
      await requeteEcrireAlerte(db, a);
    },
  };
}

// Envois en attente (Gmail refuse ou coupe les envois, jobs/actions.ts) : une ligne `planifie` plus d'un jour ouvré après son `au_plus_tot` alerte,
// une alerte par ligne et par échéance (la ligne reprise par une décision plus récente a une échéance neuve). Codes et n° de ligne seulement.
export interface DepotAttente {
  enAttente(avant: Date): Promise<{ id: number; codeMessage: string; auPlusTot: Date | null }[]>;
  dejaAlerte(a: NouvelleAlerte, depuis: Date): Promise<boolean>;
  ecrire(a: NouvelleAlerte): Promise<void>;
}

const jourParis = (d: Date): number => {
  const p = partiesParis(d);
  return Date.UTC(p.annee, p.mois - 1, p.jour) / JOUR_MS;
};

export const attendDepuisUnJourOuvre = (auPlusTot: Date, maintenant: Date): boolean =>
  maintenant.getTime() - auPlusTot.getTime() > JOUR_MS && joursOuvresEntre(jourParis(auPlusTot), maintenant) >= ATTENTE_ENVOI_ALERTE_JOURS_OUVRES;

export async function veillerEnvoisEnAttente(depot: DepotAttente, maintenant: Date): Promise<NouvelleAlerte[]> {
  const ecrites: NouvelleAlerte[] = [];
  for (const l of await depot.enAttente(new Date(maintenant.getTime() - JOUR_MS))) {
    if (l.auPlusTot === null || !attendDepuisUnJourOuvre(l.auPlusTot, maintenant)) continue;
    const a: NouvelleAlerte = { type: 'envoi_en_attente', flux: FLUX_DU_CODE[l.codeMessage] ?? null, detail: `ligne ${l.id} ${l.codeMessage} due le ${l.auPlusTot.toISOString().slice(0, 10)}` };
    if (await depot.dejaAlerte(a, new Date(maintenant.getTime() - FENETRE_DOUBLON_ENVOI_JOURS * JOUR_MS))) continue;
    await depot.ecrire(a);
    ecrites.push(a);
  }
  return ecrites;
}

export function depotAttenteReel(db: Db): DepotAttente {
  return {
    enAttente: (avant) => requeteEnvoisEnAttente(db, avant),
    async dejaAlerte(a, depuis) {
      return (await requeteAlerteRecente(db, a, depuis)).length > 0;
    },
    async ecrire(a) {
      await requeteEcrireAlerte(db, a);
    },
  };
}

// Le cron GitHub est en UTC : deux crons (17 h 50 et 18 h 50 UTC, dimanche à vendredi), seul celui qui tombe à 19 h 50 Paris contrôle.
// Le samedi, aucun créneau n'est attendu (creneauxAttendus rend une liste vide).
export const heureDeVeille = (maintenant: Date): boolean => partiesParis(maintenant).heure === 19;

async function main(argv: string[]): Promise<number> {
  const maintenant = new Date();
  const force = argv.includes('--force') || process.env.VEILLE_FORCE === 'true';
  if (!heureDeVeille(maintenant) && !force) {
    console.log('hors heure de veille (19 h 50, heure de Paris, du dimanche au vendredi) : aucun contrôle');
    return 0;
  }
  if (!process.env.DATABASE_URL?.trim()) throw new Error('variables manquantes : DATABASE_URL');
  const base = ouvrir(process.env.DATABASE_URL);
  try {
    await exigerTables(base.sql, ['alertes', 'passages', 'parametres', 'envois']);
    const ecrites = await veiller(depotVeilleReel(base.db), maintenant, (ms) => new Promise<void>((r) => { setTimeout(r, ms); }));
    const attentes = await veillerEnvoisEnAttente(depotAttenteReel(base.db), maintenant);
    const lignes = [
      ...(ecrites.length === 0 ? ['Veille : aucun passage manquant.'] : ecrites.map((a) => `Passage manquant : ${a.detail}.`)),
      ...attentes.map((a) => `Envoi en attente : ${a.detail}.`),
    ];
    for (const l of lignes) console.log(l);
    ecrireResume(`## Veille du passage\n\n${lignes.map((l) => `- ${l}`).join('\n')}\n`);
    // Diffusion même sans nouvelle alerte : une alerte réclamée à tort ou refusée plus tôt reste à envoyer. Ne lève pas pour la veille.
    try {
      const d = diffusionReelle(base.db, accesDiffusion(process.env));
      console.log(`alertes : ${await diffuserAlertes(d.depot, d.outils)}`);
    } catch (e) {
      console.error(`alertes : diffusion en échec (${erreurCourte(e)})`);
    }
    return 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      const notre = e instanceof Error && /^(variables manquantes|tables absentes)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}
