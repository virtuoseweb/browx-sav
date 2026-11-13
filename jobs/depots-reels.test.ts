import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { drizzle } from 'drizzle-orm/postgres-js';
import { ErreurGmail } from '../connectors/gmail.ts';
import { FLUX, changerDisjoncteur } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { depotReel, diffuserAlertes, diffusionReelle } from './actions.ts';
import { appliquerCommande, controlerDisjoncteur, controlesDeFin, depotDisjoncteurReel, lireCommande } from './disjoncteur.ts';
import { construireRecapitulatif, depotRecapitulatifReel } from './recapitulatif.ts';
import { stockageReel } from './passage.ts';
import { depotAttenteReel, depotVeilleReel, veiller, veillerEnvoisEnAttente } from './veille.ts';
import type { Sortie } from '../core/route/types.ts';

// Les dépôts réels passent par le vrai drizzle (construction des requêtes, correspondance des colonnes), seul le client postgres est
// remplacé : il consigne chaque requête (texte, paramètres, dans une transaction ou non) et répond par des lignes en tableau, dans
// l'ordre des colonnes sélectionnées, comme le fait postgres.js. Ce que prouvent ces tests : la correspondance requête, colonnes et
// objets, l'ordre et le caractère atomique des écritures. Ce qu'ils ne prouvent pas : que Postgres accepte le SQL (voir le suivi).
interface Requete {
  sql: string;
  params: unknown[];
  transaction: boolean;
}

function fauxPostgres(repondre: (sql: string, params: unknown[]) => unknown[][]) {
  const requetes: Requete[] = [];
  let dansTransaction = false;
  const client = {
    options: { parsers: {} as Record<string, unknown>, serializers: {} as Record<string, unknown> },
    unsafe(sql: string, params: unknown[]) {
      requetes.push({ sql, params, transaction: dansTransaction });
      const lignes = repondre(sql, params);
      return Object.assign(Promise.resolve(lignes), { values: () => Promise.resolve(lignes) });
    },
    async begin(f: (c: unknown) => Promise<unknown>) {
      dansTransaction = true;
      try {
        return await f(client);
      } finally {
        dansTransaction = false;
      }
    },
  };
  return { db: drizzle({ client: client as never }) as unknown as Db, requetes };
}

const table = (sql: string): string => /^(?:select .* from|insert into|update) "(\w+)"/.exec(sql)?.[1] ?? '';
const MAINTENANT = new Date('2026-11-10T15:20:00Z');
const ecrits = (r: Requete[], t: string): Requete[] => r.filter((x) => /^(insert|update)/.test(x.sql) && table(x.sql) === t);

