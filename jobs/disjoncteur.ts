// Disjoncteur du service (docs/routage.md §8.4, docs/application.md phase 4) : `disjoncteur_<flux>` = 'ouvert' coupe l'écriture du flux
// (jobs/actions.ts relit le réglage avant chaque appel) ; la classification continue en ombre.
// Déclenchement automatique, hors rejeu (jobs/passage.ts), à partir de la base seule (décisions, passages) : valeurs de départ de §8.4,
// à recaler en ombre. Deux moments : critères de classification (désaccord, preuves invalides) dès la fin de l'exécution des décisions,
// AVANT les envois dus du passage (controleAvantEnvoi : sinon ils partiraient avant l'ouverture) ; puis tous les critères en fin de
// passage (clorePuisControler), sur les deux chemins de clôture (réussi ou en échec), car « 2 passages en échec » exige le passage clos.
//  - A et B en désaccord sur plus de 35 % des dossiers classés des 3 derniers jours ;
//  - preuves invalides (motif preuve_invalide) sur plus de 3 % des dossiers qui ont appelé les classifieurs ;
//  - 2 passages consécutifs en échec API ou JSON invalide (comptes echec_classifieur_*, panne passagère classification_reportee, ou arrêt
//    classifieur_api / classifieur_json_invalide).
// Portée : les deux premiers critères se mesurent globalement (ouverture de TOUS les flux, clé `precision` comprise) et par flux (le flux
// d'une décision vient de fluxDeDecision, store/db.ts) ; un désaccord ou une preuve invalide sortent le plus souvent en route exception,
// sans flux : le global est donc le critère qui les voit. Les passages en échec sont toujours globaux. Un flux déjà ouvert n'alerte pas
// de nouveau. Dénominateur nul : rien ne se déclenche. Les passages en échec ne sont pas un taux.
// Unité de compte depuis le 2026-12-23 (DISJONCTEUR-1223) : le DOSSIER, jamais le message. Une cliente qui écrit trois fois compte une fois (en désaccord dès
// qu'un de ses messages l'est). Le 21 décembre, deux messages d'un même dossier sur 3 décisions avaient coupé le flux 1. Planchers : au moins 3 dossiers en
// cause (MIN_DOSSIERS_EN_CAUSE) et, pour le désaccord global, au moins 10 dossiers classés (MIN_DOSSIERS_GLOBAL). Seuil du désaccord porté de 25 à 35 % : la
// mesure du 23 novembre au 23 décembre donne 31 dossiers sur 209 (15 %) en régime normal, 33 % au pire sur 3 jours, et 30 des 31 étaient déjà partis à
// l'équipe. Sous un plancher, un taux au-dessus du seuil s'écrit en « Alerte sans ouverture » (journal, résumé du passage) sans ouvrir. Sauf taux extrême : au-delà de
// 60 % de désaccord (SEUIL_EXTREME_PCT) avec au moins 3 dossiers en cause, le plancher de 10 dossiers ne protège plus, le disjoncteur s'ouvre.
// Réouverture : jamais automatique. CLI `node --env-file=.env jobs/disjoncteur.ts --ouvrir N|precision|tous` (arrêt manuel) ou
// `--fermer N|precision|tous --accord-simon` ; l'accord explicite de Simon est exigé et noté dans l'alerte ; les autres conditions de
// §8.4 (jeu d'or à 0 erreur d'action, 20 actions consécutives en ombre) restent à vérifier à la main. La fenêtre de mesure repart de la
// dernière réouverture journalisée, sinon les mêmes 3 jours rouvriraient le flux aussitôt : pour un flux, sa réouverture ou la globale
// (`tous`) ; pour le critère global et les passages, la seule réouverture globale. Rouvrir un flux seul ne remet donc pas à zéro les autres
// ni le global : tant que le critère global tient sur ses 3 jours, ce flux se rouvre au contrôle suivant (rouvrir `tous` pour repartir de zéro).
import { FLUX, changerDisjoncteur, erreurCourte, exigerTables, fluxDeDecision, lireEtatsDisjoncteur, ouvrir, requeteDecisionsDepuis,
  requeteDerniereFermeture, requeteEcrireAlerte, requetePassagesDepuis } from '../store/db.ts';
