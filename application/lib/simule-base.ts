// Lecture de l'onglet « Simulé » de Demandes (lot L3, puis lot 0 du plan d'autonomie) : base seule, aucun appel externe, aucune écriture. Vue NON exclusive : une
// demande y figure en plus de son onglet (groupeEnBase, GroupeDemandes et les comptes des quatre onglets n'en savent rien). Concordance sur base :
// lib/simule-base.spec.ts (le compte de l'onglet est une requête SQL indépendante).
//
// Portée : toutes les demandes qui ne sont pas des e-mails ignorés (exclueEnBase) et qui ont au moins une décision du routeur (lue ou simulée).
// Parcours d'une demande (parcoursEnBase) : TOUS ses rangs simulés (table `simulations`), conversation par conversation (ordre de leur première décision), UNE SEULE
// version de l'ombre par demande (celle de sa simulation la plus récente : un rang chaîné ne se lit jamais avec un rang d'une autre version) ; une conversation qui n'a
// de lignes qu'à une autre version est un trou (« non mesurable »), jamais un repli. Un rang par (conversation, rang) : la ligne la plus récente, ENSUITE le masque du rang 1 sans réponse (comme store/revue-simulations.ts lireCartes, sauf la décision
// élargie `fil_humain` + `exception`). Une conversation sans simulation visible prend sa dernière décision qui a vraiment lu le message (motif ni `fil_humain`,
// ni `lecture_impossible`) comme étape 1 (repli PAR conversation, jamais par demande) ; une conversation qui n'a que `fil_humain` n'a aucune étape : un trou.
// `rangs` : rangs vus au calcul (plafonnés à RANG_MAX) ; `suite` : une reprise (décision `fil_humain` sans simulation, ou message de la cliente) postérieure à la
// dernière simulation, mêmes conditions que `asimuler` (store/ombre-humain.ts). Le JSON ne porte ni identifiant ni date : le `group by 1` reste valide.
// Chaque étape porte trois faits de mesure (lot 3, tranche 1) : rang calculé dans l'état du précédent (`etat_simule` posé), fait modifiable non daté (`faits_non_dates`, null =
// non daté) et dernier écart de jugement (`concordances`, null = non jugé). Tranche 3c : l'étape du routeur (`etape`), lue seulement pour un choix du moteur (simule.ts moteurLu). Lecture lue ensuite par lireParcours (lib/simule.ts, premier défaut). Codes seulement, aucun texte de cliente.
import { and, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { dossiers } from '../../store/schema.ts';
import { MOTIFS_SANS_LECTURE } from '../../store/dernier-auteur.ts';
import { PAR_PAGE, conditionSujet, dateDemandeEnBase, exclueEnBase, routeurSql, sourceDateEnBase, sujetEnBase } from './demandes-base.ts';
import type { SourceDate } from './demandes-base.ts';
import { cartesAVerifier, semaineIso } from '../../store/mesure-juge.ts';
import type { CarteAVerifier } from '../../store/mesure-juge.ts';
import { versionJugeCourante, versionsCourantes } from '../../store/mesure-simulations.ts';
import { lireLignesMesure } from '../../store/revue-simulations.ts';
import type { Cible } from '../../store/revue-simulations.ts';
import { bilanParcours, lireParcours, parcoursLu } from './simule.ts';
import type { BilanParcours, LectureParcours } from './simule.ts';

const enDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));
// Une décision appartient à la demande par son dossier, ou, si elle n'en a pas (passages du 10/11 d'avant la création des dossiers : 51 décisions orphelines,
// dont 10 sur des fils rattachés depuis), par un fil de la demande. La page du dossier lit déjà les cartes par fil (store/revue-simulations.ts lireCartes) ;
// sans cela l'onglet disait « pas encore simulée » une demande que sa page montrait lue et simulée (diagnostic du 2026-11-16).
export const deLaDemande = (x: string): string =>
  `("${x}"."dossier_id" = "dossiers"."id" or ("${x}"."dossier_id" is null and "${x}"."fil_id" in (select "dfx"."fil_id" from "dossiers_fils" "dfx" where "dfx"."dossier_id" = "dossiers"."id")))`;
