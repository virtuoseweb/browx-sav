import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { NouvelleAlerte } from '../store/db.ts';
import {
  CONTROLE_APRES_MIN, DUREE_MAX_PASSAGE_MIN, FENETRE_CRENEAU_MIN, PAS_ATTENTE_MS, REPETITION_ALERTE_HEURES, TOLERANCE_AVANT_MIN, creneauxAttendus, heureDeVeille, verifierCreneau, veiller, attendDepuisUnJourOuvre, veillerEnvoisEnAttente,
} from './veille.ts';
import type { Creneau, DepotAttente, DepotVeille, PassageVeille } from './veille.ts';
import { heureDeRecapitulatif } from './recapitulatif.ts';

// Mardi 10 novembre 2026, Paris = UTC+1 : 11 h = 10:00Z, 19 h 30 = 18:30Z.
const Z = (hhmm: string): Date => new Date(`2026-11-10T${hhmm}:00Z`);
const C1930: Creneau = { nom: '19h30', debut: Z('18:30') };
const C11: Creneau = { nom: '11h', debut: Z('10:00') };
const p = (hhmm: string, statut: PassageVeille['statut'] = 'reussi'): PassageVeille => ({ debut: Z(hhmm), statut });

function depotDeTest(o: { passages?: PassageVeille[]; interrupteur?: boolean; dejaAlerte?: boolean } = {}) {
  const ecrites: NouvelleAlerte[] = [];
  const depuis: Date[] = [];
  const depot: DepotVeille = {
    async passagesDepuis(d) {
      depuis.push(d);
      return (o.passages ?? []).filter((x) => x.debut >= d);
    },
    interrupteur: async () => o.interrupteur ?? false,
    dejaAlerte: async () => o.dejaAlerte ?? false,
    ecrire: async (a) => void ecrites.push(a),
  };
  return { depot, ecrites, depuis };
}

describe('créneaux attendus', () => {
  it('le contrôle tombe 20 minutes après le début du créneau : dimanche à vendredi 11 h et 19 h 30, samedi aucun', () => {
    assert.equal(CONTROLE_APRES_MIN, 20);
    assert.deepEqual(creneauxAttendus(Z('18:50')).map((c) => c.nom), ['11h', '19h30']); // 19 h 50 : les deux
    assert.deepEqual(creneauxAttendus(Z('18:49')).map((c) => c.nom), ['11h']);
    assert.deepEqual(creneauxAttendus(Z('15:00')).map((c) => c.nom), ['11h']); // plus de créneau à 16 h
    assert.deepEqual(creneauxAttendus(Z('10:19')), []);
    assert.deepEqual(creneauxAttendus(Z('10:20')).map((c) => c.nom), ['11h']);
    assert.deepEqual(creneauxAttendus(new Date('2026-11-14T18:50:00Z')), []); // samedi 19 h 50 : aucun créneau
    assert.deepEqual(creneauxAttendus(new Date('2026-11-14T10:30:00Z')), []); // samedi 11 h 30
    assert.deepEqual(creneauxAttendus(new Date('2026-11-15T18:50:00Z')).map((c) => c.nom), ['11h', '19h30']); // dimanche 19 h 50 : les deux
    assert.deepEqual(creneauxAttendus(new Date('2026-11-15T18:49:00Z')).map((c) => c.nom), ['11h']);
    assert.deepEqual(creneauxAttendus(new Date('2026-11-15T10:30:00Z')).map((c) => c.nom), ['11h']); // dimanche 11 h 30 : le créneau de 11 h existe
    assert.deepEqual(creneauxAttendus(new Date('2026-11-15T10:19:00Z')), []); // dimanche 11 h 19 : pas encore contrôlé
  });

  it('heure d\'été : les débuts de créneau sont à l\'heure de Paris', () => {
    const [c11, c1930] = creneauxAttendus(new Date('2026-10-23T17:50:00Z')); // vendredi, UTC+2
    assert.deepEqual([c11!.debut.toISOString(), c1930!.debut.toISOString()], ['2026-10-23T09:00:00.000Z', '2026-10-23T17:30:00.000Z']);
    const [d11, d1930] = creneauxAttendus(new Date('2026-10-18T17:50:00Z')); // dimanche, UTC+2
    assert.deepEqual([d11!.debut.toISOString(), d1930!.debut.toISOString()], ['2026-10-18T09:00:00.000Z', '2026-10-18T17:30:00.000Z']);
  });

  it('heureDeVeille : 19 h 50 à Paris, un des deux crons UTC (dimanche compris)', () => {
    assert.equal(heureDeVeille(Z('18:50')), true); // hiver
    assert.equal(heureDeVeille(Z('17:50')), false); // 18 h 50 Paris
    assert.equal(heureDeVeille(new Date('2026-10-23T17:50:00Z')), true); // été
    assert.equal(heureDeVeille(new Date('2026-10-23T18:50:00Z')), false); // 20 h 50 Paris
    assert.equal(heureDeVeille(new Date('2026-11-15T18:50:00Z')), true); // dimanche d'hiver
    assert.equal(heureDeVeille(Z('15:20')), false); // l'ancienne veille de 16 h 20 ne contrôle plus
  });
});