import type { Db, EtatDisjoncteur, NouvelleAlerte } from '../store/db.ts';
import { MOTIF_PIECE_NON_DEMANDEE } from '../store/categories.ts';
import { accesDiffusion, diffuserAlertes, diffusionReelle } from './actions.ts';
import { ecrireResume } from './resume.ts';

const JOUR_MS = 86_400_000;
export const FENETRE_DISJONCTEUR_JOURS = 3;
export const SEUIL_DESACCORD_AB_PCT = 35; // strictement au-dessus
export const SEUIL_PREUVES_INVALIDES_PCT = 3; // strictement au-dessus
export const MIN_DOSSIERS_EN_CAUSE = 3; // dossiers distincts, désaccord et preuves invalides, portée globale et par flux
export const MIN_DOSSIERS_GLOBAL = 10; // dossiers classés sous lesquels le désaccord global n'est pas un taux (week-end, jour férié)
export const SEUIL_EXTREME_PCT = 60; // strictement au-dessus : ouvre même sous MIN_DOSSIERS_GLOBAL, jamais sous MIN_DOSSIERS_EN_CAUSE
export const PASSAGES_ECHEC_CONSECUTIFS = 2;
export const MOTIF_PREUVE_INVALIDE = 'preuve_invalide';
const ECHEC_CLASSIFIEUR = /^echec_classifieur_[AB]_(?:api|json_invalide)$/;
const ARRET_CLASSIFIEUR = /^ErreurArret:classifieur_(?:api|json_invalide)$/;
const PASSAGES_LUS = 6; // marge : un passage encore en cours ne compte pas

export interface LigneDecision {
  route: string;
  codeMessage: string | null;
  motif: string;
  intentionA: string | null;
  intentionB: string | null;
  tokensEntree: number | null;
  dossierId: number | null; // null : décision d'avant les dossiers, comptée pour elle-même
}

export interface PassageLu {
  id: number;
  debut: Date;
  statut: 'en_cours' | 'reussi' | 'echec';
  comptes: Record<string, number> | null;
  erreur: string | null;
}

export type Critere = 'desaccord_ab' | 'preuves_invalides' | 'echecs_classifieur';

export interface Declenchement {
  portee: 'global' | string; // 'global' ou la clé du flux
  critere: Critere;
  detail: string;
}

// Entiers seulement (aucune virgule flottante) : n / total > pct %, au moins `min` dossiers en cause et `minTotal` dossiers mesurés.
export const depasse = (n: number, total: number, pct: number, min = 1, minTotal = 1): boolean => n >= min && total >= minTotal && n * 100 > total * pct;

// Dossiers distincts d'une mesure ; `enCause` : au moins une de ses décisions l'est.
function parDossier(lignes: LigneDecision[], enCause: (l: LigneDecision) => boolean): { n: number; total: number } {
  const dossiers = new Map<number | string, boolean>();
  lignes.forEach((l, i) => {
    const cle = l.dossierId ?? `sans_dossier_${i}`;
    dossiers.set(cle, (dossiers.get(cle) ?? false) || enCause(l));
  });
  return { n: [...dossiers.values()].filter(Boolean).length, total: dossiers.size };
}

// Dossiers où A et B ont tous deux répondu : désaccord = intentions différentes.
// Pièce jointe non demandée : A et B lisent le texte pour la mesure seulement ; leur désaccord ne compte pas pour le service (store/categories.ts).
export function desaccordAB(lignes: LigneDecision[]): { n: number; total: number } {
  return parDossier(lignes.filter((l) => l.intentionA !== null && l.intentionB !== null && l.motif !== MOTIF_PIECE_NON_DEMANDEE), (l) => l.intentionA !== l.intentionB);
}

