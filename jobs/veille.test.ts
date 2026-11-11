import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { NouvelleAlerte } from '../store/db.ts';
import {
  CONTROLE_APRES_MIN, FENETRE_CRENEAU_MIN, REPETITION_ALERTE_HEURES, TOLERANCE_AVANT_MIN, creneauxAttendus, heureDeVeille, verifierCreneau, veiller, attendDepuisUnJourOuvre, veillerEnvoisEnAttente,
} from './veille.ts';
import type { Creneau, DepotAttente, DepotVeille, PassageVeille } from './veille.ts';
import { heureDeRecapitulatif } from './recapitulatif.ts';

// Mardi 10 novembre 2026, Paris = UTC+1 : 11 h = 10:00Z, 16 h = 15:00Z.
const Z = (hhmm: string): Date => new Date(`2026-11-10T${hhmm}:00Z`);
const C16: Creneau = { nom: '16h', debut: Z('15:00') };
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
  it('le contrôle tombe 20 minutes après le début du créneau, jours ouvrés seulement', () => {
    assert.equal(CONTROLE_APRES_MIN, 20);
    assert.deepEqual(creneauxAttendus(Z('15:20')).map((c) => c.nom), ['11h', '16h']); // 16 h 20 : les deux
    assert.deepEqual(creneauxAttendus(Z('15:19')).map((c) => c.nom), ['11h']);
    assert.deepEqual(creneauxAttendus(Z('10:19')), []);
    assert.deepEqual(creneauxAttendus(Z('10:20')).map((c) => c.nom), ['11h']);
    assert.deepEqual(creneauxAttendus(new Date('2026-11-14T15:30:00Z')), []); // samedi
    assert.deepEqual(creneauxAttendus(new Date('2026-11-15T15:30:00Z')), []); // dimanche
  });

  it('heure d\'été : les débuts de créneau sont à l\'heure de Paris', () => {
    const [c11, c16] = creneauxAttendus(new Date('2026-10-23T14:30:00Z')); // vendredi, UTC+2
    assert.deepEqual([c11!.debut.toISOString(), c16!.debut.toISOString()], ['2026-10-23T09:00:00.000Z', '2026-10-23T14:00:00.000Z']);
  });

  it('heureDeVeille : 16 h à Paris seulement (un des deux crons UTC)', () => {
    assert.equal(heureDeVeille(Z('15:20')), true); // hiver
    assert.equal(heureDeVeille(Z('14:20')), false);
    assert.equal(heureDeVeille(new Date('2026-10-23T14:20:00Z')), true); // été
    assert.equal(heureDeVeille(new Date('2026-10-23T15:20:00Z')), false);
  });
});

describe('verifierCreneau : aucun passage réussi depuis le créneau attendu', () => {
  it('un passage réussi dans la fenêtre : rien', () => {
    assert.equal(verifierCreneau(C16, [p('15:07')], false), null);
    assert.equal(verifierCreneau(C16, [p('15:07', 'echec'), p('15:12')], false), null);
  });

  it('absent, non terminé, en échec : une alerte passage_manquant sans flux, état dans le détail', () => {
    assert.deepEqual(verifierCreneau(C16, [], false), { type: 'passage_manquant', flux: null, detail: 'creneau 16h absent' });
    assert.equal(verifierCreneau(C16, [p('15:07', 'en_cours')], false)!.detail, 'creneau 16h non termine');
    assert.equal(verifierCreneau(C16, [p('15:07', 'echec')], false)!.detail, 'creneau 16h en echec');
  });

  it('bornes de la fenêtre : début - 10 min inclus, début + 2 h exclu', () => {
    assert.equal(TOLERANCE_AVANT_MIN, 10);
    assert.equal(FENETRE_CRENEAU_MIN, 120);
    assert.equal(verifierCreneau(C16, [p('14:50')], false), null);
    assert.notEqual(verifierCreneau(C16, [p('14:49')], false), null);
    assert.equal(verifierCreneau(C16, [p('16:59')], false), null);
    assert.notEqual(verifierCreneau(C16, [p('17:00')], false), null);
  });

  it('le passage de 11 h ne couvre pas le créneau de 16 h, ni l\'inverse', () => {
    assert.notEqual(verifierCreneau(C16, [p('10:07')], false), null);
    assert.notEqual(verifierCreneau(C11, [p('15:07')], false), null);
  });

  it('un passage arrêté par l\'interrupteur n\'écrit aucune ligne : l\'alerte le dit', () => {
    assert.equal(verifierCreneau(C16, [], true)!.detail, "creneau 16h absent, interrupteur d'arret actif");
  });
});

