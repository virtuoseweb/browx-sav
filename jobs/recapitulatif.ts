// Récapitulatif quotidien (docs/application.md phase 4, docs/flux-ou-est-mon-colis.md §8) : `node --env-file=.env jobs/recapitulatif.ts [--force]`,
// lancé par .github/workflows/veille.yml à 17 h 45 (Paris, jours ouvrés). COMPTES SEULEMENT, du jour de Paris : décisions, exceptions par
// motif, envois par statut, brouillons, tickets, alertes du jour, disjoncteurs ouverts. Aucune adresse, aucun nom, aucun n° de commande ni
// identifiant de fil : les motifs et statuts sont des codes (filtrés), et verifierSansDonneeClient refuse tout texte qui contiendrait
// un `@` ou un n° de commande. Même porte d'envoi que les alertes (alertes_actives, alertes_destinataires, jobs/actions.ts) ; coupé, le
// texte va dans GITHUB_STEP_SUMMARY (comptes seuls, lisible sans risque). jobs/rapport.ts n'est pas réutilisé : il lit Gmail et Futurlog et rend des
// données client dans data/. Un relancement du jour renvoie le même récapitulatif (rien n'est réclamé en base).
import { instantParis, partiesParis } from '../core/route/calendrier.ts';
import {
  FLUX, erreurCourte, exigerTables, lireEtatsDisjoncteur, ouvrir, requeteDecisionsDepuis, requeteJourAlertes, requeteJourBrouillons, requeteJourEnvois,
  requeteJourTickets, requeteJourTicketsSimules,
} from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { accesDiffusion, dateParis, diffuserRecapitulatif, diffusionReelle } from './actions.ts';
import { ecrireResume } from './resume.ts';

export interface DonneesJour {
  decisions: { route: string; motif: string }[];
  envois: { statut: string }[];
  brouillons: { statut: string }[];
  tickets: { statut: string }[];
  ticketsSimules: number;
  alertes: { type: string }[];
  disjoncteursOuverts: string[];
}

const CODE = /^[a-z0-9_:.-]{1,60}$/;
const sur = (v: string): string => (CODE.test(v) ? v : 'autre'); // un code inattendu ne sort jamais tel quel

function comptes(valeurs: string[]): string {
  const par = new Map<string, number>();
  for (const v of valeurs.map(sur)) par.set(v, (par.get(v) ?? 0) + 1);
  return [...par].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k} ${n}`).join(', ');
}

// Un récapitulatif ne porte ni adresse (`@`) ni n° de commande (`#` suivi d'un chiffre) ni suite de 5 chiffres ou plus (n° de commande,
// de ticket, de suivi).
export function verifierSansDonneeClient(texte: string): void {
  if (/@|#\d|\d{5,}/.test(texte)) throw new Error('récapitulatif : donnée client détectée, envoi refusé');
}

export function construireRecapitulatif(d: DonneesJour, instant: Date): { objet: string; texte: string } {
  const p = partiesParis(instant);
  const jour = `${String(p.jour).padStart(2, '0')}/${String(p.mois).padStart(2, '0')}`;
  const exceptions = d.decisions.filter((x) => x.route === 'exception');
  const ligne = (titre: string, n: number, detail: string): string => (n === 0 ? `${titre} : aucun.` : `${titre} : ${n}${detail === '' ? '' : ` (${detail})`}.`);
  const texte = [
    `Récapitulatif du SAV Brow.X du ${jour}.`,
    ligne('Décisions', d.decisions.length, `${exceptions.length} en exception`),
    ligne('Exceptions par motif', exceptions.length, comptes(exceptions.map((x) => x.motif))),
    ligne('Envois', d.envois.length, comptes(d.envois.map((x) => x.statut))),
    ligne('Brouillons', d.brouillons.length, comptes(d.brouillons.map((x) => x.statut))),
    ligne('Tickets Futurlog', d.tickets.length, comptes(d.tickets.map((x) => x.statut))),
    ligne('Tickets simulés', d.ticketsSimules, ''),
    ligne('Alertes du jour', d.alertes.length, comptes(d.alertes.map((x) => x.type))),
    d.disjoncteursOuverts.length === 0 ? 'Disjoncteurs ouverts : aucun.' : `Disjoncteurs ouverts : ${d.disjoncteursOuverts.map(sur).join(', ')}.`,
    '',
  ].join('\n');
  verifierSansDonneeClient(texte);
  return { objet: `[SAV Brow.X] Récapitulatif du ${jour}`, texte };
}

// Jour de Paris de l'instant : [minuit, minuit suivant).
export function jourDeParis(instant: Date): { debut: Date; fin: Date } {
  const p = partiesParis(instant);
  const suivant = new Date(Date.UTC(p.annee, p.mois - 1, p.jour + 1));
  return {
    debut: instantParis(p.annee, p.mois, p.jour, 0, 0),
    fin: instantParis(suivant.getUTCFullYear(), suivant.getUTCMonth() + 1, suivant.getUTCDate(), 0, 0),
  };
}

export interface DepotRecapitulatif {
  lireJour(debut: Date, fin: Date): Promise<DonneesJour>;
}

export function depotRecapitulatifReel(db: Db): DepotRecapitulatif {
  return {
    async lireJour(debut, fin) {
      const [decisions, envois, brouillons, tickets, simules, alertes, etats] = await Promise.all([
        requeteDecisionsDepuis(db, debut, fin), requeteJourEnvois(db, debut, fin), requeteJourBrouillons(db, debut, fin), requeteJourTickets(db, debut, fin),
        requeteJourTicketsSimules(db, debut, fin), requeteJourAlertes(db, debut, fin), lireEtatsDisjoncteur(db),
      ]);
      return {
        decisions, envois, brouillons, tickets, ticketsSimules: simules.length, alertes,
        disjoncteursOuverts: FLUX.filter((f) => etats[f] === 'ouvert'),
      };
    },
  };
}

// Le cron GitHub est en UTC : deux crons (15 h 45 et 16 h 45 UTC), seul celui qui tombe à 17 h Paris, en semaine, envoie.
export function heureDeRecapitulatif(instant: Date): boolean {
  const p = partiesParis(instant);
  return p.jourSemaine >= 1 && p.jourSemaine <= 5 && p.heure === 17;
}

async function main(argv: string[]): Promise<number> {
  const maintenant = new Date();
  const force = argv.includes('--force') || process.env.VEILLE_FORCE === 'true';
  if (!heureDeRecapitulatif(maintenant) && !force) {
    console.log('hors heure du récapitulatif (17 h, heure de Paris, du lundi au vendredi) : aucun envoi');
    return 0;
  }
  if (!process.env.DATABASE_URL?.trim()) throw new Error('variables manquantes : DATABASE_URL');
  const base = ouvrir(process.env.DATABASE_URL);
  try {
    await exigerTables(base.sql, ['alertes', 'decisions', 'envois', 'brouillons', 'tickets', 'tickets_simules', 'parametres']);
    const { debut, fin } = jourDeParis(maintenant);
    const r = construireRecapitulatif(await depotRecapitulatifReel(base.db).lireJour(debut, fin), maintenant);
    ecrireResume(`## ${r.objet}\n\n${r.texte}`);
    console.log(`${r.objet} (${dateParis(maintenant)})`);
    const d = diffusionReelle(base.db, accesDiffusion(process.env));
    console.log(`récapitulatif : ${await diffuserRecapitulatif(d.depot, d.outils, r)}`);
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
      const notre = e instanceof Error && /^(variables manquantes|tables absentes|récapitulatif : donnée client)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}
