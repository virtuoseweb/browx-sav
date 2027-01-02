import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parametresTraduction } from './traduction.ts';
import { LANGUES_ENVOI, MOTS_IMPOSES, MOTS_PROPRES, controlerEnvoiTraduit, decouper, estDansLaLangue, langueDeReponse, recomposer, traduireReponse } from './langue-envoi.ts';
import type { ClientEnquete } from './enquete.ts';

const ES = 'Buenos días, hace unas semanas pedí un paquete y por lo que veo lo han retenido. ¿Me lo podéis volver a enviar o me devolvéis el dinero? Gracias.';
const EN = 'Hello, I have not received my order yet. Could you please tell me when it will be delivered? Thank you.';
const IT = 'Buongiorno, vorrei sapere quando arriva il mio ordine e se posso cambiare la spedizione. Grazie.';
const DE = 'Guten Tag, ich habe meine Bestellung noch nicht erhalten. Können Sie mir bitte helfen? Vielen Dank.';

describe('langueDeReponse : la langue lue et les mots du message concordent', () => {
  it('quatre langues, seulement quand le classifieur les a lues', () => {
    for (const [l, t] of [['es', ES], ['en', EN], ['it', IT], ['de', DE]] as const) {
      assert.equal(langueDeReponse(l, t), l);
      assert.equal(langueDeReponse('fr', t), null);
      assert.equal(langueDeReponse(null, t), null);
    }
    assert.equal(langueDeReponse('ru', 'Здравствуйте, где мой заказ, пожалуйста?'), null);
  });
  it('message français lu dans une autre langue : en français, même pour un ou deux mots communs', () => {
    for (const t of ['Bonjour, je n\'ai pas reçu ma commande, pouvez-vous me dire où est le colis ? Merci.', 'Il me manque le numéro de suivi', 'Non, il ne marche pas.', 'Il manque la colle',
      'Il manque un produit dans le colis', 'Ok, il est bien arrivé, bonne soirée', 'Bonjour, ma commande pour Barcelona « Gracias Lashes » n\'est pas arrivée, merci.', 'Refund', 'Merci']) {
      for (const l of LANGUES_ENVOI) assert.equal(langueDeReponse(l, t), null, `${l} : ${t}`);
    }
  });
  it('message court : la conversation tranche ; rien en français dedans', () => {
    assert.equal(langueDeReponse('es', 'Sí, a domicilio'), null);
    assert.equal(langueDeReponse('es', 'Sí, a domicilio', ES), 'es');
    assert.equal(langueDeReponse('en', 'Refund please', EN), 'en');
    assert.equal(langueDeReponse('es', 'Oui, merci', ES), null);
    assert.equal(langueDeReponse('en', 'OK thank you', 'Bonjour, je n\'ai pas reçu ma commande.\nOK thank you'), null, 'elle écrit en français d\'habitude');
  });
  it('la citation du message français auquel elle répond ne compte pas', () => {
    assert.equal(langueDeReponse('es', `${ES}\n\nLe lun. 28 déc. 2026 à 10:00, Brow.X <contact@exemple.test> a écrit :\n> Bonjour, nous vérifions votre commande et nous revenons vers vous. Merci pour votre patience, votre colis est en route.`), 'es');
  });
  it('980, formulaire espagnol : notre ligne « Commande : » ne compte pas, et peu de mots reconnus suffisent si le reste est en espagnol', () => {
    const formulaire = 'Has recibido un mensaje nuevo desde el formulario de tu tienda online. Correo electrónico: Número de pedido: ¿Cuál es el motivo de tu consulta? Estado del envío, el paquete';
    assert.equal(langueDeReponse('es', 'Commande : #28746\nMe han devuelto ek paquete al remitente sin ningún\nmotivo.', formulaire), 'es');
    assert.equal(langueDeReponse('es', 'Commande : #28746\nMon colis est reparti chez vous sans aucune raison, que faire ?', formulaire), null);
  });
  it('aucun mot n\'est propre à deux langues ; une phrase courte suffit', () => {
    assert.equal(langueDeReponse('es', 'Necesito la factura oficial para aduanas'), 'es');
    assert.equal(langueDeReponse('en', 'I never receive the order.'), 'en');
    for (const [l, x] of [['es', 'Quiero la devolución del dinero ya'], ['es', 'Les escribí hace un mes y no contestan'], ['en', 'I want a refund']] as const) assert.equal(langueDeReponse(l, x), l, x);
    assert.equal(langueDeReponse('es', 'Está bien', ES), 'es');
    const listes = Object.values(MOTS_PROPRES);
    assert.equal(new Set(listes.flatMap((l) => [...l])).size, listes.reduce((n, l) => n + l.size, 0));
  });
  it('un texte espagnol plein de mots communs au français reste de l\'espagnol', () => {
    assert.equal(estDansLaLangue('Nuestros cursos de lifting de pestañas se presentan en la página Formations de nuestra web, también para principiantes.', 'es'), true);
  });
});

