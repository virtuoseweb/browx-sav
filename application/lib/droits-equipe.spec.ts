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
    const src = lire('reglages/commandes-reglages.ts');
    // Le geste commun (`appliquer`) relit la session et appelle le magasin ; `changer` et `changerPhrases` (formulaire à état) n'ont que lui pour écrire.
    // `appliquer` n'est pas exportée : une fonction exportée d'un fichier « use server » serait une action postable.
    assert.doesNotMatch(src, /export (async )?function appliquer/);
    const geste = src.slice(src.indexOf('async function appliquer('), src.indexOf('export async function changer('));
    assert.ok(geste.length > 100);
    assert.match(geste, /await membre\(\)/);
    assert.match(geste, /changerReglage\(base\(\)\.db, \{\s*auteur: adresse, role,/);
    for (const nom of ['changer', 'changerPhrases']) {
      assert.match(corps(src, nom), /await appliquer\(f\)/, nom);
      assert.doesNotMatch(corps(src, nom), /changerReglage\(/, nom);
    }
  });
});

describe('lot « Répondre » : réponses types, proposition et réponses de l\'équipe', () => {
  const SESSION = /roleDe\(adresse, autorisee\(adresse\)[^)]*\) === null\) redirect\('\/connexion'\)/;
  it('proposer, aperçu, enregistrer : session relue par chaque action, ouvertes à l\'équipe (aucun rôle admin exigé)', () => {
    const s = lire('dossiers/[id]/commandes-reponses.ts');
    assert.match(s, SESSION);
    assert.doesNotMatch(s, /'admin'|reserve_admin/);
    for (const nom of ['proposer', 'apercuReponse', 'enregistrerReponse']) assert.match(corps(s, nom), /await membre\(\)/, nom);
  });
  it('renommer et supprimer une réponse de l\'équipe : session relue, équipe et administration, confirmation relue côté serveur', () => {
    const s = lire('modeles/commandes-reponses-equipe.ts');
    assert.match(s, SESSION);
    assert.doesNotMatch(s, /'admin'|reserve_admin/);
    for (const nom of ['renommer', 'supprimer']) assert.match(corps(s, nom), /await membre\(\)/, nom);
    assert.match(corps(s, 'supprimer'), /champ\(f, 'confirme'\) !== 'oui'/);
  });
  it('aucune de ces actions ne peut envoyer : ni module d\'envoi, ni module d\'écriture, ni Gmail en écriture', () => {
    for (const f of ['dossiers/[id]/commandes-reponses.ts', 'modeles/commandes-reponses-equipe.ts']) {
      const s = lire(f);
      assert.doesNotMatch(s, /envoi-manuel|jobs\/actions|jobs\/envoi|gmail-brouillons|creerBrouillon|lancerPassage|drafts/, f);
    }
  });
});

describe('DOCUMENTS-EQUIPE-1228 : liste de documents tenue par l\'équipe', () => {
  it('ajouter, renommer, retirer, voir : session relue, ouverts à toute l\'équipe ; retirer exige la confirmation ; rien ne part d\'ici', () => {
    const s = lire('modeles/commandes-documents.ts');
    assert.match(s, /roleDe\(adresse, autorisee\(adresse\)[^)]*\) === null\) redirect\('\/connexion'\)/);
    assert.doesNotMatch(s, /'admin'|reserve_admin|envoi-manuel|gmail|lancerPassage/);
    for (const nom of ['ajouterDocument', 'renommerDocument', 'retirerDocument']) assert.match(corps(s, nom), /await membre\(\)/, nom);
    assert.match(corps(s, 'retirerDocument'), /champ\(f, 'confirme'\) !== 'oui'/);
    const route = readFileSync(new URL('../app/api/document-equipe/route.ts', import.meta.url), 'utf8');
    assert.ok(route.indexOf('status: 401') > 0 && route.indexOf('status: 401') < route.indexOf('lireDocumentsEquipe(base()'), 'session avant toute lecture');
  });
});