describe('disjoncteur : dépôt réel par le vrai drizzle', () => {
  // Décisions de la fenêtre : 4 désaccords A ≠ B sur 6 décisions classées, hier ; réponse seulement si la fenêtre les contient.
  const HIER = new Date(MAINTENANT.getTime() - 86_400_000);
  const decisionsHier = [
    ...Array.from({ length: 4 }, () => ['exception', null, 'intentions_divergentes', 'suivi_colis', 'retractation', 100]),
    ...Array.from({ length: 2 }, () => ['flux_1_A2', 'T3', 'colisee_en_attente', 'suivi_colis', 'suivi_colis', 100]),
  ];
  const repondre = (o: { fermeLe?: Date; etats?: [string, string][] } = {}) => (sql: string, params: unknown[]): unknown[][] => {
    if (/^select "cree_le" from "alertes"/.test(sql)) return o.fermeLe ? [[o.fermeLe.toISOString()]] : [];
    if (table(sql) === 'decisions') return new Date(String(params[0])) <= HIER ? decisionsHier : [];
    if (table(sql) === 'passages') return [];
    if (/from "parametres"/.test(sql)) return o.etats ?? [];
    return [[1]];
  };

  it('A ≠ B au-delà de 25 % : tous les flux passent à ouvert et l\'alerte est écrite, dans UNE transaction, avant tout autre effet', async () => {
    const m = fauxPostgres(repondre());
    const faites = await controlerDisjoncteur(depotDisjoncteurReel(m.db), MAINTENANT);
    assert.deepEqual(faites.map((o) => o.flux), [[...FLUX]]);
    const reglages = ecrits(m.requetes, 'parametres');
    assert.deepEqual(reglages.map((r) => r.params.slice(0, 2)), FLUX.map((f) => [`disjoncteur_${f}`, 'ouvert']));
    const alerte = ecrits(m.requetes, 'alertes');
    assert.equal(alerte.length, 1);
    assert.deepEqual(alerte[0]!.params, ['disjoncteur_ouvert', null, 'desaccord_ab 4/6 > 25 % sur 3 j']);
    assert.ok([...reglages, ...alerte].every((r) => r.transaction), 'réglage et alerte dans la même transaction');
  });

  it('la fenêtre repart de la dernière réouverture lue en base : les décisions d\'avant ne rouvrent rien', async () => {
    const m = fauxPostgres(repondre({ fermeLe: new Date(MAINTENANT.getTime() - 2 * 3_600_000) }));
    assert.deepEqual(await controlerDisjoncteur(depotDisjoncteurReel(m.db), MAINTENANT), []);
    assert.deepEqual(ecrits(m.requetes, 'parametres'), []);
    assert.deepEqual(ecrits(m.requetes, 'alertes'), []);
  });

  it('un flux déjà ouvert en base n\'est pas rouvert ; ses réglages relus par le vrai lecteur', async () => {
    const m = fauxPostgres(repondre({ etats: [['disjoncteur_flux_1', 'ouvert']] }));
    const faites = await controlerDisjoncteur(depotDisjoncteurReel(m.db), MAINTENANT);
    assert.deepEqual(faites[0]!.flux, FLUX.filter((f) => f !== 'flux_1'));
    assert.ok(!ecrits(m.requetes, 'parametres').some((r) => r.params[0] === 'disjoncteur_flux_1'));
  });

  it('changerDisjoncteur : un flux inconnu est refusé avant toute requête', async () => {
    const m = fauxPostgres(repondre());
    await assert.rejects(changerDisjoncteur(m.db, ['flux_9'], 'ouvert', []), /^Error: flux inconnu$/);
    assert.deepEqual(m.requetes, []);
  });

  it('commande manuelle : l\'état lu en base décide, l\'alerte porte l\'accord de Simon', async () => {
    const m = fauxPostgres((sql) => (/from "parametres"/.test(sql) ? [['disjoncteur_flux_2', 'ouvert']] : [[1]]));
    assert.deepEqual(await appliquerCommande(depotDisjoncteurReel(m.db), lireCommande(['--fermer', '2', '--accord-simon'])), ['flux_2']);
    assert.deepEqual(ecrits(m.requetes, 'parametres')[0]!.params.slice(0, 2), ['disjoncteur_flux_2', 'ferme']);
    assert.deepEqual(ecrits(m.requetes, 'alertes')[0]!.params.slice(0, 2), ['disjoncteur_ferme', 'flux_2']);
    assert.match(String(ecrits(m.requetes, 'alertes')[0]!.params[2]), /accord explicite de Simon/);
    const dejaFerme = fauxPostgres(() => []);
    assert.deepEqual(await appliquerCommande(depotDisjoncteurReel(dejaFerme.db), lireCommande(['--fermer', '2', '--accord-simon'])), []);
    assert.deepEqual(ecrits(dejaFerme.requetes, 'alertes'), []);
  });
});