describe('salutation et signature fixes', () => {
  it('le prénom et la signature ne passent jamais par l\'IA', () => {
    const d = decouper('Bonjour Marie-Lou,\n\nVotre colis est parti.\n\nMerci.\n\nBelle journée à vous,\nL’équipe Brow.X Professionnel ✨')!;
    assert.deepEqual(d, { prenom: 'Marie-Lou', coeur: 'Votre colis est parti.\n\nMerci.', formule: 'journee' });
    assert.equal(recomposer(d, 'Su paquete ha salido.\n\nGracias.', 'es'), 'Hola Marie-Lou:\n\nSu paquete ha salido.\n\nGracias.\n\nQue tenga un buen día,\nEl equipo de Brow.X Professionnel ✨');
    const c = decouper('Bonjour,\n\nMerci.\n\nBien cordialement,\n\nL’équipe Brow.X Professionnel ✨')!;
    assert.equal(recomposer(c, 'Danke.', 'de'), 'Guten Tag,\n\nDanke.\n\nMit freundlichen Grüßen\nIhr Team von Brow.X Professionnel ✨');
    assert.equal(decouper('Bonjour,\n\nMerci.\n\nL’équipe Brow.X Professionnel ✨')!.formule, null);
  });
  it('début ou fin réécrits par l\'équipe : null, en français', () => {
    assert.equal(decouper('Bonjour Ana María de la Cruz,\n\nMerci.\n\nL’équipe Brow.X Professionnel ✨')!.prenom, 'Ana María de la Cruz');
    for (const t of ['Bonjour chère cliente,\n\nMerci.\n\nL’équipe Brow.X Professionnel ✨', 'Bonjour et merci pour votre message,\n\nMerci.\n\nL’équipe Brow.X Professionnel ✨', 'Chère cliente,\n\nMerci.\n\nL’équipe Brow.X Professionnel ✨', 'Bonjour,\n\nMerci.\n\nLe SAV']) assert.equal(decouper(t), null, t);
  });
  it('chaque langue a son vocabulaire imposé, hors de la consigne fixe', () => {
    const p = parametresTraduction('Votre colis est au point relais.', 'es', MOTS_IMPOSES.es) as { messages: { content: string }[]; system: unknown };
    assert.match(p.messages[0]!.content, /punto de recogida[\s\S]*<texte>/);
    assert.deepEqual(p.system, (parametresTraduction('x', 'es') as { system: unknown }).system);
    assert.deepEqual(Object.keys(MOTS_IMPOSES).sort(), [...LANGUES_ENVOI].sort());
  });
});

