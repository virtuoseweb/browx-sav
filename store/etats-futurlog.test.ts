import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { indexerParNumero, normaliserNumero } from '../connectors/futurlog.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { formaterNumero } from '../core/route/numero.ts';
import { entreeGardee, joursDepuis, lignesEtatsFuturlog, lignesSuivies, requeteDebutDesEtats, requeteEtatsFuturlog, requeteGarderEtats } from './etats-futurlog.ts';

// postgres() est paresseux : aucune socket ne s'ouvre sans requête (le SQL est joué sur une base locale jetable, hors suite).
const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });

const expedition = (numero: string, etat: string, url: string | null = 'https://suivi.example.test/?cp=75001'): ExpeditionFuturlog => ({
  numero, etat, codeEtat: 40,
  lignesCommande: [{ codeProduit: 'P1', quantite: 2 }],
  colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: url, dateExpedition: '2026-11-03', etat: 'Remis', codeEtat: 40, lignes: [{ codeProduit: 'P1', quantite: 2 }] }],
});

describe('état Futurlog gardé', () => {
  it('une entrée ne garde que l\'état et les colis réduits : ni lien de suivi, ni lignes de produits', () => {
    const e = entreeGardee(expedition('#15400', 'Expédiée'));
    assert.deepEqual(Object.keys(e), ['etat', 'codeEtat', 'colis']);
    assert.deepEqual(Object.keys(e.colis[0]!), ['transporteur', 'numeroSuivi', 'etat', 'codeEtat', 'dateExpedition']);
    assert.doesNotMatch(JSON.stringify(e), /75001|suivi\.example|P1/);
  });

  it('toutes les entrées d\'un n° sont gardées dans l\'ordre reçu (reliquat : aucune ne fait foi)', () => {
    const index = indexerParNumero([expedition('#15400', 'A'), expedition('#15401', 'B'), expedition('#15400', 'C')]);
    const vu = new Date('2026-11-12T10:00:00Z');
    const lignes = lignesEtatsFuturlog(index, vu);
    assert.deepEqual(lignes.map((l) => [l.commande, l.expeditions.map((x) => x.etat), l.vuLe]), [['#15400', ['A', 'C'], vu], ['#15401', ['B'], vu]]);
  });

  it('la clé de commande du connecteur est celle de la recherche et des décisions', () => {
    for (const n of ['15400', '#15400', ' 15400 ']) assert.equal(normaliserNumero(n), formaterNumero('15400'));
    assert.equal(normaliserNumero('15400bis'), '#15400BIS', 'les lettres restent, distinctes de #15400');
  });

  it('upsert : l\'état vu remplace l\'ancien, jamais par un état plus ancien', () => {
    const q = requeteGarderEtats(db, [{ commande: '#15400', expeditions: [], vuLe: new Date('2026-11-12T10:00:00Z') }]).toSQL();
    assert.match(q.sql, /^insert into "etats_futurlog" \("commande", "expeditions", "vu_le"\) values \(\$1, \$2, \$3\)/);
    assert.match(q.sql, /on conflict \("commande"\) do update set "expeditions" = excluded\.expeditions, "vu_le" = excluded\.vu_le where excluded\.vu_le >= "etats_futurlog"\."vu_le"$/);
  });

  it('lectures : par n° exacts ; début des états gardés', () => {
    const q = requeteEtatsFuturlog(db, ['#15400', '#15401']).toSQL();
    assert.match(q.sql, /from "etats_futurlog" where \("etats_futurlog"\."commande" in \(\$1, \$2\) or regexp_replace\("etats_futurlog"\."commande", 'BIS\[BIS0-9\]\*\$', ''\) in \(\$3, \$4\)\)/);
    assert.deepEqual(q.params, ['#15400', '#15401', '#15400', '#15401']);
    assert.match(requeteDebutDesEtats(db).toSQL().sql, /^select min\("vu_le"\) from "etats_futurlog"$/);
  });

  it('RENVOI-SUIVI-1223 : la commande renvoyée rend la ligne de son dernier renvoi non annulé, sous son n° et avec sa référence', () => {
    const l = (commande: string, codeEtat: number) => ({ commande, codeEtat });
    const lus = (...x: ReturnType<typeof l>[]) => lignesSuivies(x, ['#19387'], (y) => [y.codeEtat]).map((y) => [y.commande, y.codeEtat, y.renvoi]);
    assert.deepEqual(lus(l('#19387', 6), l('#19387BIS', 50)), [['#19387', 50, '19387BIS']]);
    assert.deepEqual(lus(l('#19387', 6), l('#19387BIS', 6)), [['#19387', 6, undefined]], 'renvoi annulé : la commande');
    assert.deepEqual(lus(l('#19387BIS', 90), l('#19387BISBIS', 30)), [['#19387', 30, '19387BISBIS']]);
    assert.deepEqual(lus(l('#19387', 40)), [['#19387', 40, undefined]]);
  });

  it('jours écoulés : entiers, 0 le jour même, jamais négatif', () => {
    const m = new Date('2026-11-12T10:00:00Z');
    assert.equal(joursDepuis(new Date('2026-11-12T09:00:00Z'), m), 0);
    assert.equal(joursDepuis(new Date('2026-11-09T09:00:00Z'), m), 3);
    assert.equal(joursDepuis(new Date('2026-11-13T09:00:00Z'), m), 0);
  });
});
