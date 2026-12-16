// Mots qui ont bloqué une question de précision (veto_t9_vocabulaire) : même règle que le routeur, mots tels qu'écrits, langue d'abord.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FilGmail } from '../../connectors/gmail.ts';
import { vocabulaireFerme, VOCABULAIRE_T9 } from '../../core/route/lexiques.ts';
import { motifAExpliquer, motsBloquants, phraseBlocage } from './mots-bloquants.ts';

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

describe('mots qui bloquent : familles et signaux', () => {
  const v = { motif: 'veto_livreNonRecu', messageGmail: 'm1', intentionA: 'suivi_colis', intentionB: 'suivi_colis' };
  it('livré non reçu : les mots exacts et leur langue', () => {
    const p = phraseBlocage(v, fil('Hello', 'Order not delivered'), BOITE)!;
    assert.match(p, /colis livré mais non reçu/);
    assert.match(p, /« not delivered » \(anglais\)/);
    assert.match(phraseBlocage(v, fil('Bonjour, ma commande n’est pas livrée.'), BOITE)!, /« pas livrée »/);
  });
  it('signal : mot du message, sinon la lecture des deux lecteurs ; message absent dit', () => {
    const s = { ...v, motif: 'signal_evenement_transporteur' };
    assert.match(phraseBlocage(s, fil('J’ai eu un avis de passage hier.'), BOITE)!, /« avis de passage »/);
    assert.match(phraseBlocage(s, fil('Où est mon colis ?'), BOITE)!, /lecture des deux lecteurs/);
    assert.match(phraseBlocage(s, undefined, BOITE)!, /pas gardé en base/);
    assert.match(phraseBlocage({ ...v, motif: 'veto_t9_signal', signaux: ['sante'] }, fil('J’ai une allergie'), BOITE)!, /« allergie »/);
  });
  it('mot trouvé dans un message précédent de la cliente', () => {
    const f: FilGmail = { id: 'f1', messages: [
      { ...fil('Je n’ai jamais reçu ma commande.').messages[0]!, id: 'm0' },
      { ...fil('Merci de me répondre.').messages[0]!, id: 'm1' },
    ] };
    assert.match(phraseBlocage({ ...v, motif: 'veto_nonReception' }, f, BOITE)!, /« jamais reçu »/);
  });
  it('motifs expliqués', () => {
    assert.equal(motifAExpliquer('veto_livreNonRecu'), true);
    assert.equal(motifAExpliquer('signal_sante'), true);
    assert.equal(motifAExpliquer('veto_t9'), false);
    assert.equal(motifAExpliquer('numero_absent'), false);
  });
});

describe('question de précision bloquée par un autre sujet', () => {
  it('cite le sujet et ses mots', () => {
    const d2 = { motif: 'veto_t9_signal', messageGmail: 'm1', intentionA: 'suivi_colis', intentionB: 'suivi_colis', familles: ['nonReception', 'livre', 'demande'], signaux: [] };
    const p = phraseBlocage(d2, fil('Bonjour', 'Order not delivered'), BOITE)!;
    assert.match(p, /il parle d’un colis livré mais non reçu/);
    assert.match(p, /« not delivered » \(anglais\)/);
  });
});
