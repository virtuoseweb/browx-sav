// Lot 7 (2026-11-17) : invitation d'agenda (partie text/calendar, pièce .ics) sans réponse ni exception (docs/routage.md R11 g).
// Chemin réel joué : message Gmail brut décodé (decoderFil, connectors/gmail.ts), analyserFil (exclusionDuMessage, eval/extract.ts),
// construireEntree, router. Fixtures synthétiques : domaines réservés, aucune adresse réelle. L'expéditeur est une adresse neutre (ni domaine
// de notification ni no-reply) : seule la structure MIME peut donner l'exclusion.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decoderFil } from './gmail.ts';
import { router } from '../core/route.ts';
import { exclusionDuMessage } from '../eval/extract.ts';
import { SANS_ETAT_STOCKE, analyserFil, construireEntree } from '../jobs/entree.ts';
import type { FilAnalyse } from '../jobs/entree.ts';

const BOITE = 'sav@browx.example';
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const PLAIN = 'Invitation : Réunion\nmercredi 18 nov. 2026, 10:30 – 11:00\nRejoindre la visioconférence : https://visio.exemple.test/abc\nParticipants : organisatrice@exemple.test';
const HTML = `<div><p>${PLAIN.replace(/\n/g, '</p><p>')}</p></div>`;
const ics = (methode: 'REQUEST' | 'CANCEL') =>
  `BEGIN:VCALENDAR\r\nMETHOD:${methode}\r\nBEGIN:VEVENT\r\nSUMMARY:Réunion\r\nDTSTART:20261118T093000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

type Partie = Record<string, unknown>;
const texte = (mime: string, contenu: string, extra = ''): Partie =>
  ({ mimeType: mime, headers: [{ name: 'Content-Type', value: `${mime}; charset="UTF-8"${extra}` }], body: { data: b64(contenu), size: contenu.length } });
const calendrier = (methode: 'REQUEST' | 'CANCEL') => texte('text/calendar', ics(methode), `; method=${methode}`);
const piece = (nom: string, mime: string, id: string): Partie => ({
  partId: id, mimeType: mime, filename: nom,
  headers: [{ name: 'Content-Type', value: `${mime}; name="${nom}"` }, { name: 'Content-Disposition', value: `attachment; filename="${nom}"` }],
  body: { attachmentId: `piece-${id}`, size: 1200 },
});
const alternative = (...parts: Partie[]): Partie => ({ partId: '0', mimeType: 'multipart/alternative', headers: [], parts });

let n = 0;
function fil(racine: Partie[], racineMime = 'multipart/mixed', objet = 'Invitation : Réunion') {
  return decoderFil({
    id: `fil-agenda-${++n}`,
    messages: [{
      id: `m-agenda-${n}`, labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-16T09:00:00Z')),
      payload: {
        mimeType: racineMime,
        headers: [{ name: 'From', value: 'Organisatrice Fictive <organisatrice@exemple.test>' }, { name: 'To', value: BOITE }, { name: 'Subject', value: objet }],
        parts: racine,
      },
    }],
  } as never);
}
const retenu = (f: ReturnType<typeof fil>): FilAnalyse => {
  const a = analyserFil(f, BOITE);
  assert.equal(a.type, 'retenu');
  return (a as { fil: FilAnalyse }).fil;
};
const routerFil = (f: ReturnType<typeof fil>) => router(construireEntree({
  fil: retenu(f), maintenant: new Date('2026-11-16T10:00:00Z'), passage: '11h', rang: 1, A: null, B: null, commandes: {}, autresCommandes: [],
  doublons: { autresFils: 0, elu: true }, numerosConnusBase: [], stocke: SANS_ETAT_STOCKE,
}));

// Forme d'une invitation Google Agenda : texte, HTML et partie text/calendar en alternative, plus la pièce invite.ics.
const invitationGoogle = (methode: 'REQUEST' | 'CANCEL') =>
  fil([alternative(texte('text/plain', PLAIN), texte('text/html', HTML), calendrier(methode)), piece('invite.ics', 'application/ics', '1')]);

describe('invitation d\'agenda : ni réponse ni exception (R11 g)', () => {
  for (const methode of ['REQUEST', 'CANCEL'] as const) {
    it(`invitation Google (METHOD:${methode}, pièce invite.ics) : exclusion notification, aucune action`, () => {
      const f = invitationGoogle(methode);
      const m = f.messages[0]!;
      assert.equal(m.invitationAgenda, true);
      assert.equal(exclusionDuMessage(m), 'notification');
      assert.equal(retenu(f).exclusion, 'notification');
      const s = routerFil(f);
      assert.equal(s.route, 'aucune_action');
      assert.equal(s.motif, 'exclusion_notification');
    });
  }

  it('invitation sans pièce (forme Outlook : text/calendar seul en alternative) : exclue aussi', () => {
    const f = fil([texte('text/plain', PLAIN), texte('text/html', HTML), calendrier('REQUEST')], 'multipart/alternative');
    assert.equal(f.messages[0]!.invitationAgenda, true);
    assert.equal(routerFil(f).motif, 'exclusion_notification');
  });

});

describe('ne change rien hors d\'une invitation seule', () => {
  it('text/calendar, invite.ics et une photo : pas d\'exclusion, chemin normal de la pièce non demandée', () => {
    const f = fil([alternative(texte('text/plain', PLAIN), texte('text/html', HTML), calendrier('REQUEST')),
      piece('invite.ics', 'application/ics', '1'), piece('photo.jpg', 'image/jpeg', '2')]);
    assert.notEqual(f.messages[0]!.invitationAgenda, true);
    assert.equal(exclusionDuMessage(f.messages[0]!), null);
    const s = routerFil(f);
    assert.equal(retenu(f).exclusion, null);
    assert.notEqual(s.route, 'aucune_action');
    assert.equal(s.motif, 'piece_jointe_inattendue');
  });

  it('text/calendar et un PDF joint (sans .ics) : pas d\'exclusion', () => {
    const f = fil([alternative(texte('text/plain', PLAIN), calendrier('REQUEST')), piece('planning.pdf', 'application/pdf', '1')]);
    assert.equal(retenu(f).exclusion, null);
    assert.equal(routerFil(f).motif, 'piece_jointe_inattendue');
  });

  it('pièce .ics sans partie text/calendar (type application/ics) et une vraie question : pas d\'exclusion', () => {
    const question = 'Bonjour, où en est ma commande 10001 ? Je joins le rendez-vous de livraison. Merci';
    const f = fil([alternative(texte('text/plain', question)), piece('rdv.ics', 'application/ics', '1')], 'multipart/mixed', 'Ma commande');
    assert.notEqual(f.messages[0]!.invitationAgenda, true);
    assert.equal(retenu(f).exclusion, null);
    assert.equal(routerFil(f).motif, 'piece_jointe_inattendue');
  });

  // Revue du lot 7 : un .ics joint par une cliente porte le plus souvent le type enregistré text/calendar (RFC 5545), en attachment, ou nommé
  // en ligne (forme d'iOS Mail) ; seule une partie text/calendar sans nom hors attachment (corps d'une alternative) marque une invitation.
  const QUESTION = 'Bonjour, où en est ma commande 10001 ? Je joins le rendez-vous de livraison. Merci';
  it('pièce rdv.ics typée text/calendar en attachment et une vraie question : pas d\'exclusion, pièce non demandée', () => {
    const f = fil([alternative(texte('text/plain', QUESTION)), piece('rdv.ics', 'text/calendar', '1')], 'multipart/mixed', 'Ma commande');
    assert.notEqual(f.messages[0]!.invitationAgenda, true);
    assert.equal(retenu(f).exclusion, null);
    const s = routerFil(f);
    assert.notEqual(s.route, 'aucune_action');
    assert.equal(s.motif, 'piece_jointe_inattendue');
  });

  it('pièce text/calendar seule en attachment, sans autre pièce ni question : pas d\'exclusion', () => {
    const f = fil([alternative(texte('text/plain', PLAIN), texte('text/html', HTML)), piece('invite.ics', 'text/calendar', '1')]);
    assert.notEqual(f.messages[0]!.invitationAgenda, true);
    assert.equal(retenu(f).exclusion, null);
    assert.equal(routerFil(f).motif, 'piece_jointe_inattendue');
  });

  for (const disposition of ['inline; filename="rdv.ics"', null] as const) {
    it(`pièce rdv.ics typée text/calendar, nommée, disposition ${disposition ?? 'absente'}, et une vraie question : pas d'exclusion`, () => {
      const nommee: Partie = {
        partId: '1', mimeType: 'text/calendar', filename: 'rdv.ics',
        headers: [{ name: 'Content-Type', value: 'text/calendar; name="rdv.ics"' }, ...(disposition ? [{ name: 'Content-Disposition', value: disposition }] : [])],
        body: { attachmentId: 'piece-1', size: 1200 },
      };
      const f = fil([alternative(texte('text/plain', QUESTION)), nommee], 'multipart/mixed', 'Ma commande');
      assert.notEqual(f.messages[0]!.invitationAgenda, true);
      assert.equal(retenu(f).exclusion, null);
      assert.equal(routerFil(f).motif, 'piece_jointe_inattendue');
    });
  }

  it('message ordinaire avec planning.pdf : pas d\'exclusion', () => {
    const f = fil([alternative(texte('text/plain', 'Bonjour, voici le planning demandé pour la commande 10001.')), piece('planning.pdf', 'application/pdf', '1')], 'multipart/mixed', 'Planning');
    assert.equal(retenu(f).exclusion, null);
    assert.equal(routerFil(f).motif, 'piece_jointe_inattendue');
  });

  it('le mot « invitation » dans le texte, sans partie text/calendar : pas d\'exclusion', () => {
    const f = fil([texte('text/plain', 'Bonjour, merci pour l\'invitation à votre atelier. Où en est ma commande 10001 ?'), texte('text/html', '<p>invitation</p>')],
      'multipart/alternative', 'Invitation');
    assert.notEqual(f.messages[0]!.invitationAgenda, true);
    assert.equal(retenu(f).exclusion, null);
    assert.notEqual(routerFil(f).route, 'aucune_action');
  });
});

