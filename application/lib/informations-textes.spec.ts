import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CODES_MODELE, VARIABLES_PERMISES } from '../../core/modeles.ts';
import { MODELES_CATALOGUE } from '../../core/catalogue-modeles.ts';
import { SOURCE_DE_VARIABLE } from '../../core/route/catalogue.ts';
import { VARIABLES_REPONSE } from './variables-reponse.ts';
import { estSurPourEquipe } from './mots-equipe.ts';
import { ORIGINES, aUnLibelle, nomDuTexte, informationsDuTexte, origineDe, raisonAbsente, toutesLesInformations, variablesSansOrigine } from './informations-textes.ts';

describe('Toutes les informations des textes', () => {
  const toutes = toutesLesInformations();
  const noms = new Set(toutes.map((i) => i.nom));

  it('liste chaque variable des textes, des réclamations, du registre et des réponses enregistrées, une seule fois', () => {
    for (const code of CODES_MODELE) for (const v of VARIABLES_PERMISES[code]) assert.ok(noms.has(v), `${code} : ${v}`);
    for (const m of MODELES_CATALOGUE) for (const v of m.variables) assert.ok(noms.has(v), `${m.code} : ${v}`);
    for (const v of VARIABLES_REPONSE) assert.ok(noms.has(v), v);
    assert.equal(noms.size, toutes.length);
  });

  it('donne une origine à chaque variable (table fermée complète)', () => {
    assert.deepEqual(variablesSansOrigine(), []);
  });

  it('dit « lue dans la commande » pour chaque variable que le service sait lire seul', () => {
    for (const v of Object.keys(SOURCE_DE_VARIABLE)) assert.equal(origineDe(v), 'commande', v);
  });

  it('a un libellé en mots pour chaque variable, jamais le nom de code', () => {
    for (const i of toutes) {
      assert.ok(aUnLibelle(i.nom), `${i.nom} sans libellé`);
      assert.ok(estSurPourEquipe(i.libelle), `${i.nom} : « ${i.libelle} »`);
    }
  });

  it('ne garde que des phrases sûres pour l’équipe', () => {
    for (const o of ORIGINES) assert.ok(estSurPourEquipe(o.titre) && estSurPourEquipe(o.phrase), o.cle);
    for (const code of CODES_MODELE) for (const i of informationsDuTexte(code).ailleurs) assert.ok(estSurPourEquipe(raisonAbsente(i, code)), `${code} ${i.nom}`);
  });

  it('sépare ce que le texte reçoit des autres informations, sans perte', () => {
    for (const code of CODES_MODELE) {
      const { ici, ailleurs } = informationsDuTexte(code);
      assert.deepEqual(new Set(ici.map((i) => i.nom)), new Set(VARIABLES_PERMISES[code]), code);
      assert.equal(ici.length + ailleurs.length, toutes.length, code);
    }
  });

  it('nomme chaque texte en mots, jamais par son code', () => {
    for (const i of toutes) for (const c of i.textes) assert.ok(estSurPourEquipe(nomDuTexte(c)), `${c} : ${nomDuTexte(c)}`);
  });

  it('montre des exemples fictifs, sans adresse e-mail réelle', () => {
    for (const i of toutes) if (i.exemple !== null && i.exemple.includes('@')) assert.match(i.exemple, /@exemple\.invalid$/);
  });
});
