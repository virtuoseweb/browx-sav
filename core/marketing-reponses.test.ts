// Réponses à un e-mail de campagne (lot M3) : messages retenus et lexique de désinscription (core/marketing-reponses.ts), avec la vraie coupe des
// citations de l'appelant (core/anonymize.ts stripQuoted), comme jobs/marketing.ts. Textes fictifs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normaliserEspaces, stripQuoted, texteSousCitation } from './anonymize.ts';
import { PHRASE_PIED, corpsAvecPied } from './marketing.ts';
import { demandeDesinscription, reponsesDeLaCliente } from './marketing-reponses.ts';

// Partie écrite d'un message, comme jobs/marketing.ts la lit.
const ecrit = (t: string): string => `${stripQuoted(normaliserEspaces(t))}\n${texteSousCitation(normaliserEspaces(t))}`;
const NOTRE_EMAIL = corpsAvecPied('Bonjour Camille,\nVoici nos nouveautés de printemps.', 'https://sav.exemple.test/desinscription/1.abc');
const cite = (texte: string): string => texte.split('\n').map((l) => `> ${l}`).join('\n');

describe('réponses à une campagne : messages retenus', () => {
  const m = (id: string, le: number, o: Partial<{ deNous: boolean; automatique: boolean; brouillon: boolean }> = {}) => ({ id, le, deNous: false, automatique: false, brouillon: false, ...o });
  it('seulement de la cliente, après l\'envoi, ni automatique, ni rebond, ni brouillon, ni nous', () => {
    const r = reponsesDeLaCliente([
      m('notre-envoi', 100, { deNous: true }), m('avant', 50), m('meme-instant', 100), m('reponse', 150), m('absence', 160, { automatique: true }),
      m('brouillon', 170, { brouillon: true }), m('equipe', 180, { deNous: true }), m('relance', 200), m('date-illisible', Number.NaN),
    ], 100);
    assert.deepEqual(r.map((x) => x.id), ['reponse', 'relance']);
  });
});

describe('réponses à une campagne : lexique de désinscription', () => {
  it('français, anglais, espagnol', () => {
    for (const t of [
      'STOP', 'Stop merci', 'stop.', 'Bonjour,\n\nSTOP\n\nCordialement', 'Merci de me désinscrire.', 'Désinscrivez-moi svp', 'Je souhaite me désabonner',
      'Je ne veux plus recevoir vos e-mails', 'Je ne souhaite plus recevoir ces mails', 'Ne m’envoyez plus rien', 'Retirez-moi de la liste',
      'Please unsubscribe me', 'opt out', 'Remove me from this list', 'Stop sending me these', 'No more emails please',
      'Quiero darme de baja', 'Por favor, dar de baja', 'Cancelar mi suscripción', 'No quiero recibir más correos', 'No me envíen más',
    ]) assert.equal(demandeDesinscription(ecrit(t)), true, t);
  });

  it('message ordinaire, « stop » au milieu d\'une phrase, question sur une commande : rien', () => {
    for (const t of [
      'Merci, très belle collection !', 'Avez-vous la colle en 5 ml ?', 'Il faut que ça stoppe', 'Pouvez-vous mettre un stop aux ruptures de stock ?',
      'Je ne reçois plus mon colis', 'Je n’ai plus d’e-mail de suivi', 'Où en est ma commande #15400 ?', 'Tienen stock?',
    ]) assert.equal(demandeDesinscription(ecrit(t)), false, t);
  });

  it('une réponse qui ne fait que citer notre e-mail (et son pied « Pour ne plus les recevoir ») ne désinscrit pas', () => {
    assert.match(NOTRE_EMAIL, /ne plus les recevoir/);
    assert.equal(demandeDesinscription(NOTRE_EMAIL), true, 'témoin : le pied seul, sans coupe des citations, ressemble à une demande');
    const reponse = `Merci, je commande demain.\n\nLe mar. 10 nov. 2026 à 10:00, Brow.X <sav@browx.example> a écrit :\n${cite(NOTRE_EMAIL)}`;
    assert.equal(demandeDesinscription(ecrit(reponse)), false);
    // Citation sans « > » (Outlook) : l'en-tête coupe aussi.
    const outlook = `Merci !\n\nDe : Brow.X <sav@browx.example>\nEnvoyé : mardi 10 novembre 2026 10:00\nÀ : cliente@exemple.test\nObjet : Nouveautés\n\n${NOTRE_EMAIL}`;
    assert.equal(demandeDesinscription(ecrit(outlook)), false);
    // Pied recopié tel quel sans marque de citation : retiré par le lexique lui-même.
    assert.equal(demandeDesinscription(`Bien reçu.\n${PHRASE_PIED}`), false);
    // Demande écrite au-dessus de la citation : lue.
    assert.equal(demandeDesinscription(ecrit(`STOP\n\nLe mar. 10 nov. 2026 à 10:00, Brow.X <sav@browx.example> a écrit :\n${cite(NOTRE_EMAIL)}`)), true);
    // Demande écrite sous la citation (réponse en bas) : lue.
    assert.equal(demandeDesinscription(ecrit(`${cite(NOTRE_EMAIL)}\n\nMerci de me désinscrire.`)), true);
  });
});
