// Toutes les lectures de /reglages en une fois (conception `h12/reglages-h13.md` §6, §7). Aucune ne lève : chaque lecture en échec rend null et la
// page le dit à sa place (jamais un zéro inventé, jamais la page d'erreur parce que la base ne répond pas). La clé lue hors de
// CLES_REGLABLES (le plafond de dépense) l'est par la fonction de son lecteur (store/appels-ia.ts plafondDeValeur) : en lecture seule ici.
import { count, eq, inArray, sql } from 'drizzle-orm';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur } from '../../../lib/declencheur.ts';
import { DOSSIER_MODELES_APP } from '../../../lib/dossier-modeles.ts';
import { faitsReglages } from '../../../lib/gestes-page.ts';
import { CODES_EQUIPE } from '../../../lib/modeles.ts';
import type { FaitsReglages } from '../../../lib/actions-reglages.ts';
import type { PhraseEtat } from '../../../lib/etat-service.ts';
import { comptesDuJour, jourDeParis } from '../../../../store/agent.ts';
import { lireCouts, plafondDeValeur as plafondCoutDeValeur } from '../../../../store/appels-ia.ts';
import { compterAVerifier } from '../../../../store/connaissance.ts';
import { nombreAConfirmer } from '../../../../store/gestes.ts';
import { codesValides, modelesEffectifs } from '../../../../store/modeles.ts';
import { CODES_RELANCE } from '../../../../core/conversation.ts';
import { nombreAValider } from '../../../../store/remboursements.ts';
import { reglagesAffiches, requeteJournal } from '../../../../store/reglages.ts';
import type { ReglageAffiche, Role } from '../../../../store/reglages.ts';
import { agentQuestions, parametres } from '../../../../store/schema.ts';
import { CLES_HORS_LISTE, entreesDeEcran } from './inventaire.ts';
import type { EcranReglage } from './inventaire.ts';
import { lireEtatService } from './etat-lu.ts';

export interface UsageAgent { questionsPersonne: number; jetonsEquipe: number; questionsEquipe: number; enCours: number }
export interface LecturesReglages {
  r: Readonly<Record<string, ReglageAffiche>> | null; // null : la base ne répond pas
  etat: PhraseEtat;
  faits: FaitsReglages | null;
  usage: UsageAgent | null;
  textesModifies: number | null;
  aConfirmer: number | null;
  aValider: number | null;
  // Revue de l'intégration (2026-11-21) : un texte de relance (T24, T27…, core/conversation.ts CODES_RELANCE) validé par l'équipe ; sans lui,
  // jobs/actions.ts porteRelance refuse l'envoi (relance_non_validee), la tête ne compte donc pas la relance. Illisible : null (non compté).
  relanceValidee: boolean | null;
  // Le texte de T66 validé (porteT66 refuse l'envoi sans lui : reponse_reclamation_non_validee) ; la tête ne compte pas la réponse sur une réclamation sans lui. Illisible : null.
  reclamationValidee: boolean | null;
  depenseMois: number | null; // dollars, haut de la fourchette du mois
  aVerifier: number | null;
  jeton: boolean;
  journal: Awaited<ReturnType<typeof requeteJournal>> | null; // administration seule
}

const ou = <T>(p: Promise<T>): Promise<T | null> => p.then((v) => v, () => null);

// Clés hors liste (§2.5 à 2.7) : brute telle qu'en base, effective par la fonction du lecteur ; illisible : null.
async function horsListe(): Promise<Record<string, ReglageAffiche>> {
  const lignes = await base().db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_HORS_LISTE]));
  const v = (k: string): string | null => lignes.find((l) => l.cle === k)?.valeur ?? null;
  const cout = v('plafond_cout_mensuel_usd');
  const effective: Record<string, string | null> = {
    plafond_cout_mensuel_usd: cout === null || cout === '0' ? 'aucun' : (() => { const n = plafondCoutDeValeur(cout); return n === null ? null : String(n); })(),
  };
  return Object.fromEntries(CLES_HORS_LISTE.map((cle) => [cle, { cle, brute: v(cle), effective: effective[cle] ?? null }]));
}