describe('disjoncteur : fenêtre par flux et alerte de contrôle en échec, par le vrai dépôt', () => {
  const HIER = new Date(MAINTENANT.getTime() - 86_400_000);
  const IL_Y_A_2H = new Date(MAINTENANT.getTime() - 2 * 3_600_000);
  // 3 jours : 100 décisions saines du flux 2 et 6 du flux 1 dont 4 en désaccord (67 % sur le flux, 3,8 % en global) ; depuis -2 h : rien.
  const decisions = [
    ...Array.from({ length: 100 }, () => ['flux_2', 'T3', 'colisee_en_attente', 'suivi_colis', 'suivi_colis', 100]),
    ...Array.from({ length: 4 }, () => ['flux_1_A2', 'T1', 'colisee_en_attente', 'suivi_colis', 'retractation', 100]),
    ...Array.from({ length: 2 }, () => ['flux_1_A2', 'T1', 'colisee_en_attente', 'suivi_colis', 'suivi_colis', 100]),
  ];
  // Réouvertures en base, rendues comme le ferait Postgres selon le texte de la requête : sans flux dans la requête = la globale seule,
  // avec flux = la sienne ou la globale.
  const repondre = (fermetures: { flux: string | null; le: Date }[]) => (sql: string, params: unknown[]): unknown[][] => {
    if (/^select "cree_le" from "alertes"/.test(sql)) {
      const parFlux = /"flux" = \$2/.test(sql);
      const dates = fermetures.filter((f) => f.flux === null || (parFlux && f.flux === params[1])).map((f) => f.le.getTime());
      return dates.length === 0 ? [] : [[new Date(Math.max(...dates)).toISOString()]];
    }
    if (table(sql) === 'decisions') return new Date(String(params[0])) <= HIER ? decisions : [];
    if (table(sql) === 'passages' || /from "parametres"/.test(sql)) return [];
    return [[1]];
  };

  it('rouvrir flux_1 seul : ses anciens désaccords ne le rouvrent pas ; rouvrir flux_2 seul : flux_1 s\'ouvre', async () => {
    const m = fauxPostgres(repondre([{ flux: 'flux_1', le: IL_Y_A_2H }]));
    assert.deepEqual(await controlerDisjoncteur(depotDisjoncteurReel(m.db), MAINTENANT), []);
    assert.deepEqual(ecrits(m.requetes, 'parametres'), []);
    const autre = fauxPostgres(repondre([{ flux: 'flux_2', le: IL_Y_A_2H }]));
    assert.deepEqual((await controlerDisjoncteur(depotDisjoncteurReel(autre.db), MAINTENANT)).map((o) => o.alerte.flux), ['flux_1']);
    assert.deepEqual(ecrits(autre.requetes, 'alertes').map((r) => r.params.slice(0, 2)), [['disjoncteur_ouvert', 'flux_1']]);
  });

  it('une réouverture globale remet à zéro la fenêtre de tous les flux', async () => {
    const m = fauxPostgres(repondre([{ flux: null, le: IL_Y_A_2H }]));
    assert.deepEqual(await controlerDisjoncteur(depotDisjoncteurReel(m.db), MAINTENANT), []);
  });

  it('les requêtes de réouverture portent le flux lu (la sienne ou la globale) et aucune ne le perd', async () => {
    const m = fauxPostgres(repondre([]));
    await controlerDisjoncteur(depotDisjoncteurReel(m.db), MAINTENANT);
    const lectures = m.requetes.filter((r) => /^select "cree_le" from "alertes"/.test(r.sql));
    assert.equal(lectures.length, 1 + FLUX.length);
    assert.deepEqual(lectures.slice(1).map((r) => r.params[1]), [...FLUX]);
  });

  it('un contrôle en échec écrit l\'alerte controle_en_echec dans la table alertes', async () => {
    const m = fauxPostgres((sql) => {
      if (/from "parametres"/.test(sql)) throw new Error('base indisponible');
      return /^select "cree_le" from "alertes"/.test(sql) ? [] : [[1]];
    });
    const lignes = await controlesDeFin(depotDisjoncteurReel(m.db), async () => {}, MAINTENANT, () => {});
    assert.deepEqual(lignes, ['Disjoncteur : contrôle en échec']);
    assert.deepEqual(ecrits(m.requetes, 'alertes').map((r) => r.params), [['controle_en_echec', null, 'controle_disjoncteur_en_echec tous Error']]);
  });
});