// Revue finale (2026-11-17, sonde p7) : une vraie question accompagnée d'une partie text/calendar sans nom de fichier était exclue (aucune_action,
// exclusion_notification) : la cliente n'avait aucune réponse. Seule une invitation PURE est ignorée : partie calendrier enfant direct d'une
// alternative, toutes les pièces d'agenda, objet sans préfixe de réponse ou de transfert, texte sans « ? » (hors liens) ni marque de transfert.
// Tout le reste suit le chemin normal ; la partie calendrier y est une pièce : piece_jointe_inattendue, jamais une réponse automatique.
describe('revue finale : seule une invitation pure est ignorée, tout le reste va à l\'équipe', () => {
  const Q = 'Bonjour, ma commande #15432 devait arriver ce jour (voir le créneau joint), je ne l\'ai toujours pas, pouvez-vous vérifier ?';
  const QSANS = 'Bonjour, ma commande 10001 devait arriver à ce créneau, je ne l\'ai toujours pas reçue, merci de vérifier.';
  const avecDisposition = (disposition: string): Partie =>
    ({ ...calendrier('REQUEST'), headers: [{ name: 'Content-Type', value: 'text/calendar; charset="UTF-8"; method=REQUEST' }, { name: 'Content-Disposition', value: disposition }] });
  const equipe = (f: ReturnType<typeof fil>): void => {
    assert.notEqual(f.messages[0]!.invitationAgenda, true);
    assert.equal(exclusionDuMessage(f.messages[0]!), null);
    assert.equal(retenu(f).exclusion, null);
    const s = routerFil(f);
    assert.notEqual(s.route, 'aucune_action');
    assert.equal(s.motif, 'piece_jointe_inattendue');
  };
  const cas: [string, () => ReturnType<typeof fil>][] = [
    ['question et text/calendar sans nom ni disposition, dans un multipart/mixed', () => fil([texte('text/plain', Q), calendrier('REQUEST')], 'multipart/mixed', 'Ma commande')],
    ['question et text/calendar en ligne sans nom, dans un multipart/mixed', () => fil([texte('text/plain', Q), avecDisposition('inline')], 'multipart/mixed', 'Ma commande')],
    ['message sans « ? » et text/calendar dans un multipart/mixed (jamais ignoré en silence)', () => fil([texte('text/plain', QSANS), calendrier('REQUEST')], 'multipart/mixed', 'Ma commande')],
    ['transfert Outlook d\'un rendez-vous et question, en alternative', () => fil([texte('text/plain', `${Q}\n\n-----Original Appointment-----\nObjet : Livraison`), texte('text/html', `<p>${Q}</p>`), calendrier('REQUEST')], 'multipart/alternative', 'TR: Livraison commande')],
    ['alternative pure, mais une question dans le texte', () => fil([alternative(texte('text/plain', `${PLAIN}\nPouvez-vous me rappeler ?`), texte('text/html', HTML), calendrier('REQUEST')), piece('invite.ics', 'application/ics', '1')])],
    ['alternative pure, objet « TR: »', () => fil([texte('text/plain', PLAIN), texte('text/html', HTML), calendrier('REQUEST')], 'multipart/alternative', 'TR: Invitation : Réunion')],
    ['alternative pure, objet « Fwd: »', () => fil([texte('text/plain', PLAIN), texte('text/html', HTML), calendrier('REQUEST')], 'multipart/alternative', 'Fwd: Invitation : Réunion')],
    ['alternative pure, objet « Re: »', () => fil([texte('text/plain', PLAIN), texte('text/html', HTML), calendrier('REQUEST')], 'multipart/alternative', 'Re: Invitation : Réunion')],
    ['alternative, marque de transfert sans « ? » ni préfixe', () => fil([texte('text/plain', `${QSANS}\n\n---------- Forwarded message ---------\n${PLAIN}`), calendrier('REQUEST')], 'multipart/alternative', 'Livraison')],
    ['alternative, question en espagnol (« ¿ »)', () => fil([texte('text/plain', '¿Dónde está mi pedido 10001'), calendrier('REQUEST')], 'multipart/alternative', 'Pedido')],
  ];
  for (const [nom, f] of cas) it(`${nom} : piece_jointe_inattendue, jamais exclu`, () => equipe(f()));
  it('témoins : une invitation pure (Google, Outlook) reste ignorée, un lien d\'agenda avec « ? » compris', () => {
    for (const f of [
      invitationGoogle('REQUEST'),
      fil([texte('text/plain', PLAIN), texte('text/html', HTML), calendrier('REQUEST')], 'multipart/alternative'),
      fil([alternative(texte('text/plain', `${PLAIN}\nhttps://agenda.exemple.test/event?action=VIEW&eid=abc`), texte('text/html', HTML), calendrier('REQUEST')), piece('invite.ics', 'application/ics', '1')]),
    ]) {
      assert.equal(f.messages[0]!.invitationAgenda, true);
      assert.equal(routerFil(f).motif, 'exclusion_notification');
    }
  });
});