describe('verifierCreneau : aucun passage réussi depuis le créneau attendu', () => {
  it('un passage réussi dans la fenêtre : rien', () => {
    assert.equal(verifierCreneau(C1930, [p('18:37')], false), null);
    assert.equal(verifierCreneau(C1930, [p('18:37', 'echec'), p('18:42')], false), null);
  });

  it('absent, non terminé, en échec : une alerte passage_manquant sans flux, état dans le détail', () => {
    assert.deepEqual(verifierCreneau(C1930, [], false), { type: 'passage_manquant', flux: null, detail: 'creneau 19h30 absent' });
    assert.equal(verifierCreneau(C1930, [p('18:37', 'en_cours')], false)!.detail, 'creneau 19h30 non termine');
    assert.equal(verifierCreneau(C1930, [p('18:37', 'echec')], false)!.detail, 'creneau 19h30 en echec');
  });

  it('bornes de la fenêtre : début - 10 min inclus, début + 2 h exclu', () => {
    assert.equal(TOLERANCE_AVANT_MIN, 10);
    assert.equal(FENETRE_CRENEAU_MIN, 120);
    assert.equal(verifierCreneau(C1930, [p('18:20')], false), null);
    assert.notEqual(verifierCreneau(C1930, [p('18:19')], false), null);
    assert.equal(verifierCreneau(C1930, [p('20:29')], false), null);
    assert.notEqual(verifierCreneau(C1930, [p('20:30')], false), null);
  });

  it('le passage de 11 h ne couvre pas le créneau de 19 h 30, ni l\'inverse', () => {
    assert.notEqual(verifierCreneau(C1930, [p('10:07')], false), null);
    assert.notEqual(verifierCreneau(C11, [p('18:37')], false), null);
  });

  it('un passage arrêté par l\'interrupteur n\'écrit aucune ligne : l\'alerte le dit', () => {
    assert.equal(verifierCreneau(C1930, [], true)!.detail, "creneau 19h30 absent, interrupteur d'arret actif");
  });
});