describe('diffusion : dépôt réel par le vrai drizzle', () => {
  const ALERTES = [[1, '2026-11-10T14:00:00Z', 'passage_manquant', null, 'creneau 11h absent'], [2, '2026-11-10T15:10:00Z', 'disjoncteur_ouvert', 'flux_1', 'desaccord_ab 4/6 > 25 % sur 3 j']];
  const repondre = (reclames: number[]) => (sql: string): unknown[][] => {
    if (/from "parametres"/.test(sql)) return [['alertes_actives', 'oui'], ['alertes_destinataires', 'simon@exemple.test']];
    if (/^select .* from "alertes"/.test(sql)) return ALERTES;
    if (/^update "alertes"/.test(sql) && /returning/.test(sql)) return reclames.map((id) => [id]);
    return [];
  };
  const outils = (surEnvoi: () => Promise<void> = async () => {}, envoyes: unknown[] = []) => ({
    envoyer: async (c: unknown) => {
      envoyes.push(c);
      await surEnvoi();
    },
    horloge: () => MAINTENANT,
  });

  it('réglages et alertes lus en base, intention (envoyee_le = now()) AVANT l\'envoi, courrier vers la liste', async () => {
    const m = fauxPostgres(repondre([1, 2]));
    const envoyes: { destinataires: string[]; objet: string }[] = [];
    const ordre: string[] = [];
    const o = outils(async () => void ordre.push(`envoi après ${m.requetes.length} requêtes`), envoyes);
    assert.equal(await diffuserAlertes(diffusionReelle(m.db, null).depot, o, () => {}), 'envoye');
    assert.deepEqual(m.requetes.map((r) => table(r.sql)), ['parametres', 'alertes', 'alertes']);
    assert.match(m.requetes[2]!.sql, /^update "alertes" set "envoyee_le" = now\(\) where \("alertes"\."id" in \(\$1, \$2\) and "alertes"\."envoyee_le" is null\) returning "id"$/);
    assert.deepEqual(ordre, ['envoi après 3 requêtes']);
    assert.deepEqual(envoyes[0]!.destinataires, ['simon@exemple.test']);
    assert.equal(envoyes[0]!.objet, '[SAV Brow.X] 2 alertes');
  });

  it('réclamation partielle (une autre exécution a pris l\'alerte 1) : seule l\'alerte 2 est envoyée, et rendue sur un refus sûr', async () => {
    const m = fauxPostgres(repondre([2]));
    const envoyes: { texte: string }[] = [];
    const o = outils(async () => {
      throw new ErreurGmail(403, 'refus', 'forbidden');
    }, envoyes);
    assert.equal(await diffuserAlertes(diffusionReelle(m.db, null).depot, o, () => {}), 'refuse');
    assert.match(envoyes[0]!.texte, /desaccord_ab/);
    assert.doesNotMatch(envoyes[0]!.texte, /creneau 11h/);
    const rendre = m.requetes.at(-1)!;
    assert.match(rendre.sql, /^update "alertes" set "envoyee_le" = \$1 where "alertes"\."id" in \(\$2\)$/);
    assert.deepEqual(rendre.params, [null, 2]); // jamais l'alerte 1, prise par une autre exécution
  });

  it('rien de réclamé : aucun envoi', async () => {
    const m = fauxPostgres(repondre([]));
    const envoyes: unknown[] = [];
    assert.equal(await diffuserAlertes(diffusionReelle(m.db, null).depot, outils(undefined, envoyes), () => {}), 'rien');
    assert.deepEqual(envoyes, []);
  });

  it('coupé en base : une seule lecture (les réglages), rien d\'autre', async () => {
    const m = fauxPostgres((sql) => (/from "parametres"/.test(sql) ? [['alertes_actives', 'non']] : []));
    assert.equal(await diffuserAlertes(diffusionReelle(m.db, null).depot, outils(), () => {}), 'coupe');
    assert.equal(m.requetes.length, 1);
  });
});

describe('veille : dépôt réel par le vrai drizzle', () => {
  it('aucun passage en base : une alerte par créneau, sans flux ; l\'interrupteur lu en base est noté', async () => {
    const m = fauxPostgres((sql) => (/from "parametres"/.test(sql) ? [['oui']] : []));
    const ecrites = await veiller(depotVeilleReel(m.db), MAINTENANT);
    assert.deepEqual(ecrites.map((a) => a.detail), ["creneau 11h absent, interrupteur d'arret actif", "creneau 16h absent, interrupteur d'arret actif"]);
    assert.deepEqual(ecrits(m.requetes, 'alertes').map((r) => r.params), ecrites.map((a) => ['passage_manquant', null, a.detail]));
  });

  it('un passage réussi lu en base (debut en chaîne ISO, comme postgres.js) couvre son créneau ; une alerte récente en base bloque le doublon', async () => {
    const reussi = (id: number, debut: string): unknown[] => [id, debut, 'reussi', {}, null];
    const ok = fauxPostgres((sql) => (table(sql) === 'passages' ? [reussi(2, '2026-11-10T15:07:00Z'), reussi(1, '2026-11-10T10:07:00Z')] : []));
    assert.deepEqual(await veiller(depotVeilleReel(ok.db), MAINTENANT), []);
    assert.deepEqual(ecrits(ok.requetes, 'alertes'), []);
    const doublon = fauxPostgres((sql) => (/^select "id" from "alertes"/.test(sql) ? [[7]] : []));
    assert.deepEqual(await veiller(depotVeilleReel(doublon.db), MAINTENANT), []);
    assert.deepEqual(ecrits(doublon.requetes, 'alertes'), []);
  });
});