const motifsSansLecture = ['fil_humain', ...MOTIFS_SANS_LECTURE].map((m) => `'${m}'`).join(', ');

// Écart du dernier jugement de l'étape. Une étape que le juge v2 dit GRAVE n'est jamais « concordante » : même règle que la carte (lib/simulation-carte.ts,
// « répondu autrement »), sinon la ligne de l'onglet dirait « traitée seule de bout en bout » sur une étape que la page de la demande donne à vérifier.
const ECART_JUGE = (x: string): string => `case when "${x}"."gravite" = 'divergence_grave' and "${x}"."ecart" = 'concordant' then 'autre_reponse' else "${x}"."ecart" end`;

// Faits du Suivi du service (lot S1, lib/suivi-base.ts) : ajoutés à chaque étape seulement quand `suivi` est vrai, sous la clé `suivi` (date de rattachement,
// dernier jugement, avis, effets réels) ; lireParcours les ignore. Sans `suivi`, la requête est EXACTEMENT celle d'avant (le `group by 1` des comptes reste valide).
const AVIS_SQL = (col: string, id: string): string =>
  `'juste', (select count(*) from "avis_simulations" "avj" where "avj"."${col}" = ${id} and "avj"."verdict" = 'juste'), 'corriger', (select count(*) from "avis_simulations" "avc" where "avc"."${col}" = ${id} and "avc"."verdict" = 'a_corriger')`;
const JUGE_SQL = (col: string, id: string): string =>
  `'juge', (select jsonb_build_object('gravite', "cg"."gravite", 'cause', "cg"."cause_gravite", 'processus', "cg"."processus_equipe") from "concordances" "cg" where "cg"."${col}" = ${id} order by "cg"."juge_le" desc, "cg"."id" desc limit 1)`;
const SUIVI_SIMULATION = `, 'suivi', jsonb_build_object('le', coalesce("sm"."message_le", "dsm"."decide_le"), ${JUGE_SQL('simulation_id', '"sm"."id"')}, ${AVIS_SQL('simulation_id', '"sm"."id"')})`;
const SUIVI_DECISION = `, 'suivi', jsonb_build_object('le', "dl"."decide_le", 'passage', (select "pm"."mode" from "passages" "pm" where "pm"."id" = "dl"."passage_id"),
       ${JUGE_SQL('decision_id', '"dl"."id"')}, ${AVIS_SQL('decision_id', '"dl"."id"')},
       'envois', coalesce((select jsonb_agg("ev"."statut") from "envois" "ev" where "ev"."decision_id" = "dl"."id"), '[]'::jsonb),
       'tickets', coalesce((select jsonb_agg("tv"."statut") from "tickets" "tv" where "tv"."decision_id" = "dl"."id"), '[]'::jsonb),
       'gestes', coalesce((select jsonb_agg("gv"."etat") from "gestes" "gv" where "gv"."decision_id" = "dl"."id"), '[]'::jsonb))`;

