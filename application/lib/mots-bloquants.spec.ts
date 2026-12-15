// Mots qui ont bloqué une question de précision (veto_t9_vocabulaire) : même règle que le routeur, mots tels qu'écrits, langue d'abord.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FilGmail } from '../../connectors/gmail.ts';
import { vocabulaireFerme, VOCABULAIRE_T9 } from '../../core/route/lexiques.ts';
import { motsBloquants, phraseBlocage } from './mots-bloquants.ts';

const BOITE = 'sav@exemple.test';
const fil = (texte: string, objet = 'Ma commande'): FilGmail => ({
  id: 'f1',
  messages: [{ id: 'm1', labelIds: ['INBOX'], date: 1, entetes: {}, de: { nom: 'Cliente', adresse: 'c@exemple.test' }, repondreA: null, a: [], objet, texte, piecesJointes: false }],
});
const d = { motif: 'veto_t9_vocabulaire', messageGmail: 'm1', intentionA: 'suivi_colis', intentionB: 'suivi_colis' };

describe('mots qui bloquent la question de précision', () => {
  it('rend les mots hors liste, tels qu’écrits ; sans eux, le texte passe la règle du routeur', () => {
    const texte = 'Bonjour, je n’ai toujours pas reçu mon colis, je suis à Bordeaux.';
    const mots = motsBloquants(d, fil(texte), BOITE)!;
    assert.ok(mots.length > 0);
    assert.ok(mots.includes('bordeaux'), mots.join(','));
    assert.equal(vocabulaireFerme(texte, VOCABULAIRE_T9), false);
  });
  it('autre motif ou message absent : null ; message étranger : la langue, pas une liste de mots', () => {
    assert.equal(motsBloquants({ ...d, motif: 'menace' }, fil('x'), BOITE), null);
    assert.equal(motsBloquants({ ...d, messageGmail: 'autre' }, fil('x'), BOITE), null);
    assert.match(phraseBlocage({ ...d, langue: 'es' }, fil('quiero saber'), BOITE)!, /espagnol/);
    assert.match(phraseBlocage(d, undefined, BOITE)!, /pas gardé en base/);
    assert.match(phraseBlocage(d, fil('Bonjour, je suis à Bordeaux.'), BOITE)!, /« bordeaux »/);
  });
});
