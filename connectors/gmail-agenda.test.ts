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
const PLAIN = 'Invitation : Point mensuel\nmercredi 18 nov. 2026, 10:30 – 11:00\nRejoindre la visioconférence : https://visio.exemple.test/abc\nParticipants : organisatrice@exemple.test';
const HTML = `<div><p>${PLAIN.replace(/\n/g, '</p><p>')}</p></div>`;
const ics = (methode: 'REQUEST' | 'CANCEL') =>
  `BEGIN:VCALENDAR\r\nMETHOD:${methode}\r\nBEGIN:VEVENT\r\nSUMMARY:Point mensuel\r\nDTSTART:20261118T093000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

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
function fil(racine: Partie[], racineMime = 'multipart/mixed', objet = 'Invitation : Point mensuel') {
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