const parcoursSql = (suivi: boolean): string => `(with
 "fl" as (select "dr"."fil_id", row_number() over (order by min("dr"."decide_le"), "dr"."fil_id") as "f"
   from "decisions" "dr" where ${deLaDemande('dr')} and ${routeurSql('dr')} group by "dr"."fil_id"),
 "vd" as (select "sv0"."version_ombre" as "v" from "simulations" "sv0" join "decisions" "dv0" on "dv0"."id" = "sv0"."decision_id" where ${deLaDemande('dv0')}
   order by "sv0"."calcule_le" desc, "sv0"."id" desc limit 1),
 "sk" as (select distinct on ("sm"."fil_id", "sm"."rang") "sm"."fil_id", "sm"."rang", "sm"."rangs_du_fil", "sm"."calcule_le", "sm"."message_le", "sm"."reponse_equipe_le",
     ("sm"."rang" = 1 and "sm"."reponse_equipe_le" is null and not ("dsm"."motif" = 'fil_humain' and "dsm"."route" = 'exception')) as "masquee",
     jsonb_build_object('source', 'simulation', 'route', "sm"."route", 'aujourdhui', "sm"."route_aujourdhui", 'motif', "sm"."motif", 'regle', "sm"."regle", 'code', "sm"."code_message", 'actions', "sm"."actions",
       'chaine', ("sm"."etat_simule" is not null), 'faitsNonDates', coalesce("sm"."faits_non_dates", true), 'etape', "sm"."etape",
       'ecart', (select ${ECART_JUGE('cs')} from "concordances" "cs" where "cs"."simulation_id" = "sm"."id" order by "cs"."juge_le" desc, "cs"."id" desc limit 1)${suivi ? SUIVI_SIMULATION : ''}) as "d"
   from "simulations" "sm" join "decisions" "dsm" on "dsm"."id" = "sm"."decision_id"
   where ${deLaDemande('dsm')} and "sm"."version_ombre" = (select "v" from "vd")
   order by "sm"."fil_id", "sm"."rang", "sm"."calcule_le" desc, "sm"."id" desc),
 "sv" as (select * from "sk" where not "sk"."masquee"),
 "lu" as (select distinct on ("dl"."fil_id") "dl"."fil_id", "dl"."decide_le",
     jsonb_build_object('source', 'decision', 'route', "dl"."route", 'aujourdhui', "dl"."route_aujourdhui", 'motif', "dl"."motif", 'regle', "dl"."regle", 'code', "dl"."code_message", 'actions', "dl"."actions",
       'chaine', true, 'faitsNonDates', false,
       'ecart', (select ${ECART_JUGE('cd')} from "concordances" "cd" where "cd"."decision_id" = "dl"."id" order by "cd"."juge_le" desc, "cd"."id" desc limit 1)${suivi ? SUIVI_DECISION : ''}) as "d"
   from "decisions" "dl" where ${deLaDemande('dl')} and ${routeurSql('dl')} and "dl"."motif" not in (${motifsSansLecture})
     and "dl"."fil_id" not in (select "sv"."fil_id" from "sv")
     and not (exists (select 1 from "simulations" "sz" where "sz"."fil_id" = "dl"."fil_id" and "sz"."version_ombre" <> (select "v" from "vd"))
       and not exists (select 1 from "simulations" "sy" where "sy"."fil_id" = "dl"."fil_id" and "sy"."version_ombre" = (select "v" from "vd")))
   order by "dl"."fil_id", "dl"."decide_le" desc, "dl"."id" desc),
 "et" as (select "fil_id", "rang", "d" from "sv" union all select "fil_id", 1, "d" from "lu"),
 "vu" as (select "fil_id", max("calcule_le") as "le" from "sv" group by "fil_id" union all select "fil_id", "decide_le" from "lu")
select jsonb_build_object(
 'etapes', coalesce((select jsonb_agg(jsonb_build_object('fil', "fl"."f", 'rang', "et"."rang", 'decision', "et"."d") order by "fl"."f", "et"."rang")
   from "et" join "fl" on "fl"."fil_id" = "et"."fil_id"), '[]'::jsonb),
 'fils', coalesce((select jsonb_agg(jsonb_build_object('fil', "fl"."f",
   'rangs', coalesce((select max("sv"."rangs_du_fil") from "sv" where "sv"."fil_id" = "fl"."fil_id"), 1),
   'suite', exists (select 1 from "decisions" "dh" where "dh"."fil_id" = "fl"."fil_id" and ${deLaDemande('dh')} and ${routeurSql('dh')} and "dh"."motif" = 'fil_humain'
       and not exists (select 1 from "simulations" "sx" where "sx"."decision_id" = "dh"."id")
       and "dh"."decide_le" > coalesce((select max("vu"."le") from "vu" where "vu"."fil_id" = "fl"."fil_id"), '-infinity'::timestamptz))
     or exists (select 1 from "sv" join "fils" "fo" on "fo"."id" = "sv"."fil_id" where "sv"."fil_id" = "fl"."fil_id" and "sv"."rang" > 1
       and "sv"."reponse_equipe_le" is null and "fo"."dernier_message_le" > coalesce("sv"."message_le", "sv"."calcule_le"))
 ) order by "fl"."f") from "fl"), '[]'::jsonb)))`;
