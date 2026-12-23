import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  PLAFOND_ENVOIS_DEFAUT, demarrerPassage, deverrouiller, erreurCourte, exigerTables, fusionnerObservation, hacherDemandeur, interrupteurDeValeur, ligneDecision,
  normaliserUrl, plafondDeValeur, reglagesDeLignes, reglagesOuverts, requeteAutreCas, requeteDecision, requeteEchec, requeteDerniereDemandeDuFil, requeteEnvoisDuFil, requeteEnvoisRecents,
  requeteModeCron, requeteModesFlux, requeteNumerosDuDemandeur, requeteReglagesAvantEcriture, requeteTicketsF1, resumerEnvoisDuFil,
  resumerTicketsF1, verrouiller, requeteAnnulerEnvoi, requeteEnvoisAReconcilier, requeteEnvoisDus, requeteIssueEnvoi, requeteIssueTicket,
  requeteMarquerPrevu, requeteRendrePlanifie, requeteDecisionsSansLigne, requeteEnvoisEnAttente, requeteTicketsAReconcilier, requeteTicketsCreesSansEmail, requetePlanifierEnvoi, requeteReporterEnvoi, requeteReserverTicket,
  FLUX, etatsDisjoncteurDeLignes, reglagesAlertesDeLignes, requeteAlerteRecente, requeteAlertesAEnvoyer, requeteDecisionsDepuis, requeteDerniereFermeture,
  requeteEcrireAlerte, requeteEcrireParametre, requeteEtatsDisjoncteur, requeteJourAlertes, requeteJourBrouillons, requeteJourEnvois, requeteJourTickets,
  requeteJourTicketsSimules, requetePassagesDepuis, requetePassagesPlanifies, requeteReclamerAlertes, requeteReglagesAlertes, requeteRendreAlertes, estVersionRejeu,
} from './db.ts';
import { SUFFIXE_REJEU } from '../jobs/entree.ts';
import type { Observation } from './db.ts';
import { DOSSIER_MIGRATIONS, migrerEnSortie } from './migrer.ts';

const CLE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
process.env.SAV_CLE_HACHAGE = CLE; // clé fictive : hacherDemandeur l'exige à l'appel
import {
  CODES_TICKET, ETATS_FIL, MODES_PASSAGE, STATUTS_BROUILLON, STATUTS_ENVOI, STATUTS_TICKET, TYPES_ALERTE, brouillons, observationsColis, ticketsSimules, ticketsTest,
} from './schema.ts';
import type { Sortie } from '../core/route/types.ts';

// postgres() est paresseux : aucune socket ne s'ouvre sans requête. On ne fait que lire le SQL construit.
const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });

const sortie: Sortie = {
  route: 'modele_brow_x',
  routeAujourdhui: 'modele_brow_x',
  modele: 'client-colisee-en-attente',
  codeMessage: 'T1',
  actions: [],
  urgente: false,
  motif: 'colisee_en_attente',
  regle: '§4 ligne A2',
  prenom: 'Camille',
  variante: null,
  envoiAuPlusTot: null,
  diagnostic: {
    etape: 'x', sansClassifieur: false, numerosStricts: ['#15400'], numeroRetenu: '#15400',
    numeroFaible: false, familles: [], signaux: [], identiteConfirmee: true,
  },
};

describe('connexion', () => {
  it('refuse l\'hôte pooleur, qui casserait le verrou de session', () => {
    assert.throws(() => normaliserUrl('postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/sav?sslmode=require'), /directe/);
  });

  it('retire channel_binding et garde sslmode', () => {
    const url = normaliserUrl('postgresql://u:p@ep-x.eu-central-1.aws.neon.tech/sav?sslmode=require&channel_binding=require');
    assert.ok(!url.includes('channel_binding'));
    assert.ok(url.includes('sslmode=require'));
  });

  it('refuse une URL illisible ou d\'un autre schéma sans l\'afficher', () => {
    assert.throws(() => normaliserUrl(''), /DATABASE_URL/);
    assert.throws(() => normaliserUrl('http://secret@example.com/x'), (e: Error) => !e.message.includes('secret'));
  });
});

describe('verrou', () => {
  const faux = (ok: unknown) => async () => [{ ok }];

  it('refuse de démarrer si un autre passage tient le verrou', async () => {
    assert.equal(await verrouiller(faux(false)), false);
    assert.equal(await verrouiller(faux(true)), true);
  });

  it('interroge pg_try_advisory_lock puis pg_advisory_unlock', async () => {
    const vus: string[] = [];
    const espion = async (chaines: TemplateStringsArray) => (vus.push(chaines.join('?')), [{ ok: true }]);
    await verrouiller(espion);
    await deverrouiller(espion);
    assert.match(vus[0], /pg_try_advisory_lock\(hashtext\(\?\)\)/);
    assert.match(vus[1], /pg_advisory_unlock\(hashtext\(\?\)\)/);
  });
});

describe('tables exigées (les CLI ne migrent pas)', () => {
  it('interroge to_regclass par table ; rien ne manque : aucune erreur', async () => {
    const vus: [string, unknown[]][] = [];
    const espion = async (chaines: TemplateStringsArray, ...valeurs: unknown[]) => (vus.push([chaines.join('?'), valeurs]), [{ absentes: [] }]);
    await exigerTables(espion, ['brouillons', 'tickets_test']);
    assert.match(vus[0]![0], /to_regclass/);
    assert.deepEqual(vus[0]![1], ['brouillons,tickets_test']);
  });

  it('table absente : erreur qui la nomme et donne la commande de migration', async () => {
    const faux = async () => [{ absentes: ['tickets_test'] }];
    await assert.rejects(exigerTables(faux, ['brouillons', 'tickets_test']),
      (e: Error) => e.message === 'tables absentes : tickets_test ; lancer node --env-file=.env store/migrer.ts');
  });
});

describe('erreur courte', () => {
  it('ne reprend jamais le message', () => {
    const e = new Error('Bonjour je suis Camille Dupont, ma commande');
    assert.equal(erreurCourte(e), 'Error');
  });

  it('garde le nom et le code sûr', () => {
    class ErreurGmail extends Error { code = 'rate_limit'; }
    assert.equal(erreurCourte(new ErreurGmail('texte libre')), 'Error:rate_limit');
  });

  it('écarte un code ou une chaîne non sûrs, et reste borné', () => {
    assert.equal(erreurCourte('texte du client avec espaces'), 'erreur');
    assert.equal(erreurCourte({ name: 'E', code: 'a b' }), 'E');
    assert.equal(erreurCourte(null), 'erreur');
    assert.ok(erreurCourte({ name: 'N'.repeat(500), code: 'x'.repeat(500) }).length <= 200);
  });
});

describe('observations de colis', () => {
  const t = (jour: number) => new Date(Date.UTC(2026, 10, jour, 9));

  it('première vue : tout part de cet instant, colisé seulement s\'il l\'est', () => {
    const o = fusionnerObservation(null, { commande: '#15400', etat: 30, colise: true }, t(2));
    assert.deepEqual([o.premiereVue, o.etatDepuis, o.coliseDepuis], [t(2), t(2), t(2)]);
    assert.equal(fusionnerObservation(null, { commande: '#1', etat: 25, colise: false }, t(2)).coliseDepuis, null);
  });

  it('même état : seule la dernière vue avance', () => {
    const a = fusionnerObservation(null, { commande: '#15400', etat: 40, colise: true }, t(2));
    const b = fusionnerObservation(a, { commande: '#15400', etat: 40, colise: true }, t(5));
    assert.deepEqual([b.premiereVue, b.etatDepuis, b.coliseDepuis, b.derniereVue], [t(2), t(2), t(2), t(5)]);
  });

  it('changement d\'état : immobileJO repart, l\'âge de colisage est conservé', () => {
    const a = fusionnerObservation(null, { commande: '#15400', etat: 30, colise: true }, t(2));
    const b = fusionnerObservation(a, { commande: '#15400', etat: 40, colise: true }, t(4));
    assert.deepEqual([b.etatDepuis, b.coliseDepuis, b.premiereVue], [t(4), t(2), t(2)]);
  });

  it('colis qui cesse d\'être colisé puis l\'est de nouveau : l\'âge repart', () => {
    let o: Observation | null = fusionnerObservation(null, { commande: '#1', etat: 30, colise: true }, t(2));
    o = fusionnerObservation(o, { commande: '#1', etat: 25, colise: false }, t(3));
    assert.equal(o.coliseDepuis, null);
    o = fusionnerObservation(o, { commande: '#1', etat: 30, colise: true }, t(4));
    assert.deepEqual(o.coliseDepuis, t(4));
  });

  // Migration 0060 : etatAvantVuLe = dernière vue dans l'état précédent, posée au changement d'état.
  it('etatAvantVuLe : nul à la première vue', () => {
    assert.equal(fusionnerObservation(null, { commande: '#15400', etat: 60, colise: true }, t(2)).etatAvantVuLe, null);
  });
  it('etatAvantVuLe : au changement d\'état, l\'ancienne dernière vue ; maintenu tant que l\'état ne change pas', () => {
    let o = fusionnerObservation(null, { commande: '#15400', etat: 60, colise: true }, t(2));
    o = fusionnerObservation(o, { commande: '#15400', etat: 60, colise: true }, t(3));
    o = fusionnerObservation(o, { commande: '#15400', etat: 90, colise: true }, t(6));
    assert.deepEqual([o.etatAvantVuLe, o.etatDepuis], [t(3), t(6)]);
    o = fusionnerObservation(o, { commande: '#15400', etat: 90, colise: true }, t(7));
    o = fusionnerObservation(o, { commande: '#15400', etat: 90, colise: true }, t(8));
    assert.deepEqual([o.etatAvantVuLe, o.etatDepuis, o.derniereVue], [t(3), t(6), t(8)], 'conservée');
  });
  // Revue adverse : l'ancien titre (« la borne est la dernière vue de l'état quitté ») figeait comme attendu une borne postérieure à une livraison déjà vue.
  // etatAvantVuLe reste la dernière vue de l'état quitté ; livreeVueLe, première vue en 90, n'est jamais réécrite et dit que le 90 courant n'est pas le premier.
  it('retour d\'état 90, autre, 90 : etatAvantVuLe suit l\'état quitté, livreeVueLe garde la première vue en 90', () => {
    let o = fusionnerObservation(null, { commande: '#1', etat: 60, colise: true }, t(2));
    assert.equal(o.livreeVueLe, null);
    o = fusionnerObservation(o, { commande: '#1', etat: 90, colise: true }, t(4));
    assert.deepEqual([o.livreeVueLe, o.etatDepuis], [t(4), t(4)]);
    o = fusionnerObservation(o, { commande: '#1', etat: 90, colise: true }, t(5));
    o = fusionnerObservation(o, { commande: '#1', etat: 60, colise: true }, t(6));
    assert.deepEqual([o.etatAvantVuLe, o.livreeVueLe], [t(5), t(4)]);
    o = fusionnerObservation(o, { commande: '#1', etat: 90, colise: true }, t(7));
    assert.deepEqual([o.etatAvantVuLe, o.livreeVueLe, o.etatDepuis], [t(6), t(4), t(7)], 'jamais réécrite au retour en 90');
  });
  it('livreeVueLe : posée à la première vue si elle est livrée, nulle sinon', () => {
    assert.deepEqual(fusionnerObservation(null, { commande: '#1', etat: 90, colise: false }, t(2)).livreeVueLe, t(2));
    assert.equal(fusionnerObservation(null, { commande: '#1', etat: 70, colise: false }, t(2)).livreeVueLe, null);
  });
  it('etatAvantVuLe : une ligne d\'avant la migration (champ nul) le reste tant que l\'état ne change pas', () => {
    const avant: Observation = { commande: '#1', etat: 90, colise: false, premiereVue: t(2), derniereVue: t(3), etatDepuis: t(2), coliseDepuis: null, etatAvantVuLe: null, livreeVueLe: null };
    assert.equal(fusionnerObservation(avant, { commande: '#1', etat: 90, colise: false }, t(4)).etatAvantVuLe, null);
  });
  it('livreeVueLe d\'une ligne d\'avant la migration : déjà en 90, ou état changé depuis la première vue (historique inconnu) : sa première vue ; sinon nulle', () => {
    const avant = (p: Partial<Observation>): Observation => ({ commande: '#1', etat: 60, colise: false, premiereVue: t(2), derniereVue: t(5), etatDepuis: t(2), coliseDepuis: null, etatAvantVuLe: null, livreeVueLe: null, ...p });
    assert.deepEqual(fusionnerObservation(avant({ etat: 90, etatDepuis: t(3) }), { commande: '#1', etat: 90, colise: false }, t(6)).livreeVueLe, t(2), 'en 90');
    assert.deepEqual(fusionnerObservation(avant({ etat: 90 }), { commande: '#1', etat: 60, colise: false }, t(6)).livreeVueLe, t(2), 'en 90 depuis sa première vue, puis sortie de 90 : déjà livrée');
    assert.deepEqual(fusionnerObservation(avant({ etatDepuis: t(4) }), { commande: '#1', etat: 90, colise: false }, t(6)).livreeVueLe, t(2), 'état changé : peut-être déjà 90');
    assert.deepEqual(fusionnerObservation(avant({}), { commande: '#1', etat: 90, colise: false }, t(6)).livreeVueLe, t(6), 'toujours 60 depuis la première vue : historique connu');
    assert.equal(fusionnerObservation(avant({}), { commande: '#1', etat: 60, colise: false }, t(6)).livreeVueLe, null);
    const nouvelle = avant({ etatDepuis: t(4), etatAvantVuLe: t(3) });
    assert.equal(fusionnerObservation(nouvelle, { commande: '#1', etat: 60, colise: false }, t(6)).livreeVueLe, null, 'ligne écrite après la migration : son historique est connu');
  });

  it('l\'upsert remplace tout sauf la clé', () => {
    const o = fusionnerObservation(null, { commande: '#15400', etat: 30, colise: true }, t(2));
    const { commande: _c, ...set } = o;
    const q = db.insert(observationsColis).values(o).onConflictDoUpdate({ target: observationsColis.commande, set }).toSQL();
    assert.match(q.sql, /on conflict \("commande"\) do update set/);
    assert.ok(q.sql.includes('"etat_depuis" = $'));
    assert.ok(q.sql.includes('"etat_avant_vu_le" = $'));
  });
});

