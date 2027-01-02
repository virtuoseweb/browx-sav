// Lecture de la liste des demandes de l'équipe (lot U4, docs/ux-equipe.md §3.2) : base seule, aucun appel externe. Le groupe (À vous de
// répondre, En attente de la cliente, Traitées par le service, Réglées, Autres demandes) et le sujet sont des colonnes SQL calculées, pour filtrer et compter AVANT la pagination ; la page
// d'une demande lit son groupe par la même expression (faitsDeLaDemande) : une seule définition.
//
// Priorité du groupe (la première qui s'applique) :
//   1. À vous de répondre : un envoi d'issue inconnue ; ou une décision « à vous » du jour sans suite ni marque (la même condition que l'écran
//      Aujourd'hui et que /exceptions : conditionsFile avec exception, et exceptionNonTraitee de store/tableau.ts), sauf si l'équipe a répondu
//      dans Gmail sur le fil de cette décision (lot E1, repondueDansGmailEnBase : la demande reste dans /exceptions jusqu'au geste, mais attend la
//      cliente) ;
//   2. Réglées : demande close (clos_le, ou sans message depuis 30 jours et sans réclamation Futurlog ouverte, la règle d'estClos), ou dont la dernière décision
//      a été marquée « C'est réglé » sans rien de nouveau depuis. Un message arrivé après la clôture l'en fait sortir (REGLEES-JUSTES-1222) : de la cliente,
//      « À vous de répondre » ; de nous, « En attente de la cliente » ;
//   3. À vous de répondre : un fil pris par « Je m'en occupe » (fils.etat HUMAIN et dernier geste du journal `main_prise`, comme etatsMain), OU
//      une réponse prévue qui n'a pas de suite (lot R1, reponsePrevueEnAttente : la dernière décision du routeur a route_aujourdhui hors
//      exception/aucune_action, donc une réponse est attendue ; en mode envoi la ligne envois `planifie` naît dans le même passage que la décision,
//      jobs/passage.ts apresDecision -> jobs/actions.ts planifier, et compte comme reponseDepuis ; en ombre ou brouillon rien ne part), tant
//      qu'aucune réponse n'est partie, prévue ou tapée dans Gmail depuis le dernier message lu (une réponse de l'équipe, d'où qu'elle parte, met
//      la demande en attente de la cliente ; un envoi annulé ou en échec n'en est pas une) ; un fil HUMAIN parce que l'équipe a répondu dans Gmail
//      n'attend rien d'elle tant que la cliente n'a pas récrit ; le mode du flux n'est jamais lu ici ;
//   4. Traitées par le service : une réponse type ou une réclamation Futurlog que le service a envoyée ou ouverte, ou que le routeur avait choisie
//      (la dernière décision du routeur a route_aujourdhui hors exception/aucune_action, ce qui n'arrive ici que si quelqu'un a répondu depuis), ou
//      que l'ombre de la demande aurait choisie avant la réponse de l'équipe (la ligne d'ombre de la dernière décision du routeur, même règle) ;
//      une ombre qui « la laisserait à l'équipe » n'en fait pas une demande traitée : elle tombe à la règle 5 ;
//   5. En attente de la cliente : une réponse est partie, prévue ou tapée dans Gmail depuis son dernier message (reponseDepuis, repondueDansGmail),
//      sans traitement du service ci-dessus ;
//   6. Autres demandes : ce qu'aucune règle ne prend (aucune suite à donner : notification, message sans demande). Jamais caché : l'onglet
//      s'affiche dès qu'il n'est pas vide.
// Les e-mails ignorés (toutes les décisions de la demande sont des exclusions du routeur : publicité, robots, notifications) ne sont ni listés ni
// comptés ; leur page reste ouverte (faitsDeLaDemande les signale, l'administration les lit).
// « À vous de répondre » est la référence de tout l'outil (contre-revue U4) : aVousDeRepondreEnBase (SQL), groupeDemande (fonction, même ordre),
// compterAVousDeRepondre (le compte « Voir les N » de l'accueil). Concordance sur base : lib/demandes-base.spec.ts.
// Ces fonctions ne lisent que des identifiants, des codes et des dates ; aucun texte de cliente.
import { and, asc, desc, eq, inArray, like, not, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { closEnSql, reclamationOuverteDe } from '../../store/dossiers.ts';
import { dossiersEnAttente } from '../../store/attentes.ts';
import type { DossierEnAttente } from '../../store/attentes.ts';
import { CLE_MAIN_PRISE, CLE_MAIN_RENDUE, empreinteFil } from '../../store/reglages.ts';
import { MOTIFS_SANS_LECTURE, PREFIXE_MESSAGE_SANS_LECTURE } from '../../store/dernier-auteur.ts';
import { lireOmbreDesDossiers, ombreDuDossierSql } from '../../store/ombre-humain.ts';
import type { OmbreLue } from '../../store/ombre-humain.ts';
import { decisions, dossiers, envois, envoisManuels, exceptionsTraitees, tickets } from '../../store/schema.ts';
import type { CodeAction } from '../../core/route/types.ts';
import { MESSAGES_ATTENTE } from '../../core/route/types.ts';
import { MOTIF_VERSION_REJEU, PREFIXES_EXECUTEUR, SANS_FILTRE, conditionsFile, decisionDeLExecuteur, exceptionNonTraitee, marqueEnBase } from '../../store/tableau.ts';
import { FAMILLE_INTENTION, INTENTIONS_PRECISES, INTENTION_DU_FORMULAIRE } from '../../store/categories.ts';
import type { DecisionLue } from '../../store/categories.ts';
import { lireSousCategoriesDeDossiers } from '../../store/sous-categories-lues.ts';
import type { SousCategorieLue } from '../../store/sous-categories-lues.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';
import { SUJETS } from './vocabulaire-equipe.ts';
import { FLUX_SUJET, INTENTIONS_AUTRE, MOTIF_LECTURE_EN_PANNE, SUJET_AUTRE_CLE, SUJET_QUESTION } from './demandes.ts';
import { clientesRetenues } from './demandes-clientes.ts';
import type { Tri } from './demandes-clientes.ts';
import { COMPTES_VIDES, GROUPES_NON_REGLES, SEUILS_NON_REGLEES, STATUT_DE_GROUPE } from './demandes-etat.ts';
import type { ComptesEtat, FiltresDemandes, SeuilNonReglees } from './demandes-etat.ts';

export const PAR_PAGE = 50;

const horsRejeu = not(like(decisions.versionRouteur, MOTIF_VERSION_REJEU));
// La demande de la requête englobante, écrite en entier : en colonne d'une requête sur une seule table, drizzle écrirait `"id"`, qui dans une
// sous-requête se lie à la table la plus proche (« fils », « decisions »). Garde : lib/demandes.spec.ts.
const DOSSIER = sql.raw('"dossiers"."id"');
const litteral = (v: string): SQL => sql.raw(`'${v.replace(/'/g, "''")}'`); // constantes du code seulement, jamais une valeur reçue
const texte = (v: string): string => `'${v.replace(/'/g, "''")}'`;
// Décision du routeur (alias donné) : hors rejeu et pas une décision de l'exécuteur des envois (store/tableau.ts, decisionDeLExecuteur).
export const routeurSql = (a: string): string =>
  `"${a}"."version_routeur" not like ${texte(MOTIF_VERSION_REJEU)} and "${a}"."message_gmail" !~ '^(${PREFIXES_EXECUTEUR.join('|')}):'`;

// E-mail ignoré : la demande a des décisions (hors rejeu) et ce sont toutes des exclusions du routeur (motif `exclusion_<x>`, store/categories.ts).
export const exclueEnBase = sql.raw(`(exists (select 1 from "decisions" "dxa" where "dxa"."dossier_id" = "dossiers"."id" and "dxa"."version_routeur" not like ${texte(MOTIF_VERSION_REJEU)})
  and not exists (select 1 from "decisions" "dxb" where "dxb"."dossier_id" = "dossiers"."id" and "dxb"."version_routeur" not like ${texte(MOTIF_VERSION_REJEU)}
    and "dxb"."motif" not like 'exclusion\\_%'))`) as SQL<boolean>;

// Date du dernier message de la cliente : la décision du routeur la plus récente (l'heure où le service l'a lu ; la base ne garde pas l'heure
// de réception Gmail). Sans décision du routeur : la date de la demande.
const RECU_LE_SQL = `coalesce((select max("dmx"."decide_le") from "decisions" "dmx" where "dmx"."dossier_id" = "dossiers"."id" and ${routeurSql('dmx')}), "dossiers"."maj_le")`;
export const recuLeEnBase = sql.raw(RECU_LE_SQL) as SQL<Date>;

// Date du dernier message de la cliente, lue chez Gmail (lot « Demandes justes ») : `fils.dernier_message_le` du fil de la DERNIÈRE décision du routeur de la
// demande (celle qui a lu son dernier message : sur une demande à plusieurs fils, la date d'un fil plus ancien ne se fait jamais passer pour celle du dernier
// message), si le dernier message de ce fil est de la cliente (`dernier_auteur` = 'cliente') et si son auteur a été relevé APRÈS cette décision (sinon elle a pu
// réécrire depuis : la date Gmail serait plus vieille que la lecture). null sinon. Jamais l'heure de lecture.
// Réunion du 21/12, suite (2026-12-22) : la conversation continue dans une demande plus récente (un message après la clôture en ouvre une autre sur le même fil) : la
// demande close ne prend ni la date ni le « Non lu » du nouveau message, qui appartiennent à l'autre.
const continueAilleursSql = (fil: string) => `("dossiers"."clos_le" is not null and exists (select 1 from "dossiers_fils" "dfs" where "dfs"."fil_id" = ${fil} and "dfs"."dossier_id" > "dossiers"."id"))`;
const dateMessageClienteSql = `(select "fc"."dernier_message_le" from "decisions" "dc" join "fils" "fc" on "fc"."id" = "dc"."fil_id"
  where "dc"."id" = (select "dl"."id" from "decisions" "dl" where "dl"."dossier_id" = "dossiers"."id" and ${routeurSql('dl')} order by "dl"."decide_le" desc, "dl"."id" desc limit 1)
    and "fc"."dernier_auteur" = 'cliente' and "fc"."dernier_message_le" is not null and "fc"."dernier_auteur_releve_le" >= "dc"."decide_le"
    and not ${continueAilleursSql('"fc"."id"')})`;
export const dateMessageClienteEnBase = sql.raw(dateMessageClienteSql) as SQL<Date | null>;
// La date que montrent la liste, la vue par cliente, la page de la demande et l'accueil, et sur laquelle on trie : la date Gmail quand elle est connue,
// sinon l'heure de lecture du service (recuLeEnBase). `sourceDateEnBase` dit laquelle des deux : une date ne se fait jamais passer pour l'autre.
export type SourceDate = 'gmail' | 'lecture';
export const dateDemandeEnBase = sql.raw(`coalesce(${dateMessageClienteSql}, ${RECU_LE_SQL})`) as SQL<Date>;
export const sourceDateEnBase = sql.raw(`(case when ${dateMessageClienteSql} is not null then 'gmail' else 'lecture' end)`) as SQL<SourceDate>;

// A-CONFIRMER-1225 (Simon, 2026-12-25 : « parfois à vous de répondre indique quelque chose alors qu'il n'y a rien à répondre dans le fil », « dans à confirmer devrait se
// retrouver les choses que le système n'a pas pu faire ») : « À vous de répondre » veut dire que la CLIENTE attend une réponse. Mesure du même jour, sur 37 : le service
// avait déjà répondu dans 14 (il restait un geste), l'équipe dans 4, et 3 n'étaient qu'un merci.
//   - un geste : la réponse du service est partie et annonce une suite, ou Futurlog a écrit par e-mail. La cliente n'attend pas de réponse : groupe « À confirmer » ;
//   - un merci seul : rien à répondre, quel que soit le réglage de clôture (qui décide, lui, de ce que fait le moteur).
export const MOTIFS_GESTE = ['reponse_attente_suite_equipe', 'mail_futurlog_a_lire'] as const;
export const MOTIFS_MERCI = ['remerciement_apres_reponse', 'suite_remerciement'] as const;
const listeMotifs = (m: readonly string[]): SQL => sql.join(m.map(litteral), sql`, `);
const exceptionOuverte = (motifs: SQL): SQL<boolean> =>
  sql<boolean>`exists (select 1 from ${decisions} where ${decisions.dossierId} = ${DOSSIER} and ${conditionsFile({ ...SANS_FILTRE, exception: true })} and ${motifs} and ${exceptionNonTraitee})`;
// Un merci lu plus tard dans la MÊME conversation solde ses messages d'avant : ces motifs ne naissent que si chaque message depuis notre réponse est un merci (core/route.ts
// merciApresReponse, lecture de la suite). Jamais ceux d'une autre conversation de la demande : une question restée sans réponse ailleurs attend toujours.
const mercisApres = sql`exists (select 1 from "decisions" "dmc" where "dmc"."fil_id" = ${decisions.filId} and "dmc"."dossier_id" = ${DOSSIER} and "dmc"."motif" in (${listeMotifs(MOTIFS_MERCI)})
  and "dmc"."decide_le" >= ${decisions.decideLe} and ${sql.raw(routeurSql('dmc'))})`;
// Une décision « à vous » en attente sur la demande : la cliente attend une réponse.
export const exceptionEnAttenteEnBase = exceptionOuverte(sql`${decisions.motif} not in (${listeMotifs([...MOTIFS_GESTE, ...MOTIFS_MERCI])}) and not ${mercisApres}`);
export const gesteEnAttenteEnBase = exceptionOuverte(sql`${decisions.motif} in (${listeMotifs(MOTIFS_GESTE)})`);

// Close : la règle d'estClos (store/dossiers.ts closEnSql) : clos_le posé, ou 30 jours sans activité SANS réclamation Futurlog ouverte (G13,
// ATTENTE-FUTURLOG-TICKET-CLOTURE : une demande qui attend Futurlog n'est jamais « Réglée » par la durée).
export const closeEnBase = (maintenant: Date): SQL => closEnSql(maintenant);

// La dernière décision (hors rejeu) de la demande est marquée « C'est réglé » (store/tableau.ts, marqueEnBase : une marque postérieure à elle).
export const derniereMarqueeEnBase = sql<boolean>`exists (select 1 from ${decisions} where ${decisions.dossierId} = ${DOSSIER} and ${horsRejeu} and ${marqueEnBase}
  and not exists (select 1 from "decisions" "d2" where "d2"."dossier_id" = ${DOSSIER} and "d2"."version_routeur" not like ${MOTIF_VERSION_REJEU}
    and ("d2"."decide_le", "d2"."id") > (${decisions.decideLe}, ${decisions.id})))`;

// REGLEES-JUSTES-1222 (Brow.X, 2026-12-22 : « pourquoi je vois réglés alors que beaucoup étaient simplement en attente de réponse client ? ») : ce qui arrive APRÈS
// le geste « C'est réglé » (clos_le, sinon la marque de la dernière décision) fait sortir la demande de « Réglées » :
//   - `cliente` : la cliente a réécrit sur un fil de la demande : À vous de répondre (jusqu'au passage qui ouvre sa nouvelle demande) ;
//   - `equipe` : nous avons répondu depuis (service, application ou Gmail, 30 jours au plus) : À la cliente de répondre.
// Un fil qui continue dans une demande plus récente ne compte pas : c'est elle qui le porte.
//   - `futurlog` : un message à Futurlog écrit depuis l'application après la clôture : À Futurlog de répondre (à vous dès qu'il a répondu).
// « C'est réglé » donné de nouveau la remet en « Réglées » : le dernier des deux gestes compte (greatest ignore un null).
// Écrit en UNE sous-requête, l'instant de clôture calculé une fois ("z"."fin") et tout le reste seulement s'il existe : la liste lit cette expression pour chaque demande.
const finRegleeSql = sql`greatest("dossiers"."clos_le", case when ${derniereMarqueeEnBase} then (select max("xt"."traitee_le") from "exceptions_traitees" "xt"
  join "decisions" "dxt" on "dxt"."id" = "xt"."decision_id" where "dxt"."dossier_id" = ${DOSSIER}) end)`;
// Codes des réponses d'attente en littéraux SQL, et `horsAttenteSql` : un envoi (alias donné) qui n'est pas une attente. ATTENTE-IA-1222 : une réponse de l'IA qui
// annonce une vérification en est une ; l'exécuteur l'a dit en écrivant l'exception `attente:<Message-ID>` avec l'envoi (jobs/actions.ts), seule marque lue ici.
export const CODES_ATTENTE_SQL = MESSAGES_ATTENTE.map((c) => `'${c}'`).join(', ');
export const horsAttenteSql = (a: string): string => `"${a}"."code_message" not in (${CODES_ATTENTE_SQL})
    and not exists (select 1 from "decisions" "dat" where "dat"."message_gmail" = 'attente:' || "${a}"."message_id")`;
// Une réponse demandée AVANT « C'est réglé » mais partie après (départ programmé quelques minutes plus tard) ne rouvre rien.
const demandeeAvant = (table: string) => `not exists (select 1 from "${table}" "ev" where "ev"."dossier_id" = "dossiers"."id" and "ev"."statut" <> 'annule' and "ev"."cree_le" <= "z"."fin"
  and "ev"."envoye_le" between "fr"."dernier_message_le" - interval '10 minutes' and "fr"."dernier_message_le" + interval '10 minutes')`;
const filApres = (auteur: 'cliente' | 'equipe') => `exists (select 1 from "dossiers_fils" "dfr" join "fils" "fr" on "fr"."id" = "dfr"."fil_id"
    where "dfr"."dossier_id" = "dossiers"."id" and "fr"."dernier_auteur" = '${auteur}' and "fr"."dernier_message_le" > "z"."fin"
      ${auteur === 'equipe' ? `and "fr"."dernier_message_le" > now() - interval '30 days' and ${demandeeAvant('envois_manuels')} and ${demandeeAvant('envois')}` : ''}
      and not exists (select 1 from "dossiers_fils" "dfp" where "dfp"."fil_id" = "fr"."id" and "dfp"."dossier_id" > "dossiers"."id"))`;
const ecritApres = (table: 'envois' | 'envois_manuels' | 'tickets_manuels') => `exists (select 1 from "${table}" "ea" where "ea"."dossier_id" = "dossiers"."id"
    and "ea"."statut" not in ('annule', 'echec', 'ambigu')${table === 'envois' ? ` and ${horsAttenteSql('ea')}` : ''}
    and "ea"."cree_le" > "z"."fin" and "ea"."cree_le" > now() - interval '30 days')`;
export type SuiteApresCloture = 'cliente' | 'futurlog' | 'equipe';
export const suiteApresClotureEnBase = sql<SuiteApresCloture | null>`(select ${sql.raw(`case when ${filApres('cliente')} then 'cliente' when ${ecritApres('tickets_manuels')} then 'futurlog'
    when ${filApres('equipe')} or ${ecritApres('envois')} or ${ecritApres('envois_manuels')} then 'equipe' end`)}
  from (select ${finRegleeSql} as "fin" offset 0) "z" where "z"."fin" is not null)`;

// Un fil de la demande pris par « Je m'en occupe » : HUMAIN, et le dernier geste du journal sur ce fil est la prise. Le motif du journal est
// `fil <16 premiers caractères hex du sha256 de l'id>` (store/reglages.ts, empreinteFil) ; test de concordance : lib/demandes.spec.ts.
export const MOTIF_FIL_SQL = `'fil ' || left(encode(sha256(convert_to("f"."id", 'UTF8')), 'hex'), 16)`;
export const priseEnBase = sql<boolean>`exists (select 1 from "dossiers_fils" "df" join "fils" "f" on "f"."id" = "df"."fil_id"
  where "df"."dossier_id" = ${DOSSIER} and "f"."etat" = 'HUMAIN'
  and (select "j"."cle" from "journal_reglages" "j" where "j"."cle" in (${litteral(CLE_MAIN_PRISE)}, ${litteral(CLE_MAIN_RENDUE)})
    and "j"."motif" = ${sql.raw(MOTIF_FIL_SQL)} order by "j"."id" desc limit 1) = ${litteral(CLE_MAIN_PRISE)})`;

// Une réponse (du service ou de l'équipe, ni annulée ni en échec) partie ou prévue après la dernière décision du routeur de la demande (son
// dernier message lu ; une exception de l'exécuteur des envois n'est pas un message d'elle). Alias écrits en entier
// (voir sujetEnBase).
// DEJA-REPONDU-1223 : la PREMIÈRE lecture de chaque message seulement. La reprise décide de nouveau un message déjà lu (version `…+reprise`) : sa date, plus
// récente que notre réponse, remettait « À vous de répondre » une demande à laquelle l'équipe avait répondu entre les deux lectures.
const premiereLectureSql = (a: string) => `not exists (select 1 from "decisions" "dav" where "dav"."message_gmail" = "${a}"."message_gmail" and "dav"."dossier_id" = "${a}"."dossier_id"
  and "dav"."id" < "${a}"."id" and ${routeurSql('dav')})`;
const derniereDecisionSql = `(select max("dm"."decide_le") from "decisions" "dm" where "dm"."dossier_id" = "dossiers"."id" and ${routeurSql('dm')} and ${premiereLectureSql('dm')})`;
// Un envoi d'issue inconnue (ambigu) n'est pas une réponse partie : personne ne sait si elle est partie. Une réponse d'attente non plus (revue du
// lot 5) : prévue ou partie, la cliente attend toujours l'équipe (T15 planifiée : « À vous de répondre », jamais « En attente de la cliente »).
export const reponseDepuisEnBase = sql.raw(`(exists (select 1 from "envois" "re" where "re"."dossier_id" = "dossiers"."id" and "re"."statut" not in ('annule', 'echec', 'ambigu')
    and ${horsAttenteSql('re')} and coalesce("re"."envoye_le", "re"."cree_le") > ${derniereDecisionSql})
  or exists (select 1 from "envois_manuels" "rm" where "rm"."dossier_id" = "dossiers"."id" and "rm"."statut" not in ('annule', 'echec', 'ambigu')
    and coalesce("rm"."envoye_le", "rm"."cree_le") > ${derniereDecisionSql}))`) as SQL<boolean>;

// Un envoi d'issue inconnue sur la demande (du service ou de l'équipe) : la page dit « vérifiez dans Gmail, prévenez Simon » et bloque tout
// nouvel envoi ; la demande reste donc « À vous de répondre » tant que Simon n'a pas tranché (la règle partagée des exceptions, suiteEnBase
// de store/tableau.ts, le compte comme une suite : elle ne suffit pas ici).
export const envoiIncertainEnBase = sql.raw(`(exists (select 1 from "envois" "ri" where "ri"."dossier_id" = "dossiers"."id" and "ri"."statut" = 'ambigu')
  or exists (select 1 from "envois_manuels" "rmi" where "rmi"."dossier_id" = "dossiers"."id" and "rmi"."statut" = 'ambigu'))`) as SQL<boolean>;

// Lot E1 : l'équipe a répondu dans Gmail. La dernière décision du routeur de la demande (son dernier message lu) a LU son fil (aucun motif de
// MOTIFS_SANS_LECTURE, aucun message `fil:`), et l'auteur du dernier message de ce fil, relevé par le passage APRÈS cette décision ou dans le même
// passage (`dernier_auteur_releve_le` >= `decide_le`, deux now() de la base), est un message de la boîte SAV qui n'est pas un envoi connu : il
// suit le dernier message de la cliente sur ce fil, sans comparer à decide_le (heure de lecture, pas de réception). Un auteur périmé (relevé avant
// la décision), `inconnu` ou absent ne fait jamais sortir une demande. La date ne sert que contre les AUTRES fils de la demande : un autre fil
// dont le dernier message est de la cliente (ou d'auteur inconnu) et postérieur à cette réponse, ou non daté, la rend de nouveau « À vous ».
// Une réponse de l'équipe, d'où qu'elle parte (application ou Gmail), met la demande en attente de la cliente. Sans décision du routeur : faux.
// DEJA-REPONDU-1223 : la réponse peut être dans une AUTRE conversation de la demande (la cliente a écrit dans deux conversations, l'équipe a répondu dans l'une) :
// elle doit alors être datée, postérieure au dernier message du fil décidé (une réponse d'attente du service y suit celui de la cliente : une réponse de l'équipe
// écrite avant ne la vaut pas), et postérieure au dernier message de la cliente partout (mêmes conditions sur les autres fils).
// `reponseGmailLeEnBase` : la date de cette réponse, null sinon ; même condition.
const derniereDecisionRouteurSql = `(select "dl"."id" from "decisions" "dl" where "dl"."dossier_id" = "dossiers"."id" and ${routeurSql('dl')}
  order by "dl"."decide_le" desc, "dl"."id" desc limit 1)`;
const AUTEUR_EQUIPE = `"fg"."dernier_auteur" = 'equipe'`;
// REPONDUE-AVANT-LECTURE-1225 (861) : l'équipe a répondu depuis l'application AVANT que le passage lise le message de la cliente. La réponse précède donc la décision
// (reponseDepuisEnBase ne la voit pas) et le fil se termine par un envoi connu (`service`), pas par un message tapé dans Gmail : la demande restait « À vous de répondre ».
// Le dernier message du fil est cette réponse : un message de l'équipe parti à la même heure. Une réponse d'attente du service (table envois) n'en est pas une.
const AUTEUR_APPLICATION = `"fg"."dernier_auteur" = 'service' and exists (select 1 from "envois_manuels" "emr" where "emr"."fil_id" = "fg"."id" and "emr"."statut" = 'envoye'
      and "emr"."envoye_le" between "fg"."dernier_message_le" - interval '10 minutes' and "fg"."dernier_message_le" + interval '10 minutes')`;
const reponseGmailSql = (colonne: string, auteur: string = AUTEUR_EQUIPE) => `(select ${colonne} from "decisions" "dg" join "fils" "fd" on "fd"."id" = "dg"."fil_id"
  join "fils" "fg" on "fg"."id" = "fd"."id" or ("fg"."dernier_message_le" > "fd"."dernier_message_le" and "fg"."id" in (select "dfg"."fil_id" from "dossiers_fils" "dfg" where "dfg"."dossier_id" = "dossiers"."id"))
  where "dg"."id" = ${derniereDecisionRouteurSql} and "dg"."motif" not in (${MOTIFS_SANS_LECTURE.map(texte).join(', ')})
    and "dg"."message_gmail" not like ${texte(`${PREFIXE_MESSAGE_SANS_LECTURE}%`)}
    and ${auteur} and "fd"."dernier_auteur_releve_le" >= "dg"."decide_le"
  and not exists (select 1 from "dossiers_fils" "dfa" join "fils" "fa" on "fa"."id" = "dfa"."fil_id" where "dfa"."dossier_id" = "dossiers"."id"
    and "fa"."id" <> "fg"."id" and "fa"."dernier_auteur" in ('cliente', 'inconnu')
    and ("fa"."dernier_message_le" is null or "fg"."dernier_message_le" is null or "fa"."dernier_message_le" > "fg"."dernier_message_le"))
  order by "fg"."dernier_message_le" desc nulls last limit 1)`;
export const repondueDansGmailEnBase = sql.raw(`exists ${reponseGmailSql('1')}`) as SQL<boolean>;
export const reponseGmailLeEnBase = sql.raw(reponseGmailSql('"fg"."dernier_message_le"')) as SQL<Date | null>;
export const repondueAvantLectureEnBase = sql.raw(`exists ${reponseGmailSql('1', AUTEUR_APPLICATION)}`) as SQL<boolean>;
// Le dernier message lu de la cliente n'est qu'un merci (MOTIFS_MERCI) : rien à lui répondre.
export const merciEnDernierEnBase = sql.raw(`exists (select 1 from "decisions" "dme" where "dme"."id" = ${derniereDecisionRouteurSql} and "dme"."motif" in (${MOTIFS_MERCI.map(texte).join(', ')}))`) as SQL<boolean>;
// Une réponse du service (hors réponse d'attente) partie ou prévue sur la demande, à toute date : après un merci, la demande dit « Traitée par le service ».
export const serviceARepondu = sql.raw(`exists (select 1 from "envois" "sr" where "sr"."dossier_id" = "dossiers"."id" and "sr"."statut" not in ('annule', 'echec', 'ambigu') and ${horsAttenteSql('sr')})`) as SQL<boolean>;

// SERVICE-A-REPONDU-1225 (Simon, 2026-12-25 : « plein de conversations qui ont eu un message automatique ne sont pas catégorisées comme traitées par le service ») : le groupe
// dit ce qu'il RESTE à faire, un seul par demande ; l'onglet `traitees` dit QUI a répondu et s'ajoute aux autres : toute demande où un e-mail du service est parti (réponse
// d'attente comprise), même s'il reste un geste, une réponse de Futurlog ou de la cliente à attendre.
export const serviceAEcritEnBase = sql.raw(`exists (select 1 from "envois" "sae" where "sae"."dossier_id" = "dossiers"."id" and "sae"."statut" = 'envoye')`).mapWith(Boolean) as SQL<boolean>;
const dansOnglet = (groupe: GroupeDemandes, lu: SQL): SQL => (groupe === 'traitees' ? sql`(${lu} = 'traitees' or ${serviceAEcritEnBase})` : sql`${lu} = ${groupe}`);

// Lot L0 : « la cliente a écrit en dernier », la définition que partagent la liste (groupe « À vous de répondre ») et la page d'une demande. Un fil de la demande dont
// `dernier_auteur` est la cliente (`fils.dernier_auteur`, relevé par le passage, comme repondueDansGmailEnBase) et aucune réponse de l'équipe depuis : ni tapée dans Gmail
// (repondueDansGmailEnBase), ni partie ou prévue (reponseDepuisEnBase). `humain` : ce fil est HUMAIN (l'équipe a répondu dans Gmail avant, le service ne reprend pas) :
// la page dit alors « La cliente a écrit après votre réponse dans Gmail », jamais « Vous avez répondu dans Gmail ». Concordance : lib/demandes-base.spec.ts.
const filClienteEnBase = (humain: boolean): SQL<boolean> => sql.raw(`exists (select 1 from "dossiers_fils" "dfc" join "fils" "fcl" on "fcl"."id" = "dfc"."fil_id"
  where "dfc"."dossier_id" = "dossiers"."id" and "fcl"."dernier_auteur" = 'cliente'${humain ? ` and "fcl"."etat" = 'HUMAIN'` : ''})`) as SQL<boolean>;
export const clienteAttendEnBase = sql<boolean>`(${filClienteEnBase(false)} and not ${reponseDepuisEnBase} and not ${repondueDansGmailEnBase} and not ${merciEnDernierEnBase})`;
export const clienteApresReponseGmailEnBase = sql<boolean>`(${filClienteEnBase(true)} and not ${reponseDepuisEnBase} and not ${repondueDansGmailEnBase})`;

// Date de NOTRE dernière réponse (onglet « En attente de la cliente » : la date d'une demande y retombait sur l'heure de lecture, qui n'apprend rien) : la plus
// récente entre la réponse tapée dans Gmail (reponseGmailLeEnBase) et les envois de l'équipe (envois_manuels) ou du service (envois) PARTIS (statut
// « envoye », envoye_le) depuis la dernière décision du routeur. Une réponse planifiée ou prévue n'est pas « répondu » (Vrai ou rien) : elle laisse la
// date d'avant, même si elle classe déjà la demande en attente (reponseDepuisEnBase). null : aucune réponse partie datée.
const dateEnvoiSql = (table: string, alias: string) => `(select max("${alias}"."envoye_le") from "${table}" "${alias}"
  where "${alias}"."dossier_id" = "dossiers"."id" and "${alias}"."statut" = 'envoye' and "${alias}"."envoye_le" > ${derniereDecisionSql})`;
export const repondueLeEnBase = sql.raw(`greatest(${reponseGmailSql('"fg"."dernier_message_le"')}, ${reponseGmailSql('"fg"."dernier_message_le"', AUTEUR_APPLICATION)}, ${dateEnvoiSql('envois', 'rde')}, ${dateEnvoiSql('envois_manuels', 'rdm')})`) as SQL<Date | null>;

// Lot R1 : le routeur a orienté la demande vers une réponse (la dernière décision du routeur, même définition que ci-dessus, a route_aujourdhui
// hors exception et aucune_action : flux_*, modele_brow_x). Ne dit pas si la réponse partira : cela se lit dans reponseDepuisEnBase.
export const reponsePrevueEnAttenteEnBase = sql.raw(`exists (select 1 from "decisions" "dp" where "dp"."id" = ${derniereDecisionRouteurSql}
  and "dp"."route_aujourdhui" not in ('exception', 'aucune_action'))`) as SQL<boolean>;

// Revue du lot 5 : la dernière décision du routeur a choisi une réponse d'attente (MESSAGES_ATTENTE, T15) : « notre équipe reviendra vers vous ». Elle
// garde la demande « À vous de répondre » (reponsePrevueEnAttente) mais ne la range jamais dans « Traitées par le service ».
export const derniereDecisionAttenteEnBase = sql.raw(`exists (select 1 from "decisions" "da" where "da"."id" = ${derniereDecisionRouteurSql}
  and "da"."code_message" in (${CODES_ATTENTE_SQL}))`) as SQL<boolean>;

// Lot « Demandes justes » : le service a traité la demande. TRAITEES-JUSTES-1225 (Simon : « certains dossiers sont placés dans traité par le service alors que non ») :
// seulement ce qu'il a FAIT. `ombreTraite` (ce qu'il aurait fait avant l'ouverture des envois) ne classe plus rien : 440, 445 et 528 avaient été répondues par l'équipe.
//   - `ombreTraite` : la ligne d'ombre de la dernière décision du routeur de la demande dit une réponse type ou une réclamation ;
//   - `serviceEnvoiDepuis` : une réponse du SERVICE (table envois, ni annulée, ni en échec, ni d'issue inconnue) partie ou prévue depuis la dernière
//     décision du routeur ; une réponse de l'équipe (application, Gmail) n'en est pas une ;
//   - `ticketService` : une réclamation Futurlog prévue ou ouverte par le service sur cette demande ;
//   - `reponsePrevueEnAttente` : la dernière décision du routeur avait choisi une réponse (ci-dessus).
export const ombreTraiteEnBase = sql.raw(ombreDuDossierSql) as SQL<boolean>;
// Une réponse d'attente (MESSAGES_ATTENTE) n'est pas une réponse du service (revue du lot 5) ; code_message est non nul dans envois.
export const serviceEnvoiDepuisEnBase = sql.raw(`exists (select 1 from "envois" "se" where "se"."dossier_id" = "dossiers"."id" and "se"."statut" not in ('annule', 'echec', 'ambigu')
    and ${horsAttenteSql('se')} and coalesce("se"."envoye_le", "se"."cree_le") > ${derniereDecisionSql})`) as SQL<boolean>;
export const ticketServiceEnBase = sql.raw(`exists (select 1 from "tickets" "st" where "st"."dossier_id" = "dossiers"."id" and "st"."statut" in ('prevu', 'cree'))`) as SQL<boolean>;

// Réunion du 21/12 (« dès l'envoi d'un message ou d'un ticket », groupes « À Futurlog de répondre » / « À vous de répondre ») :
//   - `futurlogDepuis` : l'équipe a écrit à Futurlog depuis le dernier message lu de la cliente (tickets_manuels : nouveau ticket ou réponse à un ticket,
//     ni annulé ni en échec), ou le service y a ouvert une réclamation depuis (tickets `prevu`/`cree`). Comme une réponse à la cliente, c'est une SUITE :
//     la demande quitte « À vous de répondre » dès le clic, sans attendre le passage ;
//   - `futurlogARepondu` : Futurlog a répondu dans son portail MyFuturLog (ticket `attente_nous`, dernier message de Futurlog) et personne ne lui a
//     écrit depuis : la demande revient « À vous de répondre » (avant, l'étiquette « À Futurlog de répondre » disparaissait sans rien de plus) ;
//   - `attendFuturlog` (plus bas) ou `futurlogDepuis` sans réponse de Futurlog : groupe « À Futurlog de répondre ».
const ticketPortailDuDossier = (a: string): string => `("${a}"."dossier_id" = "dossiers"."id" or ("${a}"."commande" is not null and "${a}"."commande" = "dossiers"."commande"))`;
export const futurlogDepuisEnBase = sql.raw(`(exists (select 1 from "tickets_manuels" "fm" where "fm"."dossier_id" = "dossiers"."id" and "fm"."statut" not in ('annule', 'echec')
    and coalesce("fm"."envoye_le", "fm"."cree_le") > coalesce(${derniereDecisionSql}, '-infinity'::timestamptz))
  or exists (select 1 from "tickets" "fs" where "fs"."dossier_id" = "dossiers"."id" and "fs"."statut" in ('prevu', 'cree') and "fs"."cree_le" > coalesce(${derniereDecisionSql}, '-infinity'::timestamptz)))`) as SQL<boolean>;
export const futurlogARepondu = sql.raw(`exists (select 1 from "tickets_portail" "fr" where ${ticketPortailDuDossier('fr')} and "fr"."statut" = 'attente_nous'
    and "fr"."dernier_auteur" = 'futurlog' and "fr"."dernier_message_le" is not null
    and not exists (select 1 from "tickets_manuels" "frm" where "frm"."statut" not in ('annule', 'echec') and coalesce("frm"."envoye_le", "frm"."cree_le") > "fr"."dernier_message_le"
      and ("frm"."ticket_cible" = "fr"."ticket_futurlog" or "frm"."dossier_id" = "dossiers"."id")))`) as SQL<boolean>;

// Le même ordre, en fonction : pour une page qui a déjà lu ces faits, et pour la concordance (lib/demandes-base.spec.ts).
export interface FaitsGroupe {
  envoiIncertain: boolean; exceptionEnAttente: boolean; close: boolean; derniereMarquee: boolean; prise: boolean; reponsePrevueEnAttente: boolean; reponseDepuis: boolean; repondueDansGmail: boolean;
  ombreTraite: boolean; serviceEnvoiDepuis: boolean; ticketService: boolean;
  derniereAttente: boolean; // la dernière décision du routeur est une réponse d'attente (derniereDecisionAttenteEnBase) : jamais « traitées »
  // Réunion du 21/12 (absents : faux, l'ordre d'avant) : écrit à Futurlog depuis (futurlogDepuisEnBase), Futurlog a répondu au portail (futurlogARepondu),
  // une réclamation ou un ticket encore chez Futurlog (attendFuturlogEnBase).
  futurlogDepuis?: boolean; futurlogARepondu?: boolean; attendFuturlog?: boolean;
  // REGLEES-JUSTES-1222 (absent : rien) : qui a écrit après la clôture (la cliente ; nous à la cliente ; nous à Futurlog).
  apresCloture?: SuiteApresCloture | null;
  // A-CONFIRMER-1225, REPONDUE-AVANT-LECTURE-1225 (absents : faux) : un geste reste à faire, l'équipe a répondu depuis l'application avant la lecture, le dernier message
  // n'est qu'un merci, le service a répondu un jour.
  gesteEnAttente?: boolean; repondueAvantLecture?: boolean; merciEnDernier?: boolean; serviceARepondu?: boolean;
}
export function groupeDemande(f: FaitsGroupe): GroupeDemandes {
  const merci = f.merciEnDernier === true;
  const repondue = f.repondueDansGmail || f.repondueAvantLecture === true;
  const agi = repondue || f.futurlogDepuis === true; // nous avons répondu, ou écrit à Futurlog, depuis le message
  if (f.envoiIncertain || (f.exceptionEnAttente && !agi)) return 'aVous';
  if (f.gesteEnAttente === true && !agi && f.apresCloture !== 'cliente') return 'aConfirmer';
  if (f.apresCloture === 'cliente') return merci ? 'reglees' : 'aVous';
  if (f.apresCloture === 'futurlog') return f.futurlogARepondu === true ? 'aConfirmer' : 'futurlog';
  if (f.apresCloture === 'equipe') return 'attente';
  if (f.close || f.derniereMarquee) return 'reglees';
  if (f.futurlogARepondu === true) return 'aConfirmer'; // c'est Futurlog qui attend une réponse, pas la cliente
  if ((f.prise || f.reponsePrevueEnAttente) && !(agi || f.reponseDepuis || merci)) return 'aVous';
  if (f.attendFuturlog === true || f.futurlogDepuis === true) return 'futurlog';
  if (f.serviceEnvoiDepuis || f.ticketService || (merci && f.serviceARepondu === true)) return 'traitees';
  if (f.reponseDepuis || repondue || merci) return 'attente';
  return 'autre';
}
export const estAVousDeRepondre = (f: FaitsGroupe): boolean => groupeDemande(f) === 'aVous';

// Groupe d'une demande ouverte où rien n'attend l'équipe (les trois dernières règles), partagé avec la réouverture des demandes closes en bloc (lib/rouvrir-en-attente.ts).
export const groupeSuiteEnBase = (futurlog = true): SQL<GroupeDemandes> => sql<GroupeDemandes>`(case${futurlog ? sql`
  when ${attendFuturlogEnBase} or ${futurlogDepuisEnBase} then 'futurlog'` : sql``}
  when ${serviceEnvoiDepuisEnBase} or ${ticketServiceEnBase} or (${merciEnDernierEnBase} and ${serviceARepondu}) then 'traitees'
  when ${reponseDepuisEnBase} or ${repondueDansGmailEnBase} or ${repondueAvantLectureEnBase} or ${merciEnDernierEnBase} then 'attente'
  else 'autre' end)`;

// `futurlog` faux : le côté cliente seul (écran « Litiges ») — le logisticien ne répond ni ne fait attendre personne : ni « Futurlog a répondu », ni « écrit
// à Futurlog depuis », ni « chez Futurlog » ; un message à Futurlog écrit après la clôture laisse la demande réglée pour la cliente. Même ordre sinon.
const groupeSelon = (maintenant: Date, futurlog: boolean): SQL<GroupeDemandes> => {
  const repondu = futurlog ? futurlogARepondu : sql`false`;
  const depuis = futurlog ? futurlogDepuisEnBase : sql`false`;
  const apresFuturlog = futurlog ? sql`(case when ${futurlogARepondu} then 'aConfirmer' else 'futurlog' end)` : sql`'reglees'`;
  const agi = sql`(${repondueDansGmailEnBase} or ${repondueAvantLectureEnBase} or ${depuis})`;
  return sql<GroupeDemandes>`(case
  when ${envoiIncertainEnBase} or (${exceptionEnAttenteEnBase} and not ${agi}) then 'aVous'
  when ${gesteEnAttenteEnBase} and not ${agi} and ${suiteApresClotureEnBase} is distinct from 'cliente' then 'aConfirmer'
  else coalesce((case ${suiteApresClotureEnBase} when 'cliente' then (case when ${merciEnDernierEnBase} then 'reglees' else 'aVous' end) when 'futurlog' then ${apresFuturlog} when 'equipe' then 'attente' end), (case
  when (${closeEnBase(maintenant)}) or ${derniereMarqueeEnBase} then 'reglees'
  when ${repondu} then 'aConfirmer'
  when (${priseEnBase} or ${reponsePrevueEnAttenteEnBase}) and not (${reponseDepuisEnBase} or ${agi} or ${merciEnDernierEnBase}) then 'aVous'
  else ${groupeSuiteEnBase(futurlog)} end)) end)`;
};
export const groupeEnBase = (maintenant: Date): SQL<GroupeDemandes> => groupeSelon(maintenant, true);
export const groupeClienteEnBase = (maintenant: Date): SQL<GroupeDemandes> => groupeSelon(maintenant, false);

// « À vous de répondre », la référence : une demande listée (pas un e-mail ignoré) dont le groupe est aVous ; la liste de l'accueil
// (requeteAVousAccueil), son « Voir les N » et /dossiers?vue=a-vous lisent ce même ensemble.
export const aVousDeRepondreEnBase = (maintenant: Date): SQL<boolean> => sql<boolean>`(not ${exclueEnBase} and ${groupeEnBase(maintenant)} = 'aVous')`;
export async function compterAVousDeRepondre(db: Pick<Db, 'select'>, maintenant: Date): Promise<number> {
  const [l] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(dossiers).where(aVousDeRepondreEnBase(maintenant));
  return l?.n ?? 0;
}

// Accueil (components/aujourdhui.tsx, contre-revue E1) : les demandes « À vous de répondre » de la référence, les plus anciennes d'abord, une ligne
// par demande, dans l'ordre de la date affichée (`recuLe`, dateDemandeEnBase). `depuis` : la plus ancienne exception en attente, sinon le dernier message lu (recuLeEnBase) ; `derniere` : l'exception à montrer
// (celle du routeur d'abord, la plus récente), sinon la dernière décision du routeur, sinon la dernière décision ; `nombre` : exceptions en
// attente (0 pour une demande prise ou d'envoi incertain sans exception : aucun geste « C'est réglé » d'ici).
const enAttenteSql = sql`${decisions.dossierId} = ${DOSSIER} and ${conditionsFile({ ...SANS_FILTRE, exception: true })} and ${exceptionNonTraitee}`;
const enDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));
const enDateOuNull = (v: unknown): Date | null => (v === null || v === undefined ? null : enDate(v));
// `recents` : les plus récentes d'abord (choix de l'équipe dans Aujourd'hui, Simon, 2026-12-15) ; par défaut les plus anciennes.
export function requeteAVousAccueil(db: Pick<Db, 'select'>, maintenant: Date, limite: number, recents = false) {
  return db.select({
    dossier: dossiers.id,
    depuis: sql<Date>`coalesce((select min(${decisions.decideLe}) from ${decisions} where ${enAttenteSql}), ${recuLeEnBase})`.mapWith(enDate),
    // La date affichée (lot « Demandes justes »), la même que la liste et la page de la demande ; `depuis` reste la décision d'exception la plus ancienne,
    // qui sert à reconnaître une réponse tapée dans Gmail après elle (components/aujourdhui.tsx), jamais à l'affichage.
    recuLe: dateDemandeEnBase.mapWith(enDate),
    recuSource: sourceDateEnBase,
    derniere: sql<number | null>`coalesce(
      (select (array_agg(${decisions.id} order by ${decisionDeLExecuteur} asc, ${decisions.decideLe} desc, ${decisions.id} desc))[1] from ${decisions} where ${enAttenteSql}),
      ${sql.raw(derniereDecisionRouteurSql)},
      (select max("dz"."id") from "decisions" "dz" where "dz"."dossier_id" = "dossiers"."id"))`.mapWith((v) => (v === null ? null : Number(v))),
    nombre: sql<number>`(select count(*) from ${decisions} where ${enAttenteSql})`.mapWith(Number),
    // Étiquette « Urgente » d'Aujourd'hui : la même lecture que la liste des demandes (urgenteEnBase). Les urgentes passent en tête (relecture du
    // tour 2 : une urgente récente restait sous les cinq plus anciennes), puis l'ordre choisi.
    urgente: urgenteEnBase,
  }).from(dossiers).where(aVousDeRepondreEnBase(maintenant)).orderBy(sql`${urgenteEnBase} desc`, recents ? sql`${dateDemandeEnBase} desc` : sql`${dateDemandeEnBase} asc`, recents ? sql`1 desc` : sql`1 asc`).limit(limite);
}

