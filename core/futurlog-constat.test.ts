import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CONSTATS_FUTURLOG, LEXIQUES_CONSTAT, constatDuCorps, constatDuTexte, constatFuturlogOuvertDeValeur } from './futurlog-constat.ts';
import { MARQUEUR_ZENDESK, replier } from './futurlog-mail.ts';

const SEP = 'Ligne fictive de separation de l historique';
const corps = (commentaire: string, historique = '') => `${MARQUEUR_ZENDESK}\n${commentaire}\n${SEP}\n${historique} Votre demande (123456) a été mise à jour.`;

describe('lecture de la réponse de Futurlog (actions A, A2) : classifieur fermé par lexiques', () => {
  it('liste fermée : sept constats et `autre` ; chaque expression des lexiques est repliée, de plusieurs mots, sans chiffre', () => {
    assert.deepEqual(Object.keys(LEXIQUES_CONSTAT), CONSTATS_FUTURLOG.filter((c) => c !== 'autre'));
    for (const [c, es] of Object.entries(LEXIQUES_CONSTAT)) {
      assert.ok(es.length > 0, c);
      for (const e of es) {
        assert.equal(replier(e), e, e);
        assert.ok(e.split(' ').length >= 2 && !/\d/.test(e), e);
      }
    }
  });
  it('chaque expression seule donne son constat ; deux constats ou aucun : `autre`', () => {
    for (const [c, es] of Object.entries(LEXIQUES_CONSTAT)) for (const e of es) assert.equal(constatDuTexte(`bonjour, ${e}. cordialement`), c, e);
    assert.equal(constatDuTexte('le colis est perdu, mais le colis a ete retrouve'), 'autre');
    assert.equal(constatDuTexte('nous revenons vers vous rapidement'), 'autre');
    assert.equal(constatDuTexte('perdu'), 'autre', 'un mot seul ne décide jamais');
    assert.equal(constatDuTexte('le colis est perdu. le colis est perdu.'), 'perte_confirmee', 'deux fois la même : un constat');
  });
  it('expression niée dans les mots qui précèdent : `autre`, jamais le constat', () => {
    assert.equal(constatDuTexte('le colis n\'a pas ete declare perdu'), 'autre');
    assert.equal(constatDuTexte('nous n\'avons aucune preuve de livraison'), 'autre');
    assert.equal(constatDuTexte('le colis n\'est jamais revenu a notre entrepot'), 'autre');
    assert.equal(constatDuTexte('nous avons la preuve de livraison'), 'livre_avec_preuve');
  });
  it('corps : seul le dernier commentaire (au-dessus du séparateur) ; sans séparateur réglé, absent du mail ou sans marqueur : rien (null)', () => {
    assert.equal(constatDuCorps(corps('Le transporteur confirme que le colis est perdu.'), SEP), 'perte_confirmee');
    assert.equal(constatDuCorps(corps('Merci pour votre patience.', 'Le colis est perdu.'), SEP), 'autre', 'historique recopié jamais lu');
    assert.equal(constatDuCorps(corps('Le colis est perdu.'), null), null);
    assert.equal(constatDuCorps(`${MARQUEUR_ZENDESK}\nLe colis est perdu.`, SEP), null);
    assert.equal(constatDuCorps(corps('Le colis est perdu.').replace(MARQUEUR_ZENDESK, ''), SEP), null);
    assert.equal(constatDuCorps(corps('L’ADRESSE EST INCOMPLÈTE.'), SEP), 'adresse_a_corriger', 'casse, accents et apostrophe courbe repliés');
  });
  it('réglage : absent ou `oui` = actif (ombre) ; toute autre valeur coupe', () => {
    assert.deepEqual([null, 'oui', 'non', 'Oui', ''].map(constatFuturlogOuvertDeValeur), [true, true, false, false, false]);
  });
});