describe('récapitulatif : dépôt réel par le vrai drizzle', () => {
  it('chaque lecture du jour mappée sur ses colonnes ; tickets simulés comptés ; disjoncteurs ouverts lus en base', async () => {
    const m = fauxPostgres((sql) => {
      switch (table(sql)) {
        case 'decisions': return [['exception', null, 'numero_absent', null, null, null], ['flux_1_A2', 'T3', 'colisee_en_attente', 'a', 'a', 5]];
        case 'envois': return [['envoye'], ['echec']];
        case 'brouillons': return [['cree']];
        case 'tickets': return [['cree']];
        case 'tickets_simules': return [[1], [2], [3]];
        case 'alertes': return [['passage_manquant']];
        case 'parametres': return [['disjoncteur_flux_2', 'ouvert']];
        default: return [];
      }
    });
    const { debut, fin } = { debut: new Date('2026-11-09T23:00:00Z'), fin: new Date('2026-11-10T23:00:00Z') };
    const jour = await depotRecapitulatifReel(m.db).lireJour(debut, fin);
    assert.equal(jour.ticketsSimules, 3);
    assert.deepEqual(jour.disjoncteursOuverts, ['flux_2']);
    assert.deepEqual(jour.alertes, [{ type: 'passage_manquant' }]);
    assert.equal(jour.decisions[0]!.motif, 'numero_absent');
    const { texte } = construireRecapitulatif(jour, MAINTENANT);
    assert.match(texte, /^Décisions : 2 \(1 en exception\)\.$/m);
    assert.match(texte, /^Envois : 2 \(echec 1, envoye 1\)\.$/m);
    assert.match(texte, /^Tickets simulés : 3\.$/m);
    assert.match(texte, /^Disjoncteurs ouverts : flux_2\.$/m);
    // fenêtre du jour passée aux lectures : [debut, fin) en paramètres
    const lecture = m.requetes.find((r) => table(r.sql) === 'envois')!;
    assert.deepEqual(lecture.params.map(String), [debut.toISOString(), fin.toISOString()]);
  });
});

describe('passage : stockage réel par le vrai drizzle, dossiers et rejeu', () => {
  const sortie: Sortie = {
    route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', modele: 'm', codeMessage: 'T1', actions: [], urgente: false, motif: 'colisee_en_attente', regle: 'r',
    prenom: null, variante: null, envoiAuPlusTot: null,
    diagnostic: { etape: 'x', sansClassifieur: false, numerosStricts: ['#15400'], numeroRetenu: '#15400', numeroFaible: false, familles: [], signaux: [], identiteConfirmee: true },
  };
  const d = (version: string) => ({
    passageId: 3, filId: 'fil1', messageGmail: 'msg1', versionRouteur: version, sortie, A: null, B: null, tokens: null, demandeurHache: 'h', numerosExtraits: ['#15400'],
  });
  const repondre = (sql: string): unknown[][] => (/^insert into "decisions"/.test(sql) ? [[42, null]] : /^insert into "dossiers" /.test(sql) ? [[7]] : []);
  const tablesEcrites = (r: Requete[]): string[] => r.filter((x) => /^(insert|update)/.test(x.sql)).map((x) => table(x.sql));

  it('décision ordinaire : décision, état du fil et dossier, dans une seule transaction', async () => {
    const m = fauxPostgres(repondre);
    const id = await stockageReel(m.db).enregistrer(d('v1'), 'AUTO', { maintenant: MAINTENANT, eluFilId: null });
    assert.equal(id, 42);
    assert.deepEqual(tablesEcrites(m.requetes), ['fils', 'decisions', 'decisions', 'fils', 'dossiers', 'dossiers', 'dossiers_fils', 'decisions'], 'la 2e : client_connu (lot L16)');
    assert.ok(m.requetes.filter((r) => /^(insert|update)/.test(r.sql)).every((r) => r.transaction));
  });

  it('rejeu (état null) : la décision seule, ni état du fil, ni dossier, ni lien', async () => {
    const m = fauxPostgres(repondre);
    await stockageReel(m.db).enregistrer(d('v1-rejeu'), null, { maintenant: MAINTENANT, eluFilId: null });
    assert.deepEqual(tablesEcrites(m.requetes), ['fils', 'decisions']);
    const decision = m.requetes.find((r) => /^insert into "decisions"/.test(r.sql))!;
    assert.doesNotMatch(decision.sql, /dossiers_fils/, 'même pas le dossier du fil');
  });
});