// Revue adverse (2026-11-17) : « sans question propre » était approché par l'absence de « ? » ; une demande impérative ou déclarative, en français
// ou en langue étrangère, ou un « ? » collé à un lien, était exclue (aucune_action) : l'équipe ne voyait pas la demande. Condition positive : la
// partie calendrier est lue (SUMMARY écrit, DESCRIPTION vide) et chaque mot de l'objet et du texte appartient au gabarit d'une invitation ou au
// SUMMARY. Toute invitation qui porte un texte propre de l'expéditrice va à l'équipe (piece_jointe_inattendue).
describe('revue adverse : une invitation qui porte une demande va à l\'équipe, quelle que soit la ponctuation', () => {
  const ICS_APPEL = 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nSUMMARY:Appel SAV\r\nDTSTART:20261118T093000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  const calAppel = (resume = 'Appel SAV'): Partie => texte('text/calendar', ICS_APPEL.replace('SUMMARY:Appel SAV', `SUMMARY:${resume}`), '; method=REQUEST');
  const html = (t: string): string => `<div><p>${t.replace(/\n/g, '</p><p>')}</p></div>`;
  const outlook = (t: string, objet = 'Appel SAV', resume = 'Appel SAV') =>
    fil([texte('text/plain', t), texte('text/html', html(t)), calAppel(resume)], 'multipart/alternative', objet);
  const google = (t: string, objet = 'Invitation : Appel SAV', resume = 'Appel SAV') =>
    fil([alternative(texte('text/plain', t), texte('text/html', html(t)), calAppel(resume)), piece('invite.ics', 'application/ics', '1')], 'multipart/mixed', objet);
  const D1 = 'Bonjour, merci de me rappeler à ce créneau au sujet de ma commande 15432, mon colis n\'est jamais arrivé.';
  const cas: [string, () => ReturnType<typeof fil>][] = [
    ['Outlook, demande impérative sans « ? »', () => outlook(D1)],
    ['Google, demande impérative sans « ? »', () => google(D1)],
    ['Outlook, demande déclarative', () => outlook('Mon colis 15432 est bloqué depuis dix jours, je souhaite être appelée à ce créneau pour en parler.')],
    ['Outlook, anglais', () => outlook('Hello, please call me at this time about my order 15432, the parcel never arrived.', 'Call about order 15432')],
    ['Outlook, espagnol sans « ¿ ? »', () => outlook('Hola, quiero saber dónde está mi pedido 15432, llámenme a esta hora.', 'Pedido 15432')],
    ['Outlook, « ? » collé au lien', () => outlook('Bonjour, où en est ma commande 15432 https://www.chronopost.fr/suivi?lt=XY123?')],
    ['Outlook, DESCRIPTION écrite dans la partie calendrier', () =>
      fil([texte('text/plain', 'Invitation : Appel SAV'), texte('text/html', html('Invitation : Appel SAV')),
        texte('text/calendar', ICS_APPEL.replace('SUMMARY:Appel SAV', 'SUMMARY:Appel SAV\r\nDESCRIPTION:Ma commande 15432 n\'est jamais arrivée'), '; method=REQUEST')],
      'multipart/alternative', 'Appel SAV')],
  ];
  for (const [nom, f] of cas) {
    it(`${nom} : piece_jointe_inattendue, jamais exclue`, () => {
      const m = f().messages[0]!;
      assert.notEqual(m.invitationAgenda, true);
      assert.equal(exclusionDuMessage(m), null);
      const s = routerFil(f());
      assert.notEqual(s.route, 'aucune_action');
      assert.equal(s.motif, 'piece_jointe_inattendue');
    });
  }
  // Revue adverse, tour 3 : le SUMMARY n'élargit plus le gabarit. Seul un titre fait des mots du gabarit (« Réunion ») laisse l'invitation ignorée.
  it('témoins : la même invitation, réduite à son gabarit et titrée « Réunion », reste ignorée (Outlook, Google)', () => {
    const PUR = 'Invitation : Réunion\nmercredi 18 nov. 2026, 10:30 – 11:00\nRejoindre : https://visio.exemple.test/abc?x=1';
    for (const f of [outlook(PUR, 'Invitation : Réunion', 'Réunion'), google(PUR, 'Invitation : Réunion', 'Réunion')]) {
      assert.equal(f.messages[0]!.invitationAgenda, true);
      assert.equal(routerFil(f).motif, 'exclusion_notification');
    }
  });
});

