// État d'une demande en quatre statuts (lib/demandes-etat.ts), mots du bilan (lib/vocabulaire-equipe.ts bilanEtat, DEMANDES.nonReglees) et
// forme du SQL du filtre (lib/demandes-base.ts conditionNonReglees) : fonctions pures et texte SQL, sans base. La preuve sur base est dans
// lib/demandes-clientes-base.spec.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drizzle } from 'drizzle-orm/postgres-js';
import { PgDialect } from 'drizzle-orm/pg-core';
import { GROUPES_NON_REGLES, STATUT_DE_GROUPE, additionner, comptesDepuisGroupes, lireSeuilNonReglees, nonReglees } from './demandes-etat.ts';
import { conditionNonReglees, requeteClientesDuSegment, requeteComptesDemandes, requeteDemandes } from './demandes-base.ts';
import { DEMANDES, FICHE_CLIENTE, STATUTS_DEMANDE, bilanEtat } from './vocabulaire-equipe.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

const MAINTENANT = new Date('2026-11-15T14:00:00Z');

describe('statut d’une demande', () => {
  it('sept groupes, quatre statuts ; non réglées = à vous + à confirmer + en attente + traitées, jamais « autre »', () => {
    assert.deepEqual(STATUT_DE_GROUPE, { aVous: 'aVous', aConfirmer: 'enCours', futurlog: 'enCours', attente: 'enCours', traitees: 'enCours', reglees: 'reglee', autre: 'autre' });
    assert.deepEqual([...GROUPES_NON_REGLES], ['aVous', 'aConfirmer', 'futurlog', 'attente', 'traitees']);
  });
  it('comptes depuis les groupes, somme et non réglées', () => {
    const a = comptesDepuisGroupes(['aVous', 'attente', 'traitees', 'reglees', 'autre', 'aVous']);
    assert.deepEqual(a, { aVous: 2, enCours: 2, reglees: 1, autres: 1 });
    assert.equal(nonReglees(a), 4);
    assert.deepEqual(additionner(a, comptesDepuisGroupes(['reglees'])), { aVous: 2, enCours: 2, reglees: 2, autres: 1 });
    assert.deepEqual(comptesDepuisGroupes([]), { aVous: 0, enCours: 0, reglees: 0, autres: 0 });
  });
  it('seuil du filtre : liste blanche 2 et 3, rien d’autre', () => {
    assert.equal(lireSeuilNonReglees('2'), 2);
    assert.equal(lireSeuilNonReglees('3'), 3);
    for (const v of ['1', '5', '02', '2 ', '', undefined, ['2'], '2;drop']) assert.equal(lireSeuilNonReglees(v), null, String(v));
  });
});

describe('mots de l’état (§4 : aucun synonyme nouveau)', () => {
  it('statuts : les mots des groupes', () => {
    assert.deepEqual(STATUTS_DEMANDE, { aVous: 'À vous de répondre', enCours: 'En cours', reglee: 'Réglée', autre: 'Autre demande' });
  });
  it('bilan : des parts disjointes, les mots des marqueurs (« en cours » ne compte jamais « à vous de répondre ») ; « autre demande » citée seulement si présente', () => {
    assert.equal(bilanEtat({ aVous: 1, enCours: 1, reglees: 1, autres: 0 }), '1 à vous de répondre, 1 en cours, 1 réglée');
    assert.equal(bilanEtat({ aVous: 3, enCours: 1, reglees: 2, autres: 1 }), '3 à vous de répondre, 1 en cours, 2 réglées, 1 autre demande');
    assert.equal(bilanEtat({ aVous: 0, enCours: 2, reglees: 2, autres: 0 }), '2 en cours, 2 réglées');
    assert.equal(bilanEtat({ aVous: 2, enCours: 0, reglees: 0, autres: 0 }), '2 à vous de répondre');
    assert.equal(bilanEtat({ aVous: 0, enCours: 0, reglees: 0, autres: 2 }), '2 autres demandes');
    assert.equal(bilanEtat({ aVous: 0, enCours: 0, reglees: 1, autres: 1 }), '1 réglée, 1 autre demande');
    assert.equal(bilanEtat({ aVous: 0, enCours: 0, reglees: 0, autres: 0 }), '');
    assert.equal(DEMANDES.parCliente.bilan({ aVous: 0, enCours: 0, reglees: 0, autres: 0 }), '');
    assert.equal(DEMANDES.parCliente.bilan({ aVous: 1, enCours: 0, reglees: 3, autres: 0 }), 'Toutes ses demandes : 1 à vous de répondre, 3 réglées');
  });
  it('aucun mot interdit, ni « à traiter » ni « urgente »', () => {
    const textes = [
      ...Object.values(STATUTS_DEMANDE), DEMANDES.tris.nombre, DEMANDES.nonReglees.libelle, DEMANDES.nonReglees.toutes, DEMANDES.nonReglees.seuil(2),
      DEMANDES.nonReglees.vide(3), DEMANDES.nonReglees.limite, ...Object.values(FICHE_CLIENTE.etatUneDemande), FICHE_CLIENTE.colDemandes, FICHE_CLIENTE.limiteCarnet,
      bilanEtat({ aVous: 1, enCours: 2, reglees: 3, autres: 4 }),
    ];
    for (const t of textes) {
      assert.deepEqual(trouverMotsInterdits(t), [], t);
      assert.doesNotMatch(t, /à traiter|urgent/i, t);
    }
  });
});

