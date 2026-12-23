// DOCUMENTS-IA-1223 : le message qui accompagne l'attestation, compris mot à mot ou lu par une personne. Phrases inventées.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { accompagnementSeul } from './accompagnement.ts';

const seul = (texte: string, noms: readonly (string | null)[] = ['Camille']) => accompagnementSeul([texte], noms);

describe('message qui ne fait qu\'accompagner le document', () => {
  it('envoi du document, politesses, « toujours rien reçu », voisins interrogés, signature et pied de téléphone', () => {
    for (const t of [
      '', 'Voici l\'attestation demandée.',
      'Bonjour,\n\nCi-joint l\'attestation sur l\'honneur dûment complétée et signée.\n\nCordialement,\nCamille Exemple',
      'Bonjour, je n\'ai toujours pas reçu mon colis, voici l\'attestation. Merci d\'avance',
      'Bonjour, vous trouverez en pièce jointe le document demandé. J\'ai vérifié auprès de mes voisins et dans la boîte aux lettres, personne n\'a vu mon colis. Bonne journée. Envoyé de mon iPhone',
      'Bonjour, Comme demandé voici l’attestation et ma pièce d’identité pour la demande de réclamation de non réception de mon colis .',
      'Voici les documents demandés afin de poursuivre le litige concernant ma commande non reçu. Cordialement.',
      'Bonjour, Je vous remercie pour votre réponse. Je vous transmets ci-joint les documents demandés. Dans l’attente de votre retour, Camille Exemple',
      'Voici les documents. Cordialement camille exemple', 'Voilà, signée cette fois.', 'Bonjour, voici la nouvelle attestation corrigée.',
      'Merci par avance,\nCamille Exemple\nEnvoyé à partir de Outlook pour iOS<https://exemple.test/x>',
      'Bonjour, attestation de non réception pour ma commande #15432 ci-jointe. Merci de faire le nécessaire. Bien à vous, Camille',
    ]) assert.equal(seul(t), true, t);
  });
  it('colis retrouvé, question, consigne d\'attendre, autre demande : une personne lit', () => {
    for (const t of [
      'Bonjour, c\'est bon j\'ai mon colis, je vous envoie quand même l\'attestation.', 'J\'ai bien reçu le colis ce matin, voici l\'attestation comme demandé.',
      'Bonjour, le colis était dans mon garage, je l\'ai depuis hier. Voici le document que vous aviez demandé.', 'Je l\'ai eu ce matin ! Ci-joint l\'attestation que j\'avais remplie.',
      'Bonjour, le livreur est repassé ce matin et m\'a remis le colis. Merci. Je vous joins l\'attestation au cas où.', 'Voici le document. J\'ai demandé à mes voisins, ils avaient mon colis',
      'Bonjour, n\'ouvrez pas de réclamation pour le moment, je vérifie encore. Voici l\'attestation au cas où.', 'Voici l\'attestation, je n\'ai pas reçu mon colis avant hier',
      'Bonjour, avant de lancer la réclamation pouvez-vous m\'appeler ? Attestation jointe.', 'Bonjour, voici l\'attestation. Je préfère finalement être remboursée.',
      'VOICI L\'ATTESTATION MAIS C\'EST BON J\'AI TOUT', 'Merci pour ma commande, voici l\'attestation', 'Hello, please find the document attached.', 'Cette fois c\'est bon, je l\'ai reçu. Voici le document.',
    ]) assert.equal(seul(t), false, t);
  });
  it('une fin de message ne passe pour une signature que si elle porte un nom connu, sans mot courant', () => {
    for (const t of ['Merci, voici l\'attestation, tout est réglé', 'Voici le document, cordialement tout est rentré', 'Voici le document. Reçu Merci', 'Voici le document. Livré', 'Voici le document. Annulez Tout',
      'Voici le document. Problème Résolu', 'Voici l\'attestation. Bonne journée, affaire classée', 'Attestation jointe, merci j\'ai retrouvé', 'Attestation. Cordialement Camille, ps : reçu'])
      assert.equal(seul(t), false, t);
    assert.equal(seul('Voici le document. Cordialement, Camille Exemple', [null]), false, 'nom inconnu du dossier');
  });
  it('un seul message de plus suffit à rendre la main', () => {
    assert.equal(accompagnementSeul(['Voici l\'attestation.', 'Merci d\'avance'], []), true);
    assert.equal(accompagnementSeul(['Voici l\'attestation.', 'Finalement le colis est arrivé.'], []), false);
  });
});
