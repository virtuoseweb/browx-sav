import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  PLAFOND_ENVOIS_DEFAUT, deverrouiller, erreurCourte, exigerTables, fusionnerObservation, hacherDemandeur, interrupteurDeValeur, ligneDecision,
  normaliserUrl, plafondDeValeur, reglagesDeLignes, requeteAutreCas, requeteDecision, requeteEchec, requeteEnvoisDuFil, requeteEnvoisRecents,
  requeteModeCron, requeteModesFlux, requeteNumerosDuDemandeur, requeteReglagesAvantEcriture, requeteTicketsF1, resumerEnvoisDuFil,
  resumerTicketsF1, verrouiller,
} from './db.ts';
import type { Observation } from './db.ts';
import { DOSSIER_MIGRATIONS, migrerEnSortie } from './migrer.ts';

const CLE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
process.env.SAV_CLE_HACHAGE = CLE; // clé fictive : hacherDemandeur l'exige à l'appel
import {
  CODES_TICKET, ETATS_FIL, MODES_PASSAGE, STATUTS_BROUILLON, STATUTS_ENVOI, STATUTS_TICKET, brouillons, observationsColis, ticketsSimules, ticketsTest,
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

  it('l\'upsert remplace tout sauf la clé', () => {
    const o = fusionnerObservation(null, { commande: '#15400', etat: 30, colise: true }, t(2));
    const { commande: _c, ...set } = o;
    const q = db.insert(observationsColis).values(o).onConflictDoUpdate({ target: observationsColis.commande, set }).toSQL();
    assert.match(q.sql, /on conflict \("commande"\) do update set/);
    assert.ok(q.sql.includes('"etat_depuis" = $'));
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

  it('plafond C14 : absent = 10 (Simon, 2026-11-11), entier de 1 à 9999, toute autre valeur lève', () => {
    assert.equal(PLAFOND_ENVOIS_DEFAUT, 10);
    assert.equal(plafondDeValeur(null), 10);
    assert.equal(plafondDeValeur('7'), 7);
    assert.equal(plafondDeValeur('9999'), 9999);
    for (const v of ['', '0', '-1', '1.5', 'abc', ' 7', '07', '10000'])
      assert.throws(() => plafondDeValeur(v), /^Error: plafond_envois_passage : valeur invalide$/, JSON.stringify(v));
  });

  it('envois du fil : dernier envoi constaté (code du message) ; prevu ou ambigu = tenté', () => {
    const l = (codeMessage: string, statut: 'envoye' | 'prevu' | 'ambigu', le: string) => ({ codeMessage, statut, le: t(le) });
    assert.deepEqual(resumerEnvoisDuFil([]), { dernierEnvoye: null, tente: false });
    assert.deepEqual(resumerEnvoisDuFil([l('T6', 'envoye', '2026-11-09'), l('T9', 'envoye', '2026-11-02')]), { dernierEnvoye: 'T6', tente: false });
    assert.deepEqual(resumerEnvoisDuFil([l('T6', 'prevu', '2026-11-09'), l('T9', 'envoye', '2026-11-02')]), { dernierEnvoye: 'T9', tente: true });
    assert.deepEqual(resumerEnvoisDuFil([l('T6', 'ambigu', '2026-11-09')]), { dernierEnvoye: null, tente: true });
  });

  it('envois du fil : statuts lus envoye, prevu, ambigu (jamais echec), du plus récent au plus ancien', () => {
    const q = requeteEnvoisDuFil(db, 'fil1').toSQL();
    assert.match(q.sql, /from "envois" where \("envois"\."fil_id" = \$1 and "envois"\."statut" in \(\$2, \$3, \$4\)\) order by coalesce\("envois"\."envoye_le", "envois"\."cree_le"\) desc$/);
    assert.deepEqual(q.params, ['fil1', 'envoye', 'prevu', 'ambigu']);
  });

  it('R4 et doublon 7 jours : même demandeur OU même commande, statuts lus, depuis la fenêtre', () => {
    const depuis = t('2026-09-11T00:00:00Z');
    const q = requeteEnvoisRecents(db, 'h', ['#15400', '#15401'], depuis)!.toSQL();
    assert.match(q.sql, /where \(\("envois"\."demandeur_hache" = \$1 or "envois"\."commande" in \(\$2, \$3\)\) and "envois"\."statut" in \(\$4, \$5, \$6\) and \("envois"\."envoye_le" > \$7 or \("envois"\."envoye_le" is null and "envois"\."cree_le" > \$8\)\)\)$/);
    assert.deepEqual(q.params, ['h', '#15400', '#15401', 'envoye', 'prevu', 'ambigu', depuis.toISOString(), depuis.toISOString()]);
    assert.match(requeteEnvoisRecents(db, null, ['#15400'], depuis)!.toSQL().sql, /where \("envois"\."commande" in \(\$1\) and /);
    assert.match(requeteEnvoisRecents(db, 'h', [], depuis)!.toSQL().sql, /where \("envois"\."demandeur_hache" = \$1 and /);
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
    assert.match(q.sql, /from "parametres" where "parametres"\."cle" in \(\$1, \$2, \$3, \$4\)$/);
    assert.deepEqual(q.params, ['mode_flux_1', 'mode_flux_2', 'mode_flux_3', 'mode_flux_4']);
    assert.doesNotMatch(q.sql, /like/i);
  });

  it('relecture avant écriture : une requête sur les quatre clés du flux ; flux inconnu refusé avant la requête', () => {
    const q = requeteReglagesAvantEcriture(db, 'flux_4').toSQL();
    assert.match(q.sql, /^select "cle", "valeur" from "parametres" where "parametres"\."cle" in \(\$1, \$2, \$3, \$4\)$/);
    assert.deepEqual(q.params, ['interrupteur_arret', 'envoi_actif', 'mode_flux_4', 'disjoncteur_flux_4']);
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
    assert.deepEqual(valeurs('envois_statut'), [...STATUTS_ENVOI]);
    assert.deepEqual(valeurs('tickets_statut'), [...STATUTS_TICKET]);
    assert.deepEqual(valeurs('tickets_code_action'), [...CODES_TICKET]);
  });

  it('portent les unicités de l\'écriture avant appel et du rejeu', () => {
    assert.match(sqlInit, /CONSTRAINT "decisions_message_version" UNIQUE\("message_gmail","version_routeur"\)/);
    assert.match(sqlInit, /CONSTRAINT "intentions_commande_type" UNIQUE\("commande","type"\)/);
  });

  it('la contrainte d\'état de fil couvre exactement ETATS_FIL', () => {
    const [, liste] = /CONSTRAINT "fils_etat" CHECK \("fils"\."etat" in \(([^)]*)\)\)/.exec(sqlInit) ?? [];
    assert.deepEqual(liste.split(', ').map((v) => v.slice(1, -1)), [...ETATS_FIL]);
  });

  it('le journal référence les fichiers présents', () => {
    const journal = JSON.parse(readFileSync(`${DOSSIER_MIGRATIONS}meta/_journal.json`, 'utf8'));
    const fichiers = readdirSync(DOSSIER_MIGRATIONS).filter((f) => f.endsWith('.sql'));
    assert.deepEqual(journal.entries.map((e: { tag: string }) => `${e.tag}.sql`), fichiers.sort());
  });

  it('n\'écrivent aucune colonne de texte client', () => {
    assert.doesNotMatch(toutes, /"(texte|corps|body|nom|email|adresse|message_texte|prenom|objet|demandeur)"/);
  });
});