describe('contrôle par le code', () => {
  const source = 'Votre colis n\'est pas encore livré, une réexpédition coûte 5,99 € en point relais ou 7,99 € à domicile.\n\nLe code BIENVENUE vaut sur PURE K.';
  const juste = 'Su paquete todavía no ha sido entregado, un reenvío cuesta 5,99 € en un punto de recogida o 7,99 € a domicilio.\n\nEl código BIENVENUE es para PURE K.';
  it('juste : rien à redire ; point décimal anglais compris', () => {
    assert.deepEqual(controlerEnvoiTraduit(source, juste, 'es'), []);
    assert.deepEqual(controlerEnvoiTraduit(source, 'Your parcel has not been delivered yet, a reshipment is €5.99 to a pick-up point or €7.99 for home delivery.\n\nThe code BIENVENUE is for PURE K.', 'en'), []);
  });
  it('prix entiers intervertis : refusé', () => {
    assert.deepEqual(controlerEnvoiTraduit('Le renvoi coûte 10 € en relais et 20 € à domicile.', 'The reshipment is €20 to a pick-up point and €10 for home delivery to you.', 'en'), ['montants']);
    assert.deepEqual(controlerEnvoiTraduit('Le renvoi coûte 10 € en relais et 20 € à domicile.', 'The reshipment is €10 to a pick-up point and €20 for home delivery to you.', 'en'), []);
  });
  it('code changé, paragraphe perdu, prix intervertis, phrase en français, autre langue : refusé', () => {
    for (const [t, regle] of [
      [juste.replace('BIENVENUE', 'BIENVENIDA'), 'noms'],
      [juste.replace('\n\n', ' '), 'paragraphes'],
      [juste.replace('5,99', 'X').replace('7,99', '5,99').replace('X', '7,99'), 'montants'],
      [`${juste} Merci de nous envoyer une photo du colis.`, 'autre_langue'],
      ['Il suo pacco non è ancora arrivato, una nuova spedizione costa 5,99 € per il punto di ritiro o 7,99 € a casa sua.\n\nIl codice BIENVENUE è per PURE K.', 'autre_langue'],
      [source, 'autre_langue'],
    ] as const) assert.deepEqual(controlerEnvoiTraduit(source, t, 'es'), [regle], t);
  });
});

describe('traduireReponse : traduction, code, puis relecture', () => {
  const corps = 'Bonjour Marie,\n\nVotre colis n\'est pas encore livré, nous vérifions sa situation.\n\nBelle journée à vous,\nL’équipe Brow.X Professionnel ✨';
  const faux = (traduction: string, avis: unknown) => {
    const vus: string[] = [];
    const client: ClientEnquete = { messages: { create: async (p: any) => {
      vus.push(JSON.stringify(p));
      const relecture = JSON.stringify(p.system).includes('Tu relis la traduction');
      if (relecture && avis === 'panne') throw new Error('panne');
      return { stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(relecture ? avis : { langue_source: 'fr', traduction }) }] };
    } } };
    return { client, vus };
  };
  const bonne = 'Su paquete todavía no ha sido entregado, estamos verificando su situación.';
  it('fidèle : texte complet, le prénom jamais remis à l\'IA, deux appels payés', async () => {
    const { client, vus } = faux(bonne, { fidele: true, ecarts: [] });
    let payes = 0;
    assert.deepEqual(await traduireReponse(client, corps, 'es', 1000, async () => { payes += 1; }), { texte: `Hola Marie:\n\n${bonne}\n\nQue tenga un buen día,\nEl equipo de Brow.X Professionnel ✨` });
    assert.equal(payes, 2);
    assert.ok(vus.every((v) => !v.includes('Marie')));
  });
  it('le second essai est le bon : il part', async () => {
    let n = 0;
    const { client } = faux(bonne, { fidele: true, ecarts: [] });
    const capricieux: ClientEnquete = { messages: { create: async (p: any) => {
      const r = await client.messages.create(p);
      if (JSON.stringify(p.system).includes('Tu relis la traduction') || n++ > 0) return r;
      return { ...r, content: [{ type: 'text', text: JSON.stringify({ langue_source: 'fr', traduction: `${bonne} En 48 horas.` }) }] };
    } } };
    const r = await traduireReponse(capricieux, corps, 'es', 1000, async () => undefined);
    assert.ok('texte' in r && r.texte.includes(bonne) && !r.texte.includes('48'));
  });
  it('relecture négative, contradictoire ou en panne : en français', async () => {
    for (const [avis, refus] of [[{ fidele: false, ecarts: ['negation'] }, 'relecture_negation'], [{ fidele: true, ecarts: ['promesse'] }, 'relecture_promesse'], ['panne', 'relecture_en_echec']] as const) {
      assert.deepEqual(await traduireReponse(faux(bonne, avis).client, corps, 'es', 1000, async () => undefined), { refus });
    }
  });
  it('refusée par le code : un second essai, sans relecture payée', async () => {
    const { client, vus } = faux('Votre colis n\'est pas encore livré, nous vérifions sa situation.', { fidele: true, ecarts: [] });
    assert.deepEqual(await traduireReponse(client, corps, 'es', 1000, async () => undefined), { refus: 'autre_langue' });
    assert.equal(vus.length, 2);
  });
});
