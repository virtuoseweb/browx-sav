import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parametresTraduction } from './traduction.ts';
import { LANGUES_ENVOI, MOTS_IMPOSES, apresTraduction, avantTraduction, controlerEnvoiTraduit, estDansLaLangue, langueDeReponse } from './langue-envoi.ts';

const ES = 'Buenos días, hace unas semanas pedí un paquete y por lo que veo lo han retenido. ¿Me lo podéis volver a enviar o me devolvéis el dinero? Gracias.';
const EN = 'Hello, I have not received my order yet. Could you please tell me when it will be delivered? Thank you.';
const IT = 'Buongiorno, vorrei sapere quando arriva il mio ordine e se posso cambiare la spedizione. Grazie.';
const DE = 'Guten Tag, ich habe meine Bestellung noch nicht erhalten. Können Sie mir bitte helfen? Vielen Dank.';
const FR = 'Bonjour, je n\'ai pas reçu ma commande, pouvez-vous me dire où est le colis ? Merci.';

describe('langueDeReponse : la langue lue et les mots du message concordent', () => {
  it('quatre langues, seulement quand le classifieur les a lues', () => {
    for (const [l, t] of [['es', ES], ['en', EN], ['it', IT], ['de', DE]] as const) {
      assert.equal(langueDeReponse(l, t), l);
      assert.equal(langueDeReponse('fr', t), null);
      assert.equal(langueDeReponse(null, t), null);
    }
  });
  it('message français lu dans une autre langue, langue hors de la liste, message trop court : en français', () => {
    for (const l of ['es', 'en', 'it', 'de']) assert.equal(langueDeReponse(l, FR), null, l);
    assert.equal(langueDeReponse('es', 'Bonjour, ma commande pour Barcelona « Gracias Lashes » n\'est pas arrivée, merci.'), null);
    assert.equal(langueDeReponse('ru', 'Здравствуйте, где мой заказ, пожалуйста?'), null);
    assert.equal(langueDeReponse('es', 'Ok gracias'), null);
  });
  it('la citation du message français auquel elle répond ne compte pas', () => {
    assert.equal(langueDeReponse('es', `${ES}\n\nLe lun. 28 déc. 2026 à 10:00, Brow.X <contact@exemple.test> a écrit :\n> Bonjour, nous vérifions votre commande et nous revenons vers vous. Merci pour votre patience, votre colis est en route.`), 'es');
  });
});

describe('prénom, noms et langue de la traduction', () => {
  it('le prénom sort du texte envoyé à l\'IA et revient tel quel', () => {
    const { source, prenom } = avantTraduction('Bonjour Marie $1,\n\nVotre commande #19520 est partie.');
    assert.deepEqual([source, prenom], ['Bonjour {prenom},\n\nVotre commande #19520 est partie.', 'Marie $1']);
    assert.equal(apresTraduction('Hola {prenom}:\n\nSu pedido #19520 ha salido.', prenom), 'Hola Marie $1:\n\nSu pedido #19520 ha salido.');
    assert.deepEqual(avantTraduction('Bonjour,\n\nMerci.'), { source: 'Bonjour,\n\nMerci.', prenom: null });
  });
  it('marque, gamme et code gardés, texte dans la langue demandée', () => {
    const source = 'Bonjour,\n\nLe code BIENVENUE vaut sur PURE K.\n\nL’équipe Brow.X Professionnel';
    assert.deepEqual(controlerEnvoiTraduit(source, 'Hola:\n\nEl código BIENVENUE es para PURE K.\n\nEl equipo Brow.X Professionnel', 'es'), []);
    assert.deepEqual(controlerEnvoiTraduit(source, 'Hola:\n\nEl código BIENVENIDA es para PURE K.\n\nEl equipo Brow.X Professionnel', 'es'), ['noms']);
    assert.deepEqual(controlerEnvoiTraduit(source, source, 'es'), ['autre_langue']);
  });
  it('chaque langue a son vocabulaire imposé, hors de la consigne fixe', () => {
    const p = parametresTraduction('Votre colis est au point relais.', 'es', MOTS_IMPOSES.es) as { messages: { content: string }[]; system: unknown };
    assert.match(p.messages[0]!.content, /punto de recogida[\s\S]*<texte>/);
    assert.deepEqual(p.system, (parametresTraduction('x', 'es') as { system: unknown }).system);
    assert.deepEqual(Object.keys(MOTS_IMPOSES).sort(), [...LANGUES_ENVOI].sort());
  });
  it('un texte espagnol plein de mots communs au français reste de l\'espagnol', () => {
    assert.equal(estDansLaLangue('Hola:\n\nNuestros cursos de lifting de pestañas se presentan en la página Formations de nuestra web, también para principiantes.\n\nEl equipo Brow.X Professionnel', 'es'), true);
  });
});
