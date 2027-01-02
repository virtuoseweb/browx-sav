// Fichiers et documents de l'équipe, du clic à l'envoi (DOCUMENTS-EQUIPE-1228), sur une vraie base jetable (SAV_TEST_DATABASE_URL) : le vrai « Répondre » (preparerEnvoiManuel,
// depotEnvoiManuelReel), le vrai passage (creerEcriture, depotManuelReel) et les vrais connecteurs Gmail. Seul le réseau est simulé : un faux Gmail garde le message
// RÉELLEMENT posté, le relit en parties comme drafts.get, et rend ses pièces par attachments.get.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir, hacherDemandeur } = await import('../store/db.ts');
const { getAttachment, getThread, reessais } = await import('../connectors/gmail.ts');
const { lireBrouillon, supprimerBrouillonManuel } = await import('../connectors/gmail-brouillons.ts');
const { envoyerMessage } = await import('../connectors/gmail-envoi.ts');
const { depotEnvoiManuelReel, outilsEnvoiManuelReels, preparerEnvoiManuel } = await import('../application/lib/envoi-manuel.ts');
const { lireAttestation } = await import('../application/lib/attestations.ts');
const { DOCUMENTS_EQUIPE_MAX, ajouterDocumentEquipe, lireDocumentsEquipe, listerDocumentsEquipe, renommerDocumentEquipe, retirerDocumentEquipe } = await import('../store/documents-equipe.ts');
const { DOSSIER_MODELES } = await import('../core/modeles.ts');
const { creerEcriture, depotManuelReel, depotReel } = await import('./actions.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const SQL = readFileSync(new URL('../store/migrations/0108_documents_equipe.sql', import.meta.url), 'utf8');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|DROP TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const [A, B] = ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb'];
const TEXTE = 'Bonjour,\nVoici le document demandé.';
const HORLOGE = new Date('2026-11-12T13:00:00Z');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 0, 255]);
const AUTRE_PNG = new Uint8Array([...PNG, 9]);
const DOCX = new Uint8Array(readFileSync(new URL('../templates/pieces-jointes/attestation-honneur-gls.docx', import.meta.url)));
const TYPE_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ENV = { GOOGLE_REFRESH_TOKEN: 'rt', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's', SAV_MAILBOX: BOITE };

interface Partie { type: string; nom: string | null; contenu: Buffer }
interface Message { filId: string; entetes: { name: string; value: string }[]; parties: Partie[]; parFichier: boolean }
const enTetes = (t: string) => t.split('\r\n').map((l) => ({ name: l.slice(0, l.indexOf(':')), value: l.slice(l.indexOf(':') + 2) }));
const couper = (t: string): [string, string] => { const i = t.indexOf('\r\n\r\n'); return [t.slice(0, i), t.slice(i + 4)]; };
function lireMessage(url: string, init: RequestInit): Message {
  let mime: string;
  let objet: { raw?: string; threadId?: string; message?: { raw?: string; threadId: string } };
  const parFichier = url.includes('/upload/');
  if (parFichier) {
    const frontiere = /^multipart\/related; boundary=(\S+)$/.exec((init.headers as Record<string, string>)['content-type']!)![1]!;
    const [, un, deux] = Buffer.from(init.body as Uint8Array).toString('latin1').split(`--${frontiere}`);
    objet = JSON.parse(couper(un!)[1]);
    mime = couper(deux!)[1];
  } else {
    objet = JSON.parse(String(init.body));
    mime = Buffer.from((objet.message?.raw ?? objet.raw)!, 'base64url').toString('latin1');
  }
  const [tete, corps] = couper(mime);
  const partie = (t: string): Partie => {
    const [h, c] = couper(t);
    return { type: /Content-Type: ([^;\r]+)/.exec(h)![1]!, nom: /filename="([^"]+)"/.exec(h)?.[1] ?? null, contenu: Buffer.from(c, 'base64') };
  };
  const f = /boundary="([^"]+)"/.exec(tete)?.[1];
  const parties = f === undefined ? [partie(mime)] : corps.split(`--${f}`).slice(1, -1).map((p) => partie(p.replace(/^\r\n/, '')));
  return { filId: (objet.message ?? objet).threadId!, entetes: enTetes(tete), parties, parFichier };
}

