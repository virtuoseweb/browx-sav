import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { choixParDefaut } from './champ-unique.ts';
import { AGENT_BOUTIQUE } from './vocabulaire-equipe.ts';

describe('champ unique : geste mis en avant d’après la saisie', () => {
  it('une recherche : prénom, nom, salon, e-mail, n° de commande, téléphone, vide', () => {
    for (const s of ['', '  ', 'Camille', 'camille dupont', 'Salon Lumière', 'Institut Belle et Zen', 'cliente1@example.test', '#15400', '15400',
      'n° 15400', '06 12 34 56 78', '+33 6 12 34 56 78', 'Quentin', 'Yasmine', 'Ali']) {
      assert.equal(choixParDefaut(s), 'chercher', s);
    }
  });
  it('par défaut une recherche : noms composés, particules, salons de cinq mots, noms qui commencent comme une question', () => {
    for (const s of ['Anne-Marie Le Gall-Durand', 'Marie d’Aubigné-Le Roux', 'Marie d\'Aubigné-Le Roux', 'Anne-Marie de la Fontaine',
      'Jean de la Tour du Pin', 'Salon de beauté La Rose', 'Institut Belle et Zen Paris', 'Est Beauté', 'Est Beauté Paris', 'Que Beauté Paris', 'Y Spa',
      'A Beauté Lyon', 'Liste des pros', 'Compte pro Salon Lumière', 'Qui Beauté', 'Quand Beauté', 'Comment', 'Pourquoi',
      'colis bloqués depuis une semaine', 'ventes du mois comparées au mois dernier', 'montre les colis immobiles', 'Y a-t-il des colis perdus']) {
      assert.equal(choixParDefaut(s), 'chercher', s);
    }
  });
  it('une question : point d’interrogation final, ou mot de question sans ambiguïté suivi d’au moins deux mots', () => {
    for (const s of ['Combien de colis sont bloqués ?', 'colis bloqués ?', 'Camille ?', 'Pourquoi ?', 'combien de colis bloqués',
      'Qui n’a pas recommandé', 'Quel sujet revient le plus', 'Où en sont les retours', 'Est-ce que les ventes montent', 'Qu’est-ce qui bloque',
      'Pourquoi tant de retours', 'Combien de colis sont bloqués ?', 'Comment vont les ventes']) {
      assert.equal(choixParDefaut(s), 'demander', s);
    }
  });
  it('les exemples et l’aide de l’écran sont des questions', () => {
    for (const q of AGENT_BOUTIQUE.exemples) assert.equal(choixParDefaut(q), 'demander', q);
  });
});