async function usageAgent(adresse: string): Promise<UsageAgent> {
  const { db } = base();
  const jour = jourDeParis(new Date());
  const [c, [e]] = await Promise.all([
    comptesDuJour(db, adresse, jour),
    db.select({ n: count(), enCours: sql<number>`count(*) filter (where ${agentQuestions.issue} = 'en_cours')::int` }).from(agentQuestions).where(eq(agentQuestions.jour, jour)),
  ]);
  return { ...c, questionsEquipe: e?.n ?? 0, enCours: e?.enCours ?? 0 };
}

export async function lireReglagesPage(adresse: string, role: Role): Promise<LecturesReglages> {
  const { db } = base();
  const maintenant = new Date();
  const [reglables, hors, etat, faits, usage, modeles, aConfirmer, aValider, couts, aVerifier, journal, valides] = await Promise.all([
    ou(reglagesAffiches(db)),
    ou(horsListe()),
    lireEtatService(),
    ou(faitsReglages(db, maintenant)),
    ou(usageAgent(adresse)),
    ou(modelesEffectifs(db, DOSSIER_MODELES_APP)),
    ou(nombreAConfirmer(db)),
    ou(nombreAValider(db)),
    ou(lireCouts(db, maintenant)),
    ou(compterAVerifier(db)),
    role === 'admin' ? ou(requeteJournal(db, 50)) : Promise.resolve(null),
    ou(codesValides(db)),
  ]);
  const vides = Object.fromEntries(CLES_HORS_LISTE.map((cle) => [cle, { cle, brute: null, effective: null }]));
  return {
    r: reglables === null ? null : { ...reglables, ...(hors ?? vides) },
    etat,
    faits,
    usage,
    textesModifies: modeles === null ? null : modeles.filter((m) => (CODES_EQUIPE as readonly string[]).includes(m.code) && m.version !== null).length,
    aConfirmer,
    aValider,
    relanceValidee: valides === null ? null : CODES_RELANCE.some((c) => valides.has(c)),
    reclamationValidee: valides === null ? null : valides.has('T66'),
    depenseMois: couts === null ? null : couts.synthese.mois.haut,
    aVerifier,
    jeton: jetonDeclencheur(process.env) !== null,
    journal,
  };
}

// Lectures du panneau « Réglages » d'un écran : seulement ce que ses rangées affichent (les réglages, l'état du service, les faits des actions et
// l'usage de l'agent si l'écran les porte). Aucune ne lève : une lecture en échec rend null, la rangée le dit (comme /reglages).
export interface LecturesEcran {
  r: Readonly<Record<string, ReglageAffiche>> | null;
  etat: PhraseEtat;
  faits: FaitsReglages | null;
  usage: UsageAgent | null;
  depenseMois: number | null;
}

export async function lireReglagesEcran(adresse: string, ecran: EcranReglage): Promise<LecturesEcran> {
  const { db } = base();
  const entrees = entreesDeEcran(ecran);
  const a = (genre: string) => entrees.some((e) => e.genre === genre);
  const [reglables, hors, etat, faits, usage, couts] = await Promise.all([
    ou(reglagesAffiches(db)),
    entrees.some((e) => e.hors === true) ? ou(horsListe()) : Promise.resolve(null),
    lireEtatService(),
    a('action') || a('arret_actions') ? ou(faitsReglages(db, new Date())) : Promise.resolve(null),
    entrees.some((e) => e.cle === 'agent_actif') ? ou(usageAgent(adresse)) : Promise.resolve(null),
    a('lecture') ? ou(lireCouts(db, new Date())) : Promise.resolve(null),
  ]);
  return { r: reglables === null ? null : { ...reglables, ...(hors ?? {}) }, etat, faits, usage, depenseMois: couts === null ? null : couts.synthese.mois.haut };
}
