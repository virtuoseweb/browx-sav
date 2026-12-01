// Rapport quotidien (tranche 4 du plan H9, docs/exploitation.md) : `node --env-file=.env jobs/recapitulatif.ts [--force]`, lancé par
// .github/workflows/veille.yml à 20 h 15 (Paris, lundi à vendredi). Fenêtre : depuis le dernier rapport (repère `rapport_quotidien` dans `parametres`,
// fenetreDuRapport). Lignes composées par store/journal-jour.ts, les mêmes que la page « Journal du jour » (qui découpe, elle, de minuit à minuit) : ce qui attend l'équipe en
// tête, ce que le service a fait (ou aurait fait, en observation) seul, les demandes en attente avec leur ancienneté, puis les anomalies.
// COMPTES SEULEMENT : aucun nom, aucune adresse, aucun n° de commande ni de demande (la page les montre, avec un lien). Chaque ligne passe
// verifierSansDonneeClient ; une ligne refusée est omise et comptée dans les anomalies, au lieu de faire échouer tout le rapport.
// Même porte d'envoi que les alertes (alertes_actives, alertes_destinataires, jobs/actions.ts) ; coupé, le texte va dans GITHUB_STEP_SUMMARY.
// Le repère avance après chaque rapport produit, sauf sur un refus sûr de Gmail (rien n'est parti : le rapport suivant reprend la même fenêtre).
// Un relancement le même jour de Paris garde le début du rapport du jour : il redonne le même rapport, prolongé jusqu'à l'instant du relancement.
// jobs/rapport.ts n'est pas réutilisé : il lit Gmail et Futurlog et rend des données client dans data/.
import { instantParis, partiesParis } from '../core/route/calendrier.ts';
import { erreurCourte, exigerTables, ouvrir, requeteEcrireParametre } from '../store/db.ts';
import {
  CLE_REPERE_RAPPORT, PLAFOND_FENETRE_JOURS, composerJournal, ecrireRepere, lireJournal, lireRepereEnBase, verifierSansDonneeClient,
} from '../store/journal-jour.ts';
import type { JournalCompose, JournalLu } from '../store/journal-jour.ts';
import type { Base } from '../store/db.ts';
import { FLUX_EQUIPE, MODELE_EQUIPE, RECLAMATION_EQUIPE } from '../application/lib/vocabulaire-equipe.ts';
import { demandesEnAttenteCliente } from '../application/lib/demandes-base.ts';
import { accesDiffusion, dateParis, diffuserRecapitulatif, diffusionReelle } from './actions.ts';
import { ecrireResume } from './resume.ts';

const JOUR_MS = 86_400_000;

// Filtre anti-données de l'e-mail : le même que la page « Journal du jour » (store/journal-jour.ts).
export { verifierSansDonneeClient };

// Nom d'une réponse type (T1), d'une réclamation Futurlog (F1) ou d'un sujet (flux_1) pour l'équipe : le vocabulaire de l'application, jamais un code.
export const nommer = (code: string): string => MODELE_EQUIPE[code] ?? RECLAMATION_EQUIPE[code] ?? FLUX_EQUIPE[code] ?? 'autre';

// Jour de Paris de l'instant : [minuit, minuit suivant).
export function jourDeParis(instant: Date): { debut: Date; fin: Date } {
  const p = partiesParis(instant);
  const suivant = new Date(Date.UTC(p.annee, p.mois - 1, p.jour + 1));
  return {
    debut: instantParis(p.annee, p.mois, p.jour, 0, 0),
    fin: instantParis(suivant.getUTCFullYear(), suivant.getUTCMonth() + 1, suivant.getUTCDate(), 0, 0),
  };
}

const memeJourParis = (a: Date, b: Date): boolean => {
  const x = partiesParis(a);
  const y = partiesParis(b);
  return x.annee === y.annee && x.mois === y.mois && x.jour === y.jour;
};