// Dossiers qui ont appelé les classifieurs (tokens écrits) : preuve invalide = motif preuve_invalide.
export function preuvesInvalides(lignes: LigneDecision[]): { n: number; total: number } {
  return parDossier(lignes.filter((l) => l.tokensEntree !== null && l.motif !== MOTIF_PIECE_NON_DEMANDEE), (l) => l.motif === MOTIF_PREUVE_INVALIDE);
}

export function passageEnEchecClassifieur(p: Pick<PassageLu, 'comptes' | 'erreur'>): boolean {
  if (p.erreur !== null && ARRET_CLASSIFIEUR.test(p.erreur)) return true;
  return Object.entries(p.comptes ?? {}).some(([k, v]) => (ECHEC_CLASSIFIEUR.test(k) || k === 'classification_reportee') && v > 0);
}

// `passages` : du plus récent au plus ancien, hors rejeu. Un passage en cours n'a pas de verdict : il est ignoré.
export function echecsConsecutifs(passages: PassageLu[]): boolean {
  const clos = passages.filter((p) => p.statut !== 'en_cours').slice(0, PASSAGES_ECHEC_CONSECUTIFS);
  return clos.length === PASSAGES_ECHEC_CONSECUTIFS && clos.every(passageEnEchecClassifieur);
}

const fenetreTexte = `sur ${FENETRE_DISJONCTEUR_JOURS} j`;

interface Mesure { critere: 'desaccord_ab' | 'preuves_invalides'; n: number; total: number; pct: number; minTotal: number }
const mesures = (lignes: LigneDecision[], portee: string): Mesure[] => [
  { critere: 'desaccord_ab', ...desaccordAB(lignes), pct: SEUIL_DESACCORD_AB_PCT, minTotal: portee === 'global' ? MIN_DOSSIERS_GLOBAL : 1 },
  { critere: 'preuves_invalides', ...preuvesInvalides(lignes), pct: SEUIL_PREUVES_INVALIDES_PCT, minTotal: 1 },
];

const ouvreSur = (m: Mesure): boolean => depasse(m.n, m.total, m.pct, MIN_DOSSIERS_EN_CAUSE, m.minTotal) || depasse(m.n, m.total, SEUIL_EXTREME_PCT, MIN_DOSSIERS_EN_CAUSE);

function criteresDeClassification(lignes: LigneDecision[], portee: string): Declenchement[] {
  return mesures(lignes, portee).filter(ouvreSur)
    .map((m) => ({ portee, critere: m.critere, detail: `${m.critere} ${m.n}/${m.total} dossiers > ${m.pct} % ${fenetreTexte}` }));
}

// Au-dessus du seuil mais sous un plancher (portée globale seule). Alerte visible, aucune ouverture.
export function casIsoles(lignes: LigneDecision[]): string[] {
  return mesures(lignes, 'global').filter((m) => depasse(m.n, m.total, m.pct) && !ouvreSur(m))
    .map((m) => `${m.critere} ${m.n}/${m.total} dossiers : trop peu de cas (minimum ${MIN_DOSSIERS_EN_CAUSE}${m.minTotal > 1 ? ` sur ${m.minTotal}` : ''}), disjoncteur non ouvert`);
}

// Critères atteints, sans tenir compte de l'état actuel : globaux d'abord, puis par flux. `parFlux` : les lignes de chaque flux quand leur
// fenêtre diffère de la globale (réouverture d'un seul flux) ; absent, elles se déduisent de `lignes`.
export function evaluer(e: { lignes: LigneDecision[]; passages: PassageLu[]; parFlux?: Record<string, LigneDecision[]> }): Declenchement[] {
  const sorties = criteresDeClassification(e.lignes, 'global');
  if (echecsConsecutifs(e.passages)) {
    sorties.push({ portee: 'global', critere: 'echecs_classifieur', detail: `echecs_classifieur ${PASSAGES_ECHEC_CONSECUTIFS} passages de suite (API ou JSON invalide)` });
  }
  for (const flux of FLUX) {
    sorties.push(...criteresDeClassification(e.parFlux?.[flux] ?? e.lignes.filter((l) => fluxDeDecision({ route: l.route, codeMessage: l.codeMessage }) === flux), flux));
  }
  return sorties;
}

