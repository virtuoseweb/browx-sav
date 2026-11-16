// Textes de la coquille (lot A) : choix selon le rôle, mots d'équipe respectés, message technique jamais repris.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { referenceErreur, texteIntrouvable } from './coquille.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { COQUILLE, FICHE_CLIENTE } from './vocabulaire-equipe.ts';

const source = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), 'utf8');
// Les commentaires parlent du message sans le lire : la garde ne juge que le code.
const sansCommentaires = (texte: string) => texte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('texteIntrouvable', () => {
  it('équipe : phrase et lien « Voir les demandes », aucun mot interdit', () => {
    const t = texteIntrouvable('equipe');
    assert.equal(t.lien.libelle, 'Voir les demandes');
    assert.deepEqual(trouverMotsInterdits(`${t.titre} ${t.phrase} ${t.lien.libelle}`), []);
  });
  it('rôle absent : traité comme l\'équipe', () => {
    assert.deepEqual(texteIntrouvable(null), texteIntrouvable('equipe'));
  });
  it('admin : le texte existant, avec « Voir les dossiers »', () => {
    const t = texteIntrouvable('admin');
    assert.equal(t.lien.libelle, 'Voir les dossiers');
    assert.notDeepEqual(t, texteIntrouvable('equipe'));
  });
});

describe('referenceErreur', () => {
  it('digest présent : référence ; absent ou vide : rien ; le message n\'est jamais repris', () => {
    assert.equal(referenceErreur({ digest: ' 123abc ' }), 'Référence : 123abc');
    assert.equal(referenceErreur({}), null);
    assert.equal(referenceErreur({ digest: '  ' }), null);
    assert.equal(referenceErreur({ digest: undefined, message: 'ECONNREFUSED' } as { digest?: string }), null);
  });
});

describe('vocabulaire de la coquille', () => {
  it('chaque texte passe la garde des mots', () => {
    for (const [cle, texte] of Object.entries(COQUILLE)) assert.deepEqual(trouverMotsInterdits(texte), [], cle);
  });
});

describe('fichiers de la coquille (garde de source)', () => {
  const INTERDITS_ERREUR = /String\(\s*error\s*\)|`[^`]*\$\{\s*error\s*\}[^`]*`|error\??\.message|\.stack\b|\{[^}]*\bmessage\b[^}]*\}\s*=\s*error|\{\s*[^}]*\bmessage\b[^}]*\}\s*:\s*\{/;
  const INTERDITS_LECTURE = /\bmessage\b|\bstack\b|toString\(|JSON\.stringify|String\(/;
  const GARDE_DIGEST = /typeof error === 'object' && error !== null && 'digest' in error && typeof error\.digest === 'string'/;
  it('error.tsx : client, retry (pas reset), texte du vocabulaire, jamais le message ni la pile', () => {
    const brut = source('../app/(app)/error.tsx');
    const s = sansCommentaires(brut);
    assert.match(s, /^'use client'/m);
    assert.match(s, /onClick=\{retry\}|onClick=\{\(\) => retry\(\)\}/);
    assert.doesNotMatch(s, /\breset\b/);
    assert.match(s, /COQUILLE\./);
    assert.match(s, GARDE_DIGEST);
    assert.match(s, /href="\/"/);
    assert.doesNotMatch(s, INTERDITS_ERREUR);
    assert.doesNotMatch(s, INTERDITS_LECTURE);
  });
  it('global-error.tsx : html lang="fr", body, Réessayer par retry, jamais le message', () => {
    const s = sansCommentaires(source('../app/global-error.tsx'));
    assert.match(s, /<html lang="fr">/);
    assert.match(s, /<body/);
    assert.match(s, /COQUILLE\.reessayer/);
    assert.match(s, /onClick=\{retry\}|onClick=\{\(\) => retry\(\)\}/);
    assert.doesNotMatch(s, /\breset\b/);
    assert.match(s, GARDE_DIGEST);
    assert.match(s, /href="\/"/);
    assert.match(s, /COQUILLE\.accueil/);
    assert.doesNotMatch(s, INTERDITS_ERREUR);
    assert.doesNotMatch(s, INTERDITS_LECTURE);
  });
  it('la garde de source rejette bien les lectures du message', () => {
    for (const mauvais of ['String(error)', '`${error}`', 'error.message', 'error?.message', 'error.stack', 'const { message } = error;', '({ message }: { message: string })'])
      assert.match(mauvais, INTERDITS_ERREUR, mauvais);
    for (const mauvais of ['(error as Error).message', '{ error: { message } }', 'error.toString()', 'JSON.stringify(error)', 'error["message"]'])
      assert.match(mauvais, INTERDITS_LECTURE, mauvais);
  });
  it('sansCommentaires retire // et /* */ sans toucher le code', () => {
    assert.equal(sansCommentaires('a // message\nb /* stack */ c'), 'a \nb  c');
    assert.match(sansCommentaires('x // ok\nerror.message'), INTERDITS_LECTURE);
  });
  it('la phrase d\'erreur demande de vérifier la dernière action avant de recommencer', () => {
    assert.match(COQUILLE.erreurPhrase, /Vérifiez que votre dernière action n’a pas déjà été prise en compte avant de recommencer\.$/);
    assert.doesNotMatch(COQUILLE.erreurPhrase, /Vérifiez la demande/);
  });
  it('la phrase d\'erreur ne promet pas que rien n\'a été modifié', () => {
    assert.doesNotMatch(COQUILLE.erreurPhrase, /rien n.a été modifié/i);
  });
  it('(app)/not-found.tsx : le rôle lu passe par texteIntrouvable ; ne dit plus « dossiers » en dur', () => {
    const s = source('../app/(app)/not-found.tsx');
    assert.match(s, /texteIntrouvable\(await roleCourant\(\)\)/);
    assert.match(s, /href=\{t\.lien\.href\}/);
    assert.doesNotMatch(s, /dossiers<|Voir les dossiers/);
  });
  it('liens de la page introuvable : équipe et admin pointent vers une route existante', () => {
    assert.equal(texteIntrouvable('equipe').lien.href, '/dossiers');
    assert.equal(texteIntrouvable('admin').lien.href, '/dossiers');
  });
  it('loading des clientes : titre pris sur la clé de la page, jamais « Clients »', () => {
    const s = source('../app/(app)/clients/(liste)/loading.tsx');
    assert.match(s, /FICHE_CLIENTE\.titreCarnet/);
    assert.doesNotMatch(s, /NAVIGATION\.clientes|"Clients"|Chargement des clientes/);
    assert.match(s, /libelle=\{FICHE_CLIENTE\.chargementCarnet\}/);
    assert.doesNotMatch(s, /libelle="/);
    assert.equal(FICHE_CLIENTE.titreCarnet, 'Clientes');
  });
});
