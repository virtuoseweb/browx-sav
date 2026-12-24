import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fichierNonRecu } from './fichier-non-recu.ts';
import { videoDiteRecue } from './redaction.ts';

describe('FICHIER-NON-RECU-1223 : ce que la cliente dit d\'un fichier qui ne nous est pas arrivé', () => {
  for (const [attendu, t] of [
    ['lien_partage', 'Voici la vidéo : https://drive.google.com/file/d/abc/view'],
    ['lien_partage', 'La vidéo <https://we.tl/t-abc>. Je n’arrive pas à l’envoyer autrement.'],
    ['fichier_non_recu', 'Je n’arrive pas à vous envoyer la vidéo, avez-vous un numéro WhatsApp ?'],
    ['fichier_non_recu', 'Impossible de vous joindre les photos.'],
    ['fichier_non_recu', 'La vidéo est trop lourde pour un e-mail.'],
    ['fichier_non_recu', 'Llevo días intentando enviaros el vídeo y no me deja.'],
    ['fichier_non_recu', 'I can’t send the video, it is too large.'],
    ['fichier_non_recu', 'Non riesco a inviare il video.'],
    ['fichier_non_recu', 'Ich kann das Video leider nicht senden.'],
    [null, 'Voici la photo du produit cassé.'],
    [null, 'Vous n’avez pas envoyé le bon produit.'],
    [null, 'Je n’arrive pas à suivre mon colis : https://www.mondialrelay.fr/suivi/123'],
    [null, 'Je ne peux pas vous donner mon adresse par téléphone.'],
    [null, 'Le colis est trop lourd pour moi.'],
  ] as const) it(`${attendu ?? 'rien'} : ${t.slice(0, 60)}`, () => assert.equal(fichierNonRecu(t), attendu));
});

describe('FICHIER-NON-RECU-1223 : une vidéo n\'est jamais dite reçue', () => {
  for (const t of ['Merci pour votre message et pour la vidéo, que nous avons bien reçue.', 'Votre vidéo a bien été reçue.', 'Nous avons bien reçu votre vidéo.', 'Merci pour cette vidéo.',
    'Merci pour votre message et pour l\'envoi de votre vidéo, que nous regardons.', 'Nous avons bien reçu votre message et votre vidéo.', 'Nous avons bien reçu vos photos et vidéos.', 'Nous avons bien reçu votre message ainsi que la vidéo.'])
    it(`refusé : ${t}`, () => assert.equal(videoDiteRecue(t), true));
  for (const t of ['Nous regardons la vidéo que vous avez partagée par son lien.', 'La vidéo ne nous est pas arrivée.', 'Nous n\'avons pas reçu la vidéo.', 'Merci de nous envoyer une photo ou une vidéo des produits reçus.',
    'Nous avons bien reçu votre demande, pouvez-vous nous envoyer une vidéo ?', 'Nous avons bien reçu votre demande et une vidéo nous aiderait.', 'Merci pour votre message, pouvez-vous nous transmettre une vidéo ?',
    'Nous regardons le fichier que vous avez partagé par son lien. Pour tout autre envoi, répondre à cet e-mail suffit.',
    'Merci pour votre message. La pièce jointe a bien été reçue. Nous regardons aussi le lien de la vidéo.'])
    it(`admis : ${t}`, () => assert.equal(videoDiteRecue(t), false));
});