export interface Ouverture {
  flux: string[]; // flux qui passent à ouvert
  alerte: NouvelleAlerte;
}

// Transitions seulement : un flux déjà ouvert ne repasse pas par une alerte ; l'état est suivi au fil des critères (un critère global
// ouvre tout, les suivants n'ont plus rien à ouvrir).
export function planifier(declenchements: Declenchement[], etats: Record<string, EtatDisjoncteur>): Ouverture[] {
  const ouverts = new Set(FLUX.filter((f) => etats[f] === 'ouvert'));
  const sorties: Ouverture[] = [];
  for (const d of declenchements) {
    const cibles = (d.portee === 'global' ? FLUX : [d.portee]).filter((f) => !ouverts.has(f));
    if (cibles.length === 0) continue;
    for (const f of cibles) ouverts.add(f);
    sorties.push({ flux: cibles, alerte: { type: 'disjoncteur_ouvert', flux: d.portee === 'global' ? null : d.portee, detail: d.detail } });
  }
  return sorties;
}

export interface DepotDisjoncteur {
  decisionsDepuis(depuis: Date): Promise<LigneDecision[]>;
  passagesDepuis(depuis: Date): Promise<PassageLu[]>; // du plus récent au plus ancien
  etats(): Promise<Record<string, EtatDisjoncteur>>;
  derniereFermeture(flux: string | null): Promise<Date | null>; // null : réouverture globale seule ; un flux : la sienne ou la globale
  alerter(alerte: NouvelleAlerte): Promise<void>; // alerte seule, sans changement d'état (contrôle en échec)
  changer(flux: string[], etat: EtatDisjoncteur, alertes: NouvelleAlerte[]): Promise<void>; // une transaction : réglage et alerte
}

export type Criteres = 'classification' | 'tous';

// Calcul puis ouverture, une transaction par ouverture. Rend les ouvertures faites. `classification` : désaccord et preuves invalides
// seulement (aucune lecture des passages) ; `tous` : avec les passages consécutifs en échec.
export async function controlerDisjoncteur(
  depot: DepotDisjoncteur, maintenant: Date, criteres: Criteres = 'tous', signaler: (ligne: string) => void = () => {},
): Promise<Ouverture[]> {
  const fenetre = new Date(maintenant.getTime() - FENETRE_DISJONCTEUR_JOURS * JOUR_MS);
  const depuisDe = (fermeLe: Date | null): Date => (fermeLe !== null && fermeLe > fenetre ? fermeLe : fenetre);
  const depuis = depuisDe(await depot.derniereFermeture(null));
  const [lignes, passages, etats] = await Promise.all([
    depot.decisionsDepuis(depuis), criteres === 'tous' ? depot.passagesDepuis(depuis) : Promise.resolve([] as PassageLu[]), depot.etats(),
  ]);
  // Fenêtre propre à chaque flux : sa réouverture (ou la globale) ; la lecture n'est refaite que si elle diffère de la globale.
  const parFlux: Record<string, LigneDecision[]> = {};
  for (const flux of FLUX) {
    const depuisFlux = depuisDe(await depot.derniereFermeture(flux));
    const source = depuisFlux.getTime() === depuis.getTime() ? lignes : await depot.decisionsDepuis(depuisFlux);
    parFlux[flux] = source.filter((l) => fluxDeDecision({ route: l.route, codeMessage: l.codeMessage }) === flux);
  }
  for (const ligne of casIsoles(lignes)) signaler(ligne);
  const ouvertures = planifier(evaluer({ lignes, passages, parFlux }), etats);
  for (const o of ouvertures) await depot.changer(o.flux, 'ouvert', [o.alerte]);
  return ouvertures;
}