describe('documents de l\'équipe, du clic à l\'envoi (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  let brouillons: Map<string, Message>;
  let envoyes: Message[];
  let passageId = 0;
  let dossierId = 0;
  const reseau = globalThis.fetch;
  const reessaisAvant = reessais.max;

  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  afterEach(() => { globalThis.fetch = reseau; reessais.max = reessaisAvant; });
  beforeEach(async () => {
    reessais.max = 0;
    brouillons = new Map();
    envoyes = [];
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles, documents_equipe restart identity cascade`;
    await base.sql`insert into parametres (cle, valeur) values ('envoi_manuel_actif', 'oui')`;
    await base.sql`insert into fils (id) values (${A}), (${B})`;
    dossierId = await dossier(A);
    passageId = (await base.sql`insert into passages (mode) values ('envoi') returning id`)[0]!.id as number;
    globalThis.fetch = fauxGmail as typeof fetch;
  });
  async function dossier(filId: string): Promise<number> {
    const [d] = await base.sql`insert into dossiers (demandeur_hache) values (${hacherDemandeur(CLIENTE)!}) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${filId})`;
    return d!.id as number;
  }

  async function fauxGmail(cible: string | URL | Request, init: RequestInit = {}): Promise<Response> {
    const url = String(cible);
    const rendre = (corps: unknown) => new Response(JSON.stringify(corps), { headers: { 'content-type': 'application/json' } });
    if (url === 'https://oauth2.googleapis.com/token') return rendre({ access_token: 'at' });
    assert.match(url, /^https:\/\/gmail\.googleapis\.com\/(?:upload\/)?gmail\/v1\/users\/me\//, url);
    const fil = /\/threads\/([a-z]+)\?/.exec(url)?.[1];
    if (fil !== undefined) return rendre({ id: fil, historyId: '1', messages: [{ id: `c-${fil[0]}`, threadId: fil, labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-12T08:00:00Z')), payload: { mimeType: 'text/plain',
      headers: [{ name: 'From', value: CLIENTE }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Mon produit' }, { name: 'Message-ID', value: `<c-${fil[0]}@exemple.test>` }], body: { data: Buffer.from('Bonjour, comment utiliser le produit ?').toString('base64url') } } }] });
    if (init.method === 'POST' && /\/drafts(\?|$)/.test(url)) {
      const id = `d${brouillons.size + 1}`;
      brouillons.set(id, lireMessage(url, init));
      return rendre({ id, message: { id: `m-${id}`, threadId: brouillons.get(id)!.filId } });
    }
    if (init.method === 'POST' && /\/messages\/send(\?|$)/.test(url)) {
      envoyes.push(lireMessage(url, init));
      return rendre({ id: `g${envoyes.length}`, threadId: envoyes.at(-1)!.filId });
    }
    const id = /\/drafts\/(d\d+)/.exec(url)?.[1];
    if (id !== undefined) {
      if (init.method === 'DELETE') return brouillons.delete(id), new Response(null, { status: 204 });
      const m = brouillons.get(id);
      return m === undefined ? new Response('{}', { status: 404 }) : rendre({ id, message: { id: `m-${id}`, threadId: m.filId, labelIds: ['DRAFT'], payload: { mimeType: 'multipart/mixed', headers: m.entetes,
        parts: m.parties.map((p, i) => ({ partId: String(i), mimeType: p.type, ...(p.nom === null ? { body: { data: p.contenu.toString('base64url') } }
          : { filename: p.nom, headers: [{ name: 'Content-Disposition', value: `attachment; filename="${p.nom}"` }], body: { size: p.contenu.length, attachmentId: `a${i}` } }) })) } } });
    }
    const piece = /\/messages\/m-(d\d+)\/attachments\/a(\d+)$/.exec(url);
    if (piece !== null) { const c = brouillons.get(piece[1]!)!.parties[Number(piece[2])]!.contenu; return rendre({ size: c.length, data: c.toString('base64url') }); }
    throw new Error(`appel inattendu : ${init.method ?? 'GET'} ${url}`);
  }

  const repondre = (p: Partial<Parameters<typeof preparerEnvoiManuel>[2]> = {}) => preparerEnvoiManuel(depotEnvoiManuelReel(base.db),
    { ...outilsEnvoiManuelReels(ENV)!, attestationPdf: (cle) => lireAttestation(cle, DOSSIER_MODELES) }, { auteur: 'equipe@browx.test', dossierId, filId: A, texte: TEXTE, maintenant: HORLOGE, ...p });
  async function passer(): Promise<Record<string, number>> {
    const c = { token: 'at', boite: BOITE };
    const e = creerEcriture({
      depot: depotReel(base.db, passageId, 'v'), boite: BOITE, plafond: 60, passageMode: 'envoi', journal: () => {},
      manuel: { depot: depotManuelReel(base.db, passageId, 'v'), outils: { lireBrouillon: (id) => lireBrouillon(c, id), supprimerBrouillon: (id, em) => supprimerBrouillonManuel(c, id, em), lirePiece: (m, a, max) => getAttachment('at', m, a, max) } },
      outils: {
        lireFil: (id) => getThread('at', id), envoyer: (d) => envoyerMessage(c, d), commandeShopify: async () => null, suivi: async () => null,
        creerTicket: async () => { throw new Error('aucun ticket attendu'); }, horloge: () => HORLOGE, attendre: async () => {},
      },
    });
    await e.traiterManuels();
    return e.comptes as Record<string, number>;
  }
  const lignes = async () => (await base.sql`select fil_id, statut, detail from envois_manuels order by id`).map((l) => [l.fil_id, l.statut, l.detail]);
  const jointes = (m: Message) => m.parties.filter((p) => p.nom !== null).map((p) => [p.nom, p.type, p.contenu]);

  it('fichiers libres joints, puis passage : partis à l\'octet près, avec leur nom et leur vrai type ; en base, ni nom ni octets', async () => {
    assert.equal((await repondre({ fichiers: [{ nom: 'Photo été.png', contenu: PNG }, { nom: 'Formulaire.docx', contenu: DOCX }] })).issue, 'accepte');
    const garde = await base.sql`select * from envois_manuels_pieces order by taille`;
    assert.deepEqual(garde.map((l) => [Object.keys(l), l.type, l.taille]), [[['envoi_manuel_id', 'sha256', 'type', 'taille'], 'image/png', PNG.length], [['envoi_manuel_id', 'sha256', 'type', 'taille'], TYPE_DOCX, DOCX.length]]);
    await passer();
    assert.deepEqual(await lignes(), [[A, 'envoye', null]]);
    assert.deepEqual(jointes(envoyes[0]!), [['Photo-ete.png', 'image/png', Buffer.from(PNG)], ['Formulaire.docx', TYPE_DOCX, Buffer.from(DOCX)]]);
    assert.ok(envoyes[0]!.entetes.some((h) => h.name === 'To' && h.value === CLIENTE));
  });

  it('pièce ajoutée à la main dans Gmail : refusée, avec ou sans fichier choisi par l\'équipe', async () => {
    for (const fichiers of [[{ nom: 'photo.png', contenu: PNG }], []]) {
      await base.sql`truncate envois_manuels cascade`;
      brouillons.clear();
      assert.equal((await repondre({ fichiers })).issue, 'accepte');
      brouillons.get('d1')!.parties.push({ type: 'image/png', nom: 'photo.png', contenu: Buffer.from(AUTRE_PNG) });
      await passer();
      assert.deepEqual(await lignes(), [[A, 'annule', 'brouillon_piece_inconnue']]);
    }
    assert.equal(envoyes.length, 0);
  });

  it('l\'empreinte vaut pour sa réponse seule : le fichier d\'une autre cliente glissé dans le brouillon est refusé', async () => {
    const autre = await dossier(B);
    assert.equal((await repondre({ fichiers: [{ nom: 'a.png', contenu: PNG }] })).issue, 'accepte');
    assert.equal((await repondre({ dossierId: autre, filId: B, fichiers: [{ nom: 'b.png', contenu: AUTRE_PNG }] })).issue, 'accepte');
    brouillons.get('d1')!.parties.push({ type: 'image/png', nom: 'b.png', contenu: Buffer.from(AUTRE_PNG) });
    await passer();
    assert.deepEqual(await lignes(), [[A, 'annule', 'brouillon_piece_inconnue'], [B, 'envoye', null]]);
  });

  it('document de la liste retiré après le clic : la réponse part quand même avec lui ; retiré avant le clic : refus dit', async () => {
    const r = await ajouterDocumentEquipe(base.db, { titre: ' Notice  été ', nom: 'x.png', contenu: PNG, auteur: 'equipe@browx.test' });
    assert.ok(r.ok);
    assert.equal((await repondre({ documentsEquipe: [r.id] })).issue, 'accepte');
    assert.deepEqual(await retirerDocumentEquipe(base.db, r.id), { ok: true, id: r.id });
    await passer();
    assert.deepEqual(jointes(envoyes[0]!), [['Notice-ete.png', 'image/png', Buffer.from(PNG)]]);
    await base.sql`truncate envois_manuels cascade`;
    assert.deepEqual(await repondre({ documentsEquipe: [r.id] }), { issue: 'refus', code: 'document_retire', detail: null });
    assert.deepEqual(await lignes(), []);
  });

  it('guide PURE K : 3,4 Mo, brouillon puis envoi par l\'adresse des gros fichiers, dans la bonne conversation, à l\'octet près', async () => {
    assert.equal((await repondre({ attestations: ['guide_pure_k'] })).issue, 'accepte');
    assert.equal(brouillons.get('d1')!.parFichier, true);
    await passer();
    assert.deepEqual([envoyes[0]!.parFichier, envoyes[0]!.filId], [true, A]);
    assert.deepEqual(jointes(envoyes[0]!), [['guide-pure-k.pdf', 'application/pdf', readFileSync(new URL('../templates/pieces-jointes/guide-pure-k.pdf', import.meta.url))]]);
  });

  it('migration pas encore passée : une réponse sans fichier part, un fichier est refusé sans toucher à la réponse automatique qui attend', async () => {
    const ANNULER = new Error('annuler');
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache)
      values (${passageId}, ${A}, 'c-a', 'v', 'flux_2', 'flux_2', '[]'::jsonb, 'm', 'r', false, 'T3', ${dossierId}, ${hacherDemandeur(CLIENTE)!})`;
    await base.sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache)
      select ${passageId}, id, ${dossierId}, ${A}, 'c-a', 'T3', 'x', '<auto@boite.test>', 'planifie', demandeur_hache from decisions`;
    await assert.rejects(base.db.transaction(async (tx) => {
      const d = depotEnvoiManuelReel(tx as never);
      await tx.execute(RETOUR[0]!);
      await tx.execute(RETOUR[1]!);
      const outils = outilsEnvoiManuelReels(ENV)!;
      const q = { auteur: 'equipe@browx.test', dossierId, filId: A, texte: TEXTE, maintenant: HORLOGE };
      assert.deepEqual(await preparerEnvoiManuel(d, outils, { ...q, fichiers: [{ nom: 'a.png', contenu: PNG }] }), { issue: 'refus', code: 'fichiers_pas_prets', detail: null });
      assert.deepEqual([...await tx.execute('select statut from envois')].map((l) => l.statut), ['planifie']);
      assert.equal((await preparerEnvoiManuel(d, outils, q)).issue, 'accepte');
      throw ANNULER;
    }), (e) => e === ANNULER);
  });

  it('liste de l\'équipe : ajout contrôlé, renommage, plafond ; contraintes de la base', async () => {
    const ajouter = (titre: string, nom = 'a.png', contenu = PNG) => ajouterDocumentEquipe(base.db, { titre, nom, contenu, auteur: 'equipe@browx.test' });
    assert.deepEqual(await ajouter('x', 'a.exe'), { ok: false, code: 'fichier_type_refuse' });
    assert.deepEqual(await ajouter('  '), { ok: false, code: 'titre_invalide' });
    const r = await ajouter('Zèbre');
    assert.ok(r.ok && (await ajouter('abeille')).ok);
    const l = await listerDocumentsEquipe(base.db);
    assert.deepEqual(l.map((d) => [d.titre, d.taille, d.ajoutePar, 'contenu' in d]), [['abeille', PNG.length, 'equipe@browx.test', false], ['Zèbre', PNG.length, 'equipe@browx.test', false]]);
    assert.deepEqual(await renommerDocumentEquipe(base.db, r.id, 'Notice'), { ok: true, id: r.id });
    assert.deepEqual(await renommerDocumentEquipe(base.db, 999, 'Notice'), { ok: false, code: 'introuvable' });
    const [lu] = (await lireDocumentsEquipe(base.db, [r.id]))!;
    assert.deepEqual([lu!.titre, Buffer.from(lu!.contenu)], ['Notice', Buffer.from(PNG)]);
    await base.sql`insert into documents_equipe (titre, type, taille, contenu, ajoute_par) select 'd' || n, 'text/plain', 1, 'a'::bytea, 'x' from generate_series(1, ${DOCUMENTS_EQUIPE_MAX - 2}::int) n`;
    assert.deepEqual(await ajouter('de trop'), { ok: false, code: 'liste_pleine' });
    await assert.rejects(base.sql`insert into documents_equipe (titre, type, taille, contenu, ajoute_par) values ('t', 'text/plain', 2, 'a'::bytea, 'x')`, /documents_equipe_taille/);
    await assert.rejects(base.sql`insert into envois_manuels_pieces values (999, ${'a'.repeat(64)}, 'text/plain', 1)`, /foreign key/);
  });
});