// Sujet (règle partagée avec la fiche cliente, lib/demandes.ts cleSujetDuDossier, concordance : lib/demandes-base.spec.ts) : le flux de la réponse
// d'abord ; sinon ce que SAIT le dossier (store/categories.ts, lectureRetenue : lot « catégorie jamais perdue ») : (a) la dernière intention précise
// d'une décision du ROUTEUR du dossier (A, à défaut B ; jamais une décision de l'exécuteur des envois, qui n'a pas de lecture), (b) la catégorie du formulaire gardée en base (avant toute lecture hors périmètre), (a') la dernière
// lecture si elle est de famille prospect (« question avant achat »), (c) la dernière lecture vague
// (autre SAV, sans demande) ; rien de connu, null. Une décision `fil_humain` plus récente n'efface donc rien. Alias écrits en entier (« dsu… ») :
// dans la liste des colonnes d'une requête sur une seule table, drizzle écrit les colonnes SANS leur table (garde : lib/demandes.spec.ts).
const casFlux = `case "dossiers"."flux" ${Object.entries(FLUX_SUJET).map(([f, k]) => `when ${texte(f)} then ${texte(k)}`).join(' ')} end`;
const PROSPECTS = Object.entries(FAMILLE_INTENTION).filter(([, f]) => f === 'prospect').map(([i]) => texte(i)).join(', ');
const CONNUES = Object.keys(SUJETS).map(texte).join(', ');
const PRECISES = INTENTIONS_PRECISES.map(texte).join(', ');
// Une décision `classification_absente` (lecture automatique en panne, B seule) n'est jamais un sujet (lot L0) : même règle que lib/demandes.ts, sansLectureEnPanne.
const lectureSql = (a: string): string => `(case when "${a}"."motif" in ('piece_jointe_inattendue', ${texte(MOTIF_LECTURE_EN_PANNE)}) then null else coalesce("${a}"."intention_a", "${a}"."intention_b") end)`;
// Décisions du routeur du dossier, la plus récente d'abord, avec une condition en plus.
const decisionsDuDossier = (a: string, condition: string): string =>
  `from "decisions" "${a}" where "${a}"."dossier_id" = "dossiers"."id" and ${routeurSql(a)} and ${condition} order by "${a}"."decide_le" desc, "${a}"."id" desc limit 1`;