describe('veiller : alerte écrite en base', () => {
  it('à 19 h 50, un passage de 11 h manqué est vu aussi ; seuls les créneaux fautifs alertent', async () => {
    const m = depotDeTest({ passages: [p('18:37')] });
    const ecrites = await veiller(m.depot, Z('18:50'));
    assert.deepEqual(ecrites.map((a) => a.detail), ['creneau 11h absent']);
    assert.deepEqual(m.ecrites, ecrites);
  });

  it('les deux passages réussis : rien n\'est écrit', async () => {
    const m = depotDeTest({ passages: [p('10:07'), p('18:37')] });
    assert.deepEqual(await veiller(m.depot, Z('18:50')), []);
    assert.deepEqual(m.ecrites, []);
  });

  it('aucun passage : deux alertes ; la lecture part du plus ancien créneau moins la tolérance', async () => {
    const m = depotDeTest();
    assert.deepEqual((await veiller(m.depot, Z('18:50'))).map((a) => a.detail), ['creneau 11h absent', 'creneau 19h30 absent']);
    assert.equal(m.depuis[0]!.toISOString(), '2026-11-10T09:50:00.000Z');
  });

  it('un relancement du workflow ne double pas l\'alerte du même créneau (12 h)', async () => {
    assert.equal(REPETITION_ALERTE_HEURES, 12);
    const m = depotDeTest({ dejaAlerte: true });
    assert.deepEqual(await veiller(m.depot, Z('18:50')), []);
    assert.deepEqual(m.ecrites, []);
  });

  it('dimanche à 19 h 50 : les créneaux de 11 h et de 19 h 30 sont contrôlés ; passages réussis : rien', async () => {
    const dimanche = new Date('2026-11-15T18:50:00Z');
    const manque = depotDeTest();
    assert.deepEqual((await veiller(manque.depot, dimanche)).map((a) => a.detail), ['creneau 11h absent', 'creneau 19h30 absent']);
    const reussi = depotDeTest({ passages: [{ debut: new Date('2026-11-15T10:07:00Z'), statut: 'reussi' }, { debut: new Date('2026-11-15T18:37:00Z'), statut: 'reussi' }] });
    assert.deepEqual(await veiller(reussi.depot, dimanche), []);
    const soirSeul = depotDeTest({ passages: [{ debut: new Date('2026-11-15T18:37:00Z'), statut: 'reussi' }] });
    assert.deepEqual((await veiller(soirSeul.depot, dimanche)).map((a) => a.detail), ['creneau 11h absent']);
  });

  // ALERTES-1219 : production, 2 au 14 décembre 2026, six alertes « creneau 19h30 non termine » pour des passages partis à 19 h 37 et réussis vers 19 h 52.
  it('passage en cours depuis moins de 20 minutes à 19 h 50 : la veille attend sa fin au lieu d\'alerter ; toujours en cours 20 minutes après son démarrage : « non terminé »', async () => {
    assert.deepEqual([DUREE_MAX_PASSAGE_MIN, PAS_ATTENTE_MS], [20, 30_000]);
    const avec = (finApresMs: number | null) => {
      const passages: PassageVeille[] = [p('10:07'), p('18:37', 'en_cours')];
      const m = depotDeTest({ passages });
      const pauses: number[] = [];
      const attendre = async (ms: number): Promise<void> => {
        pauses.push(ms);
        if (finApresMs !== null && pauses.reduce((x, y) => x + y, 0) >= finApresMs) passages[1] = p('18:37');
      };
      return { m, pauses, attendre };
    };
    // Fini à 19 h 52 (2 minutes après le contrôle) : aucune alerte, 4 relectures de 30 s.
    const fini = avec(2 * 60_000);
    assert.deepEqual(await veiller(fini.m.depot, Z('18:50'), fini.attendre), []);
    assert.deepEqual(fini.pauses, [30_000, 30_000, 30_000, 30_000]);
    // Jamais fini : attente jusqu'à 19 h 57 (démarrage + 20 min, soit 7 minutes), puis l'alerte.
    const bloque = avec(null);
    assert.deepEqual((await veiller(bloque.m.depot, Z('18:50'), bloque.attendre)).map((a) => a.detail), ['creneau 19h30 non termine']);
    assert.equal(bloque.pauses.reduce((x, y) => x + y, 0), 7 * 60_000);
    // Parti depuis plus de 20 minutes au moment du contrôle : alerte sans attendre. Sans `attendre` : comme avant.
    const vieux = depotDeTest({ passages: [p('10:07'), p('18:25', 'en_cours')] });
    const sansPause: number[] = [];
    assert.deepEqual((await veiller(vieux.depot, Z('18:50'), async (ms) => void sansPause.push(ms))).map((a) => a.detail), ['creneau 19h30 non termine']);
    assert.deepEqual(sansPause, []);
    assert.deepEqual((await veiller(avec(null).m.depot, Z('18:50'))).map((a) => a.detail), ['creneau 19h30 non termine']);
    // Un passage en échec ou absent n'est jamais attendu.
    const echec = depotDeTest({ passages: [p('10:07'), p('18:37', 'echec')] });
    let attentes = 0;
    assert.deepEqual((await veiller(echec.depot, Z('18:50'), async () => { attentes += 1; })).map((a) => a.detail), ['creneau 19h30 en echec']);
    assert.equal(attentes, 0);
  });

  it('week-end ou avant l\'heure de contrôle : aucune lecture, aucune alerte', async () => {
    const m = depotDeTest();
    assert.deepEqual(await veiller(m.depot, new Date('2026-11-14T18:50:00Z')), []);
    assert.deepEqual(await veiller(m.depot, Z('10:10')), []);
    assert.deepEqual(m.depuis, []);
  });
});