// Ouvre ce que les critères imposent ; jamais une exception remontée (le code de sortie du passage ne dépend pas du contrôle). Un contrôle
// en échec laisse le disjoncteur aveugle : il est écrit en alerte (`controle_en_echec`, code court, jamais le message brut) en plus de la
// ligne du résumé ; si l'écriture échoue elle aussi, seule la ligne du résumé et le journal en gardent la trace.
async function ouvrirSiNecessaire(
  depot: DepotDisjoncteur, maintenant: Date, criteres: Criteres, journal: (ligne: string) => void,
): Promise<{ lignes: string[]; ok: boolean }> {
  const lignes: string[] = [];
  let ok = true;
  try {
    const isole = (ligne: string): void => {
      const texte = `Alerte sans ouverture : ${ligne}`;
      journal(texte);
      lignes.push(texte);
    };
    for (const o of await controlerDisjoncteur(depot, maintenant, criteres, isole)) {
      const ligne = `Disjoncteur ouvert : ${o.alerte.flux ?? 'tous les flux'} (${o.alerte.detail})`;
      journal(ligne);
      lignes.push(ligne);
    }
  } catch (e) {
    ok = false;
    journal(`disjoncteur : contrôle en échec (${erreurCourte(e)})`);
    lignes.push('Disjoncteur : contrôle en échec');
    try {
      await depot.alerter({ type: 'controle_en_echec', flux: null, detail: `controle_disjoncteur_en_echec ${criteres} ${erreurCourte(e)}` });
    } catch (e2) {
      journal(`disjoncteur : alerte du contrôle en échec impossible (${erreurCourte(e2)})`);
    }
  }
  return { lignes, ok };
}

// Avant les envois dus du passage : les critères de classification sur les décisions qui viennent d'être écrites. Les passages en échec
// attendent la clôture (controlesDeFin). Rend les lignes du résumé GitHub et `ok` : faux si le contrôle a échoué, auquel cas l'appelant
// n'exécute PAS les envois dus (un contrôle de sûreté aveugle ne laisse rien partir ; les lignes restent dues pour le passage suivant).
export function controleAvantEnvoi(
  depot: DepotDisjoncteur, maintenant: Date, journal: (ligne: string) => void = console.log,
): Promise<{ lignes: string[]; ok: boolean }> {
  return ouvrirSiNecessaire(depot, maintenant, 'classification', journal);
}

// Fin de passage : tous les critères (jamais une exception remontée, voir ouvrirSiNecessaire), puis la diffusion des alertes en attente
// (jobs/actions.ts) quand l'e-mail est ouvert ; rend les lignes du résumé GitHub.
export async function controlesDeFin(
  depot: DepotDisjoncteur, diffuser: () => Promise<unknown>, maintenant: Date, journal: (ligne: string) => void = console.log,
): Promise<string[]> {
  const { lignes } = await ouvrirSiNecessaire(depot, maintenant, 'tous', journal);
  try {
    await diffuser();
  } catch (e) {
    journal(`alertes : diffusion en échec (${erreurCourte(e)})`);
  }
  return lignes;
}

export function depotDisjoncteurReel(db: Db): DepotDisjoncteur {
  return {
    async decisionsDepuis(depuis) {
      return (await requeteDecisionsDepuis(db, depuis)) as LigneDecision[];
    },
    async passagesDepuis(depuis) {
      return (await requetePassagesDepuis(db, depuis, PASSAGES_LUS)) as PassageLu[];
    },
    etats: () => lireEtatsDisjoncteur(db),
    async derniereFermeture(flux) {
      return (await requeteDerniereFermeture(db, flux))[0]?.creeLe ?? null;
    },
    async alerter(alerte) {
      await requeteEcrireAlerte(db, alerte);
    },
    changer: (flux, etat, alertes) => changerDisjoncteur(db, flux, etat, alertes),
  };
}