describe('lecture incrémentale : le historyId passe par le vrai drizzle (stockageReel)', () => {
  it('etatDuFil relit la colonne history_id (sélectionnée, rendue telle quelle) ; une ligne sans historyId rend null', async () => {
    const avec = fauxPostgres(() => [['AUTO', 'msg1', '123']]);
    assert.deepEqual(await stockageReel(avec.db).etatDuFil('fil1'), { etat: 'AUTO', dernierMessage: 'msg1', historyId: '123' });
    assert.match(avec.requetes[0]!.sql, /"history_id"/, 'la colonne est lue');
    const sans = fauxPostgres(() => [['AUTO', 'msg1', null]]);
    assert.equal((await stockageReel(sans.db).etatDuFil('fil1'))!.historyId, null);
  });

  it('ecrireEtat transmet le historyId à l\'insertion ET à la mise à jour ; sans lui, null (jamais un historyId d\'une lecture précédente)', async () => {
    const m = fauxPostgres(() => []);
    await stockageReel(m.db).ecrireEtat('fil1', 'AUTO', 'm1', '999');
    const q = m.requetes.find((r) => /^insert into "fils"/.test(r.sql))!;
    assert.match(q.sql, /"history_id"/, 'insertion');
    assert.match(q.sql, /on conflict \("id"\) do update set .*"history_id" = \$\d+/, 'mise à jour');
    assert.equal(q.params.filter((x) => x === '999').length, 2, 'valeur transmise aux deux côtés');
    const n = fauxPostgres(() => []);
    await stockageReel(n.db).ecrireEtat('fil1', 'AUTO', 'm1', null);
    assert.ok(!n.requetes[0]!.params.includes('999'));
  });
});

describe('envois : dépôts réels par le vrai drizzle (câblage des requêtes)', () => {
  it('veille : depotAttenteReel lit les lignes planifie, une alerte déjà écrite (ligne rendue) bloque le doublon, sinon elle est écrite', async () => {
    const lundi = '2026-11-09T09:30:00Z';
    const maintenant = new Date('2026-11-10T15:20:00Z');
    const avecAlerte = fauxPostgres((sql) => (table(sql) === 'envois' ? [[42, 'T6', lundi]] : /^select "id" from "alertes"/.test(sql) ? [[7]] : []));
    assert.deepEqual(await veillerEnvoisEnAttente(depotAttenteReel(avecAlerte.db), maintenant), []);
    assert.deepEqual(ecrits(avecAlerte.requetes, 'alertes'), [], 'alerte déjà écrite : aucune seconde');
    const sans = fauxPostgres((sql) => (table(sql) === 'envois' ? [[42, 'T6', lundi]] : []));
    const ecrites = await veillerEnvoisEnAttente(depotAttenteReel(sans.db), maintenant);
    assert.deepEqual(ecrites.map((a) => a.detail), ['ligne 42 T6 due le 2026-11-09']);
    assert.deepEqual(ecrits(sans.requetes, 'alertes').map((r) => r.params), [['envoi_en_attente', 'flux_4', 'ligne 42 T6 due le 2026-11-09']]);
    const recherche = sans.requetes.find((r) => /^select "id" from "alertes"/.test(r.sql))!;
    assert.ok(recherche.params.some((x) => typeof x === 'string' && x === new Date(maintenant.getTime() - 60 * 86_400_000).toISOString()), 'borne de 60 jours');
  });

  it('stockageReel.envoisRecents : le fil (filId) et les n° cités atteignent la requête (sa propre ligne planifie ne compte pas)', async () => {
    const m = fauxPostgres(() => []);
    await stockageReel(m.db).envoisRecents('h', ['#15400', '#15401'], new Date('2026-09-11T00:00:00Z'), 'fil-propre', ['#15401']);
    const q = m.requetes.find((r) => table(r.sql) === 'envois')!;
    assert.match(q.sql, /"envois"\."fil_id" <> \$\d+/);
    assert.ok(q.params.includes('fil-propre'), 'filId transmis');
    assert.ok(q.params.filter((x) => x === '#15401').length >= 2, 'n° cité transmis (planifie par commande citée)');
  });

  it('depotReel.rendrePlanifie : l\'id de la ligne atteint la requête (prevu redevient planifie)', async () => {
    const m = fauxPostgres(() => []);
    await depotReel(m.db, 3, 'v').rendrePlanifie(1234);
    const u = m.requetes.find((r) => /^update "envois"/.test(r.sql))!;
    assert.match(u.sql, /set "statut" = \$1, "empreinte" = \$2 where \("envois"\."id" = \$3 and "envois"\."statut" = \$4\)/);
    assert.deepEqual(u.params, ['planifie', null, 1234, 'prevu']);
  });
});