describe('décision', () => {
  const entree = {
    passageId: 7, filId: 'fil1', messageGmail: 'msg1', versionRouteur: 'v1', sortie,
    A: { intention: 'suivi_colis', langue: 'fr' } as never, B: null, tokens: { entree: 3000, sortie: 300 },
    demandeurHache: hacherDemandeur('Cliente@Exemple.test'), numerosExtraits: ['#15400', '#15401'],
  };

  it('garde le haché du demandeur, les n° extraits, la variante, le modèle et la présence du prénom, jamais le prénom', () => {
    const l = ligneDecision(entree);
    assert.deepEqual(l.numerosExtraits, ['#15400', '#15401']);
    assert.match(l.demandeurHache!, /^[0-9a-f]{64}$/);
    assert.equal(l.modele, 'client-colisee-en-attente');
    assert.equal(l.variante, null);
    assert.equal(l.prenomPresent, true);
    assert.equal(ligneDecision({ ...entree, sortie: { ...sortie, prenom: null } }).prenomPresent, false);
  });

  it('haché du demandeur : HMAC à clé (SAV_CLE_HACHAGE), insensible à la casse, null pour une adresse vide', () => {
    assert.equal(hacherDemandeur(' Cliente@Exemple.test '), hacherDemandeur('cliente@exemple.test'));
    assert.notEqual(hacherDemandeur('cliente@exemple.test'), hacherDemandeur('autre@exemple.test'));
    assert.equal(hacherDemandeur('cliente@exemple.test'), createHmac('sha256', CLE).update('cliente@exemple.test').digest('hex'));
    // L'ancien sha256 au préfixe public se retrouvait par dictionnaire d'adresses : il ne doit plus sortir.
    assert.notEqual(hacherDemandeur('cliente@exemple.test'), createHash('sha256').update('browx-sav:cliente@exemple.test').digest('hex'));
    assert.equal(hacherDemandeur(''), null);
  });

  it('haché du demandeur sans clé : erreur à l\'appel, jamais l\'adresse dans le message', () => {
    const avant = process.env.SAV_CLE_HACHAGE;
    delete process.env.SAV_CLE_HACHAGE;
    try {
      assert.throws(() => hacherDemandeur('cliente@exemple.test'), (e: Error) => /^SAV_CLE_HACHAGE absente/.test(e.message) && !e.message.includes('cliente'));
    } finally {
      process.env.SAV_CLE_HACHAGE = avant;
    }
  });

  it('R11 f : cherche le n° dans les n° extraits ou retenus des autres fils, hors exclusions', () => {
    const q = requeteAutreCas(db, 'fil1', '#15400', new Date('2026-09-11T00:00:00Z')).toSQL();
    assert.match(q.sql, /"numero_retenu" = \$1 or \$2 = any\("decisions"\."numeros_extraits"\)/);
    assert.match(q.sql, /"fil_id" <> \$3/);
    assert.match(q.sql, /not "decisions"\."motif" like \$5/);
    assert.equal(q.params[4], 'exclusion\\_%');
    assert.match(q.sql, /not "decisions"\."version_routeur" like \$6/);
    assert.equal(q.params[5], '%\\-rejeu');
  });

  it('R4 : n° du même demandeur, hors message courant', () => {
    const q = requeteNumerosDuDemandeur(db, 'h', new Date('2026-09-11T00:00:00Z'), 'msg1').toSQL();
    assert.match(q.sql, /select "numeros_extraits" from "decisions" where \("decisions"\."demandeur_hache" = \$1 and "decisions"\."message_gmail" <> \$2/);
    assert.match(q.sql, /not "decisions"\."version_routeur" like \$4/, 'les décisions d\'un rejeu ne comptent pas (R4)');
  });

  it('réduit la sortie du routeur à des codes et des identifiants', () => {
    const l = ligneDecision(entree);
    assert.equal(l.numeroRetenu, '#15400');
    assert.equal(l.langue, 'fr');
    assert.equal(l.intentionA, 'suivi_colis');
    assert.equal(l.intentionB, null);
    assert.equal(l.tokensEntree, 3000);
    assert.ok(!('prenom' in l), 'le prénom du client ne va pas en base');
    assert.ok(!Object.values(l).includes('Camille'));
  });

  it('upsert idempotent sur (message Gmail, version du routeur)', () => {
    const q = requeteDecision(db, ligneDecision(entree)).toSQL();
    assert.match(q.sql, /on conflict \("message_gmail","version_routeur"\) do update set/);
    assert.ok(!/do update set[^]*"message_gmail" = /.test(q.sql), 'la clé de conflit n\'est pas réécrite');
    assert.ok(q.sql.includes('"route" = $'));
  });
});

describe('envois et tickets réels : lectures du passage (phase 1)', () => {
  const t = (iso: string) => new Date(iso);

  it('plafond C14 : absent = 60 (Simon, 2026-11-11), entier de 1 à 9999, toute autre valeur lève', () => {
    assert.equal(PLAFOND_ENVOIS_DEFAUT, 60);
    assert.equal(plafondDeValeur(null), 60);
    assert.equal(plafondDeValeur('7'), 7);
    assert.equal(plafondDeValeur('9999'), 9999);
    for (const v of ['', '0', '-1', '1.5', 'abc', ' 7', '07', '10000'])
      assert.throws(() => plafondDeValeur(v), /^Error: plafond_envois_passage : valeur invalide$/, JSON.stringify(v));
  });

  it('envois du fil : dernier envoi constaté (code du message) ; prevu ou ambigu = tenté', () => {
    const l = (codeMessage: string, statut: 'envoye' | 'prevu' | 'ambigu', le: string) => ({ codeMessage, statut, le: t(le) });
    const aucun = { messageIds: [], gmailIds: [], attente: [] };
    assert.deepEqual(resumerEnvoisDuFil([]), { dernierEnvoye: null, tente: false, nos: aucun });
    assert.deepEqual(resumerEnvoisDuFil([l('T6', 'envoye', '2026-11-09'), l('T9', 'envoye', '2026-11-02')]), { dernierEnvoye: 'T6', tente: false, nos: aucun });
    assert.deepEqual(resumerEnvoisDuFil([l('T6', 'prevu', '2026-11-09'), l('T9', 'envoye', '2026-11-02')]), { dernierEnvoye: 'T9', tente: true, nos: aucun });
    assert.deepEqual(resumerEnvoisDuFil([l('T6', 'ambigu', '2026-11-09')]), { dernierEnvoye: null, tente: true, nos: aucun });
  });

  it('lot L4, défaut 1 : une relance (T24, T27) n\'est jamais le dernier envoi du fil ; tente et nos la comptent', () => {
    const l = (codeMessage: string, statut: 'envoye' | 'prevu', le: string, messageId: string) => ({ codeMessage, statut, le: t(le), messageId, gmailMessageId: null });
    const r = resumerEnvoisDuFil([l('T24', 'envoye', '2026-11-12', '<r@x>'), l('T4', 'envoye', '2026-11-02', '<q@x>')]);
    assert.deepEqual(r, { dernierEnvoye: 'T4', tente: false, nos: { messageIds: ['<r@x>', '<q@x>'], gmailIds: [], attente: [] } });
    assert.equal(resumerEnvoisDuFil([l('T27', 'envoye', '2026-11-12', '<r@x>'), l('T6', 'envoye', '2026-11-02', '<q@x>')]).dernierEnvoye, 'T6');
    assert.equal(resumerEnvoisDuFil([l('T27', 'prevu', '2026-11-12', '<r@x>')]).tente, true);
    assert.equal(resumerEnvoisDuFil([l('T27', 'envoye', '2026-11-12', '<r@x>')]).dernierEnvoye, null);
  });

  it('nos envois du fil : Message-ID choisis et ids Gmail rendus, prevu, envoye et ambigu seulement', () => {
    const l = (statut: 'envoye' | 'prevu' | 'ambigu', messageId: string, gmailMessageId: string | null) => ({ codeMessage: 'T6', statut, le: t('2026-11-09'), messageId, gmailMessageId });
    const r = resumerEnvoisDuFil([l('envoye', '<a@x>', 'g1'), l('ambigu', '<b@x>', null), l('prevu', '<c@x>', null)]);
    assert.deepEqual(r.nos, { messageIds: ['<a@x>', '<b@x>', '<c@x>'], gmailIds: ['g1'], attente: [] });
    // Lot 5 : une réponse d'attente (T15) est rangée à part, Message-ID et id Gmail ; T6 jamais.
    const t15 = resumerEnvoisDuFil([{ ...l('envoye', '<q@x>', 'g9'), codeMessage: 'T15' }, l('envoye', '<a@x>', 'g1')]);
    assert.deepEqual(t15.nos.attente, ['<q@x>', 'g9']);
    // La requête lit les deux identifiants (sans eux, rien ne reconnaîtrait nos envois dans le fil).
    assert.match(requeteEnvoisDuFil(db, 'f').toSQL().sql, /^select "code_message", "statut", coalesce\("envoye_le", "cree_le"\), "message_id", "gmail_message_id", \(select case when 'attestation_jointe' = any[^;]*? where "doc"\."id" = "envois"\."redaction_id"\), exists \(select 1 from "decisions" "dat" where "dat"."message_gmail" = 'attente:' \|\| "envois"."message_id"\) from "envois"/);
    // ATTENTE-IA-1222 : réponse de l'IA marquée attente par l'exécuteur, rangée comme une T15 ; sans la marque, une réponse.
    const ia = resumerEnvoisDuFil([{ ...l('envoye', '<i@x>', 'g7'), codeMessage: 'REDACTION', attente: true }, { ...l('envoye', '<j@x>', 'g8'), codeMessage: 'REDACTION', attente: false }]);
    assert.deepEqual(ia.nos.attente, ['<i@x>', 'g7']);
  });

  it('REPRISE-APRES-DEMANDE-1203 : dernière T9 envoyée du fil, jointe à sa décision (variante et message d origine), codes et identifiants seuls', () => {
    const q = requeteDerniereDemandeDuFil(db, 'fil1', 'msg9').toSQL();
    assert.equal(q.sql, 'select "envois"."message_id", "envois"."gmail_message_id", "decisions"."message_gmail", "decisions"."variante", '
      + '(select count(*)::int from decisions d where d.fil_id = "envois"."fil_id" and d.id > "envois"."decision_id" and d.message_gmail <> $1) from "envois" '
      + 'inner join "decisions" on "decisions"."id" = "envois"."decision_id" where ("envois"."fil_id" = $2 and "envois"."statut" = $3 and "envois"."code_message" = $4) '
      + 'order by coalesce("envois"."envoye_le", "envois"."cree_le") desc limit $5');
    assert.deepEqual(q.params, ['msg9', 'fil1', 'envoye', 'T9', 1]);
  });

  it('envois du fil : statuts lus envoye, prevu, ambigu (jamais echec), du plus récent au plus ancien', () => {
    const q = requeteEnvoisDuFil(db, 'fil1').toSQL();
    assert.match(q.sql, /from "envois" where \("envois"\."fil_id" = \$1 and "envois"\."statut" in \(\$2, \$3, \$4\)\) order by coalesce\("envois"\."envoye_le", "envois"\."cree_le"\) desc$/);
    assert.deepEqual(q.params, ['fil1', 'envoye', 'prevu', 'ambigu']);
  });

  it('R4 et doublon 7 jours : statuts lus par demandeur OU commande ; planifie seulement par (demandeur ET n° cité ou sans n°) et jamais celle du fil lui-même', () => {
    const depuis = t('2026-09-11T00:00:00Z');
    const q = requeteEnvoisRecents(db, 'h', ['#15400', '#15401'], depuis)!.toSQL();
    assert.match(q.sql, /where \(\(\(\("envois"\."demandeur_hache" = \$1 or "envois"\."commande" in \(\$2, \$3\)\) and "envois"\."statut" in \(\$4, \$5, \$6\)\) or \("envois"\."statut" = \$7 and "envois"\."demandeur_hache" = \$8\)\) and \("envois"\."envoye_le" > \$9 or \("envois"\."envoye_le" is null and "envois"\."cree_le" > \$10\)\)\)$/);
    assert.deepEqual(q.params, ['h', '#15400', '#15401', 'envoye', 'prevu', 'ambigu', 'planifie', 'h', depuis.toISOString(), depuis.toISOString()]);
    const f = requeteEnvoisRecents(db, 'h', ['#15400', '#15401'], depuis, 'fil1', ['#15401'])!.toSQL();
    // A2 (Simon, 2026-11-11) : n° cité = seule la même commande (ou un envoi sans n° du même demandeur) compte parmi les envois lus ; la commande
    // #15400 d'un autre dossier du même client n'est plus lue.
    assert.match(f.sql, /where \(\(\(\("envois"\."commande" in \(\$1\) or \("envois"\."demandeur_hache" = \$2 and "envois"\."commande" is null\)\) and "envois"\."statut" in \(\$3, \$4, \$5\)\) or \("envois"\."statut" = \$6 and "envois"\."demandeur_hache" = \$7 and \("envois"\."commande" is null or "envois"\."commande" in \(\$8\)\) and "envois"\."fil_id" <> \$9\)\)/);
    assert.deepEqual(f.params.slice(0, 9), ['#15401', 'h', 'envoye', 'prevu', 'ambigu', 'planifie', 'h', '#15401', 'fil1']);
    assert.match(f.sql, /left join "decisions" on "decisions"\."id" = "envois"\."decision_id"/, 'intention A de la décision de la ligne (doublon avant envoi)');
    // Colonnes lues : le routeur compare l'intention, la commande ; jobs/passage.ts rattache au fil de la ligne.
    assert.match(f.sql, /^select [^]*"envois"\."fil_id"[^]* from "envois"/, 'envois.fil_id');
    assert.match(f.sql, /^select [^]*"envois"\."commande"[^]* from "envois"/, 'envois.commande');
    assert.match(f.sql, /^select [^]*"decisions"\."intention_a"[^]* from "envois"/, 'decisions.intention_a');
    assert.match(requeteEnvoisRecents(db, null, ['#15400'], depuis)!.toSQL().sql, /where \(\("envois"\."commande" in \(\$1\) and "envois"\."statut" in \(\$2, \$3, \$4\)\) and /, 'sans demandeur : aucune ligne planifie');
    assert.match(requeteEnvoisRecents(db, 'h', [], depuis)!.toSQL().sql, /where \(\(\("envois"\."demandeur_hache" = \$1 and "envois"\."statut" in /);
    assert.equal(requeteEnvoisRecents(db, null, [], depuis), null, 'aucun filtre : aucune requête, jamais toute la table');
  });

  it('ticket F1 : issue inconnue (prevu, ambigu) = ambigu, l\'emporte sur un ticket créé ; ouvert sauf échec', () => {
    assert.deepEqual(resumerTicketsF1([]), { etat: null, ouvert: false });
    assert.deepEqual(resumerTicketsF1(['echec']), { etat: null, ouvert: false });
    assert.deepEqual(resumerTicketsF1(['cree']), { etat: 'confirme', ouvert: true });
    assert.deepEqual(resumerTicketsF1(['prevu']), { etat: 'ambigu', ouvert: true });
    assert.deepEqual(resumerTicketsF1(['cree', 'ambigu']), { etat: 'ambigu', ouvert: true });
    const q = requeteTicketsF1(db, ['#15400']).toSQL();
    assert.match(q.sql, /from "tickets" where \("tickets"\."code_action" = \$1 and "tickets"\."commande" in \(\$2\) and "tickets"\."statut" in \(\$3, \$4, \$5\)\)$/);
    assert.deepEqual(q.params, ['F1', '#15400', 'cree', 'prevu', 'ambigu']);
  });
});

describe('réglages par flux, mode du cron et relecture avant écriture (phase 2)', () => {
  it('interrupteur d\'arrêt : absent ou non = pas d\'arrêt, oui = arrêt, autre valeur lève', () => {
    assert.equal(interrupteurDeValeur(null), false);
    assert.equal(interrupteurDeValeur('non'), false);
    assert.equal(interrupteurDeValeur('oui'), true);
    for (const v of ['', 'Oui', 'true', '1']) assert.throws(() => interrupteurDeValeur(v), /^Error: interrupteur_arret : valeur inconnue$/, v);
  });

  it('mode du cron : la clé mode_cron exactement, une ligne', () => {
    const q = requeteModeCron(db).toSQL();
    assert.match(q.sql, /^select "valeur" from "parametres" where "parametres"\."cle" = \$1$/);
    assert.deepEqual(q.params, ['mode_cron']);
  });

  it('modes des flux : une requête par clés exactes (jamais LIKE, `_` y serait un joker)', () => {
    const q = requeteModesFlux(db).toSQL();
    // Flux manquants (2026-11-23) : six clés de plus ; argent (ouvarg, 2026-11-23) : une de plus.
    assert.match(q.sql, /from "parametres" where "parametres"\."cle" in \(\$1, \$2, \$3, \$4, \$5, \$6, \$7, \$8, \$9, \$10, \$11, \$12, \$13, \$14, \$15\)$/);
    assert.deepEqual(q.params, ['mode_flux_1', 'mode_flux_2', 'mode_flux_3', 'mode_flux_4', 'mode_precision', 'mode_question_produit', 'mode_produit_defectueux', 'mode_partenariat',
      'mode_livraison_avant_achat', 'mode_facture', 'mode_professionnel', 'mode_formation', 'mode_code_promo_fidelite', 'mode_frais_retour',
      'mode_remboursement_annulation']);
    assert.doesNotMatch(q.sql, /like/i);
  });

  it('relecture avant écriture : une requête sur les cinq clés du flux (marche ou arrêt compris, 2026-11-22) ; flux inconnu refusé avant la requête', () => {
    const q = requeteReglagesAvantEcriture(db, 'flux_4').toSQL();
    assert.match(q.sql, /^select "cle", "valeur" from "parametres" where "parametres"\."cle" in \(\$1, \$2, \$3, \$4, \$5\)$/);
    assert.deepEqual(q.params, ['interrupteur_arret', 'envoi_actif', 'mode_flux_4', 'disjoncteur_flux_4', 'marche_flux_4']);
    // Flux coupé : relu ici, il ferme l'écriture (reglagesOuverts) ; absent ou « marche » : rien ne change ; autre valeur : lève.
    const ouverts = [{ cle: 'envoi_actif', valeur: 'oui' }, { cle: 'mode_flux_4', valeur: 'envoi' }];
    assert.equal(reglagesOuverts(reglagesDeLignes('flux_4', ouverts)), true);
    assert.equal(reglagesOuverts(reglagesDeLignes('flux_4', [...ouverts, { cle: 'marche_flux_4', valeur: 'marche' }])), true);
    assert.equal(reglagesDeLignes('flux_4', [...ouverts, { cle: 'marche_flux_4', valeur: 'arret' }]).fluxCoupe, true);
    assert.equal(reglagesOuverts(reglagesDeLignes('flux_4', [...ouverts, { cle: 'marche_flux_4', valeur: 'arret' }])), false);
    assert.equal(reglagesOuverts(reglagesDeLignes('flux_4', [...ouverts, { cle: 'marche_flux_1', valeur: 'arret' }])), true, 'un autre flux coupé ne ferme pas celui-ci');
    assert.throws(() => reglagesDeLignes('flux_4', [{ cle: 'marche_flux_4', valeur: 'Arret' }]), /valeur inconnue/);
    for (const f of ['flux_9', 'flux_1_C', 'modele_brow_x', '']) {
      assert.throws(() => requeteReglagesAvantEcriture(db, f), /^Error: flux inconnu$/, f);
      assert.throws(() => reglagesDeLignes(f, []), /^Error: flux inconnu$/, f);
    }
  });

  it('relecture avant écriture : absent = position sûre (pas d\'arrêt, envoi coupé, ombre, disjoncteur fermé)', () => {
    assert.deepEqual(reglagesDeLignes('flux_1', []), { arret: false, envoiActif: false, modeFlux: 'ombre', disjoncteurOuvert: false });
  });

  it('relecture avant écriture : envoi_actif, seul « oui » ouvre ; disjoncteur, « ouvert » coupe le flux ; lignes d\'un autre flux ignorées', () => {
    const l = (cle: string, valeur: string) => ({ cle, valeur });
    assert.deepEqual(reglagesDeLignes('flux_1', [l('envoi_actif', 'oui'), l('mode_flux_1', 'envoi'), l('disjoncteur_flux_1', 'ferme')]),
      { arret: false, envoiActif: true, modeFlux: 'envoi', disjoncteurOuvert: false });
    assert.equal(reglagesDeLignes('flux_1', [l('envoi_actif', 'non')]).envoiActif, false);
    assert.equal(reglagesDeLignes('flux_1', [l('disjoncteur_flux_1', 'ouvert')]).disjoncteurOuvert, true);
    assert.equal(reglagesDeLignes('flux_1', [l('interrupteur_arret', 'oui')]).arret, true);
    assert.deepEqual(reglagesDeLignes('flux_1', [l('mode_flux_2', 'envoi'), l('disjoncteur_flux_2', 'ouvert')]),
      { arret: false, envoiActif: false, modeFlux: 'ombre', disjoncteurOuvert: false });
  });

  it('relecture avant écriture : toute valeur inconnue lève en nommant la clé, jamais une position supposée', () => {
    const l = (cle: string, valeur: string) => [{ cle, valeur }];
    for (const v of ['', 'Oui', 'true', 'ouvert']) assert.throws(() => reglagesDeLignes('flux_2', l('envoi_actif', v)), /^Error: envoi_actif : valeur inconnue$/, v);
    for (const v of ['', 'Ouvert', 'oui', 'fermé']) assert.throws(() => reglagesDeLignes('flux_2', l('disjoncteur_flux_2', v)), /^Error: disjoncteur_flux_2 : valeur inconnue$/, v);
    assert.throws(() => reglagesDeLignes('flux_2', l('mode_flux_2', 'auto')), /^Error: mode_flux_2 : valeur inconnue$/);
    assert.throws(() => reglagesDeLignes('flux_2', l('interrupteur_arret', 'stop')), /^Error: interrupteur_arret : valeur inconnue$/);
  });
});

describe('écriture : requêtes de planification, d\'exécution et de réconciliation (phase 3)', () => {
  const ligne = {
    passageId: 1, decisionId: 2, filId: 'f', messageGmail: 'm', codeMessage: 'T6' as const, modele: 'client-livre-non-recu-numero', messageId: '<x@y>',
    demandeurHache: 'h', commande: null, auPlusTot: new Date('2026-11-10T10:30:00Z'), prenomHache: 'p',
  };

  it('planification : une ligne planifie ; en conflit (fil, modèle), reprise seulement d\'une ligne planifie ou annule', () => {
    const q = requetePlanifierEnvoi(db, ligne).toSQL();
    assert.match(q.sql, /^insert into "envois" .* on conflict \("fil_id","code_message"\) do update set .* where "envois"\."statut" in \(\$\d+, \$\d+\) returning "id"$/);
    assert.deepEqual(q.params.slice(-2), ['planifie', 'annule']);
    assert.ok(q.params.includes('planifie'));
    assert.ok(!q.params.some((p) => p === 'envoye' || p === 'ambigu' || p === 'prevu' || p === 'echec'), 'jamais de reprise d\'une ligne partie ou en échec');
    assert.match(q.sql, /"message_id" = \$/); // nouvelle décision, nouveau Message-ID : l'ancien n'est jamais parti
    // Une replanification repart de zéro report (constat de revue 3) ; l'empreinte du prénom suit la nouvelle décision.
    assert.match(q.sql, /"reports" = \$\d+/);
    assert.match(q.sql, /"prenom_hache" = \$\d+/);
    assert.ok(q.params.includes(0));
  });

  it('report C1 : un de plus sur la ligne encore planifie seulement, le nouveau compte rendu', () => {
    const q = requeteReporterEnvoi(db, 5).toSQL();
    assert.match(q.sql, /^update "envois" set "reports" = "envois"\."reports" \+ 1 where \("envois"\."id" = \$1 and "envois"\."statut" = \$2\) returning "reports"$/);
    assert.deepEqual(q.params, [5, 'planifie']);
  });

  it('envois dus : statut planifie seul, au_plus_tot échu, joint à sa décision', () => {
    const q = requeteEnvoisDus(db, new Date('2026-11-10T10:30:00Z')).toSQL();
    assert.match(q.sql, /inner join "decisions" on "decisions"\."id" = "envois"\."decision_id" where \("envois"\."statut" = \$1 and "envois"\."au_plus_tot" <= \$2\)$/);
    assert.deepEqual(q.params, ['planifie', '2026-11-10T10:30:00.000Z']);
    // Ce que l'exécution relit : actions de la décision (F1 = ticket ouvert), reports C1, empreinte du prénom, instant de planification
    // (creeLe : instant de décision de la garde de T11 à 55 et 60, jobs/actions.ts gardeTemporelle).
    for (const c of ['"decisions"."actions"', '"envois"."reports"', '"envois"."prenom_hache"', '"envois"."cree_le"']) assert.ok(q.sql.includes(c), c);
    // Lot L4 : le code de la décision source, qui donne le flux d'une relance (jobs/actions.ts, lot L5).
    assert.ok(q.sql.includes('"decisions"."code_message"'), 'codeDecision');
  });

  it('intention : planifie devient prevu avec l\'empreinte, seulement depuis planifie', () => {
    const q = requeteMarquerPrevu(db, 5, 'emp').toSQL();
    assert.match(q.sql, /^update "envois" set "statut" = \$1, "empreinte" = \$2 where \("envois"\."id" = \$3 and "envois"\."statut" = \$4\) returning "id"$/);
    assert.deepEqual(q.params, ['prevu', 'emp', 5, 'planifie']);
    // Lot L5a : l'empreinte du modèle rendu est posée dans le même UPDATE, sous la même garde « seulement depuis planifie ».
    const m = requeteMarquerPrevu(db, 5, 'emp', 'abc').toSQL();
    assert.match(m.sql, /^update "envois" set "statut" = \$1, "empreinte" = \$2, "modele_empreinte" = \$3 where \("envois"\."id" = \$4 and "envois"\."statut" = \$5\) returning "id"$/);
    assert.deepEqual(m.params, ['prevu', 'emp', 'abc', 5, 'planifie']);
  });

  it('annulation : seulement depuis planifie ; issue : seulement depuis prevu ou ambigu, jamais depuis envoye', () => {
    const a = requeteAnnulerEnvoi(db, 5, 'nouveau_message').toSQL();
    assert.deepEqual(a.params, ['annule', 'nouveau_message', 5, 'planifie']);
    const i = requeteIssueEnvoi(db, 5, { statut: 'envoye', gmailMessageId: 'g1' }).toSQL();
    assert.match(i.sql, /"statut" = \$1, "detail" = \$2, "gmail_message_id" = \$3, "envoye_le" = now\(\) where \("envois"\."id" = \$4 and "envois"\."statut" in \(\$5, \$6\)\) returning "id"$/);
    assert.deepEqual(i.params, ['envoye', null, 'g1', 5, 'prevu', 'ambigu']);
    assert.doesNotMatch(requeteIssueEnvoi(db, 5, { statut: 'ambigu', detail: 'x' }).toSQL().sql, /envoye_le/);
  });

  it('réconciliation : prevu et ambigu récents', () => {
    const depuis = new Date('2026-09-11T00:00:00Z');
    const q = requeteEnvoisAReconcilier(db, depuis).toSQL();
    assert.match(q.sql, /inner join "decisions" on "decisions"\."id" = "envois"\."decision_id" where \("envois"\."statut" in \(\$1, \$2\) and "envois"\."cree_le" > \$3\)$/);
    assert.ok(q.sql.includes('"decisions"."actions"'), 'F1 : un ticket ouvert sans e-mail est urgent');
    // Lot 5 : une réponse d'attente retrouvée envoyée écrit son exception, avec le demandeur de la ligne.
    for (const c of ['"envois"."code_message"', '"envois"."demandeur_hache"']) assert.ok(q.sql.includes(c), c);
    assert.deepEqual(q.params, ['prevu', 'ambigu', depuis.toISOString()]);
  });

  it('réconciliation des tickets : prevu seulement, avec le fil et le demandeur de la décision', () => {
    const q = requeteTicketsAReconcilier(db).toSQL();
    assert.match(q.sql, /inner join "decisions" on "decisions"\."id" = "tickets"\."decision_id" where "tickets"\."statut" = \$1$/);
    assert.deepEqual(q.params, ['prevu']);
    for (const c of ['"decisions"."fil_id"', '"decisions"."demandeur_hache"', '"tickets"."decision_id"']) assert.ok(q.sql.includes(c), c);
  });

  it('tickets cree sans e-mail : cree, d\'un autre passage, sans ligne de son e-mail (T2 après F1, T5 après F2 ; F3 n\'attend aucun e-mail, lot C) du fil depuis le ticket, sans exception à la clé du ticket', () => {
    const q = requeteTicketsCreesSansEmail(db, 12).toSQL();
    assert.match(q.sql, /inner join "decisions" on "decisions"\."id" = "tickets"\."decision_id" where \("tickets"\."statut" = \$1 and "tickets"\."passage_id" <> \$2 and /);
    assert.deepEqual(q.params, ['cree', 12]);
    assert.match(q.sql, /not exists \(select 1 from "envois" e where e\."fil_id" = "decisions"\."fil_id" and e\."code_message" = \(case "tickets"\."code_action" when 'F1' then 'T2' when 'F2' then 'T5' end\) and e\."cree_le" >= "tickets"\."cree_le"\)/);
    assert.match(q.sql, /not exists \(select 1 from "decisions" x where x\."message_gmail" = 'ticket:' \|\| "tickets"\."id" \|\| ':' \|\| "tickets"\."decision_id"\)/);
    assert.match(q.sql, /"tickets"\."code_action" in \('F1', 'F2'\) and/, 'un ticket de geste (F6, F7) ni un F3 (rupture 9, aucun e-mail à l\'ouverture) n\'attend d\'e-mail de ticket');
    // Migration 0091 : un F1 de campagne n'attend pas de T2 tant que le message de SA campagne existe sur SON fil (ni annulé ni en échec).
    assert.match(q.sql, /not exists \(select 1 from "campagnes_reclamations" cr inner join "envois_manuels" cm on cm\."campagne_id" = cr\."campagne_id" and cm\."fil_id" = cr\."fil_id" where cr\."ticket_id" = "tickets"\."id" and "decisions"\."message_gmail" = 'campagne:' \|\| cr\."campagne_id" \|\| ':' \|\| cr\."fil_id" \|\| ':ancre' and cm\."statut" not in \('annule', 'echec'\)\)/);
  });

  it('refus de débit de Google : prevu redevient planifie (empreinte effacée), seulement depuis prevu', () => {
    const q = requeteRendrePlanifie(db, 5).toSQL();
    assert.match(q.sql, /^update "envois" set "statut" = \$1, "empreinte" = \$2 where \("envois"\."id" = \$3 and "envois"\."statut" = \$4\) returning "id"$/);
    assert.deepEqual(q.params, ['planifie', null, 5, 'prevu']);
  });

  it('décisions sans ligne : passage antérieur interrompu ou à exception non écrite, en mode envoi, hors rejeu, route non bloquée, sans F1, F2 ni F3, sans ligne posée depuis la décision ni exception à decision:<id>', () => {
    const depuis = new Date('2026-09-11T00:00:00Z');
    const q = requeteDecisionsSansLigne(db, 12, depuis).toSQL();
    assert.match(q.sql, /inner join "passages" on "passages"\."id" = "decisions"\."passage_id" where \("passages"\."mode" = \$1 and "passages"\."statut" = \$2 and "passages"\."erreur" in \(\$3, \$4\) and "decisions"\."passage_id" <> \$5 and "decisions"\."decide_le" > \$6 and not "decisions"\."version_routeur" like \$7 and "decisions"\."route_aujourdhui" = "decisions"\."route" and /);
    assert.deepEqual(q.params.slice(0, 6), ['envoi', 'echec', 'interrompu', 'exception_non_ecrite', 12, depuis.toISOString()], 'seulement un passage mort ou à exception non écrite : jamais une lecture partielle ordinaire');
    assert.match(q.sql, /"decisions"\."code_message" is not null and not \("decisions"\."actions" @> '\["F1"\]'::jsonb or "decisions"\."actions" @> '\["F2"\]'::jsonb or "decisions"\."actions" @> '\["F3"\]'::jsonb\)/);
    // H13, fin (K8) : une ligne `BASE` du même message tient lieu de la ligne d'une décision T15 (jamais T15 replanifiée après une réponse tirée de la base).
    assert.match(q.sql, /not exists \(select 1 from "envois" e where e\."fil_id" = "decisions"\."fil_id" and \(e\."code_message" = "decisions"\."code_message" or \("decisions"\."code_message" = 'T15' and e\."code_message" = 'BASE' and e\."message_gmail" = "decisions"\."message_gmail"\)\) and e\."cree_le" >= "decisions"\."decide_le"\)/);
    assert.match(q.sql, /not exists \(select 1 from "decisions" x where x\."message_gmail" = 'decision:' \|\| "decisions"\."id"\)/);
  });

  it('envois en attente : planifie seul, échéance antérieure à l\'instant, les plus anciens d\'abord', () => {
    const avant = new Date('2026-11-09T16:20:00Z');
    const q = requeteEnvoisEnAttente(db, avant).toSQL();
    assert.match(q.sql, /where \("envois"\."statut" = \$1 and "envois"\."au_plus_tot" < \$2\) order by "envois"\."au_plus_tot" asc, "envois"\."id" asc$/);
    assert.deepEqual(q.params, ['planifie', avant.toISOString()]);
  });

  it('passage planifié du créneau : passages réussis marqués planifie, depuis un instant', () => {
    const depuis = new Date('2026-11-09T00:00:00Z');
    const q = requetePassagesPlanifies(db, depuis).toSQL();
    assert.match(q.sql, /from "passages" where \("passages"\."planifie" = \$1 and "passages"\."statut" = \$2 and "passages"\."debut" > \$3\)$/);
    assert.deepEqual(q.params, [true, 'reussi', depuis.toISOString()]);
  });

  it('demarrerPassage : le passage planifié est marqué (planifie), le lancement manuel ne l\'est pas', async () => {
    const valeurs: Record<string, unknown>[] = [];
    const tx = {
      update: () => ({ set: () => ({ where: async () => undefined }) }),
      insert: () => ({ values: (v: Record<string, unknown>) => (valeurs.push(v), { returning: async () => [{ id: 1 }] }) }),
    };
    const faux = { transaction: async (f: (t: typeof tx) => Promise<unknown>) => f(tx) };
    await demarrerPassage(faux as never, 'envoi', true);
    await demarrerPassage(faux as never, 'envoi');
    assert.deepEqual(valeurs.map((v) => v.planifie), [true, false]);
    await demarrerPassage(faux as never, 'ombre', false, { manuels_seulement: 1 });
    assert.deepEqual(valeurs.map((v) => v.comptes), [undefined, undefined, { manuels_seulement: 1 }], 'le marqueur manuels est écrit à l\'ouverture');
  });

  it('ticket : réservation prevu avant l\'appel, reprise d\'un ticket echec seulement ; issue seulement depuis prevu', () => {
    const l = { passageId: 1, decisionId: 2, commande: '#15400', codeAction: 'F1' as const };
    const q = requeteReserverTicket(db, l).toSQL();
    assert.match(q.sql, /on conflict \("commande","code_action"\) do update set .* where "tickets"\."statut" = \$\d+ returning "id"$/);
    assert.equal(q.params.at(-1), 'echec');
    // Lot L5a : l'empreinte du F1 rendu est écrite à la réservation, et remplacée à la reprise d'un ticket echec (nouveau rendu).
    const e = requeteReserverTicket(db, { ...l, modeleEmpreinte: 'abc' }).toSQL();
    assert.match(e.sql, /^insert into "tickets" \([^)]*"modele_empreinte"[^)]*\)/);
    assert.match(e.sql, /do update set [^]*"modele_empreinte" = \$\d+[^]* where "tickets"\."statut"/);
    assert.equal(e.params.filter((p) => p === 'abc').length, 2);
    const i = requeteIssueTicket(db, 3, { statut: 'cree', ticketFuturlog: '106700', logId: '9' }).toSQL();
    assert.match(i.sql, /where \("tickets"\."id" = \$\d+ and "tickets"\."statut" = \$\d+\)$/);
    assert.deepEqual(i.params.slice(-2), [3, 'prevu']);
  });
});

describe('dossiers : dossier de la décision, de l\'envoi et du ticket', () => {
  const ligneDec = ligneDecision({
    passageId: 7, filId: 'fil1', messageGmail: 'msg1', versionRouteur: 'v1', sortie, A: null, B: null, tokens: null, demandeurHache: null, numerosExtraits: [],
  });

  it('la décision d\'un fil prend le dossier le plus récent du fil ; l\'upsert d\'un conflit ne le réécrit pas', () => {
    const q = requeteDecision(db, ligneDec).toSQL();
    assert.match(q.sql, /\(select df\."dossier_id" from "dossiers_fils" df join "dossiers" d on d\."id" = df\."dossier_id" where df\."fil_id" = \$\d+ order by \(d\."clos_le" is null\) desc, d\."maj_le" desc, d\."id" desc limit 1\)/, 'non clos, puis dernier message, puis id : jamais le plus grand id seul');
    assert.doesNotMatch(q.sql, /max\("dossier_id"\)/);
    assert.ok(q.params.includes('fil1'));
    assert.ok(!/do update set[^]*"dossier_id" = /.test(q.sql), 'un conflit garde le dossier de la décision');
  });

  it('une décision de rejeu (version suffixée) n\'a jamais de dossier ; dossier \'aucun\' : laissé au rattachement', () => {
    assert.equal(estVersionRejeu(`v1${SUFFIXE_REJEU}`), true);
    assert.equal(estVersionRejeu('v1'), false);
    assert.equal(SUFFIXE_REJEU, '-rejeu', 'la version d\'un rejeu du passage est celle que store/db.ts reconnaît');
    const rejeu = requeteDecision(db, { ...ligneDec, versionRouteur: `v1${SUFFIXE_REJEU}` }).toSQL();
    assert.doesNotMatch(rejeu.sql, /dossiers_fils/);
    assert.match(rejeu.sql, /values \([^)]*default[^)]*\)/);
    assert.doesNotMatch(requeteDecision(db, ligneDec, 'aucun').toSQL().sql, /dossiers_fils/);
  });

  it('envoi planifié et ticket réservé : le dossier de leur décision, relu en base, jamais passé par l\'appelant', () => {
    const e = requetePlanifierEnvoi(db, {
      passageId: 1, decisionId: 2, filId: 'f', messageGmail: 'm', codeMessage: 'T6', modele: 'x', messageId: '<x@y>', demandeurHache: 'h', commande: null,
      auPlusTot: new Date('2026-11-10T10:30:00Z'), prenomHache: 'p',
    }).toSQL();
    const dossierDeLaDecision = '\\(select "dossier_id" from "decisions" where "id" = \\$\\d+\\)';
    const dansValues = (sql: string): string => sql.slice(0, sql.indexOf(' on conflict'));
    assert.match(dansValues(e.sql), new RegExp(dossierDeLaDecision), 'à l\'insertion');
    assert.match(e.sql, new RegExp(`do update set[^]*"dossier_id" = ${dossierDeLaDecision}`), 'une replanification suit la nouvelle décision');
    const t2 = requeteReserverTicket(db, { passageId: 1, decisionId: 2, commande: '#15400', codeAction: 'F1' }).toSQL();
    assert.match(dansValues(t2.sql), new RegExp(dossierDeLaDecision), 'à la réservation');
    assert.match(t2.sql, new RegExp(`do update set[^]*"dossier_id" = ${dossierDeLaDecision}`), 'la reprise d\'un ticket en échec suit la nouvelle décision');
  });
});

describe('fils : compteur d\'échecs', () => {
  it('ajoute un échec, crée le fil s\'il manque, rend le total', () => {
    const q = requeteEchec(db, 'fil1').toSQL();
    assert.match(q.sql, /on conflict \("id"\) do update set "echecs" = "fils"\."echecs" \+ 1/);
    assert.match(q.sql, /returning "echecs"/);
  });
});

describe('migrer.ts', () => {
  // URL refusée avant toute socket (schéma http) : aucun appel réseau.
  it('erreur : code 1 et nom court seulement, jamais l\'URL ni la pile', async () => {
    const lignes: string[] = [];
    const code = await migrerEnSortie('http://role:secret@hote.example/base', (l) => lignes.push(l));
    assert.equal(code, 1);
    assert.deepEqual(lignes, ['migrations en échec : Error']);
  });
});

describe('migrations', () => {
  const sqlInit = readFileSync(`${DOSSIER_MIGRATIONS}0000_init.sql`, 'utf8');
  const toutes = readdirSync(DOSSIER_MIGRATIONS).filter((f) => f.endsWith('.sql')).map((f) => readFileSync(`${DOSSIER_MIGRATIONS}${f}`, 'utf8')).join('\n');
  const sql1 = readFileSync(`${DOSSIER_MIGRATIONS}0001_brouillons_et_r4.sql`, 'utf8');

  it('0001 : purement additive (aucune suppression ni renommage)', () => {
    assert.doesNotMatch(sql1, /\b(DROP|RENAME)\b/i);
    assert.match(sql1, /ADD COLUMN "echecs" integer DEFAULT 0 NOT NULL/);
    assert.match(sql1, /ADD COLUMN "numeros_extraits" text\[\] DEFAULT '\{\}'::text\[\] NOT NULL/);
    assert.match(sql1, /ADD COLUMN "prenom_present" boolean DEFAULT false NOT NULL/);
    assert.match(sql1, /CONSTRAINT "brouillons_gmail_id" UNIQUE\("brouillon_gmail_id"\)/);
    assert.match(sql1, /CONSTRAINT "tickets_test_ticket" UNIQUE\("ticket_futurlog"\)/);
    assert.match(sql1, /"empreinte" text,/); // HMAC à clé du corps du brouillon, jamais le texte
    assert.match(sql1, /"fil_gmail_cree" text,/); // fil où Gmail a rangé le brouillon, nullable
  });

  it('la contrainte de statut de brouillon couvre la liste du schéma (mode de passage : 0003)', () => {
    const valeurs = (nom: string) => (new RegExp(`CONSTRAINT "${nom}" CHECK \\([^)]*in \\(([^)]*)\\)\\)`).exec(sql1)?.[1] ?? '').split(', ').map((v) => v.slice(1, -1));
    assert.deepEqual(valeurs('brouillons_statut'), [...STATUTS_BROUILLON]);
    assert.ok(brouillons && ticketsSimules && ticketsTest);
  });

  const sql3 = readFileSync(`${DOSSIER_MIGRATIONS}0003_mode_envoi.sql`, 'utf8');
  it('0003 : mode envoi, seule la contrainte passages_mode est remplacée, et elle couvre MODES_PASSAGE dans l\'ordre du plafond', () => {
    const instructions = sql3.split('--> statement-breakpoint').map((i) => i.trim()).filter(Boolean);
    assert.deepEqual(instructions, [
      'ALTER TABLE "passages" DROP CONSTRAINT "passages_mode";',
      `ALTER TABLE "passages" ADD CONSTRAINT "passages_mode" CHECK ("passages"."mode" in (${MODES_PASSAGE.map((m) => `'${m}'`).join(', ')}));`,
    ]);
    assert.deepEqual([...MODES_PASSAGE], ['ombre', 'brouillon', 'envoi']);
    // Dernière définition de passages_mode, migrations lues dans l'ordre des noms (0000, 0001…) : celle de 0003.
    const toutesDefs = [...toutes.matchAll(/ADD CONSTRAINT "passages_mode" CHECK \("passages"\."mode" in \(([^)]*)\)\)/g)];
    assert.deepEqual(toutesDefs.at(-1)![1]!.split(', ').map((v) => v.slice(1, -1)), [...MODES_PASSAGE]);
  });

  const sql2 = readFileSync(`${DOSSIER_MIGRATIONS}0002_envois_et_tickets.sql`, 'utf8');
  it('0002 : envois et tickets réels, purement additive', () => {
    assert.doesNotMatch(sql2, /\b(DROP|RENAME|ALTER TABLE "(?!envois|tickets)\w+")/i);
    assert.match(sql2, /CREATE TABLE "envois"/);
    assert.match(sql2, /CREATE TABLE "tickets"/);
    assert.match(sql2, /CONSTRAINT "envois_message_id" UNIQUE\("message_id"\)/);
    assert.match(sql2, /CONSTRAINT "envois_fil_code" UNIQUE\("fil_id","code_message"\)/); // C16 : une intention par fil et modèle
    assert.match(sql2, /CONSTRAINT "tickets_commande_code" UNIQUE\("commande","code_action"\)/);
    assert.match(sql2, /CHECK \(char_length\("envois"\."detail"\) <= 200\)/);
    assert.match(sql2, /CHECK \(char_length\("tickets"\."detail"\) <= 200\)/);
    assert.match(sql2, /"empreinte" text,/); // HMAC à clé du corps, jamais le texte
    for (const i of ['envois_demandeur', 'envois_commande']) assert.match(sql2, new RegExp(`CREATE INDEX "${i}"`));
    const valeurs = (nom: string) => (new RegExp(`CONSTRAINT "${nom}" CHECK \\([^)]*in \\(([^)]*)\\)\\)`).exec(sql2)?.[1] ?? '').split(', ').map((v) => v.slice(1, -1));
    assert.deepEqual(valeurs('envois_statut'), ['prevu', 'envoye', 'ambigu', 'echec']); // liste d'origine ; 0004 la remplace
    assert.deepEqual(valeurs('tickets_statut'), STATUTS_TICKET.filter((x) => x !== 'leve')); // liste d'origine ; 0048 ajoute `leve`
    const sql48 = readFileSync(new URL('./migrations/0048_tickets_leves.sql', import.meta.url), 'utf8');
    assert.match(sql48, new RegExp(`ADD CONSTRAINT "tickets_statut" CHECK \\("statut" in \\(${STATUTS_TICKET.map((x) => `'${x}'`).join(', ')}\\)\\)`));
    assert.deepEqual(valeurs('tickets_code_action'), CODES_TICKET.filter((x) => x !== 'F6' && x !== 'F7' && x !== 'F9')); // liste d'origine ; 0052 ajoute F6 et F7, 0080 F9
    const sql52 = readFileSync(new URL('./migrations/0052_gestes.sql', import.meta.url), 'utf8');
    assert.match(sql52, new RegExp(`ADD CONSTRAINT "tickets_code_action" CHECK \\("code_action" in \\(${CODES_TICKET.filter((x) => x !== 'F9').map((x) => `'${x}'`).join(', ')}\\)\\)`));
    const sql80 = readFileSync(new URL('./migrations/0080_geste_retour.sql', import.meta.url), 'utf8');
    assert.match(sql80, new RegExp(`ADD CONSTRAINT "tickets_code_action" CHECK \\("code_action" in \\(${CODES_TICKET.map((x) => `'${x}'`).join(', ')}\\)\\)`));
  });

  const sql4 = readFileSync(`${DOSSIER_MIGRATIONS}0004_envois_planifies.sql`, 'utf8');
  it('0004 : envois planifiés, colonnes ajoutées, seule la contrainte envois_statut est remplacée, et elle couvre STATUTS_ENVOI', () => {
    const instructions = sql4.split('--> statement-breakpoint').map((i) => i.trim()).filter(Boolean);
    assert.deepEqual(instructions, [
      'ALTER TABLE "envois" DROP CONSTRAINT "envois_statut";',
      'ALTER TABLE "envois" ADD COLUMN "au_plus_tot" timestamp with time zone;',
      'ALTER TABLE "envois" ADD COLUMN "transporteur" text;',
      'ALTER TABLE "envois" ADD COLUMN "colis" integer;',
      `ALTER TABLE "envois" ADD CONSTRAINT "envois_statut" CHECK ("envois"."statut" in (${STATUTS_ENVOI.map((m) => `'${m}'`).join(', ')}));`,
    ]);
    // Dernière définition de envois_statut, migrations lues dans l'ordre des noms : celle de 0004.
    const defs = [...toutes.matchAll(/CONSTRAINT "envois_statut" CHECK \([^)]*in \(([^)]*)\)\)/g)];
    assert.deepEqual(defs.at(-1)![1]!.split(', ').map((v) => v.slice(1, -1)), [...STATUTS_ENVOI]);
    assert.deepEqual([...STATUTS_ENVOI], ['planifie', 'prevu', 'envoye', 'ambigu', 'echec', 'annule']);
  });

  const sql5 = readFileSync(`${DOSSIER_MIGRATIONS}0005_envois_reports_prenom.sql`, 'utf8');
  it('0005 : deux colonnes ajoutées à envois (reports C1, empreinte du prénom), rien d\'autre', () => {
    const instructions = sql5.split('--> statement-breakpoint').map((i) => i.trim()).filter(Boolean);
    assert.deepEqual(instructions, [
      'ALTER TABLE "envois" ADD COLUMN "reports" integer DEFAULT 0 NOT NULL;',
      'ALTER TABLE "envois" ADD COLUMN "prenom_hache" text;',
    ]);
  });

  const sql6 = readFileSync(`${DOSSIER_MIGRATIONS}0006_alertes.sql`, 'utf8');
  it('0006 : journal des alertes, purement additive, sans colonne de donnée client', () => {
    assert.doesNotMatch(sql6, /\b(DROP|RENAME|ALTER TABLE)\b/i);
    assert.match(sql6, /^CREATE TABLE "alertes"/);
    const colonnes = [...sql6.matchAll(/^\t"(\w+)" /gm)].map((m) => m[1]);
    assert.deepEqual(colonnes, ['id', 'cree_le', 'type', 'flux', 'detail', 'envoyee_le', 'acquittee_le']);
    assert.match(sql6, /"detail" text NOT NULL/);
    assert.match(sql6, /"flux" text,/); // nullable : alerte globale
    assert.match(sql6, /"envoyee_le" timestamp with time zone,/);
    assert.match(sql6, /"acquittee_le" timestamp with time zone,\n/);
    assert.match(sql6, /CHECK \(char_length\("alertes"\."detail"\) <= 200\)/);
    assert.match(sql6, /CREATE INDEX "alertes_cree_le"/);
    const valeurs = /CONSTRAINT "alertes_type" CHECK \([^)]*in \(([^)]*)\)\)/.exec(sql6)?.[1] ?? '';
    assert.deepEqual(valeurs.split(', ').map((v) => v.slice(1, -1)), ['disjoncteur_ouvert', 'disjoncteur_ouvert_manuel', 'disjoncteur_ferme', 'passage_manquant']); // liste d'origine ; 0007 la remplace
  });

  const sql7 = readFileSync(`${DOSSIER_MIGRATIONS}0007_alertes_controle_en_echec.sql`, 'utf8');
  it('0007 : type d\'alerte controle_en_echec, seule la contrainte alertes_type est remplacée, et elle couvre TYPES_ALERTE', () => {
    const instructions = sql7.split('--> statement-breakpoint').map((i) => i.trim()).filter(Boolean);
    assert.deepEqual(instructions, [
      'ALTER TABLE "alertes" DROP CONSTRAINT "alertes_type";',
      `ALTER TABLE "alertes" ADD CONSTRAINT "alertes_type" CHECK ("alertes"."type" in ('disjoncteur_ouvert', 'disjoncteur_ouvert_manuel', 'disjoncteur_ferme', 'passage_manquant', 'controle_en_echec'));`,
    ]);
    assert.ok(TYPES_ALERTE.includes('controle_en_echec'));
  });

  const sql10 = readFileSync(`${DOSSIER_MIGRATIONS}0010_alertes_envoi_en_attente.sql`, 'utf8');
  it('0010 : type d\'alerte envoi_en_attente, seule la contrainte alertes_type est remplacée, et elle couvre TYPES_ALERTE (dernière définition)', () => {
    const instructions = sql10.split('--> statement-breakpoint').map((i) => i.trim()).filter(Boolean);
    assert.deepEqual(instructions, [
      'ALTER TABLE "alertes" DROP CONSTRAINT "alertes_type";',
      `ALTER TABLE "alertes" ADD CONSTRAINT "alertes_type" CHECK ("alertes"."type" in ('disjoncteur_ouvert', 'disjoncteur_ouvert_manuel', 'disjoncteur_ferme', 'passage_manquant', 'controle_en_echec', 'envoi_en_attente'));`,
    ]);
    // Dernière définition de alertes_type, migrations lues dans l'ordre des noms : celle de 0051 (lot V, valeur_perimee), qui couvre TYPES_ALERTE.
    const defs = [...toutes.matchAll(/CONSTRAINT "alertes_type" CHECK \([^)]*in \(([^)]*)\)\)/g)];
    assert.deepEqual(defs.at(-1)![1]!.split(', ').map((v) => v.slice(1, -1)), [...TYPES_ALERTE]);
    assert.ok(TYPES_ALERTE.includes('envoi_en_attente'));
  });

  const sql8 = readFileSync(`${DOSSIER_MIGRATIONS}0008_dossiers.sql`, 'utf8');
  it('0008 : dossiers et liens, un dossier_id nullable sur décisions, envois et tickets, rien d\'autre ; la contrainte d\'état couvre ETATS_FIL', () => {
    const instructions = sql8.split('--> statement-breakpoint').map((i) => i.trim()).filter(Boolean);
    assert.deepEqual(instructions.map((i) => /^(CREATE TABLE "\w+"|ALTER TABLE "\w+" ADD (?:COLUMN "\w+"|CONSTRAINT "\w+")|CREATE INDEX "\w+")/.exec(i)?.[1]), [
      'CREATE TABLE "dossiers"', 'CREATE TABLE "dossiers_fils"',
      'ALTER TABLE "decisions" ADD COLUMN "dossier_id"', 'ALTER TABLE "envois" ADD COLUMN "dossier_id"', 'ALTER TABLE "tickets" ADD COLUMN "dossier_id"',
      'ALTER TABLE "dossiers_fils" ADD CONSTRAINT "dossiers_fils_dossier_id_dossiers_id_fk"', 'ALTER TABLE "dossiers_fils" ADD CONSTRAINT "dossiers_fils_fil_id_fils_id_fk"',
      'CREATE INDEX "dossiers_demandeur"', 'CREATE INDEX "dossiers_commande"', 'CREATE INDEX "dossiers_fils_fil"',
      'ALTER TABLE "decisions" ADD CONSTRAINT "decisions_dossier_id_dossiers_id_fk"', 'ALTER TABLE "envois" ADD CONSTRAINT "envois_dossier_id_dossiers_id_fk"',
      'ALTER TABLE "tickets" ADD CONSTRAINT "tickets_dossier_id_dossiers_id_fk"',
      'CREATE INDEX "decisions_dossier"', 'CREATE INDEX "envois_dossier"', 'CREATE INDEX "tickets_dossier"',
    ]);
    assert.doesNotMatch(sql8, /\b(DROP|RENAME)\b|NOT NULL;--/);
    const [, liste] = /CONSTRAINT "dossiers_etat" CHECK \("dossiers"\."etat" in \(([^)]*)\)\)/.exec(sql8) ?? [];
    assert.deepEqual(liste.split(', ').map((v) => v.slice(1, -1)), [...ETATS_FIL]);
    // Un fil qui reprend après la clôture ouvre un autre dossier : la clé du lien est le couple, jamais le fil seul.
    assert.match(sql8, /PRIMARY KEY\("dossier_id","fil_id"\)/);
    assert.doesNotMatch(sql8, /UNIQUE\("fil_id"\)/);
  });

  it('0009 : une seule colonne passages.planifie, booléen non nul faux par défaut (un lancement manuel ne bloque rien), sans DROP ni RENAME', () => {
    const sql9 = readFileSync(`${DOSSIER_MIGRATIONS}0009_passages_planifie.sql`, 'utf8');
    assert.equal(sql9.trim(), 'ALTER TABLE "passages" ADD COLUMN "planifie" boolean DEFAULT false NOT NULL;');
    assert.doesNotMatch(sql9, /\b(DROP|RENAME)\b/);
  });

  it('portent les unicités de l\'écriture avant appel et du rejeu', () => {
    assert.match(sqlInit, /CONSTRAINT "decisions_message_version" UNIQUE\("message_gmail","version_routeur"\)/);
    assert.match(sqlInit, /CONSTRAINT "intentions_commande_type" UNIQUE\("commande","type"\)/);
  });

  it('la contrainte d\'état de fil couvre exactement ETATS_FIL', () => {
    const [, liste] = /CONSTRAINT "fils_etat" CHECK \("fils"\."etat" in \(([^)]*)\)\)/.exec(sqlInit) ?? [];
    assert.deepEqual(liste.split(', ').map((v) => v.slice(1, -1)), [...ETATS_FIL]);
  });

  it('0011 : une seule instruction, history_id text nullable sur fils, rien d\'autre ; snapshot 0011 d\'accord (absent du 0010)', () => {
    const sql = readFileSync(`${DOSSIER_MIGRATIONS}0011_historique_gmail.sql`, 'utf8');
    const instructions = sql.split('--> statement-breakpoint').map((i) => i.trim()).filter((i) => i !== '');
    assert.deepEqual(instructions, ['ALTER TABLE "fils" ADD COLUMN "history_id" text;']);
    const colonnes = (n: string) => JSON.parse(readFileSync(`${DOSSIER_MIGRATIONS}meta/${n}_snapshot.json`, 'utf8')).tables['public.fils'].columns;
    assert.deepEqual(colonnes('0011').history_id, { name: 'history_id', type: 'text', primaryKey: false, notNull: false });
    assert.equal(colonnes('0010').history_id, undefined, 'la colonne naît avec 0011');
    assert.deepEqual(Object.keys(colonnes('0011')).filter((k) => !(k in colonnes('0010'))), ['history_id']);
  });

  it('0016 : exceptions traitées et acquittement, purement additive : une table neuve, une colonne en plus sur alertes, rien d\'autre ; decisions intacte', () => {
    const sql16 = readFileSync(`${DOSSIER_MIGRATIONS}0016_exceptions_traitees_et_acquittement.sql`, 'utf8');
    assert.doesNotMatch(sql16, /\b(DROP|RENAME)\b|\b(UPDATE "|DELETE FROM|INSERT INTO)/i);
    const instructions = sql16.split('--> statement-breakpoint').map((x) => x.trim().replace(/;$/, ''));
    assert.deepEqual(instructions.map((x) => /^(CREATE TABLE|ALTER TABLE) "(\w+)" (ADD COLUMN|ADD CONSTRAINT|\()/.exec(x)?.slice(1, 4).join(' ')), [
      'CREATE TABLE exceptions_traitees (', 'ALTER TABLE alertes ADD COLUMN', 'ALTER TABLE exceptions_traitees ADD CONSTRAINT', 'ALTER TABLE alertes ADD CONSTRAINT',
    ]);
    assert.doesNotMatch(sql16, /"decisions" (ADD|DROP|ALTER)|ALTER TABLE "decisions"/);
    const table = /^CREATE TABLE "exceptions_traitees" \(([\s\S]*?)\n\);/m.exec(sql16)?.[1] ?? '';
    assert.deepEqual([...table.matchAll(/^\t"(\w+)" /gm)].map((m) => m[1]), ['decision_id', 'traitee_le', 'traitee_par']);
    assert.match(table, /"decision_id" integer PRIMARY KEY NOT NULL/);
    assert.match(table, /"traitee_par" text NOT NULL/);
    assert.match(sql16, /FOREIGN KEY \("decision_id"\) REFERENCES "public"\."decisions"\("id"\)/);
    assert.match(sql16, /ALTER TABLE "alertes" ADD COLUMN "acquittee_par" text;/);
    assert.match(sql16, /CHECK \(char_length\("alertes"\."acquittee_par"\) <= 200\)/);
  });

  it('le journal : idx consécutifs et `when` strictement croissants (drizzle n\'applique pas une migration plus ancienne que la dernière jouée)', () => {
    const { entries } = JSON.parse(readFileSync(`${DOSSIER_MIGRATIONS}meta/_journal.json`, 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
    assert.deepEqual(entries.map((e) => e.idx), entries.map((_, i) => i));
    for (let i = 1; i < entries.length; i++) assert.ok(entries[i]!.when > entries[i - 1]!.when, `${entries[i - 1]!.tag} puis ${entries[i]!.tag}`);
  });

  it('0026 (identité) : `when` au-dessus de ceux des migrations voisines des autres lots (0024 sous-catégories, 0025 réponses équipe), sinon drizzle ne la jouerait jamais après leur fusion', () => {
    const { entries } = JSON.parse(readFileSync(`${DOSSIER_MIGRATIONS}meta/_journal.json`, 'utf8')) as { entries: { when: number; tag: string }[] };
    const when = entries.find((e) => e.tag === '0026_identite_client')!.when;
    assert.ok(when > 1794735164950, '0024_sous_categories');
    assert.ok(when > 1794600000000, '0025_reponses_equipe');
  });

  it('le journal référence les fichiers présents', () => {
    const journal = JSON.parse(readFileSync(`${DOSSIER_MIGRATIONS}meta/_journal.json`, 'utf8'));
    const fichiers = readdirSync(DOSSIER_MIGRATIONS).filter((f) => f.endsWith('.sql'));
    assert.deepEqual(journal.entries.map((e: { tag: string }) => `${e.tag}.sql`), fichiers.sort());
  });

  it('n\'écrivent aucune colonne de texte client', () => {
    // 0083 : « objet » de reprises_api est un identifiant d'API borné par sa contrainte (^[A-Za-z0-9_:-]{1,100}$), pas un texte client.
    const r0083 = readFileSync(`${DOSSIER_MIGRATIONS}0083_reprises_api.sql`, 'utf8');
    assert.match(r0083, /CHECK \("reprises_api"\."objet" ~ '\^\[A-Za-z0-9_:-\]\{1,100\}\$'\)/);
    // 0094 (FIL-FUTURLOG-1218, Brow.X 2026-12-18) : texte des messages des tickets Futurlog et des messages de l'équipe à Futurlog, gardés en clair comme les
    // fils Gmail (décision de Simon du 2026-12-15, fils_gardes) ; affichés seulement, jamais lus par le routeur. Seules ces deux tables portent « texte ».
    const r0094 = readFileSync(`${DOSSIER_MIGRATIONS}0094_fil_futurlog.sql`, 'utf8');
    assert.deepEqual([...r0094.matchAll(/CREATE TABLE IF NOT EXISTS "([a-z_]+)"/g)].map((m) => m[1]), ['messages_portail', 'tickets_manuels']);
    assert.doesNotMatch(toutes.replace(r0083, '').replace(r0094, ''), /"(texte|corps|body|nom|email|adresse|message_texte|prenom|objet|demandeur)"/);
  });
});

describe('alertes, disjoncteur et récapitulatif (phase 4)', () => {
  it('réglages des alertes : absent = coupé et sans destinataire ; oui seul ouvre ; liste nettoyée ; valeur ou adresse invalide lève', () => {
    assert.deepEqual(reglagesAlertesDeLignes([]), { actives: false, destinataires: [] });
    assert.deepEqual(reglagesAlertesDeLignes([{ cle: 'alertes_actives', valeur: 'non' }]), { actives: false, destinataires: [] });
    assert.deepEqual(reglagesAlertesDeLignes([
      { cle: 'alertes_actives', valeur: 'oui' }, { cle: 'alertes_destinataires', valeur: ' Simon@Exemple.test, equipe@exemple.test ; simon@exemple.test' },
    ]), { actives: true, destinataires: ['simon@exemple.test', 'equipe@exemple.test'] });
    for (const v of ['Oui', 'true', '1', '']) assert.throws(() => reglagesAlertesDeLignes([{ cle: 'alertes_actives', valeur: v }]), /^Error: alertes_actives : valeur inconnue$/, v);
    for (const v of ['pas une adresse', 'a@b', 'a@exemple.test, <b@exemple.test>']) {
      assert.throws(() => reglagesAlertesDeLignes([{ cle: 'alertes_destinataires', valeur: v }]), /^Error: alertes_destinataires : valeur invalide$/, v);
    }
    const q = requeteReglagesAlertes(db).toSQL();
    assert.deepEqual(q.params, ['alertes_actives', 'alertes_destinataires']);
  });

  it('disjoncteur : absent = fermé pour chaque flux (precision compris), valeur inconnue lève', () => {
    assert.deepEqual(etatsDisjoncteurDeLignes([]), Object.fromEntries(FLUX.map((f) => [f, 'ferme'])));
    const r = etatsDisjoncteurDeLignes([{ cle: 'disjoncteur_flux_2', valeur: 'ouvert' }, { cle: 'disjoncteur_precision', valeur: 'ferme' }]);
    assert.deepEqual(FLUX.filter((f) => r[f] === 'ouvert'), ['flux_2']);
    assert.throws(() => etatsDisjoncteurDeLignes([{ cle: 'disjoncteur_flux_1', valeur: 'oui' }]), /^Error: disjoncteur_flux_1 : valeur inconnue$/);
    assert.deepEqual(requeteEtatsDisjoncteur(db).toSQL().params, FLUX.map((f) => `disjoncteur_${f}`));
  });

  it('une alerte : insertion plafonnée à 200, détail jamais plus long ; réglage en upsert sur la clé', () => {
    const q = requeteEcrireAlerte(db, { type: 'passage_manquant', flux: null, detail: 'x'.repeat(300) }).toSQL();
    assert.match(q.sql, /^insert into "alertes" \("id", "cree_le", "type", "flux", "detail", "envoyee_le", "acquittee_le", "acquittee_par"\) values \(default, default, \$1, \$2, \$3, default, default, default\) returning "id"$/);
    assert.equal(String(q.params[2]).length, 200);
    const p = requeteEcrireParametre(db, 'disjoncteur_flux_1', 'ouvert').toSQL();
    assert.match(p.sql, /on conflict \("cle"\) do update set "valeur" = \$3, "maj_le" = now\(\)$/);
  });

  it('réclamer : seulement une alerte jamais envoyée ; rendre : remet à null ; à envoyer : jamais envoyées et récentes', () => {
    const r = requeteReclamerAlertes(db, [1, 2]).toSQL();
    assert.match(r.sql, /^update "alertes" set "envoyee_le" = now\(\) where \("alertes"\."id" in \(\$1, \$2\) and "alertes"\."envoyee_le" is null\) returning "id"$/);
    const rendre = requeteRendreAlertes(db, [1]).toSQL();
    assert.match(rendre.sql, /^update "alertes" set "envoyee_le" = \$1 where "alertes"\."id" in \(\$2\)$/);
    assert.deepEqual(rendre.params, [null, 1]);
    const a = requeteAlertesAEnvoyer(db, new Date('2026-11-09T00:00:00Z')).toSQL();
    assert.match(a.sql, /where \("alertes"\."envoyee_le" is null and "alertes"\."cree_le" >= \$1\) order by "alertes"\."id" asc$/);
  });

  it('alerte récente : type, détail, flux (null compris) et date', () => {
    const globale = requeteAlerteRecente(db, { type: 'passage_manquant', flux: null, detail: 'd' }, new Date('2026-11-09T00:00:00Z')).toSQL();
    assert.match(globale.sql, /"alertes"\."flux" is null/);
    const flux = requeteAlerteRecente(db, { type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'd' }, new Date('2026-11-09T00:00:00Z')).toSQL();
    assert.match(flux.sql, /"alertes"\."flux" = \$3/);
    assert.match(flux.sql, /"alertes"\."cree_le" >= \$4\) limit \$5$/);
  });

  it('dernière réouverture : le type disjoncteur_ferme, la plus récente', () => {
    const globale = requeteDerniereFermeture(db, null).toSQL();
    assert.match(globale.sql, /^select "cree_le" from "alertes" where \("alertes"\."type" = \$1 and "alertes"\."flux" is null\) order by "alertes"\."id" desc limit \$2$/);
    assert.equal(globale.params[0], 'disjoncteur_ferme');
    // Par flux : la réouverture de ce flux ou la globale, jamais celle d'un autre flux.
    const flux = requeteDerniereFermeture(db, 'flux_2').toSQL();
    assert.match(flux.sql, /"alertes"\."type" = \$1 and \("alertes"\."flux" is null or "alertes"\."flux" = \$2\)\) order by "alertes"\."id" desc limit \$3$/);
    assert.deepEqual(flux.params.slice(0, 2), ['disjoncteur_ferme', 'flux_2']);
  });

  it('décisions de la fenêtre : jamais un rejeu, colonnes de routage et de classification seulement', () => {
    const q = requeteDecisionsDepuis(db, new Date('2026-11-09T00:00:00Z')).toSQL();
    assert.match(q.sql, /^select "route", "code_message", "motif", "intention_a", "intention_b", "tokens_entree", "dossier_id" from "decisions" where \("decisions"\."decide_le" >= \$1 and not "decisions"\."version_routeur" like \$2 and not exists \(select 1 from "decisions" as "d_plus_recente" where "d_plus_recente"\."message_gmail" = "decisions"\."message_gmail" and "d_plus_recente"\."id" > "decisions"\."id" and "d_plus_recente"\."version_routeur" not like \$3\)\)$/);
    assert.deepEqual(q.params.slice(1), ['%\\-rejeu', '%\\-rejeu'], 'lot L7a : la plus récente décision non rejeu de chaque message (une re-décision remplace l\'origine)');
    const jour = requeteDecisionsDepuis(db, new Date('2026-11-09T00:00:00Z'), new Date('2026-11-10T00:00:00Z')).toSQL();
    assert.match(jour.sql, /"decisions"\."decide_le" < \$2 and not/);
  });

  it('passages : hors rejeu, hors manuels et hors fil (comptes->>rejeu, ->>manuels_seulement, ->>fil_seulement), les plus récents d\'abord, bornés', () => {
    const q = requetePassagesDepuis(db, new Date('2026-11-09T00:00:00Z'), 6).toSQL();
    assert.match(q.sql, /"passages"\."debut" >= \$1 and "passages"\."comptes"->>'rejeu' is null and "passages"\."comptes"->>'manuels_seulement' is null and "passages"\."comptes"->>'fil_seulement' is null and "passages"\."comptes"->>'campagne_seulement' is null\) order by "passages"\."id" desc limit \$2$/);
  });

  it('récapitulatif : chaque lecture du jour ne sélectionne qu\'un statut, un type ou un id, jamais une colonne client', () => {
    const d = new Date('2026-11-09T23:00:00Z');
    const f = new Date('2026-11-10T23:00:00Z');
    const sqls = [requeteJourEnvois(db, d, f), requeteJourBrouillons(db, d, f), requeteJourTickets(db, d, f), requeteJourTicketsSimules(db, d, f), requeteJourAlertes(db, d, f)]
      .map((r) => r.toSQL().sql);
    assert.match(sqls[0]!, /^select "statut" from "envois" where \("envois"\."cree_le" >= \$1 and "envois"\."cree_le" < \$2\)$/);
    assert.match(sqls[4]!, /^select "type" from "alertes"/);
    // Décisions : colonnes lues seulement (le filtre de la plus récente décision compare message_gmail en base, sans le lire).
    const decisions = requeteDecisionsDepuis(db, d, f).toSQL().sql.split(' from ')[0]!;
    for (const sql of [...sqls, decisions]) assert.doesNotMatch(sql, /demandeur|fil_id|message_gmail|numero|commande|prenom|message_id|empreinte|detail/, sql);
  });
});