// --- CLI manuel ---

export interface Commande {
  action: 'ouvrir' | 'fermer';
  flux: string[];
  portee: string | null; // clé du flux, null pour tous
  accord: boolean;
}

// `--ouvrir 2` ou `--fermer 2 --accord-simon` ; N = numéro de flux, `precision` ou `tous` (global). Une réouverture sans accord est refusée.
export function lireCommande(argv: string[]): Commande {
  const valeur = (nom: string): string | null => {
    const i = argv.indexOf(nom);
    return i >= 0 ? argv[i + 1] ?? '' : argv.find((a) => a.startsWith(`${nom}=`))?.slice(nom.length + 1) ?? null;
  };
  const ouvrirV = valeur('--ouvrir');
  const fermerV = valeur('--fermer');
  if ((ouvrirV === null) === (fermerV === null)) throw new Error('usage : --ouvrir N|precision|tous, ou --fermer N|precision|tous --accord-simon');
  const cible = (ouvrirV ?? fermerV)!;
  const portee = cible === 'tous' ? null : /^[1-9]\d*$/.test(cible) ? `flux_${cible}` : cible;
  if (portee !== null && !FLUX.includes(portee)) throw new Error('usage : flux inconnu');
  const accord = argv.includes('--accord-simon');
  if (fermerV !== null && !accord) throw new Error('usage : la réouverture exige l\'accord explicite de Simon (--accord-simon)');
  return { action: ouvrirV !== null ? 'ouvrir' : 'fermer', flux: portee === null ? [...FLUX] : [portee], portee, accord };
}

// Journalise et applique ; les flux déjà dans l'état voulu sont laissés (aucune alerte pour rien). Rend les flux changés.
export async function appliquerCommande(depot: DepotDisjoncteur, c: Commande): Promise<string[]> {
  const etats = await depot.etats();
  const voulu: EtatDisjoncteur = c.action === 'ouvrir' ? 'ouvert' : 'ferme';
  const flux = c.flux.filter((f) => etats[f] !== voulu);
  if (flux.length === 0) return [];
  const alerte: NouvelleAlerte = c.action === 'ouvrir'
    ? { type: 'disjoncteur_ouvert_manuel', flux: c.portee, detail: `ouverture manuelle (${flux.length} flux)` }
    : { type: 'disjoncteur_ferme', flux: c.portee, detail: `reouverture avec accord explicite de Simon (${flux.length} flux)` };
  await depot.changer(flux, voulu, [alerte]);
  return flux;
}

async function main(argv: string[]): Promise<number> {
  const commande = lireCommande(argv);
  if (!process.env.DATABASE_URL?.trim()) throw new Error('variables manquantes : DATABASE_URL');
  const base = ouvrir(process.env.DATABASE_URL);
  try {
    await exigerTables(base.sql, ['alertes', 'parametres']);
    const changes = await appliquerCommande(depotDisjoncteurReel(base.db), commande);
    const ligne = changes.length === 0 ? 'aucun changement (déjà dans l\'état voulu)'
      : `disjoncteur ${commande.action === 'ouvrir' ? 'ouvert' : 'refermé'} : ${changes.join(', ')}`;
    console.log(ligne);
    ecrireResume(`## Disjoncteur\n\n${ligne}\n`);
    if (changes.length > 0) {
      try {
        const d = diffusionReelle(base.db, accesDiffusion(process.env));
        console.log(`alertes : ${await diffuserAlertes(d.depot, d.outils)}`);
      } catch (e) {
        console.error(`alertes : diffusion en échec (${erreurCourte(e)})`); // l'alerte reste dans le journal
      }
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
      const notre = e instanceof Error && /^(usage|variables manquantes|tables absentes)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}