export const parcoursEnBase = sql.raw(parcoursSql(false)) as SQL<unknown>;
export const parcoursSuiviEnBase = sql.raw(parcoursSql(true)) as SQL<unknown>;

export const simuleeEnBase = sql<boolean>`(not ${exclueEnBase} and exists (select 1 from "decisions" "dpo" where ${sql.raw(deLaDemande('dpo'))} and ${sql.raw(routeurSql('dpo'))}))`;

// Comptes de l'onglet : une requête groupée (jamais une ligne par demande), la lecture se fait ensuite sur les quelques parcours distincts.
export async function lireBilanSimule(db: Pick<Db, 'select'>, sujet: string | null): Promise<BilanParcours> {
  const l = await db.select({ p: parcoursEnBase, n: sql<number>`count(*)`.mapWith(Number) }).from(dossiers)
    .where(and(simuleeEnBase, conditionSujet(sujet))).groupBy(sql`1`);
  return bilanParcours(l.map((x) => ({ p: lireParcours(parcoursLu(x.p)), n: x.n })));
}

// Premiers arrêts (H12 e, lot J3) : pour chaque demande dont le parcours s'arrête, la clé [motif, règle] de l'étape d'arrêt ; même requête groupée que
// lireBilanSimule (les identifiants des demandes de chaque parcours), toutes les demandes. Rendu par demande : la page Mise en service ne compte ensuite
// que les demandes retenues par le site, à la version courante (store/mesure-juge.ts sortiesException), jamais plus que « Demandes retenues ».
export async function lirePremiersArrets(db: Pick<Db, 'select'>): Promise<Map<number, string>> {
  const l = await db.select({ p: parcoursEnBase, ids: sql<number[]>`array_agg(${dossiers.id} order by ${dossiers.id})` }).from(dossiers).where(simuleeEnBase).groupBy(sql`1`);
  const m = new Map<number, string>();
  for (const x of l) {
    const p = lireParcours(parcoursLu(x.p));
    if (p.issue !== 'arrete' || p.derniere === null || p.derniere.regle === undefined) continue;
    const k = JSON.stringify([p.derniere.motif, p.derniere.regle]);
    for (const id of x.ids) m.set(Number(id), k);
  }
  return m;
}

export interface LigneSimulee {
  id: number;
  client: string | null; // empreinte du demandeur, jamais l'adresse : sert au nom de la cliente, comme dans les autres onglets
  commande: string | null;
  sujet: string | null;
  recuLe: Date;
  recuSource: SourceDate;
  parcours: LectureParcours;
}

// Filtre « À vérifier » (JUGE-A-VERIFIER) : les cibles des cartes à vérifier de la semaine (store/mesure-juge.ts cartesAVerifier : graves soupçonnées sans avis et cinq
// cartes tirées par empreinte de la clé et de la semaine), lues sur les mêmes lignes que la page Mise en service. Une seule source : ni hachage ni semaine en SQL.
export async function lireCartesAVerifier(db: Pick<Db, 'select'>, maintenant: Date): Promise<CarteAVerifier[]> {
  const lignes = await lireLignesMesure(db);
  return cartesAVerifier(lignes, versionsCourantes(lignes), versionJugeCourante(lignes), semaineIso(maintenant));
}
// Page d'une demande : la même liste, gardée 2 minutes par instance (la lecture des lignes de mesure prend 0,2 à 0,6 s, à chaque ouverture sinon).
// Un avis donné l'oublie (lib/avis-action.ts) ; une lecture en échec n'est jamais gardée ; la semaine qui change la relit.
const GARDE_CARTES_MS = 120_000;
let cartesGardees: { le: number; semaine: string; cartes: Promise<CarteAVerifier[]> } | null = null;
export function lireCartesAVerifierGardees(db: Pick<Db, 'select'>, maintenant: Date): Promise<CarteAVerifier[]> {
  const semaine = semaineIso(maintenant);
  const g = cartesGardees;
  if (g !== null && g.semaine === semaine && maintenant.getTime() - g.le < GARDE_CARTES_MS) return g.cartes;
  const cartes = lireCartesAVerifier(db, maintenant);
  const garde = { le: maintenant.getTime(), semaine, cartes };
  cartesGardees = garde;
  cartes.catch(() => { if (cartesGardees === garde) cartesGardees = null; });
  return cartes;
}
export function oublierCartesAVerifier(): void {
  cartesGardees = null;
}
export async function lireCiblesAVerifier(db: Pick<Db, 'select'>, maintenant: Date): Promise<Cible[]> {
  return (await lireCartesAVerifier(db, maintenant)).map((c) => c.cible);
}