describe('veiller : alerte écrite en base', () => {
  it('à 16 h 20, un passage de 11 h manqué est vu aussi ; seuls les créneaux fautifs alertent', async () => {
    const m = depotDeTest({ passages: [p('15:07')] });
    const ecrites = await veiller(m.depot, Z('15:20'));
    assert.deepEqual(ecrites.map((a) => a.detail), ['creneau 11h absent']);
    assert.deepEqual(m.ecrites, ecrites);
  });

  it('les deux passages réussis : rien n\'est écrit', async () => {
    const m = depotDeTest({ passages: [p('10:07'), p('15:07')] });
    assert.deepEqual(await veiller(m.depot, Z('15:20')), []);
    assert.deepEqual(m.ecrites, []);
  });

  it('aucun passage : deux alertes ; la lecture part du plus ancien créneau moins la tolérance', async () => {
    const m = depotDeTest();
    assert.deepEqual((await veiller(m.depot, Z('15:20'))).map((a) => a.detail), ['creneau 11h absent', 'creneau 16h absent']);
    assert.equal(m.depuis[0]!.toISOString(), '2026-11-10T09:50:00.000Z');
  });

  it('un relancement du workflow ne double pas l\'alerte du même créneau (12 h)', async () => {
    assert.equal(REPETITION_ALERTE_HEURES, 12);
    const m = depotDeTest({ dejaAlerte: true });
    assert.deepEqual(await veiller(m.depot, Z('15:20')), []);
    assert.deepEqual(m.ecrites, []);
  });

  it('week-end ou avant l\'heure de contrôle : aucune lecture, aucune alerte', async () => {
    const m = depotDeTest();
    assert.deepEqual(await veiller(m.depot, new Date('2026-11-14T15:30:00Z')), []);
    assert.deepEqual(await veiller(m.depot, Z('10:10')), []);
    assert.deepEqual(m.depuis, []);
  });
});

describe('workflow veille.yml : deux crons UTC par heure visée, un seul exécute', () => {
  const yml = readFileSync(new URL('../.github/workflows/veille.yml', import.meta.url), 'utf8');
  const CRON_VEILLE = '20 14,15 * * 1-5';
  const CRON_RECAP = '45 15,16 * * 1-5';
  // Un mardi d'hiver (UTC+1) et un mardi d'été (UTC+2) : exactement un des deux déclenchements tombe à l'heure voulue.
  const MARDIS = ['2026-11-10', '2026-10-20'];
  const instants = (jour: string, cron: string): Date[] => {
    const [minute, heures] = cron.split(' ');
    return heures!.split(',').map((h) => new Date(`${jour}T${h!.padStart(2, '0')}:${minute}:00Z`));
  };

  it('les deux crons sont déclarés, chacun réservé à son job', () => {
    assert.ok(yml.includes(`- cron: '${CRON_VEILLE}'`));
    assert.ok(yml.includes(`- cron: '${CRON_RECAP}'`));
    assert.match(yml, /veille:\n    if: \(github\.event_name == 'workflow_dispatch' && inputs\.tache != 'recapitulatif'\) \|\| github\.event\.schedule == '20 14,15 \* \* 1-5'/);
    assert.match(yml, /recapitulatif:\n    if: \(github\.event_name == 'workflow_dispatch' && inputs\.tache != 'veille'\) \|\| github\.event\.schedule == '45 15,16 \* \* 1-5'/);
    assert.match(yml, /tache:\n\s+description: [^\n]+\n\s+type: choice\n\s+options:\n\s+- les deux\n\s+- veille\n\s+- recapitulatif\n\s+default: les deux/);
    assert.match(yml, /run: node jobs\/veille\.ts/);
    assert.match(yml, /run: node jobs\/recapitulatif\.ts/);
  });

  it('la veille retient un seul déclenchement, à 16 h 20 de Paris, hiver comme été', () => {
    for (const jour of MARDIS) {
      const retenus = instants(jour, CRON_VEILLE).filter(heureDeVeille);
      assert.equal(retenus.length, 1, jour);
      assert.deepEqual(creneauxAttendus(retenus[0]!).map((c) => c.nom), ['11h', '16h']);
    }
  });

  it('le récapitulatif retient un seul déclenchement, à 17 h 45 de Paris', () => {
    for (const jour of MARDIS) assert.equal(instants(jour, CRON_RECAP).filter(heureDeRecapitulatif).length, 1, jour);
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