// Veille ouvrée à 20 h 15, heure de Paris (le lundi : le vendredi), début du tout premier rapport.
export function veilleOuvree(maintenant: Date): Date {
  const p = partiesParis(maintenant);
  let d = new Date(Date.UTC(p.annee, p.mois - 1, p.jour - 1));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d = new Date(d.getTime() - JOUR_MS);
  return instantParis(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 20, 15);
}

// Fenêtre du rapport : relancement du même jour, même début ; sinon depuis la fin du dernier rapport, au plus PLAFOND_FENETRE_JOURS jours ; sans
// repère (premier rapport, valeur illisible), depuis la veille ouvrée à 20 h 15. Le début ne dépasse jamais l'instant présent.
export function fenetreDuRapport(repere: { debut: Date; fin: Date } | null, maintenant: Date): { debut: Date; fin: Date } {
  const plancher = maintenant.getTime() - PLAFOND_FENETRE_JOURS * JOUR_MS;
  let debut: number;
  if (repere !== null && memeJourParis(repere.fin, maintenant)) debut = repere.debut.getTime();
  else if (repere !== null) debut = repere.fin.getTime();
  else debut = veilleOuvree(maintenant).getTime();
  return { debut: new Date(Math.min(Math.max(debut, plancher), maintenant.getTime())), fin: maintenant };
}

const formatJour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' });
// « lundi 16 novembre à 20 h 15 », heure de Paris.
export function quandEnMots(d: Date): string {
  const p = partiesParis(d);
  return `${formatJour.format(d)} à ${p.heure} h ${String(p.minute).padStart(2, '0')}`;
}

// L'e-mail couvre la période depuis le rapport précédent (de 20 h 15 la veille ouvrée à 20 h 15) ; la page « Journal du jour » découpe par journée,
// de minuit à minuit : les comptes des deux ne coïncident pas, et la phrase le dit.
export const LIGNE_DETAIL = 'Le détail de chaque demande est dans l’application, page « Journal du jour », une journée de minuit à minuit (ouvrir la veille et aujourd’hui).';

// Phrase de la fenêtre et anomalie de période non couverte. Relancement le même jour (repère du jour) : le rapport est redonné, dit tel quel.
// Repère plus ancien que le plafond de PLAFOND_FENETRE_JOURS jours (Gmail refusé plusieurs jours, job arrêté) : la période sautée est dite.
export function phraseDeFenetre(repere: { debut: Date; fin: Date } | null, debut: Date, fin: Date): { fenetre: string; anomalies: string[] } {
  if (repere !== null && memeJourParis(repere.fin, fin)) {
    const p = partiesParis(repere.fin);
    return { fenetre: `Rapport redonné (déjà produit aujourd’hui à ${p.heure} h ${String(p.minute).padStart(2, '0')}) : depuis ${quandEnMots(debut)}.`, anomalies: [] };
  }
  const saute = repere !== null && debut.getTime() > repere.fin.getTime();
  return { fenetre: `Depuis ${quandEnMots(debut)}.`, anomalies: saute ? [`Période sans rapport, non couverte : de ${quandEnMots(repere.fin)} à ${quandEnMots(debut)}.`] : [] };
}

// Texte de l'e-mail : en-tête, puis les sections dans leur ordre, une ligne par compte ; aucun n° de demande (la page les donne).
export function texteDuRapport(c: JournalCompose, instant: Date): { objet: string; texte: string } {
  const p = partiesParis(instant);
  const jour = `${String(p.jour).padStart(2, '0')}/${String(p.mois).padStart(2, '0')}`;
  const lignes = [`Rapport du SAV Brow.X du ${jour}.`, ...c.entete, ''];
  for (const s of c.sections) lignes.push(s.titre, ...s.lignes.map((l) => `- ${l.texte}`), '');
  lignes.push(LIGNE_DETAIL, '');
  const texte = lignes.join('\n');
  verifierSansDonneeClient(texte); // dernière barrière : en-têtes et titres sont des textes fixes, les lignes ont déjà passé le filtre
  return { objet: `[SAV Brow.X] Rapport du ${jour}`, texte };
}

