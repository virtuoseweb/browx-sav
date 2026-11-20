// « Partir d'une réponse enregistrée » (/modeles/[code], H12 c, lot K7) : table fermée des variables, refus en mots d'une variable sans équivalent
// ou non permise par le texte. Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CORRESPONDANCE_VARIABLES, versReponseType } from './variables-reponse.ts';
import { DEPART_REPONSE } from './vocabulaire-equipe.ts';
import { VARIABLES_REPONSE } from './reponses-equipe.ts';

describe('partir d’une réponse enregistrée', () => {
  it('table fermée : chaque variable d’une réponse enregistrée a une ligne ; nom, e-mail, téléphone et adresse n’ont pas d’équivalent', () => {
    for (const v of VARIABLES_REPONSE) assert.ok(Object.hasOwn(CORRESPONDANCE_VARIABLES, v), v);
    for (const v of ['nom', 'email', 'telephone', 'adresse']) assert.equal(CORRESPONDANCE_VARIABLES[v], null, v);
  });

  it('variables permises : texte repris tel quel ; variable sans équivalent ou non permise : refus nommé, rien de repris', () => {
    assert.deepEqual(versReponseType('Bonjour {prenom},\n\nVotre commande {numero_commande} est partie.\r\n', ['prenom', 'numero_commande']),
      { ok: true, texte: 'Bonjour {prenom},\n\nVotre commande {numero_commande} est partie.' });
    assert.deepEqual(versReponseType('Bonjour {prenom}, nous écrivons à {email}.', ['prenom']), { ok: false, sans: ['email'] });
    assert.deepEqual(versReponseType('Suivi : {lien_suivi}', ['prenom']), { ok: false, sans: ['lien_suivi'] });
    assert.deepEqual(versReponseType('{inconnue}', ['prenom']), { ok: false, sans: ['inconnue'] });
    assert.match(DEPART_REPONSE.sans([DEPART_REPONSE.variables.email!]), /adresse e-mail/);
  });
});