describe('SQL du filtre « Demandes non réglées »', () => {
  const db = drizzle.mock();
  const dialecte = new PgDialect();
  it('seuil en littéral sur la jointure ; groupe calculé une fois par demande (CTE matérialisée sur "dossiers" sans alias), liste des groupes en littéraux', () => {
    assert.equal(dialecte.sqlToQuery(conditionNonReglees(2)).sql, '"etx"."nr" >= 2');
    assert.throws(() => conditionNonReglees(5 as 2));
    const t = requeteComptesDemandes(db, null, MAINTENANT, { nonReglees: 2 }).toSQL().sql;
    assert.match(t, /inner join \(with "e" as materialized \(select "dossiers"\."id" as "id", /);
    assert.match(t, /from "dossiers" where not /);
    assert.doesNotMatch(t, /from "dossiers" "/, 'jamais d’alias : les fragments nomment "dossiers"');
    assert.match(t, /count\(\*\) filter \(where "groupe" in \('aVous', 'aConfirmer', 'futurlog', 'attente', 'traitees'\)\) as "nr" from "e" group by "cle"/);
    assert.match(t, /"etx"\."id" = "dossiers"\."id"/);
  });
  it('le filtre entre dans la liste, les comptes des onglets et les clientes du segment ; absent, le SQL d’avant', () => {
    const avec = [
      requeteDemandes(db, 'aVous', null, MAINTENANT, 51, 0, 'recentes', { nonReglees: 3 }).toSQL().sql,
      requeteComptesDemandes(db, null, MAINTENANT, { nonReglees: 3 }).toSQL().sql,
      requeteClientesDuSegment(db, 'aVous', null, MAINTENANT, 'recentes', 101, { nonReglees: 3 }).toSQL().sql,
    ];
    for (const t of avec) assert.match(t, /"etx"\."nr" >= 3/);
    assert.equal(requeteComptesDemandes(db, null, MAINTENANT, {}).toSQL().sql, requeteComptesDemandes(db, null, MAINTENANT).toSQL().sql);
    assert.doesNotMatch(requeteComptesDemandes(db, null, MAINTENANT).toSQL().sql, /"etx"/);
    assert.equal(requeteClientesDuSegment(db, 'aVous', null, MAINTENANT, 'recentes', 101, {}).toSQL().sql, requeteClientesDuSegment(db, 'aVous', null, MAINTENANT, 'recentes', 101).toSQL().sql);
    assert.doesNotMatch(requeteClientesDuSegment(db, 'aVous', null, MAINTENANT, 'attente', 101).toSQL().sql, /"etx"/);
  });
  it('tri « nombre » : jointure sur l’agrégat par clé, puis l’ordre récent', () => {
    const t = requeteClientesDuSegment(db, 'aVous', null, MAINTENANT, 'nombre', 101).toSQL().sql;
    assert.match(t, /inner join \(with "e" as materialized/);
    assert.match(t, /order by max\("etx"\."nr"\) desc, max\(/);
  });
});
