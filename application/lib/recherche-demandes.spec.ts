import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { MODE_PASSAGE, modeDuPassage } from './libelles.ts';
import { demandesTrouvees } from './recherche-demandes.ts';
import { GROUPES_DEMANDES } from './vocabulaire-equipe.ts';

const d = (id: number) => ({ id, dernierEtat: 'AUTO' as const, commandes: ['#10001'] });

describe('recherche du haut : demandes d’abord, sujet et état réels (réunion du 21/12)', () => {
  const etats = new Map([[1, { groupe: 'attente' as const, prise: false, exclue: false }], [2, { groupe: 'autre' as const, prise: false, exclue: true }]]);
  it('l’état est celui de la liste, le même pour l’équipe et l’administration ; un e-mail ignoré n’est vu que de l’administration', () => {
    const sujets = new Map([[1, 'suivi_colis']]);
    const equipe = demandesTrouvees([d(1), d(2)], etats, sujets, false);
    const admin = demandesTrouvees([d(1), d(2)], etats, sujets, true);
    assert.deepEqual(equipe.map((x) => x.id), [1]);
    assert.deepEqual(admin.map((x) => x.id), [1, 2]);
    assert.deepEqual(admin[0], equipe[0]);
    assert.notEqual(equipe[0]!.sujet, 'suivi_colis', 'le sujet en mots');
    assert.equal(admin[1]!.etat, 'E-mail ignoré');
    assert.ok(GROUPES_DEMANDES !== undefined && equipe[0]!.etat !== 'AUTO');
  });
  it('états illisibles : la demande reste trouvée', () => {
    const [x] = demandesTrouvees([d(3)], new Map(), new Map(), false);
    assert.equal(x!.id, 3);
    assert.ok(x!.etat.length > 0 && x!.sujet.length > 0);
  });
  it('ordre du panneau : demandes, commande, clientes, fiches ; plus de « Dossier n° »', () => {
    const src = readFileSync(new URL('../components/recherche.tsx', import.meta.url), 'utf8');
    const rang = ['demandes', 'commande', 'shopify', 'fiches'].map((g) => src.indexOf(`data-groupe="${g}"`));
    assert.ok(rang.every((x) => x > 0) && rang.every((x, i) => i === 0 || x > rang[i - 1]!), JSON.stringify(rang));
    assert.ok(!/Dossier n°/.test(src));
  });
});

describe('mode d’un passage affiché', () => {
  it('« vos envois » pour un passage des seuls messages de l’équipe ; le mode du service sinon', () => {
    assert.equal(modeDuPassage('ombre', { manuels_seulement: 1 }).libelle, 'vos envois');
    assert.equal(modeDuPassage('ombre', { fils_listes: 3 }), MODE_PASSAGE.ombre);
    assert.equal(modeDuPassage('envoi', null), MODE_PASSAGE.envoi);
  });
});
