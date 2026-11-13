// Lot L15 : droits de l'équipe (garde de source : les Server Actions ont 'use server', elles ne tournent pas sous node --test ; les règles à base
// sont testées dans store/reglages.test.ts et jobs/main-fil.test.ts). Ouvert à l'équipe : relancer un fil, prendre ou rendre la main, lancer un
// passage. Réservé à l'administration : lever un blocage, tout changement de réglage « départ ».
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const lire = (chemin: string): string => readFileSync(new URL(`../app/(app)/${chemin}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
const corps = (source: string, nom: string): string => {
  const debut = source.indexOf(`export async function ${nom}(`);
  assert.ok(debut >= 0, nom);
  const suite = source.indexOf('\nexport async function ', debut + 1);
  return source.slice(debut, suite < 0 ? undefined : suite);
};

describe('droits de l\'équipe (lot L15)', () => {
  it('lancer un passage : aucun refus de rôle dans l\'action (jeton et confirmation seulement)', () => {
    const lancer = corps(lire('reglages/commandes-reglages.ts'), 'lancer');
    assert.doesNotMatch(lancer, /admin|reserve_admin/);
    assert.match(lancer, /jeton_absent/);
  });
  it('prendre et rendre la main : session relue, aucun rôle admin exigé', () => {
    const s = lire('dossiers/[id]/commandes-main.ts');
    assert.match(s, /roleDe\(adresse, autorisee\(adresse\)[^)]*\) === null\) redirect\('\/connexion'\)/);
    assert.doesNotMatch(s, /'admin'/);
  });
  it('relancer : ouvert (plus de reserve_admin), alors que lever et leverEnvoi restent réservés par le magasin', () => {
    const s = lire('dossiers/[id]/commandes-relance.ts');
    assert.doesNotMatch(corps(s, 'relancer'), /reserve_admin/);
    assert.match(corps(s, 'lever'), /role/);
    assert.match(corps(s, 'leverEnvoi'), /role/);
  });
  it('l\'arrêt, les modes et les disjoncteurs : changer() passe toujours par changerReglage (sens de sûreté, droit admin vérifié par le magasin)', () => {
    assert.match(corps(lire('reglages/commandes-reglages.ts'), 'changer'), /changerReglage\(base\(\)\.db, \{\s*auteur: adresse, role,/);
  });
});