// Revue adverse, tour 3 (2026-11-17) : les mots du SUMMARY étaient ajoutés au gabarit admis ; or le SUMMARY est le texte libre de l'expéditrice
// (sous Outlook l'objet lui est égal, sous Google le corps le reprend). Une demande écrite dans le titre d'une invitation était exclue en
// silence. Le gabarit est fermé : SUMMARY, LOCATION, COMMENT, objet et texte n'admettent que ses mots et des nombres de quatre chiffres au plus ;
// le « ? » est cherché aussi dans l'objet ; toutes les DESCRIPTION doivent être vides.
describe('revue adverse, tour 3 : une demande écrite dans le titre d\'une invitation va à l\'équipe', () => {
  const ICS = (resume: string, extra = '') =>
    `BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nSUMMARY:${resume}\r\nDTSTART:20261118T093000Z\r\nEND:VEVENT\r\n${extra}END:VCALENDAR\r\n`;
  const cal = (resume: string, extra = ''): Partie => texte('text/calendar', ICS(resume, extra), '; method=REQUEST');
  const html = (t: string): string => `<div><p>${t.replace(/\n/g, '</p><p>')}</p></div>`;
  // Forme Outlook : text/html vide (ou réduit à la date), partie calendrier sans nom, objet égal au SUMMARY.
  const outlook = (resume: string, plain = '') =>
    fil([texte('text/plain', plain), texte('text/html', html(plain)), cal(resume)], 'multipart/alternative', resume);
  // Forme Google : corps qui reprend le SUMMARY, pièce invite.ics.
  const google = (resume: string) => {
    const corps = `${resume}\nmercredi 18 nov. 2026 10:30 – 11:00\nRejoindre : https://visio.exemple.test/abc`;
    return fil([alternative(texte('text/plain', corps), texte('text/html', html(corps)), cal(resume)), piece('invite.ics', 'application/ics', '1')], 'multipart/mixed', `Invitation : ${resume}`);
  };
  const equipe = (f: ReturnType<typeof fil>, nom: string): void => {
    const m = f.messages[0]!;
    assert.notEqual(m.invitationAgenda, true, nom);
    assert.equal(exclusionDuMessage(m), null, nom);
    const s = routerFil(f);
    assert.notEqual(s.route, 'aucune_action', nom);
    assert.equal(s.motif, 'piece_jointe_inattendue', nom);
  };
  for (const titre of ['Où est ma commande 15432 ?', 'Colis 15432 jamais reçu, merci de me rappeler', 'Annuler ma commande 15432 svp',
    'Remboursement commande 15432 coffret cassé', 'Appel SAV', 'Point mensuel']) {
    it(`Outlook, titre « ${titre} » (corps vide ou réduit à la date) : piece_jointe_inattendue`, () => {
      equipe(outlook(titre), titre);
      equipe(outlook(titre, 'mercredi 18 nov. 2026, 10:30 – 11:00'), titre);
    });
  }
  for (const titre of ['Colis 15432 jamais reçu merci de me rappeler', 'Call me about my missing order 15432', 'Llamada pedido 15432 no recibido']) {
    it(`Google, SUMMARY « ${titre} » repris dans le corps : piece_jointe_inattendue`, () => equipe(google(titre), titre));
  }
  it('deux VEVENT, DESCRIPTION vide dans le premier, écrite dans le second : piece_jointe_inattendue', () => {
    const second = 'BEGIN:VEVENT\r\nSUMMARY:Réunion\r\nDESCRIPTION:Ma commande 15432 n\'est jamais arrivée\r\nDTSTART:20261119T093000Z\r\nEND:VEVENT\r\n';
    const premier = ICS('Réunion', second).replace('SUMMARY:Réunion\r\nDTSTART', 'SUMMARY:Réunion\r\nDESCRIPTION:\r\nDTSTART');
    equipe(fil([texte('text/plain', 'Invitation : Réunion'), texte('text/html', html('Invitation : Réunion')), texte('text/calendar', premier, '; method=REQUEST')],
      'multipart/alternative', 'Invitation : Réunion'), 'deux VEVENT');
  });
  it('LOCATION libre (« chez moi, colis 15432 ») : piece_jointe_inattendue ; n° de commande seul dans le titre : piece_jointe_inattendue', () => {
    const lieu = 'LOCATION:chez moi colis 15432\r\n';
    const ics = ICS('Réunion').replace('DTSTART', `${lieu}DTSTART`);
    equipe(fil([texte('text/plain', 'Invitation : Réunion'), texte('text/html', html('Invitation : Réunion')), texte('text/calendar', ics, '; method=REQUEST')], 'multipart/alternative', 'Invitation : Réunion'), 'lieu');
    equipe(outlook('Réunion 15432'), 'n° seul');
  });
  it('« ? » dans l\'objet seulement, mots du gabarit (« Réunion ? ») : piece_jointe_inattendue', () => {
    const f = fil([texte('text/plain', ''), texte('text/html', html('')), cal('Réunion')], 'multipart/alternative', 'Réunion ?');
    equipe(f, 'objet');
  });
  it('témoins : titre fait du gabarit (« Réunion », « Invitation : Réunion »), forme Outlook et Google : ignorée', () => {
    for (const f of [outlook('Réunion', 'mercredi 18 nov. 2026, 10:30 – 11:00'), google('Réunion')]) {
      assert.equal(f.messages[0]!.invitationAgenda, true);
      assert.equal(routerFil(f).motif, 'exclusion_notification');
    }
  });
});