describe('workflow veille.yml : deux crons UTC par heure visée, un seul exécute', () => {
  const yml = readFileSync(new URL('../.github/workflows/veille.yml', import.meta.url), 'utf8');
  const CRON_VEILLE = '50 17,18 * * 0-5';
  const CRON_RECAP = '15 18,19 * * 1-5';
  // Un mardi d'hiver (UTC+1) et un mardi d'été (UTC+2) : exactement un des deux déclenchements tombe à l'heure voulue.
  const MARDIS = ['2026-11-10', '2026-10-20'];
  const instants = (jour: string, cron: string): Date[] => {
    const [minute, heures] = cron.split(' ');
    return heures!.split(',').map((h) => new Date(`${jour}T${h!.padStart(2, '0')}:${minute}:00Z`));
  };

  it('les deux crons sont déclarés, chacun réservé à son job', () => {
    assert.ok(yml.includes(`- cron: '${CRON_VEILLE}'`));
    assert.ok(yml.includes(`- cron: '${CRON_RECAP}'`));
    assert.match(yml, /veille:\n    if: \(github\.event_name == 'workflow_dispatch' && inputs\.tache != 'recapitulatif'\) \|\| github\.event\.schedule == '50 17,18 \* \* 0-5'/);
    assert.match(yml, /recapitulatif:\n    if: \(github\.event_name == 'workflow_dispatch' && inputs\.tache != 'veille'\) \|\| github\.event\.schedule == '15 18,19 \* \* 1-5'/);
    assert.match(yml, /tache:\n\s+description: [^\n]+\n\s+type: choice\n\s+options:\n\s+- les deux\n\s+- veille\n\s+- recapitulatif\n\s+default: les deux/);
    assert.match(yml, /run: node jobs\/veille\.ts/);
    assert.match(yml, /run: node jobs\/recapitulatif\.ts/);
  });

  it('la veille retient un seul déclenchement, à 19 h 50 de Paris, hiver comme été', () => {
    for (const jour of MARDIS) {
      const retenus = instants(jour, CRON_VEILLE).filter(heureDeVeille);
      assert.equal(retenus.length, 1, jour);
      assert.deepEqual(creneauxAttendus(retenus[0]!).map((c) => c.nom), ['11h', '19h30']);
    }
  });

  it('veille du dimanche : un seul déclenchement retenu, hiver comme été, et il contrôle les créneaux de 11 h et de 19 h 30 ; le cron couvre le dimanche (0-5), pas le samedi', () => {
    for (const jour of ['2026-11-15', '2026-10-18']) {
      const retenus = instants(jour, CRON_VEILLE).filter(heureDeVeille);
      assert.equal(retenus.length, 1, jour);
      assert.deepEqual(creneauxAttendus(retenus[0]!).map((c) => c.nom), ['11h', '19h30'], jour);
    }
    assert.match(CRON_VEILLE, /\* \* 0-5$/);
    const samedi = instants('2026-11-14', CRON_VEILLE).filter(heureDeVeille);
    for (const i of samedi) assert.deepEqual(creneauxAttendus(i), []);
  });

  it('le récapitulatif retient un seul déclenchement, à 20 h 15 de Paris, du lundi au vendredi seulement', () => {
    for (const jour of MARDIS) assert.equal(instants(jour, CRON_RECAP).filter(heureDeRecapitulatif).length, 1, jour);
    for (const jour of ['2026-11-14', '2026-11-15']) assert.equal(instants(jour, CRON_RECAP).filter(heureDeRecapitulatif).length, 0, jour); // week-end : aucun rapport
    assert.match(CRON_RECAP, /\* \* 1-5$/);
    assert.equal(heureDeRecapitulatif(new Date('2026-11-10T16:45:00Z')), false); // l'ancien rapport de 17 h 45 ne part plus
  });

  it('aucun secret autre que la base et la boîte SAV ; pas de verrou ni de passage', () => {
    const secrets = [...yml.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(secrets)].sort(), ['DATABASE_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'SAV_MAILBOX']);
    assert.doesNotMatch(yml, /ANTHROPIC|FUTURLOG|SHOPIFY|jobs\/passage\.ts/);
  });
});

describe('isolement', () => {
  it('veille.ts n\'appelle aucune API et ne touche pas aux modules d\'écriture ; il ne prend jamais le verrou du passage', () => {
    const source = readFileSync(new URL('./veille.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bfetch\(|\/send|gmail-envoi|futurlog-support|verrouiller|envoyerCourrier/);
  });
});

describe('envois en attente : une alerte par ligne planifie qui attend plus d\'un jour ouvré après son au_plus_tot', () => {
  const lundi = new Date('2026-11-09T09:30:00Z'); // 10 h 30 Paris
  const depotAttente = (lignes: { id: number; codeMessage: string; auPlusTot: Date | null }[]) => {
    const ecrites: NouvelleAlerte[] = [];
    const depot: DepotAttente = {
      enAttente: async (avant) => lignes.filter((l) => l.auPlusTot !== null && l.auPlusTot < avant),
      dejaAlerte: async (a) => ecrites.some((e) => e.detail === a.detail && e.type === a.type),
      ecrire: async (a) => void ecrites.push(a),
    };
    return { depot, ecrites };
  };

  it('plus d\'un jour ouvré : lundi 10 h 30 alerte le mardi 16 h 20, pas le lundi soir ni le mardi matin tôt ; week-end : le vendredi n\'alerte pas le samedi', () => {
    assert.equal(attendDepuisUnJourOuvre(lundi, new Date('2026-11-09T15:20:00Z')), false, 'lundi 16 h 20');
    assert.equal(attendDepuisUnJourOuvre(lundi, new Date('2026-11-10T09:00:00Z')), false, 'moins de 24 h');
    assert.equal(attendDepuisUnJourOuvre(lundi, new Date('2026-11-10T15:20:00Z')), true, 'mardi 16 h 20');
    const vendredi = new Date('2026-11-06T09:30:00Z');
    assert.equal(attendDepuisUnJourOuvre(vendredi, new Date('2026-11-07T15:20:00Z')), false, 'samedi : aucun jour ouvré écoulé');
    assert.equal(attendDepuisUnJourOuvre(vendredi, new Date('2026-11-09T15:20:00Z')), true, 'lundi');
  });

  it('l\'anti-doublon cherche l\'alerte sur 60 jours avant maintenant (la vraie requête filtre sur cette borne)', async () => {
    const vues: { a: NouvelleAlerte; depuis: Date }[] = [];
    const depot: DepotAttente = {
      enAttente: async () => [{ id: 42, codeMessage: 'T6', auPlusTot: lundi }],
      dejaAlerte: async (a, depuis) => (vues.push({ a, depuis }), false),
      ecrire: async () => {},
    };
    const mardi = new Date('2026-11-10T15:20:00Z');
    await veillerEnvoisEnAttente(depot, mardi);
    assert.deepEqual(vues.map((v) => v.depuis.toISOString()), [new Date(mardi.getTime() - 60 * 86_400_000).toISOString()]);
  });

  it('une alerte envoi_en_attente par ligne (flux du modèle, codes seulement), jamais doublée à la veille suivante', async () => {
    const { depot, ecrites } = depotAttente([{ id: 42, codeMessage: 'T6', auPlusTot: lundi }, { id: 43, codeMessage: 'T3', auPlusTot: new Date('2026-11-10T09:30:00Z') }]);
    const mardi = new Date('2026-11-10T15:20:00Z');
    const premieres = await veillerEnvoisEnAttente(depot, mardi);
    assert.deepEqual(premieres, [{ type: 'envoi_en_attente', flux: 'flux_4', detail: 'ligne 42 T6 due le 2026-11-09' }]);
    assert.deepEqual(await veillerEnvoisEnAttente(depot, mardi), [], 'relancement : aucun doublon');
    assert.equal(ecrites.length, 1);
    const mercredi = new Date('2026-11-12T15:20:00Z'); // jeudi 12 : la ligne 43 attend aussi
    const suite = await veillerEnvoisEnAttente(depot, mercredi);
    assert.deepEqual(suite.map((a) => a.detail), ['ligne 43 T3 due le 2026-11-10']);
    assert.ok(ecrites.every((a) => a.detail.length <= 200 && !/@/.test(a.detail)));
  });
});
