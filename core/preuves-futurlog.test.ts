// Tri des demandes de preuves de Futurlog et bornes de ses pièces jointes (PIECES-FUTURLOG-1225). Textes écrits pour le test, sur les tournures relevées.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nomPieceFuturlog, raisonPieceFuturlog } from './pieces-futurlog.ts';
import { preuveDemandee, texteDesPreuves } from './preuves-futurlog.ts';

describe('preuveDemandee', () => {
  it('produit abîmé, erreur de préparation, demande courte : photos', () => {
    for (const t of [
      '**Bonjour, **\n**Si votre client a reçu un/des produits endommagé(s), pouvez-vous svp nous envoyer :**\n- une photo de chaque produit(s) endommagé(s) où l\'endommagement est clairement visible,\n- une photo de l\'étiquette d\'expédition présente sur le colis,',
      'Bonjour, est-ce que je peux avoir une photo du colis s\'il vous plaît ?', 'Avez-vous des photos des produits reçus par la cliente ?', 'Est-ce que vous avez également des photos du colis ?',
      'Dans le cas d\'une erreur de préparation, merci de nous faire parvenir les documents suivants.',
    ]) assert.equal(preuveDemandee(t), 'photos', t.slice(0, 60));
  });
  it('contestation de livraison : attestation', () => {
    for (const t of [
      'Dans le cas d’une contestation de livraison, merci de nous faire parvenir les documents suivants demandés dans l’article Gestion des litiges.',
      '📃 Pièces justificatives obligatoires à obtenir de la part de votre client :', 'Pouvez-vous demander à votre cliente de remplir ce document s\'il vous plaît ?',
      'Il me faut une attestation de non réception du colis.',
    ]) assert.equal(preuveDemandee(t), 'attestation', t.slice(0, 60));
  });
  it('rien à demander à la cliente : preuve de livraison, page de la boutique, accusé, codes-barres, signature', () => {
    for (const t of [
      '', 'Est-ce que vous avez une preuve de livraison s\'il vous plaît ?', 'Pouvez-vous nous envoyer une photo de cette commande sur votre site ?', 'Merci pour les photos, je transmets à l\'entrepôt.',
      'Est-ce que je peux avoir des photos des codes-barres sur les produits ?', 'Le colis est en cours de livraison.', 'Je me charge de transmettre les documents nécessaires et reviendrai vers vous.',
      'Merci pour le document, je leur transmets et vous tiens informé.',
    ]) assert.equal(preuveDemandee(t), null, t.slice(0, 60));
  });
});

describe('texteDesPreuves', () => {
  it('ce qui est joint, la vidéo restée de côté, jamais « complet »', () => {
    assert.match(texteDesPreuves({ commande: '#15400', pieces: 3, video: true }), /les 3 pièces transmises par la cliente pour la commande #15400\.\nElle nous a aussi envoyé une vidéo/);
    const seule = texteDesPreuves({ commande: null, pieces: 1, video: false });
    assert.match(seule, /la pièce transmise par la cliente\./);
    assert.doesNotMatch(seule, /vidéo|complet|toutes/);
  });
});

describe('pièces acceptées par Futurlog', () => {
  const p = (type: string, taille: number | null = 1000, x: { telechargeable?: boolean; emailJoint?: boolean } = {}) => raisonPieceFuturlog({ type, taille, telechargeable: true, emailJoint: false, ...x });
  it('photos et PDF jusqu’à 10 Mo ; vidéo, HEIC, webp, e-mail joint, pièce trop lourde ou illisible : écartés avec leur raison', () => {
    assert.deepEqual([p('image/png', 8_821_000), p('image/jpeg'), p('IMAGE/JPG; name=x'), p('application/pdf'), p('application/octet-stream'), p('image/png', null)], [null, null, null, null, null, null]);
    assert.deepEqual([p('video/quicktime'), p('image/heic'), p('image/webp'), p('message/rfc822', 1, { emailJoint: true })], ['format', 'format', 'format', 'format']);
    assert.deepEqual([p('image/png', 10_000_001), p('image/png', 1, { telechargeable: false })], ['taille', 'illisible']);
  });
  it('nom généré, extension admise (`.jpeg` ne l’est pas)', () => assert.deepEqual([nomPieceFuturlog(1, 'jpeg'), nomPieceFuturlog(2, 'png'), nomPieceFuturlog(10, 'pdf')], ['piece-1.jpg', 'piece-2.png', 'piece-10.pdf']));
});
