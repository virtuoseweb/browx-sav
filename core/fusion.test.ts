// Fusion de deux modèles en un message (directive du 2026-11-23) : une salutation, les deux corps, une fin, une signature ; aucun mot ajouté.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { composerMessage, decouper } from './fusion.ts';
import { SIGNATURE_MODELE, rendreMessage } from './modeles.ts';

const v = { prenom: 'Camille', numero_commande: '#15400' };
describe('composerMessage', () => {
  it('T2 et T15 : une salutation, une signature, les deux corps, chaque phrase tirée d\'un des deux modèles', () => {
    const a = rendreMessage('T2', v).corps;
    const b = rendreMessage('T15', v).corps;
    const m = composerMessage(a, b)!;
    assert.ok(m !== null);
    assert.equal(m.split(SIGNATURE_MODELE).length - 1, 1, 'une seule signature');
    assert.equal((m.match(/^Bonjour/gm) ?? []).length, 1, 'une seule salutation');
    for (const p of [...decouper(a).corps, ...decouper(b).corps]) assert.ok(m.includes(p), `corps gardé : ${p.slice(0, 40)}`);
    const sources = `${a}\n\n${b}`;
    for (const p of m.split('\n\n')) assert.ok(sources.includes(p), `aucun mot ajouté : ${p.slice(0, 40)}`);
    assert.ok(!m.includes('À très bientôt,\n\nNotre équipe') && m.indexOf('À très bientôt') === -1, 'la formule de fin du premier ne coupe pas le message');
  });
  it('un texte non signé (hors modèle) : aucune fusion', () => {
    assert.equal(composerMessage('Bonjour,\n\nTexte libre.', rendreMessage('T15', v).corps), null);
  });
});