// Une demande est listée quand l'une de ses étapes (simulation ou décision, rattachée comme partout par deLaDemande) est une des cibles. Liste vide : aucune demande
// (jamais toute la liste). Les identifiants sont des entiers lus en base, écrits en littéral : aucun texte libre ne passe.
export function conditionCibles(cibles: readonly Cible[]): SQL {
  const ids = (genre: Cible['genre']): string => `array[${cibles.filter((c) => c.genre === genre && Number.isSafeInteger(c.id)).map((c) => c.id).join(',')}]::int[]`;
  if (cibles.length === 0) return sql`false`;
  return sql.raw(`(exists (select 1 from "simulations" "fvs" join "decisions" "fvd" on "fvd"."id" = "fvs"."decision_id" where "fvs"."id" = any(${ids('simulation')}) and ${deLaDemande('fvd')})
    or exists (select 1 from "decisions" "fvx" where "fvx"."id" = any(${ids('decision')}) and ${deLaDemande('fvx')}))`);
}

// Une page de l'onglet, les plus récentes d'abord (la date de la demande, comme les autres onglets). `cibles` : le filtre « À vérifier ».
// Liste de l'onglet Simulé telle que la page la lit : avec le filtre « À vérifier », les cibles viennent de la mesure du juge (une seule source) et sont
// TOUJOURS passées à la lecture ; sans lui, toute la liste (JUGE-A-VERIFIER, câblage testé sur base par simule-verifier.spec.ts).
export async function lireSimuleesDeLaVue(db: Pick<Db, 'select'>, sujet: string | null, page: number, verifier: boolean, maintenant: Date): Promise<{ lignes: LigneSimulee[]; suivante: boolean }> {
  if (!verifier) return lireLignesSimulees(db, sujet, page);
  return lireLignesSimulees(db, sujet, page, { cibles: await lireCiblesAVerifier(db, maintenant) });
}

export async function lireLignesSimulees(db: Pick<Db, 'select'>, sujet: string | null, page: number, options: { cibles?: readonly Cible[] } = {}): Promise<{ lignes: LigneSimulee[]; suivante: boolean }> {
  const l = await db.select({ id: dossiers.id, client: dossiers.demandeurHache, commande: dossiers.commande, sujet: sujetEnBase, recuLe: dateDemandeEnBase.mapWith(enDate), recuSource: sourceDateEnBase, p: parcoursEnBase })
    .from(dossiers).where(and(simuleeEnBase, conditionSujet(sujet), options.cibles === undefined ? undefined : conditionCibles(options.cibles)))
    .orderBy(sql`${dateDemandeEnBase} desc`, sql`${dossiers.id} desc`).limit(PAR_PAGE + 1).offset((page - 1) * PAR_PAGE);
  return {
    lignes: l.slice(0, PAR_PAGE).map((x) => ({ id: x.id, client: x.client, commande: x.commande, sujet: x.sujet, recuLe: x.recuLe, recuSource: x.recuSource, parcours: lireParcours(parcoursLu(x.p)) })),
    suivante: l.length > PAR_PAGE,
  };
}