export function construireRapportQuotidien(j: JournalLu, repere: { debut: Date; fin: Date } | null = null): { objet: string; texte: string; omises: number } {
  const f = phraseDeFenetre(repere, j.debut, j.fin);
  const c = composerJournal(j, { nommer, filtrer: verifierSansDonneeClient, present: true, fenetre: f.fenetre, anomaliesEnPlus: f.anomalies });
  return { ...texteDuRapport(c, j.fin), omises: c.omises };
}

// Le cron GitHub est en UTC : deux crons (18 h 15 et 19 h 15 UTC), seul celui qui tombe à 20 h Paris (20 h 15), en semaine, envoie.
export function heureDeRecapitulatif(instant: Date): boolean {
  const p = partiesParis(instant);
  return p.jourSemaine >= 1 && p.jourSemaine <= 5 && p.heure === 20;
}

// Issue de la diffusion (jobs/actions.ts) : lue par le type de la fonction, la liste blanche des imports d'actions.ts reste inchangée (jobs/passage.test.ts).
type IssueDiffusion = Awaited<ReturnType<typeof diffuserRecapitulatif>>;

// Un rapport produit : tables exigées, fenêtre depuis le repère, lecture, composition, résumé, diffusion (injectée : le vrai envoi en exploitation,
// une issue simulée dans store/journal-jour.test.ts), puis le repère, sauf sur un refus sûr de Gmail.
export async function produireRapport(
  base: Pick<Base, 'db' | 'sql'>, maintenant: Date, diffuser: (r: { objet: string; texte: string }) => Promise<IssueDiffusion>,
): Promise<{ issue: IssueDiffusion; objet: string; texte: string; omises: number }> {
  await exigerTables(base.sql, TABLES_DU_RAPPORT);
  const repere = await lireRepereEnBase(base.db);
  const fenetre = fenetreDuRapport(repere, maintenant);
  const r = construireRapportQuotidien(await lireJournal(base.db, fenetre.debut, fenetre.fin, maintenant, { attenteCliente: demandesEnAttenteCliente }), repere);
  ecrireResume(`## ${r.objet}\n\n${r.texte}`);
  const issue = await diffuser(r);
  if (issue !== 'refuse') await requeteEcrireParametre(base.db, CLE_REPERE_RAPPORT, ecrireRepere(fenetre));
  return { issue, ...r };
}

export const TABLES_DU_RAPPORT = [
  'alertes', 'decisions', 'envois', 'tickets', 'dossiers', 'ecartes', 'passages', 'parametres', 'brouillons', 'tickets_simules', 'mails_futurlog', 'validations_dossier', 'simulations', 'conversations', 'fiches_remboursement',
  // Lot V (H12 a) : valeurs proposées, lues par le journal du jour (migration 0051 ; revue adverse du lot V, V8).
  'valeurs_proposees',
  // H12 b, lot G : gestes (migration 0052), lus par le journal du jour.
  'gestes',
];

async function main(argv: string[]): Promise<number> {
  const maintenant = new Date();
  const force = argv.includes('--force') || process.env.VEILLE_FORCE === 'true';
  if (!heureDeRecapitulatif(maintenant) && !force) {
    console.log('hors heure du rapport quotidien (20 h 15, heure de Paris, du lundi au vendredi) : aucun envoi');
    return 0;
  }
  if (!process.env.DATABASE_URL?.trim()) throw new Error('variables manquantes : DATABASE_URL');
  const base = ouvrir(process.env.DATABASE_URL);
  try {
    const d = diffusionReelle(base.db, accesDiffusion(process.env));
    const r = await produireRapport(base, maintenant, (c) => diffuserRecapitulatif(d.depot, d.outils, c));
    console.log(`${r.objet} (${dateParis(maintenant)}), lignes omises : ${r.omises}`);
    console.log(`rapport quotidien : ${r.issue}`);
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
