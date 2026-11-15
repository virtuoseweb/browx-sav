// Lot « Répondre » : remplissage des variables, anonymisation avant enregistrement, refus d'une donnée personnelle ou d'un mot refusé.
// Données synthétiques (example.test, numéros fictifs) : aucune cliente réelle.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { anonymiser, controler, decouperNom, preparerEnregistrement, remplir, valeursDeLaDemande, variablesRestantes } from './reponses-equipe.ts';
import type { Valeurs } from './reponses-equipe.ts';

const V: Valeurs = {
  prenom: 'Camille', nom: 'Martin-Durand', numero_commande: '#10001', email: 'camille.martin@example.test', telephone: '06 12 34 56 78',
  lien_suivi: 'https://suivi.example.test/colis/AB123', numero_suivi: 'AB123456789', adresse: '12 rue des Lilas',
};

describe('remplir : une variable sans valeur reste visible', () => {
  it('remplit les valeurs connues et laisse « {x} » telle quelle, nommée dans `restantes`', () => {
    const r = remplir('Bonjour {prenom}, votre commande {numero_commande} : {lien_suivi}.', { prenom: 'Camille', numero_commande: '#10001', lien_suivi: null });
    assert.equal(r.texte, 'Bonjour Camille, votre commande #10001 : {lien_suivi}.');
    assert.deepEqual(r.restantes, ['lien_suivi']);
  });
  it('une valeur vide ou blanche ne remplit pas ; une valeur qui porte une accolade non plus', () => {
    assert.deepEqual(remplir('{prenom} {nom} {email}', { prenom: '  ', nom: 'A{b}', email: 'x@example.test' }).restantes, ['prenom', 'nom']);
  });
  it('une variable inconnue reste aussi visible', () => {
    assert.deepEqual(remplir('{autre}', V).restantes, ['autre']);
    assert.deepEqual(variablesRestantes('Bonjour {prenom} {prenom} {nom}'), ['prenom', 'nom']);
  });
});

describe('valeursDeLaDemande : rien d\'inventé', () => {
  const base = { nomShopify: 'Camille Martin-Durand', nomGmail: 'Jean Autre', emailGmail: 'camille.martin@example.test', commandes: ['#10001'], suivis: ['AB123'] };
  it('le nom Shopify prime ; prénom = premier mot, nom = le reste ; une commande, un suivi : remplis', () => {
    const v = valeursDeLaDemande(base);
    assert.deepEqual([v.prenom, v.nom, v.numero_commande, v.numero_suivi, v.email], ['Camille', 'Martin-Durand', '#10001', 'AB123', 'camille.martin@example.test']);
    assert.equal(v.telephone, null);
    assert.equal(v.adresse, null);
    assert.equal(v.lien_suivi, null);
  });
  it('plusieurs commandes ou plusieurs suivis : vides (laquelle ?), donc visibles et bloquants', () => {
    const v = valeursDeLaDemande({ ...base, commandes: ['#10001', '#10002'], suivis: ['AB1', 'AB2'] });
    assert.deepEqual([v.numero_commande, v.numero_suivi], [null, null]);
  });
  it('sans nom Shopify, le nom de l\'en-tête Gmail ; une adresse n\'est jamais un nom', () => {
    assert.equal(valeursDeLaDemande({ ...base, nomShopify: null }).prenom, 'Jean');
    assert.deepEqual(decouperNom('cliente@example.test'), { prenom: null, nom: null });
    assert.deepEqual(decouperNom('Léa'), { prenom: 'Léa', nom: null });
  });
});

describe('anonymiser : les valeurs de la demande redeviennent des variables', () => {
  it('prénom, nom, n° de commande (avec ou sans #), e-mail, téléphone (écritures variées), suivi, lien et adresse', () => {
    const brut = 'Bonjour Camille Martin-Durand, commande 10001 (#10001) : écrivez à camille.martin@example.test ou au 06.12.34.56.78 / +33 6 12 34 56 78. '
      + 'Suivi AB123456789 ici https://suivi.example.test/colis/AB123, envoyé au 12 rue des Lilas.';
    const t = anonymiser(brut, V);
    assert.equal(t, 'Bonjour {prenom} {nom}, commande {numero_commande} ({numero_commande}) : écrivez à {email} ou au {telephone} / {telephone}. '
      + 'Suivi {numero_suivi} ici {lien_suivi}, envoyé au {adresse}.');
  });
  it('insensible à la casse, sans toucher aux mots qui contiennent le prénom', () => {
    assert.equal(anonymiser('CAMILLE, camille et Camilleo', { prenom: 'Camille' }), '{prenom}, {prenom} et Camilleo');
  });
  it('une valeur absente ne remplace rien', () => {
    assert.equal(anonymiser('Bonjour Camille', {}), 'Bonjour Camille');
  });
});

