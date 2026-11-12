import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NOM_MODELE, detailLisible, messageRefus } from './modeles.ts';

describe('page /modeles : refus lisibles', () => {
  it('erreurs du parseur nommées, variables entre accolades, fichier jamais cité ; codes de refus', () => {
    assert.equal(messageRefus('modele_invalide', 'variable_manquante:remise,code'), 'Variable non permise pour ce modèle (ou {prenom} hors de la ligne « Bonjour {prenom}, ») : {remise}, {code}.');
    assert.equal(messageRefus('modele_invalide', 'donnee_personnelle:adresse_email,telephone'),
      'Donnée personnelle écrite en dur (un modèle sert à toutes les clientes) : adresse e-mail, n° de téléphone.');
    assert.match(messageRefus('modele_invalide', 'modele_illisible:client-colisee-en-attente.fr.md'), /^Modèle illisible : [^.]*```[^.]*\.$/);
    assert.equal(messageRefus('modele_invalide', 'modele_illisible:residu'), `${messageRefus('modele_invalide', 'modele_illisible').slice(0, -1)} : crochet ou accolade.`);
    assert.equal(messageRefus('version_inconnue', null), 'Version introuvable pour ce modèle.');
    assert.match(messageRefus('version_changee', null), /^Refusé : ce modèle a changé depuis l’ouverture de la page.*Rien n’a été écrit/);
    assert.equal(Object.keys(NOM_MODELE).length, 14);
    assert.equal(messageRefus('confirmation_requise', null), 'Refusé : la case de confirmation n\u2019était pas cochée.');
  });

  it('détail de l\'URL : forme d\'un détail du parseur seulement (aucun texte libre repris)', () => {
    assert.equal(detailLisible('variable_manquante:remise,code'), 'variable_manquante:remise,code');
    assert.equal(detailLisible('modele_illisible:client-colisee-en-attente.fr.md'), 'modele_illisible:client-colisee-en-attente.fr.md');
    for (const d of ['Appelez le 0612345678', 'variable_manquante:<b>', 'x:a b', undefined]) assert.equal(detailLisible(d), null, String(d));
  });
});