const casFormulaire = `case "dsf"."categorie_formulaire" ${Object.entries(INTENTION_DU_FORMULAIRE).map(([f, i]) =>
  `when ${texte(f)} then ${texte(FAMILLE_INTENTION[i] === 'prospect' ? SUJET_QUESTION : i)}`).join(' ')} end`;
export const sujetEnBase = sql.raw(`coalesce(${casFlux},
  (select ${lectureSql('dsp')} ${decisionsDuDossier('dsp', `${lectureSql('dsp')} in (${PRECISES})`)}),
  (select ${casFormulaire} ${decisionsDuDossier('dsf', '"dsf"."categorie_formulaire" is not null')}),
  (select case when ${lectureSql('dsq')} in (${PROSPECTS}) then ${texte(SUJET_QUESTION)} end ${decisionsDuDossier('dsq', `${lectureSql('dsq')} is not null`)}),
  (select case when ${lectureSql('dsu')} in (${CONNUES}) then ${lectureSql('dsu')} end ${decisionsDuDossier('dsu', `${lectureSql('dsu')} is not null`)}))`) as SQL<string | null>;

// Sujet (clé, sujetEnBase) de plusieurs demandes en une requête : l'écran Aujourd'hui dit le même sujet que la liste et la page de la demande.
export async function sujetsDesDossiers(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<Map<number, string | null>> {
  if (ids.length === 0) return new Map();
  const l = await db.select({ id: dossiers.id, sujet: sujetEnBase }).from(dossiers).where(inArray(dossiers.id, [...ids]));
  return new Map(l.map((x) => [x.id, x.sujet]));
}

// Décisions du routeur de plusieurs demandes (hors rejeu, hors exécuteur des envois), lues pour store/categories.ts lectureRetenue : intentions,
// n° de commande, langue, catégorie du formulaire. Codes seulement, aucun texte de cliente.
// `fil` : la conversation de la décision (lot L0, filDejaLu) ; le reste est celui de store/categories.ts.
export type DecisionLueDuFil = DecisionLue & { fil: string };
export async function decisionsLuesDesDossiers(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<Map<number, DecisionLueDuFil[]>> {
  const par = new Map<number, DecisionLueDuFil[]>();
  if (ids.length === 0) return par;
  const l = await db.select({
    dossier: decisions.dossierId, id: decisions.id, le: decisions.decideLe, a: decisions.intentionA, b: decisions.intentionB, retenu: decisions.numeroRetenu,
    extraits: decisions.numerosExtraits, langue: decisions.langue, formulaire: decisions.categorieFormulaire, motif: decisions.motif, fil: decisions.filId,
  }).from(decisions).where(and(inArray(decisions.dossierId, [...ids]), horsRejeu, not(decisionDeLExecuteur)));
  for (const x of l) if (x.dossier !== null) par.set(x.dossier, [...(par.get(x.dossier) ?? []), { ...x, extraits: x.extraits ?? [] }]);
  return par;
}

export function conditionSujet(sujet: string | null): SQL | undefined {
  if (sujet === null) return undefined;
  if (sujet === SUJET_AUTRE_CLE) return sql`(${sujetEnBase} is null or ${sujetEnBase} in (${sql.join(INTENTIONS_AUTRE.map(litteral), sql`, `)}))`;
  return sql`${sujetEnBase} = ${sujet}`;
}

export interface LigneDemande {
  id: number;
  client: string | null; // empreinte du demandeur, jamais l'adresse
  commande: string | null;
  recuLe: Date; // date de la demande (dateDemandeEnBase) : le dernier message de la cliente chez Gmail, sinon l'heure où le service l'a lu
  recuSource: SourceDate; // laquelle des deux
  etat: string;
  groupe: GroupeDemandes;
  sujet: string | null;
  prise: boolean; // une conversation prise par « Je m'en occupe »
  urgente?: boolean; // une décision du routeur l'a marquée urgente (urgenteEnBase) ; absent : non lu
  futurlog?: boolean; // une réclamation ou un ticket du portail encore chez Futurlog (attendFuturlogEnBase) ; absent : non lu
  serviceAEcrit?: boolean; // un e-mail du service est parti sur cette demande (serviceAEcritEnBase) ; absent : non lu
  nonLu?: boolean; // réunion du 21/12 : un message non lu dans Gmail (nonLuEnBase) ; absent : inconnu
  sousCategorie?: SousCategorieLue | null; // détail de « Autre » (lireDemandes) ; absent : le sujet seul
  repondueLe?: Date | null; // onglet « À la cliente de répondre » (groupe attente) seulement : la date de notre dernière réponse (repondueLeEnBase) ; null ou absent : date de la ligne inchangée
}

// --- État par cliente (spec « états et filtres », lib/demandes-etat.ts) : statuts générés depuis STATUT_DE_GROUPE, en littéraux ---
// Le groupe se calcule dans une sous-requête sur "dossiers" SANS alias (les fragments ci-dessus nomment "dossiers"."…" : ils se lient ainsi à la
// ligne de la sous-requête, jamais à la ligne englobante), puis s'agrège dehors ; aucune valeur liée sous le `group by` (piège du CASE paramétré).
// Toutes les demandes non ignorées de la cliente comptent, pas seulement le segment. Pas de pré-filtre « non close » : la règle 1 (envoi
// incertain, exception) passe avant la clôture, une demande close peut être « À vous de répondre ».
const listeGroupes = (gs: readonly GroupeDemandes[]): string => gs.map(texte).join(', ');
const groupesDuStatut = (st: string): GroupeDemandes[] => (Object.keys(STATUT_DE_GROUPE) as GroupeDemandes[]).filter((g) => STATUT_DE_GROUPE[g] === st);
const compteSql = (gs: readonly GroupeDemandes[]): SQL => (gs.length === 0 ? sql.raw('0') : sql.raw(`count(*) filter (where "groupe" in (${listeGroupes(gs)}))`));
// Demandes (non ignorées) avec leur clé de cliente et leur groupe ; `par` : la clé (cleClienteEnBase) ou l'adresse seule (demandeur_hache).
const demandesEtGroupes = (maintenant: Date, par: SQL, condition?: SQL): SQL =>
  sql`(select ${par} as "cle", ${groupeEnBase(maintenant)} as "groupe" from "dossiers" where not ${exclueEnBase}${condition === undefined ? sql`` : sql` and ${condition}`})`;
const colonnesEtat = (): Record<keyof ComptesEtat, SQL> => ({
  aVous: compteSql(groupesDuStatut('aVous')), enCours: compteSql(groupesDuStatut('enCours')),
  reglees: compteSql(groupesDuStatut('reglee')), autres: compteSql(groupesDuStatut('autre')),
});

// Table dérivée "etx", jointe aux demandes par leur id : chaque demande non ignorée, sa clé de cliente, son groupe, et `nr`, le nombre de demandes
// non réglées de sa clé. La règle du groupe n'est évaluée qu'UNE fois par demande (CTE matérialisée, lue deux fois) : le filtre et le tri
// « nombre » ne la repassent pas sur toute la base (mesure : un passage coûte ~0,6 s sur 7 000 demandes en local). Sans filtre ni tri
// « nombre », les requêtes d'avant, inchangées.
const etatDesDemandes = (maintenant: Date): SQL => sql`(with "e" as materialized (select "dossiers"."id" as "id", ${cleClienteEnBase} as "cle", ${groupeEnBase(maintenant)} as "groupe"
    from "dossiers" where not ${exclueEnBase})
  select "e"."id", "e"."cle", "e"."groupe", "a"."nr" from "e" join (select "cle", ${compteSql(GROUPES_NON_REGLES)} as "nr" from "e" group by "cle") "a" on "a"."cle" = "e"."cle") "etx"`;
const joindreEtat = sql`"etx"."id" = "dossiers"."id"`;
// Filtre « Demandes non réglées » (sur la jointure "etx") : la clé de la cliente a au moins N demandes non réglées. N de la liste blanche, en littéral.
export function conditionNonReglees(n: SeuilNonReglees): SQL {
  if (!(SEUILS_NON_REGLEES as readonly number[]).includes(n)) throw new Error('seuil hors liste');
  return sql.raw(`"etx"."nr" >= ${n}`);
}
const seuilDe = (f: FiltresDemandes): SeuilNonReglees | null => f.nonReglees ?? null;
// Filtre « En attente de Futurlog » (paramètre `futurlog=1`, demande de Simon, 2026-12-15) : une réclamation ouverte par le service (reclamationOuverteDe,
// la règle de l'onglet Réglées), OU un ticket du portail MyFuturLog encore chez Futurlog (`en_cours`, `attente_futurlog` ; relevé par
// jobs/portail-futurlog.ts), rattaché à la demande ou à sa commande. Les tickets ouverts à la main par l'équipe n'existent que dans ce relevé.
// Réunion du 21/12 (« visualiser directement les conversations déjà lues ») : une conversation de la demande a un message marqué non lu dans Gmail, d'après le
// fil gardé en base (fils_gardes, relu au passage et à chaque ouverture ; l'ouverture d'une demande le marque lu, store/fils-gardes.ts marquerLusEnBase).
// Colonne d'affichage seulement (jamais un filtre ni un compte) : un fil jamais gardé ne dit rien.
export const nonLuEnBase = sql.raw(`exists (select 1 from "dossiers_fils" "dfn" join "fils_gardes" "fgn" on "fgn"."fil_id" = "dfn"."fil_id"
  where "dfn"."dossier_id" = "dossiers"."id" and jsonb_path_exists("fgn"."fil", '$.messages[*].labelIds[*] ? (@ == "UNREAD")') and not ${continueAilleursSql('"dfn"."fil_id"')})`).mapWith(Boolean) as SQL<boolean>;
export const STATUTS_PORTAIL_CHEZ_FUTURLOG = ['en_cours', 'attente_futurlog'] as const;
// Réunion du 17/12 (« urgent = alerte ») : une décision du routeur (hors rejeu) a marqué la demande urgente (annulation, plainte, délai…). La liste
// ne le montre que sur une demande « À vous de répondre » (components/dossiers-nommes.tsx), en plus de l'état, jamais à sa place.
export const urgenteEnBase = sql.raw(`(exists (select 1 from "decisions" "dxu" where "dxu"."dossier_id" = "dossiers"."id" and "dxu"."urgente" and "dxu"."version_routeur" not like ${texte(MOTIF_VERSION_REJEU)}))`).mapWith(Boolean);
export const attendFuturlogEnBase = sql<boolean>`(${reclamationOuverteDe(DOSSIER)} or exists (select 1 from "tickets_portail" "tpf" where "tpf"."statut" in (${sql.raw(STATUTS_PORTAIL_CHEZ_FUTURLOG.map((x) => `'${x}'`).join(', '))}) and ("tpf"."dossier_id" = "dossiers"."id" or ("tpf"."commande" is not null and "tpf"."commande" = "dossiers"."commande"))))`;
export const conditionFuturlog = (f: FiltresDemandes): SQL | undefined => (f.futurlog === true ? attendFuturlogEnBase : undefined);
const segmentEtat = (groupe: GroupeDemandes, sujet: string | null, seuil: SeuilNonReglees | null, f: FiltresDemandes = {}): SQL | undefined =>
  and(dansOnglet(groupe, sql`"etx"."groupe"`), conditionSujet(sujet), seuil === null ? undefined : conditionNonReglees(seuil), conditionFuturlog(f));

// Bilan de plusieurs clientes (clés cleClienteEnBase), sur toutes leurs demandes non ignorées : jamais déduit des lignes lues en mémoire.
export function requeteEtatClientes(db: Pick<Db, 'select'>, cles: readonly string[], maintenant: Date) {
  const e = demandesEtGroupes(maintenant, cleClienteEnBase, parmiCles(cles));
  return db.select({ cle: sql<string>`"cle"`, ...mapNombres(colonnesEtat()) }).from(sql`${e} "ete"`).groupBy(sql`1`);
}
const mapNombres = (c: Record<keyof ComptesEtat, SQL>) => ({
  aVous: sql<number>`${c.aVous}`.mapWith(Number), enCours: sql<number>`${c.enCours}`.mapWith(Number),
  reglees: sql<number>`${c.reglees}`.mapWith(Number), autres: sql<number>`${c.autres}`.mapWith(Number),
});
const enComptes = (l: { aVous: number; enCours: number; reglees: number; autres: number }): ComptesEtat =>
  ({ aVous: Number(l.aVous), enCours: Number(l.enCours), reglees: Number(l.reglees), autres: Number(l.autres) });
export async function lireEtatClientes(db: Pick<Db, 'select'>, cles: readonly string[], maintenant: Date): Promise<Map<string, ComptesEtat>> {
  if (cles.length === 0) return new Map();
  return new Map((await requeteEtatClientes(db, cles, maintenant)).map((l) => [l.cle, enComptes(l)]));
}
// Même bilan par adresse (empreinte du demandeur) : carnet Clientes. L'empreinte reste sur le serveur. Une adresse sans demande : comptes vides.
export async function etatsParEmpreintes(db: Pick<Db, 'select'>, empreintes: readonly string[], maintenant: Date): Promise<Map<string, ComptesEtat>> {
  const liste = [...new Set(empreintes)];
  if (liste.length === 0) return new Map();
  const e = demandesEtGroupes(maintenant, sql.raw('"dossiers"."demandeur_hache"'), inArray(dossiers.demandeurHache, liste));
  const lues = await db.select({ cle: sql<string>`"cle"`, ...mapNombres(colonnesEtat()) }).from(sql`${e} "etp"`).groupBy(sql`1`);
  const par = new Map(liste.map((x) => [x, { ...COMPTES_VIDES }]));
  for (const l of lues) par.set(l.cle, enComptes(l));
  return par;
}

// Segment de la liste (groupe, sujet), hors e-mails ignorés : la même condition pour la liste, les comptes et l'affichage par cliente. Avec le
// filtre « Demandes non réglées », la même chose lue sur la jointure "etx" (segmentEtat).
export const conditionSegment = (groupe: GroupeDemandes, sujet: string | null, maintenant: Date, f: FiltresDemandes = {}): SQL | undefined =>
  and(not(exclueEnBase), dansOnglet(groupe, groupeEnBase(maintenant)), conditionSujet(sujet), conditionFuturlog(f));

const colonnesDemande = (maintenant: Date, avecReponse = false) => ({
  id: dossiers.id, client: dossiers.demandeurHache, commande: dossiers.commande, recuLe: dateDemandeEnBase.mapWith(enDate), recuSource: sourceDateEnBase, etat: dossiers.etat,
  groupe: groupeEnBase(maintenant), sujet: sujetEnBase, prise: priseEnBase, futurlog: attendFuturlogEnBase, urgente: urgenteEnBase, nonLu: nonLuEnBase, serviceAEcrit: serviceAEcritEnBase,
  // Lue seulement pour l'onglet « En attente de la cliente » (jamais pour les autres, ni pour l'historique).
  repondueLe: (avecReponse ? repondueLeEnBase.mapWith(enDateOuNull) : sql<null>`null`) as SQL<Date | null>,
});

// Tri (lib/demandes-clientes.ts) : « Plus récentes d'abord » (défaut, l'ordre d'avant) ou « Attendent depuis le plus longtemps d’abord » : le dernier
// message le plus ancien d'abord (la date que montre la ligne, dateDemandeEnBase).
// « Le plus de demandes non réglées d'abord » (`nombre`) ordonne les clientes ; à l'intérieur, l'ordre récent.
const ordreDemandes = (tri: Tri): SQL[] => (tri === 'attente' ? [sql`${dateDemandeEnBase} asc`, asc(dossiers.id)] : [sql`${dateDemandeEnBase} desc`, desc(dossiers.id)]);

export function requeteDemandes(db: Pick<Db, 'select'>, groupe: GroupeDemandes, sujet: string | null, maintenant: Date, limite: number, decalage: number, tri: Tri = 'recentes', filtres: FiltresDemandes = {}) {
  const seuil = seuilDe(filtres);
  if (seuil !== null) {
    return db.select({ ...colonnesDemande(maintenant, groupe === 'attente'), groupe: sql<GroupeDemandes>`"etx"."groupe"` }).from(dossiers).innerJoin(etatDesDemandes(maintenant), joindreEtat)
      .where(segmentEtat(groupe, sujet, seuil, filtres)).orderBy(...ordreDemandes(tri)).limit(limite).offset(decalage);
  }
  return db.select(colonnesDemande(maintenant, groupe === 'attente')).from(dossiers)
    .where(conditionSegment(groupe, sujet, maintenant, filtres))
    .orderBy(...ordreDemandes(tri)).limit(limite).offset(decalage);
}

// ATTENTES-ONGLET-COHERENCE : « En attente de la cliente », UNE définition et UNE lecture. Une demande attend la cliente quand elle est dans le groupe
// `attente` de la liste (groupeEnBase : une réponse de l'équipe ou du service est partie, prévue ou tapée dans Gmail depuis son dernier message, sans
// traitement du service, ni close ni réglée ; un e-mail ignoré n'en est jamais une). Lue par le compteur de l'onglet (même expression, compterDemandes),
// les lignes « Réponse de la cliente » de « Ce que le service attend » (lireAttentesDuService) et le Journal du jour (store/journal-jour.ts, lecture
// passée par l'appelant). `depuis` : notre dernière réponse partie (repondueLeEnBase), sinon la date de la demande. `sujet` : le filtre de la page.
// `filtres` (revue adverse du lot C) : le filtre « Demandes non réglées » de la page, lu sur la même jointure que la liste (etatDesDemandes, segmentEtat) ;
// sans lui, le bloc comptait des demandes que l'onglet filtré ne montrait pas.
export async function demandesEnAttenteCliente(db: Pick<Db, 'select'>, maintenant: Date, sujet: string | null = null, filtres: FiltresDemandes = {}): Promise<{ dossierId: number; depuis: Date }[]> {
  const colonnes = { dossierId: dossiers.id, depuis: sql<Date>`coalesce(${repondueLeEnBase}, ${dateDemandeEnBase})`.mapWith(enDate) };
  const seuil = seuilDe(filtres);
  if (seuil !== null) {
    return db.select(colonnes).from(dossiers).innerJoin(etatDesDemandes(maintenant), joindreEtat).where(segmentEtat('attente', sujet, seuil, filtres)).orderBy(asc(dossiers.id));
  }
  return db.select(colonnes).from(dossiers).where(conditionSegment('attente', sujet, maintenant, filtres)).orderBy(asc(dossiers.id));
}

// « Ce que le service attend » (onglet « En attente », components/attentes-conversation.tsx) : la cliente par la lecture ci-dessus ; Futurlog, un geste de
// l'équipe et un événement par store/attentes.ts dossiersEnAttente. Les attentes « cliente » des conversations du moteur (en essai, rien n'est parti)
// n'y entrent pas : elles restent comptées à part, « en essai », dans le Journal du jour. Les filtres de la page (Sujet, « Demandes non réglées »)
// valent pour toutes les lignes.
export async function lireAttentesDuService(db: Pick<Db, 'select'>, maintenant: Date, sujet: string | null = null, filtres: FiltresDemandes = {}): Promise<DossierEnAttente[]> {
  const [lues, cliente] = await Promise.all([dossiersEnAttente(db, maintenant), demandesEnAttenteCliente(db, maintenant, sujet, filtres)]);
  let autres = lues.filter((a) => a.attenteDe !== 'cliente');
  const seuil = seuilDe(filtres);
  if ((sujet !== null || seuil !== null || filtres.futurlog === true) && autres.length > 0) {
    const ids = [...new Set(autres.map((a) => a.dossierId))];
    const gardes = new Set((seuil === null
      ? await db.select({ id: dossiers.id }).from(dossiers).where(and(inArray(dossiers.id, ids), conditionSujet(sujet), conditionFuturlog(filtres)))
      : await db.select({ id: dossiers.id }).from(dossiers).innerJoin(etatDesDemandes(maintenant), joindreEtat).where(and(inArray(dossiers.id, ids), conditionSujet(sujet), conditionNonReglees(seuil), conditionFuturlog(filtres)))
    ).map((l) => l.id));
    autres = autres.filter((a) => gardes.has(a.dossierId));
  }
  return [
    ...autres,
    ...cliente.map((c) => ({ dossierId: c.dossierId, attenteDe: 'cliente' as const, depuis: c.depuis, gelee: false, source: 'liste' as const })),
  ].sort((a, b) => a.depuis.getTime() - b.depuis.getTime() || a.dossierId - b.dossierId);
}

// ATTENTES-FICHE-1223 : la fiche d'une cliente dit aussi ce que l'onglet « En attente » montre ailleurs : ses demandes « À vous de répondre », et celles que
// l'équipe a portées elle-même chez Futurlog (aucune réclamation du service, donc absentes de dossiersEnAttente). Sans elles, la fiche écrivait « Rien
// n'attend pour elle » alors qu'une réponse était attendue. Une demande déjà nommée pour la même personne n'est pas répétée ; un e-mail ignoré n'y entre
// jamais. `depuis` : le dernier message de la cliente ; pour Futurlog, notre dernier message au logisticien quand il existe.
export async function lireAttentesDeLaCliente(db: Pick<Db, 'select'>, ids: readonly number[], maintenant: Date): Promise<DossierEnAttente[]> {
  if (ids.length === 0) return [];
  const garde = new Set(ids);
  const ecritFuturlog = sql`(select max(coalesce("fm"."envoye_le", "fm"."cree_le")) from "tickets_manuels" "fm" where "fm"."dossier_id" = "dossiers"."id" and "fm"."statut" not in ('annule', 'echec'))`;
  const [service, siennes] = await Promise.all([
    lireAttentesDuService(db, maintenant).then((l) => l.filter((a) => garde.has(a.dossierId))),
    db.select({ dossierId: dossiers.id, groupe: groupeEnBase(maintenant), demandeLe: dateDemandeEnBase.mapWith(enDate), futurlogLe: sql<Date>`coalesce(${ecritFuturlog}, ${dateDemandeEnBase})`.mapWith(enDate) })
      .from(dossiers).where(and(inArray(dossiers.id, [...ids]), not(exclueEnBase))),
  ]);
  const vues = new Set(service.map((a) => `${a.dossierId}:${a.attenteDe}`));
  const ajouts = siennes.flatMap((d): DossierEnAttente[] => {
    const attenteDe = d.groupe === 'aVous' || d.groupe === 'aConfirmer' ? 'equipe' as const : d.groupe === 'futurlog' ? 'futurlog' as const : null;
    if (attenteDe === null || vues.has(`${d.dossierId}:${attenteDe}`)) return [];
    return [{ dossierId: d.dossierId, attenteDe, depuis: attenteDe === 'equipe' ? d.demandeLe : d.futurlogLe, gelee: false, source: 'liste' }];
  });
  return [...service, ...ajouts].sort((a, b) => a.depuis.getTime() - b.depuis.getTime() || a.dossierId - b.dossierId);
}

// ATTENTES-NOMS : empreinte et commande de quelques demandes (pour lire le nom de la cliente dans Shopify) ; jamais l'adresse.
export function clientesDesDossiers(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<{ id: number; client: string | null; commande: string | null }[]> {
  if (ids.length === 0) return Promise.resolve([]);
  return db.select({ id: dossiers.id, client: dossiers.demandeurHache, commande: dossiers.commande }).from(dossiers).where(inArray(dossiers.id, [...ids]));
}

// Comptes des onglets : n'utilise pas conditionSegment (tous les groupes à la fois) ; les filtres y entrent explicitement, sinon les pastilles
// mentiraient sous un filtre actif.
export function requeteComptesDemandes(db: Pick<Db, 'select'>, sujet: string | null, maintenant: Date, filtres: FiltresDemandes = {}) {
  const seuil = seuilDe(filtres);
  if (seuil !== null) {
    return db.select({ groupe: sql<GroupeDemandes>`"etx"."groupe"`, n: sql<number>`count(*)`.mapWith(Number), ecrits: sql<number>`count(*) filter (where ${serviceAEcritEnBase})`.mapWith(Number) }).from(dossiers).innerJoin(etatDesDemandes(maintenant), joindreEtat)
      .where(and(conditionSujet(sujet), conditionNonReglees(seuil), conditionFuturlog(filtres))).groupBy(sql`1`);
  }
  // Le groupe est calculé une fois par demande dans la sous-requête (`offset 0` : jamais recopié) ; écrit dans le `group by`, il était compilé en double et le
  // compte prenait 7 s sur un Postgres où la compilation (jit) est active.
  const c = db.select({ groupe: sql<GroupeDemandes>`${groupeEnBase(maintenant)}`.as('groupe'), ecrit: sql<boolean>`${serviceAEcritEnBase}`.as('ecrit') }).from(dossiers)
    .where(sql`${and(not(exclueEnBase), conditionSujet(sujet), conditionFuturlog(filtres))} offset 0`).as('c');
  return db.select({ groupe: c.groupe, n: sql<number>`count(*)`.mapWith(Number), ecrits: sql<number>`count(*) filter (where ${c.ecrit})`.mapWith(Number) }).from(c).groupBy(c.groupe);
}

// Numéros de commande cités par les décisions des demandes (pour retrouver le nom de la cliente dans Shopify, lib/noms-clients.ts).
export function requeteNumerosCites(db: Pick<Db, 'select'>, ids: number[]) {
  return db.select({ dossierId: decisions.dossierId, retenu: decisions.numeroRetenu, extraits: decisions.numerosExtraits })
    .from(decisions).where(and(inArray(decisions.dossierId, ids), horsRejeu));
}

export async function lireDemandes(db: Pick<Db, 'select' | 'selectDistinctOn'>, groupe: GroupeDemandes, sujet: string | null, maintenant: Date, page: number, tri: Tri = 'recentes', filtres: FiltresDemandes = {}) {
  const lues = (await requeteDemandes(db, groupe, sujet, maintenant, PAR_PAGE + 1, (page - 1) * PAR_PAGE, tri, filtres)) as LigneDemande[];
  const lignes = lues.slice(0, PAR_PAGE);
  // Détail de « Autre » pour l'affichage seulement (jamais le filtre) ; lecture en échec : le sujet seul.
  const detail = await lireSousCategoriesDeDossiers(db, lignes.map((l) => l.id)).catch(() => new Map<number, SousCategorieLue>());
  return { lignes: lignes.map((l) => ({ ...l, sousCategorie: detail.get(l.id) ?? null })), suivante: lues.length > PAR_PAGE };
}

export async function compterDemandes(db: Pick<Db, 'select'>, sujet: string | null, maintenant: Date, filtres: FiltresDemandes = {}): Promise<Record<GroupeDemandes, number>> {
  const comptes: Record<GroupeDemandes, number> = { aVous: 0, aConfirmer: 0, futurlog: 0, attente: 0, traitees: 0, reglees: 0, autre: 0 };
  for (const l of await requeteComptesDemandes(db, sujet, maintenant, filtres)) {
    if (l.groupe === 'traitees') comptes.traitees += l.n;
    else { comptes[l.groupe as GroupeDemandes] = l.n; comptes.traitees += l.ecrits; } // l'onglet du service s'ajoute aux autres (dansOnglet)
  }
  return comptes;
}

// Lot U8 : groupe (et prise) de plusieurs demandes, par les mêmes expressions que la liste : la fiche cliente et la commande disent le même état
// que les Demandes (« À vous de répondre », « Réglée »), jamais l'état brut du fil (AUTO lu « Le service s'en occupe » pour une exception).
// `exclue` : un e-mail ignoré (exclueEnBase, la condition de la liste) ; la fiche ne le liste ni ne le compte (lib/demandes-etat.ts demandesVisibles).
export async function groupesDesDemandes(db: Pick<Db, 'select'>, ids: readonly number[], maintenant: Date): Promise<Map<number, { groupe: GroupeDemandes; prise: boolean; exclue: boolean }>> {
  if (ids.length === 0) return new Map();
  const lues = await db.select({ id: dossiers.id, groupe: groupeEnBase(maintenant), prise: priseEnBase, exclue: exclueEnBase }).from(dossiers).where(inArray(dossiers.id, [...ids]));
  return new Map(lues.map((l) => [l.id, { groupe: l.groupe as GroupeDemandes, prise: Boolean(l.prise), exclue: Boolean(l.exclue) }]));
}

// Groupe et sujet d'UNE demande (page d'une demande, titre de l'onglet), lus par les mêmes expressions que la liste. `exclue` : un e-mail ignoré,
// absent de la liste ; sa page reste lisible (null seulement pour une demande inconnue).
// `reponseGmailLe` (lot E1) : date de la réponse tapée dans Gmail qui compte pour le groupe (reponseGmailLeEnBase), null sinon.
export async function faitsDeLaDemande(db: Pick<Db, 'select'>, id: number, maintenant: Date): Promise<{ groupe: GroupeDemandes; sujet: string | null; exclue: boolean; reponseGmailLe: Date | null; recuLe: Date; recuSource: SourceDate; clienteAttend: boolean; clienteApresHumain: boolean } | null> {
  const [l] = await db.select({ groupe: groupeEnBase(maintenant), sujet: sujetEnBase, exclue: exclueEnBase, reponseGmailLe: reponseGmailLeEnBase, recuLe: dateDemandeEnBase.mapWith(enDate), recuSource: sourceDateEnBase, clienteAttend: clienteAttendEnBase, clienteApresHumain: clienteApresReponseGmailEnBase }).from(dossiers).where(eq(dossiers.id, id));
  const le = l?.reponseGmailLe ?? null;
  return l === undefined ? null : { groupe: l.groupe as GroupeDemandes, sujet: l.sujet, exclue: Boolean(l.exclue), reponseGmailLe: le === null ? null : le instanceof Date ? le : new Date(String(le)), recuLe: l.recuLe, recuSource: l.recuSource, clienteAttend: Boolean(l.clienteAttend), clienteApresHumain: Boolean(l.clienteApresHumain) };
}

// Ce que le service a fait, ou aurait fait, de plusieurs demandes (onglet « Traitées par le service », journal de la page) : codes et dates seulement,
// aucun texte de cliente. Les phrases sont composées par lib/traitement-service.ts.
export interface TraitementLu {
  decision: { id: number; route: string; codeMessage: string | null; actions: CodeAction[]; le: Date } | null; // dernière décision du routeur
  ombre: OmbreLue | null; // ce que le routeur aurait fait avant la réponse de l'équipe
  envoi: { statut: string; codeMessage: string; le: Date } | null; // dernière réponse du service, ni annulée ni en échec
  ticket: { statut: string; codeAction: string; le: Date } | null; // dernière réclamation Futurlog du service, ni refusée ni incertaine
  reponseEquipe: { source: 'gmail' | 'application'; le: Date | null; partie?: boolean } | null; // réponse de l'équipe depuis la dernière décision ; `partie` faux : prévue, pas encore partie
}
export async function traitementsDesDemandes(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<Map<number, TraitementLu>> {
  const par = new Map<number, TraitementLu>();
  if (ids.length === 0) return par;
  const liste = [...ids];
  const [decs, ombres, envs, tcks, manuels, gmails] = await Promise.all([
    db.select({ dossier: decisions.dossierId, id: decisions.id, route: decisions.routeAujourdhui, code: decisions.codeMessage, actions: decisions.actions, le: decisions.decideLe })
      .from(decisions).where(and(inArray(decisions.dossierId, liste), horsRejeu, not(decisionDeLExecuteur))).orderBy(asc(decisions.decideLe), asc(decisions.id)),
    lireOmbreDesDossiers(db, liste),
    db.select({ dossier: envois.dossierId, statut: envois.statut, code: envois.codeMessage, le: sql<Date>`coalesce(${envois.envoyeLe}, ${envois.creeLe})`.mapWith(enDate) })
      .from(envois).where(and(inArray(envois.dossierId, liste), not(inArray(envois.statut, ['annule', 'echec', 'ambigu'])))).orderBy(asc(envois.id)),
    db.select({ dossier: tickets.dossierId, statut: tickets.statut, code: tickets.codeAction, le: tickets.creeLe })
      .from(tickets).where(and(inArray(tickets.dossierId, liste), inArray(tickets.statut, ['prevu', 'cree']))).orderBy(asc(tickets.id)),
    db.select({ dossier: envoisManuels.dossierId, statut: envoisManuels.statut, le: sql<Date>`coalesce(${envoisManuels.envoyeLe}, ${envoisManuels.creeLe})`.mapWith(enDate) })
      .from(envoisManuels).where(and(inArray(envoisManuels.dossierId, liste), not(inArray(envoisManuels.statut, ['annule', 'echec', 'ambigu'])))).orderBy(asc(envoisManuels.id)),
    db.select({ dossier: dossiers.id, repondue: repondueDansGmailEnBase, le: reponseGmailLeEnBase }).from(dossiers).where(inArray(dossiers.id, liste)),
  ]);
  const base = (): TraitementLu => ({ decision: null, ombre: null, envoi: null, ticket: null, reponseEquipe: null });
  const de = (id: number): TraitementLu => par.get(id) ?? par.set(id, base()).get(id)!;
  for (const d of decs) if (d.dossier !== null) de(d.dossier).decision = { id: d.id, route: d.route, codeMessage: d.code, actions: d.actions, le: d.le }; // la plus récente écrase
  for (const [id, o] of ombres) de(id).ombre = o;
  for (const e of envs) if (e.dossier !== null) de(e.dossier).envoi = { statut: e.statut, codeMessage: e.code, le: e.le };
  for (const t of tcks) if (t.dossier !== null) de(t.dossier).ticket = { statut: t.statut, codeAction: t.code, le: t.le };
  for (const m of manuels) if (m.dossier !== null) {
    const t = de(m.dossier);
    if (t.decision === null || m.le > t.decision.le) t.reponseEquipe = { source: 'application', le: m.le, partie: m.statut === 'envoye' }; // brouillon_prevu, planifie, prevu : pas encore partie
  }
  for (const g of gmails) {
    const t = de(g.dossier);
    if (Boolean(g.repondue) && t.reponseEquipe === null) t.reponseEquipe = { source: 'gmail', le: g.le === null ? null : enDate(g.le) };
  }
  return par;
}

// Marques « C'est réglé » valables de plusieurs décisions, en une requête (même règle que store/traitement.ts, marqueDeLaDecision).
export async function marquesDesDecisions(db: Pick<Db, 'select'>, ids: number[]): Promise<Map<number, { par: string; le: Date }>> {
  if (ids.length === 0) return new Map();
  const lues = await db.select({ id: exceptionsTraitees.decisionId, par: exceptionsTraitees.traiteePar, le: exceptionsTraitees.traiteeLe }).from(exceptionsTraitees)
    .innerJoin(decisions, eq(decisions.id, exceptionsTraitees.decisionId))
    .where(and(inArray(exceptionsTraitees.decisionId, ids), sql`${exceptionsTraitees.traiteeLe} >= ${decisions.decideLe}`));
  return new Map(lues.map((m) => [m.id, { par: m.par, le: m.le }]));
}

// Conversation postée par un formulaire de la page de l'équipe : son empreinte (`e:` puis store/reglages.ts empreinteFil), jamais l'identifiant
// Gmail dans la page. Résolue parmi les conversations de la demande ; l'identifiant brut reste accepté (Détails techniques, administration).
export const valeurFil = (filId: string): string => `e:${empreinteFil(filId)}`;
export function resoudreFil(fils: readonly string[], valeur: string): string | null {
  if (fils.includes(valeur)) return valeur;
  if (!valeur.startsWith('e:')) return null;
  return fils.find((f) => valeurFil(f) === valeur) ?? null;
}

// « C'est réglé » ou « Pas réglé » sur plusieurs décisions d'une demande (app/(app)/exceptions/commandes-exceptions.ts) : UNE transaction, tout ou
// rien ; une décision qui n'est plus une exception (`pas_une_exception`) est passée et comptée à part ; toute autre erreur annule tout.
export async function gesteGroupe(
  db: Db, agir: (db: Db, d: { auteur: string; decisionId: number }) => Promise<'fait' | 'inchange'>, auteur: string, ids: readonly number[],
): Promise<{ changees: number; refus: string[] }> {
  return db.transaction(async (tx) => {
    let changees = 0;
    const refus: string[] = [];
    for (const decisionId of ids) {
      try {
        if ((await agir(tx as unknown as Db, { auteur, decisionId })) === 'fait') changees += 1;
      } catch (e) {
        if ((e as { code?: string } | null)?.code !== 'pas_une_exception') throw e;
        refus.push('pas_une_exception');
      }
    }
    return { changees, refus };
  });
}

// --- Affichage « Par cliente » (retour de Simon, 2026-11-15 ; règles dans lib/demandes-clientes.ts) ---

// Clé de la cliente en base : l'identité gardée au passage la plus récente de l'adresse (même lecture que store/identite.ts identitesParEmpreintes :
// retrouve_par posé, la décision la plus récente ; un identifiant null, plusieurs clients possibles, n'en est pas un), sinon l'empreinte, sinon la
// demande. Concordance avec cleClienteBase : lib/demandes-clientes-base.spec.ts.
export const cleClienteEnBase = sql.raw(`coalesce('s:' || (select "dci"."client_shopify_id" from "decisions" "dci"
    where "dci"."demandeur_hache" = "dossiers"."demandeur_hache" and "dci"."retrouve_par" is not null order by "dci"."decide_le" desc, "dci"."id" desc limit 1),
  'e:' || "dossiers"."demandeur_hache", 'd:' || "dossiers"."id")`) as SQL<string>;

// Borne de l'affichage : des clientes entières jusqu'à 100 demandes du segment ; au-delà, l'écran le dit (lib/vocabulaire-equipe.ts DEMANDES.parCliente.borne).
// Les noms se lisent pour toute la liste en une fois, eux-mêmes bornés (NUMEROS_MAX commandes, NOMS_FILS_MAX conversations) : une liste plus longue
// laisserait plus de cartes sans nom.
export const BORNE_PAR_CLIENTE = 100;
// Historique d'une cliente : ses 20 autres demandes les plus récentes ; au-delà, l'écran le dit.
export const HISTORIQUE_MAX = 20;

// Clientes du segment, en base : demandes par cliente, cumul dans l'ordre des cartes (la demande la plus pertinente de chacune : la plus récente,
// ou celle qui attend depuis le plus longtemps), nombre total de clientes. Au plus `limite` clientes lues (chacune a au moins une demande).
// Tri `nombre` (« Le plus de demandes non réglées d'abord ») et filtre : lus sur la jointure "etx" (toutes les demandes non ignorées de la clé), puis
// la plus récente.
export function requeteClientesDuSegment(db: Pick<Db, 'select'>, groupe: GroupeDemandes, sujet: string | null, maintenant: Date, tri: Tri, limite: number, filtres: FiltresDemandes = {}) {
  const recentes = sql`max(${dateDemandeEnBase}) desc, max(${dossiers.id}) desc`;
  const ordre = tri === 'attente' ? sql`min(${dateDemandeEnBase}) asc, min(${dossiers.id}) asc` : tri === 'nombre' ? sql`max("etx"."nr") desc, ${recentes}` : recentes;
  const comptes = {
    n: sql<number>`count(*)`.mapWith(Number),
    cumul: sql<number>`sum(count(*)) over (order by ${ordre} rows unbounded preceding)`.mapWith(Number),
    clientes: sql<number>`count(*) over ()`.mapWith(Number),
  };
  const seuil = seuilDe(filtres);
  if (seuil !== null || tri === 'nombre') {
    return db.select({ cle: sql<string>`"etx"."cle"`, ...comptes }).from(dossiers).innerJoin(etatDesDemandes(maintenant), joindreEtat)
      .where(segmentEtat(groupe, sujet, seuil, filtres)).groupBy(sql`1`).orderBy(ordre).limit(limite);
  }
  return db.select({ cle: cleClienteEnBase, ...comptes }).from(dossiers).where(conditionSegment(groupe, sujet, maintenant, filtres)).groupBy(sql`1`).orderBy(ordre).limit(limite);
}

const parmiCles = (cles: readonly string[]): SQL => sql`${cleClienteEnBase} in (${sql.join(cles.map((c) => sql`${c}`), sql`, `)})`;

export interface LigneDemandeCliente extends LigneDemande { cle: string }

// Autres demandes des clientes retenues (tous segments sauf le leur, hors e-mails ignorés) : les HISTORIQUE_MAX plus récentes de chaque clé, et leur
// nombre total en base (`total`), que l'écran dit même replié.
export function requeteHistoriqueClientes(db: Pick<Db, 'select'>, cles: readonly string[], groupe: GroupeDemandes, sujet: string | null, maintenant: Date) {
  const c = colonnesDemande(maintenant);
  const h = db.select({
    id: c.id, client: c.client, commande: c.commande, etat: c.etat,
    recuLe: sql<Date>`${dateDemandeEnBase}`.as('recu_le'), recuSource: sql<SourceDate>`${sourceDateEnBase}`.as('recu_source'), groupe: sql<GroupeDemandes>`${c.groupe}`.as('groupe'), sujet: sql<string | null>`${c.sujet}`.as('sujet'),
    prise: sql<boolean>`${c.prise}`.as('prise'), cle: sql<string>`${cleClienteEnBase}`.as('cle'),
    rang: sql<number>`row_number() over (partition by ${cleClienteEnBase} order by ${dateDemandeEnBase} desc, ${dossiers.id} desc)`.as('rang'),
    total: sql<number>`count(*) over (partition by ${cleClienteEnBase})`.as('total'),
  }).from(dossiers)
    .where(and(not(exclueEnBase), parmiCles(cles), sql`not coalesce(${conditionSegment(groupe, sujet, maintenant)}, false)`))
    .as('h');
  return db.select().from(h).where(sql`${h.rang} <= ${HISTORIQUE_MAX}`);
}

export interface LectureParCliente {
  segment: LigneDemandeCliente[];
  historique: LigneDemandeCliente[];
  totaux: Map<string, number>; // autres demandes de chaque clé, en base (l'historique lu en montre HISTORIQUE_MAX au plus)
  clientes: number; // clientes du segment, en base (avant la fusion par commande citée)
  coupe: boolean; // la borne a retenu moins de clientes que le segment n'en compte
  etats: Map<string, ComptesEtat>; // bilan de chaque clé retenue, sur toutes ses demandes non ignorées (requeteEtatClientes)
}

export async function lireDemandesParCliente(db: Pick<Db, 'select' | 'selectDistinctOn'>, groupe: GroupeDemandes, sujet: string | null, maintenant: Date, tri: Tri, filtres: FiltresDemandes = {}): Promise<LectureParCliente> {
  const groupes = await requeteClientesDuSegment(db, groupe, sujet, maintenant, tri, BORNE_PAR_CLIENTE + 1, filtres);
  const cles = clientesRetenues(groupes, BORNE_PAR_CLIENTE);
  const clientes = groupes[0]?.clientes ?? 0;
  if (cles.length === 0) return { segment: [], historique: [], totaux: new Map(), clientes, coupe: false, etats: new Map() };
  // Le filtre n'est appliqué qu'ici, aux clés : toutes celles retenues le satisfont (segment et historique se lisent par parmiCles).
  const [segment, autres, etats] = await Promise.all([
    db.select({ ...colonnesDemande(maintenant, groupe === 'attente'), cle: cleClienteEnBase }).from(dossiers)
      .where(and(conditionSegment(groupe, sujet, maintenant), parmiCles(cles))).orderBy(...ordreDemandes(tri)) as Promise<LigneDemandeCliente[]>,
    requeteHistoriqueClientes(db, cles, groupe, sujet, maintenant),
    lireEtatClientes(db, cles, maintenant),
  ]);
  const totaux = new Map(autres.map((a) => [a.cle, Number(a.total)]));
  const historique: LigneDemandeCliente[] = autres.map((a) => ({ id: a.id, client: a.client, commande: a.commande, etat: a.etat, recuLe: enDate(a.recuLe), recuSource: a.recuSource, groupe: a.groupe, sujet: a.sujet, prise: Boolean(a.prise), cle: a.cle }));
  const detail = await lireSousCategoriesDeDossiers(db, [...segment, ...historique].map((l) => l.id)).catch(() => new Map<number, SousCategorieLue>());
  const avecDetail = (l: LigneDemandeCliente): LigneDemandeCliente => ({ ...l, prise: Boolean(l.prise), sousCategorie: detail.get(l.id) ?? null });
  return { segment: segment.map(avecDetail), historique: historique.map(avecDetail), totaux, clientes, coupe: clientes > cles.length, etats };
}