describe('controler : donnée personnelle ou mot refusé', () => {
  it('un texte à variables, sans promesse, passe', () => {
    assert.deepEqual(controler('Bonjour {prenom},\n\nVotre commande {numero_commande} est en cours de vérification.\n\nBelle journée à vous,\nL’équipe Brow.X Professionnel'), []);
  });
  it('e-mail, téléphone et n° de commande restés lisibles : refusés', () => {
    assert.deepEqual(controler('Écrivez à autre.personne@example.test'), ['email']);
    assert.deepEqual(controler('Appelez le 06 99 88 77 66'), ['telephone']);
    assert.deepEqual(controler('Votre commande #10999 est partie'), ['numero_commande']);
    // Écritures courantes que des paires de chiffres ne couvrent pas : 4-3-3, 3-3-3, +32 en groupes inégaux, chiffres collés.
    for (const tel of ['0612 345 678', '06 123 456 78', '0470 12 34 56', '+32 470 12 34 56', '+32 470 123 456', '0032 470 123 456', '0612345678', '04.70.123.456']) {
      assert.ok(controler(`Votre numéro ${tel} est noté.`).includes('telephone'), tel);
    }
  });
  it('des nombres courts ou une date ne sont pas pris pour un téléphone', () => {
    assert.deepEqual(controler('Nous avons 2 colis de 3 kg, soit 10 articles en tout.'), []);
    assert.deepEqual(controler('Votre commande 10999 est partie'), ['numero_commande']);
  });
  it('mots de l\'équipe (ticket, dossier, codes de modèle) refusés ; une variable n\'est pas un code interne', () => {
    assert.deepEqual(controler('Un ticket est ouvert'), ['mots']);
    assert.deepEqual(controler('Voir le modèle T3'), ['mots']);
    assert.deepEqual(controler('Commande {numero_commande}'), []);
  });
  it('promesse de date, de délai, de remboursement ou de geste refusée', () => {
    assert.deepEqual(controler('Vous le recevrez demain'), ['promesse']);
    assert.deepEqual(controler('Livraison sous 48 h'), ['promesse']);
    assert.deepEqual(controler('Nous allons vous rembourser'), ['promesse']);
    assert.deepEqual(controler('Un geste commercial suivra'), ['promesse']);
  });
  it('un prénom écrit après « Bonjour » (inconnu de la page, donc non remplacé) est refusé ; une variable, « Madame » ou une ligne seule non', () => {
    assert.deepEqual(controler('Bonjour Camille,\n\nMerci.'), ['prenom']);
    assert.deepEqual(controler('Bonjour Marie-Claire,\n\nMerci.'), ['prenom']);
    assert.deepEqual(controler('Bonjour {prenom},\n\nMerci.'), []);
    assert.deepEqual(controler('Bonjour Madame,\n\nMerci.'), []);
    assert.deepEqual(controler('Bonjour,\n\nMerci pour votre message.'), []);
    assert.deepEqual(controler('Bonjour\nMerci pour votre message.'), []);
  });
  it('accolade inconnue, texte vide ou trop long : refusés', () => {
    assert.deepEqual(controler('Bonjour {truc}'), ['accolades']);
    assert.deepEqual(controler('Bonjour {'), ['accolades']);
    assert.deepEqual(controler('   '), ['vide']);
    assert.deepEqual(controler('a'.repeat(5001)), ['trop_long']);
  });
});

describe('preparerEnregistrement : anonymise puis contrôle (parcours complet)', () => {
  it('une réponse écrite pour Camille devient une réponse à variables, sans aucune de ses données', () => {
    const r = preparerEnregistrement('Bonjour Camille,\n\nVotre commande #10001 est chez le transporteur (suivi AB123456789).\n\nBelle journée à vous,\nL’équipe Brow.X Professionnel', V);
    assert.ok(r.ok);
    assert.equal(r.texte, 'Bonjour {prenom},\n\nVotre commande {numero_commande} est chez le transporteur (suivi {numero_suivi}).\n\nBelle journée à vous,\nL’équipe Brow.X Professionnel');
    for (const interdit of ['Camille', '10001', 'AB123456789']) assert.ok(!r.texte.includes(interdit), interdit);
  });
  it('un téléphone que la page ne connaît pas reste lisible : refus, l\'aperçu le montre pour qu\'on le retire', () => {
    const r = preparerEnregistrement('Bonjour Camille, rappelez-nous au 01 23 45 67 89.', { prenom: 'Camille' });
    assert.ok(!r.ok);
    assert.deepEqual(r.refus, ['telephone']);
    assert.match(r.texte, /01 23 45 67 89/);
  });
});