// Revue adverse, tour 4 (2026-11-17) : seules SUMMARY, LOCATION, COMMENT et DESCRIPTION étaient lues ; une demande écrite dans une autre propriété
// (X-ALT-DESC, CONTACT, X-MICROSOFT-LOCATIONDISPLAYNAME, CN d'un participant), dans une partie HTML écartée par le text/plain, en symboles seuls
// ou avec un « ？ » pleine chasse laissait l'invitation « pure » : demande ignorée en silence. Liste ADMISE de propriétés, sous forme fermée.
describe('revue adverse, tour 4 : invitation pure = propriétés admises seulement, HTML lu, symboles refusés', () => {
  const Q = 'Bonjour, ma commande 15432 n\'est jamais arrivée, pouvez-vous me rappeler ?';
  const QI = Q.replace(/,/g, '\\,');
  const G = 'Invitation : Réunion\nmercredi 18 nov. 2026, 10:30 – 11:00\nRejoindre la visioconférence : https://visio.exemple.test/abc';
  const icsAvec = (lignes: string, resume = 'Réunion') =>
    `BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nSUMMARY:${resume}\r\n${lignes}DTSTART:20261118T093000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const cal = (lignes: string, resume?: string): Partie => texte('text/calendar', icsAvec(lignes, resume), '; method=REQUEST');
  const equipe = (f: ReturnType<typeof fil>, nom: string): void => {
    const m = f.messages[0]!;
    assert.notEqual(m.invitationAgenda, true, nom);
    assert.equal(exclusionDuMessage(m), null, nom);
    const s = routerFil(f);
    assert.notEqual(s.route, 'aucune_action', nom);
    assert.equal(s.motif, 'piece_jointe_inattendue', nom);
  };
  const pure = (f: ReturnType<typeof fil>, nom: string): void => {
    assert.equal(f.messages[0]!.invitationAgenda, true, nom);
    assert.equal(routerFil(f).motif, 'exclusion_notification', nom);
  };
  const avecLignes = (lignes: string, resume?: string) =>
    fil([alternative(texte('text/plain', G), cal(lignes, resume))], 'multipart/mixed', 'Invitation : Réunion');
  const cas: [string, string][] = [
    ['X-ALT-DESC', `X-ALT-DESC;FMTTYPE=text/html:<p>${QI}</p>\r\n`],
    ['CONTACT', `CONTACT:${QI}\r\n`],
    ['X-MICROSOFT-LOCATIONDISPLAYNAME', `X-MICROSOFT-CDO-ALLDAYEVENT:FALSE\r\nX-MICROSOFT-LOCATIONDISPLAYNAME:${QI}\r\n`],
    ['ATTENDEE CN', 'ATTENDEE;CN="Colis 15432 jamais reçu remboursez":mailto:sav@browx.example\r\n'],
    ['ORGANIZER CN', 'ORGANIZER;CN="Où est ma commande":mailto:organisatrice@exemple.test\r\n'],
    ['paramètre inconnu (X-RESPONSE-COMMENT)', 'ATTENDEE;X-RESPONSE-COMMENT="colis jamais reçu":mailto:sav@browx.example\r\n'],
    ['CATEGORIES', 'CATEGORIES:colis jamais reçu\r\n'],
    ['UID porteur de mots', 'UID:colis jamais reçu rappelez-moi\r\n'],
    ['ORGANIZER sans mailto', 'ORGANIZER:colis jamais reçu\r\n'],
    ['ligne illisible', 'colis jamais reçu rappelez-moi\r\n'],
    ['VTODO', 'END:VEVENT\r\nBEGIN:VTODO\r\nSUMMARY:Rembourser ma commande 15432\r\nEND:VTODO\r\nBEGIN:VEVENT\r\nSUMMARY:Réunion\r\n'],
    ['nom de propriété en minuscules (x-alt-desc)', `x-alt-desc:<p>${QI}</p>\r\n`],
  ];
  for (const [nom, lignes] of cas) it(`demande dans ${nom} : piece_jointe_inattendue, jamais ignorée`, () => equipe(avecLignes(lignes), nom));
  it('partie HTML question hors de l\'alternative, ou dans l\'alternative à côté d\'un text/plain gabarit : piece_jointe_inattendue', () => {
    equipe(fil([alternative(texte('text/plain', G), cal('')), texte('text/html', `<p>${Q}</p>`)], 'multipart/mixed', 'Invitation : Réunion'), 'mixed');
    equipe(fil([texte('text/plain', G), texte('text/html', `<p>${Q}</p>`), cal('')], 'multipart/alternative', 'Invitation : Réunion'), 'alternative');
  });
  it('« ? » écrit seulement dans la partie HTML, à côté d\'un text/plain gabarit, ou dans LOCATION : piece_jointe_inattendue', () => {
    equipe(fil([texte('text/plain', G), texte('text/html', '<p>Réunion annulée ?</p>'), cal('')], 'multipart/alternative', 'Invitation : Réunion'), 'html');
    equipe(avecLignes('LOCATION:Réunion ?\r\n'), 'location');
  });
  it('symboles seuls (« 📦❌💸 ») et « ？ » pleine chasse : piece_jointe_inattendue', () => {
    equipe(fil([texte('text/plain', '📦❌💸'), cal('', '📦❌')], 'multipart/alternative', '📦❌💸'), 'symboles');
    equipe(fil([texte('text/plain', 'Réunion annulée ？'), cal('')], 'multipart/alternative', 'Réunion'), 'pleine chasse');
  });
  it('témoins : forme Google complète (PRODID, VTIMEZONE, ORGANIZER CN = nom de l\'expéditrice, ATTENDEE CN = adresse) et Outlook (X-MICROSOFT-CDO, X-ALT-DESC vide) : ignorées', () => {
    const google = 'PRODID:-//Google Inc//Google Calendar 70.9054//EN\r\nVERSION:2.0\r\nCALSCALE:GREGORIAN\r\n';
    const tz = 'BEGIN:VTIMEZONE\r\nTZID:Europe/Paris\r\nX-LIC-LOCATION:Europe/Paris\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nTZNAME:CET\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n';
    const ev = 'BEGIN:VEVENT\r\nDTSTART;TZID=Europe/Paris:20261118T103000\r\nDTEND;TZID=Europe/Paris:20261118T110000\r\nDTSTAMP:20261116T080000Z\r\n' +
      'ORGANIZER;CN=Organisatrice Fictive:mailto:organisatrice@exemple.test\r\nUID:abc123@google.com\r\n' +
      'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=sav@browx.example;X-NUM-GUESTS=0:mailto:sav@browx.example\r\n' +
      'X-GOOGLE-CONFERENCE:https://visio.exemple.test/abc\r\nCREATED:20261116T080000Z\r\nDESCRIPTION:\r\nLAST-MODIFIED:20261116T080000Z\r\nLOCATION:\r\n' +
      'SEQUENCE:0\r\nSTATUS:CONFIRMED\r\nSUMMARY:Réunion\r\nTRANSP:OPAQUE\r\nEND:VEVENT\r\n';
    const icsGoogle = `BEGIN:VCALENDAR\r\n${google}METHOD:REQUEST\r\n${tz}${ev}END:VCALENDAR\r\n`;
    pure(fil([alternative(texte('text/plain', PLAIN), texte('text/html', HTML), texte('text/calendar', icsGoogle, '; method=REQUEST')), piece('invite.ics', 'application/ics', '1')]), 'Google');
    const outlook = 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nPRODID:Microsoft Exchange Server 2010\r\nVERSION:2.0\r\nBEGIN:VTIMEZONE\r\nTZID:Romance Standard Time\r\n' +
      'BEGIN:STANDARD\r\nDTSTART:16010101T030000\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\nBEGIN:VEVENT\r\n' +
      'ORGANIZER;CN="Organisatrice Fictive":mailto:organisatrice@exemple.test\r\nATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=sav@browx.example:mailto:sav@browx.example\r\n' +
      'DESCRIPTION;LANGUAGE=fr-FR:\\n\r\nUID:040000008200E00074C5B7101A82E008\r\nSUMMARY;LANGUAGE=fr-FR:Réunion\r\nDTSTART;TZID=Romance Standard Time:20261118T103000\r\n' +
      'DTEND;TZID=Romance Standard Time:20261118T110000\r\nCLASS:PUBLIC\r\nPRIORITY:5\r\nDTSTAMP:20261116T080000Z\r\nTRANSP:OPAQUE\r\nSTATUS:CONFIRMED\r\nSEQUENCE:0\r\n' +
      'LOCATION;LANGUAGE=fr-FR:\r\nX-MICROSOFT-CDO-APPT-SEQUENCE:0\r\nX-MICROSOFT-CDO-BUSYSTATUS:TENTATIVE\r\nX-MICROSOFT-CDO-INTENDEDSTATUS:BUSY\r\n' +
      'X-MICROSOFT-CDO-ALLDAYEVENT:FALSE\r\nX-MICROSOFT-CDO-IMPORTANCE:1\r\nX-MICROSOFT-CDO-INSTTYPE:0\r\nX-MICROSOFT-DONOTFORWARDMEETING:FALSE\r\n' +
      'X-MICROSOFT-DISALLOW-COUNTER:FALSE\r\nX-ALT-DESC;FMTTYPE=text/html:<html><body><p>&nbsp\;</p></body></html>\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
    pure(fil([texte('text/plain', PLAIN), texte('text/html', HTML), texte('text/calendar', outlook, '; method=REQUEST')], 'multipart/alternative'), 'Outlook');
  });
  it('CN : un nom inconnu (ni adresse, ni gabarit, ni nom de l\'expéditrice) : piece_jointe_inattendue', () =>
    equipe(avecLignes('ORGANIZER;CN=Camille Autre:mailto:organisatrice@exemple.test\r\n'), 'CN inconnu'));
});

// Lot 12, tranche A (2026-11-17), L1-1 : rejeu de la structure des dossiers 69 et 13 (invitation Google de l'administration de la boutique, motif
// piece_jointe_inattendue). L'hypothèse de la spécification (seuls le « ? » de « Need to make changes to this event? » et le pied de transfert
// bloquent) est FAUSSE : partant du cas pur (texte et ICS réduits au gabarit), chaque élément réel ci-dessous suffit seul à refuser la pureté.
// Admettre les phrases fixes du gabarit Google ne lèverait donc ni le titre libre (SUMMARY), ni la salle (LOCATION), ni le nom d'un invité (CN),
// ni la description de conférence : lever 69 et 13 exige d'ouvrir le gabarit au texte libre (décision de Simon, limite AGENDA-GOOGLE-REEL,
// tasks/todo.md). Aucun code de connectors/gmail.ts n'est changé ; ce test fige le constat et casse si le gabarit change (alors le relire).
describe('lot 12, L1-1 : structure réelle de 69 et 13 (limite AGENDA-GOOGLE-REEL)', () => {
  const BASE = { heure: '10:30', question: '', pied: '', summary: 'Réunion', location: '', cn: 'sav@browx.example', desc: '' };
  const PIED = 'Participer par téléphone\nPlus de numéros de téléphone\nAfficher les informations sur tous les invités\nVotre participation est facultative.\n' +
    'Vous avez reçu cet e-mail, car vous vous êtes abonné aux notifications d\'agenda.\nEn transférant cette invitation, vous risquez d’autoriser tous les destinataires à envoyer une réponse.';
  const invitation = (o: Partial<typeof BASE>) => {
    const c = { ...BASE, ...o };
    const plain = `Invitation\nmercredi 18 nov. 2026 ${c.heure}\n${c.question}\n${c.pied}`.trim();
    const cal = `BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nSUMMARY:${c.summary}\r\nLOCATION:${c.location}\r\nDESCRIPTION:${c.desc}\r\n` +
      `ATTENDEE;CN=${c.cn}:mailto:sav@browx.example\r\nDTSTART:20261118T093000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
    const html = `<div><p>${plain.replace(/\n/g, '</p><p>')}</p></div>`;
    return fil([texte('text/plain', plain), texte('text/html', html), texte('text/calendar', cal, '; method=REQUEST')], 'multipart/alternative', 'Invitation');
  };
  it('témoin de contrôle : texte et ICS réduits au gabarit : invitation pure, aucune action', () => {
    const f = invitation({});
    assert.equal(f.messages[0]!.invitationAgenda, true);
    assert.equal(routerFil(f).route, 'aucune_action');
  });
  const facteurs: [string, Partial<typeof BASE>][] = [
    ['« Need to make changes to this event? » (« ? » du gabarit Google)', { question: 'Need to make changes to this event?' }],
    ['heure au format Google « 1:30am – 2am » (jeton « 30am »)', { heure: '1:30am – 2am' }],
    ['pied Google fixe (téléphone, participation facultative, notifications, transfert)', { pied: PIED }],
    ['SUMMARY = titre libre (noms des participants)', { summary: 'Admin Brow.X Professionnel Camille Durand and Alex Martin' }],
    ['LOCATION = salle libre', { location: 'Salle d’audience centrale - Paris' }],
    ['ATTENDEE CN = nom d\'un invité', { cn: 'Alex Martin' }],
    ['DESCRIPTION de conférence Meet', { desc: 'Camille Durand is a Google Meet web conference.' }],
  ];
  for (const [nom, o] of facteurs) {
    it(`un seul élément réel suffit à refuser la pureté : ${nom}`, () => {
      const f = invitation(o);
      assert.notEqual(f.messages[0]!.invitationAgenda, true, nom);
      const s = routerFil(f);
      assert.notEqual(s.route, 'aucune_action', nom);
      assert.equal(s.motif, 'piece_jointe_inattendue', nom);
    });
  }
});
