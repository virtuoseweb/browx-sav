// Lot L12 : « jamais deux réponses » au niveau du DOSSIER (tous ses fils, dossiers_fils), jamais au niveau de l'empreinte du demandeur (deux
// commandes = deux dossiers = deux réponses, Simon, 2026-11-11). Sondes de la revue finale (scratchpad/rfm) devenues tests : une cliente écrit
// deux fois sur la même commande, fil A (envoi automatique `planifie`) et fil B (`doublon_rattache`, même dossier). Vrais dépôts, vraie base
// jetable (SAV_TEST_DATABASE_URL), vrai module d'écriture ; seuls Gmail et Shopify sont simulés (aucun appel réel). Sans la variable : ignoré.
// `createdb l12_x`, `DATABASE_URL=… node store/migrer.ts`, puis SAV_TEST_DATABASE_URL=postgres://<role>@localhost:5432/l12_x node --test jobs/jamais-deux-reponses.test.ts.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir, hacherDemandeur } = await import('../store/db.ts');
const { decoderFil, decoderMessage } = await import('../connectors/gmail.ts');
const { LIGNE_MANUEL, empreinteTexte } = await import('../connectors/gmail-brouillons.ts');
const { nouveauMessageId } = await import('../connectors/gmail-adresses.ts');
const { preparerEnvoiManuel, depotEnvoiManuelReel } = await import('../application/lib/envoi-manuel.ts');
const { controlerRelance, depotRelanceReel } = await import('../application/lib/relance-fil.ts');
const { apercuDe } = await import('../application/lib/campagnes.ts');
const { lireApercu, CRITERES_VIDES } = await import('../store/campagnes.ts');
const { lireBlocagesRelance, reponseEnCoursAutreFil } = await import('../store/relance-fil.ts');
const { requeteReserverEnvoiManuel, requeteLierBrouillonManuel } = await import('../store/envois-manuels.ts');
const { motifRefusRelance } = await import('./relance-fil.ts');
const { creerEcriture, depotReel, depotManuelReel } = await import('./actions.ts');
const { executerPassage, stockageReel } = await import('./passage.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const A = 'aaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbb', C = 'cccccccccccccccc';
const TEXTE = 'Bonjour,\nNous revenons vers vous pour votre retour.';
const HORLOGE = new Date('2026-11-12T13:00:00Z'); // jeudi 14 h, heure de Paris : dans la fenêtre d'envoi
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const msgClient = (id: string, quand: string, objet: string, texte: string) => ({
  id, labelIds: ['INBOX'], internalDate: String(Date.parse(quand)),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Cliente <${CLIENTE}>` }, { name: 'To', value: BOITE }, { name: 'Subject', value: objet }, { name: 'Message-ID', value: `<${id}@exemple.test>` }], body: { data: b64(texte) } },
});

describe('jamais deux réponses au niveau du dossier (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  let H: string;
  let filsGmail: Record<string, any>;
  let brouillons: Record<string, any>;
  let envois: { fil: string; destinataire: string }[];

  before(async () => {
    base = ouvrir(URL_BASE!);
    H = hacherDemandeur(CLIENTE)!;
  });
  after(async () => {
    await base?.fermer();
  });

  beforeEach(async () => {
    filsGmail = {
      [A]: decoderFil({ id: A, historyId: '1', messages: [msgClient('a1', '2026-11-12T08:00:00Z', 'Commande 15400', 'Bonjour, je veux retourner ma commande #15400, comment faire ?')] }),
      [B]: decoderFil({ id: B, historyId: '1', messages: [msgClient('b1', '2026-11-12T08:20:00Z', 'Retour 15400', 'Je relance : comment retourner la commande #15400 ?')] }),
      [C]: decoderFil({ id: C, historyId: '1', messages: [msgClient('c1', '2026-11-12T08:30:00Z', 'Commande 15401', 'Et pour ma commande #15401, comment la retourner ?')] }),
    };
    brouillons = {};
    envois = [];
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles restart identity cascade`;
    await base.sql`insert into parametres (cle, valeur) values ('envoi_manuel_actif', 'oui'), ('envoi_actif', 'oui'), ('mode_flux_2', 'envoi')`;
  });

  // Le décor de la revue : un dossier (#15400), A et B ; A porte une décision T3 et son envoi automatique `planifie` (décidé il y a une heure).
  async function decor(o: { autoA?: 'planifie' | 'prevu' | 'ambigu' | null } = {}) {
    const sql = base.sql;
    const [p] = await sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const [d] = await sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15400') returning id`;
    await sql`insert into fils (id, etat, dernier_message) values (${A}, 'AUTO', 'a1'), (${B}, 'NOUVEAU', 'b1')`;
    await sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${A}), (${d!.id}, ${B})`;
    const [da] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${A}, 'a1', 'v', 'flux_2', 'flux_2', '[]'::jsonb, 'retractation', 'x', false, 'T3', ${d!.id}, ${H}, now() - interval '1 hour') returning id`;
    await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${B}, 'b1', 'v', 'aucune_action', 'aucune_action', '[]'::jsonb, 'doublon_rattache', 'R4, R11 e (Simon, 2026-11-11)', false, ${d!.id}, ${H}, now() - interval '59 minutes')`;
    const statut = o.autoA === undefined ? 'planifie' : o.autoA;
    if (statut !== null) {
      await sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot)
        values (${p!.id}, ${da!.id}, ${d!.id}, ${A}, 'a1', 'T3', 'x', '<auto-a@boite.test>', ${statut}, ${H}, '#15400', '2026-11-12T10:00:00Z')`;
    }
    return { passageId: p!.id as number, dossierId: d!.id as number };
  }

  const outilsApp = () => ({
    boite: BOITE,
    async lireFil(id: string) { return { etat: 'ok' as const, valeur: filsGmail[id] }; },
    async creerBrouillon(q: any) {
      const b = decoderMessage({ id: `d-${q.filId}`, labelIds: ['DRAFT'], internalDate: String(HORLOGE.getTime()),
        payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Re: retour' }], body: { data: b64(`${LIGNE_MANUEL}\n${q.texte}`) } } });
      (b as any).threadId = q.filId;
      brouillons[`d-${q.filId}`] = b;
      return { id: `d-${q.filId}`, threadId: q.filId };
    },
    async supprimerBrouillon() { return 'supprime' as const; },
  });

  // Une ligne manuelle `planifie` écrite directement (deux onglets en même temps, ou ligne antérieure au lot L12) : la dernière barrière est le passage.
  async function manuelDirect(filId: string, messageGmail: string, dossierId: number) {
    const empreinte = empreinteTexte(TEXTE);
    const [r] = await requeteReserverEnvoiManuel(base.db, { filId, dossierId, auteur: 'equipe@browx.test', messageGmail, demandeurHache: H, empreinte, messageId: nouveauMessageId(BOITE), campagneId: null });
    await outilsApp().creerBrouillon({ filId, texte: TEXTE });
    await requeteLierBrouillonManuel(base.db, r!.id, `d-${filId}`);
    return r!.id;
  }

  function ecriture(passageId: number) {
    return creerEcriture({
      depot: depotReel(base.db, passageId, 'v'), boite: BOITE, plafond: 60, passageMode: 'envoi', journal: () => {},
      manuel: { depot: depotManuelReel(base.db, passageId, 'v'), outils: { async lireBrouillon(id: string) { return brouillons[id] ?? null; }, async supprimerBrouillon() { return 'supprime' as const; } } },
      outils: {
        async lireFil(id: string) { return filsGmail[id]; },
        async envoyer(q: any) {
          envois.push({ fil: q.filId, destinataire: q.destinataire });
          const f = filsGmail[q.filId];
          f.messages.push({ ...f.messages[0], id: `env${envois.length}`, labelIds: ['SENT'], de: { nom: '', adresse: BOITE }, entetes: { 'message-id': q.messageId }, date: Date.now() });
          return { id: `env${envois.length}`, threadId: q.filId };
        },
        async commandeShopify() { return null; },
        async suivi() { return null; }, // suivi Futurlog relu à l'exécution (T10 à T12) : commande absente, toute ligne T10 à T12 serait annulée (etat_change)
        async creerTicket() { throw new Error('aucun ticket attendu'); },
        horloge: () => HORLOGE,
        async attendre() {},
      },
    });
  }
  async function passage(passageId: number) {
    const e = ecriture(passageId);
    await e.reconcilier();
    await e.traiterManuels();
    await e.executerDus();
    return e.comptes;
  }
  const exceptions = async () => (await base.sql`select fil_id, motif from decisions where route = 'exception' order by id`).map((r) => `${r.fil_id}:${r.motif}`);

  it('application : refusé sur B (réponse en cours sur un autre fil du dossier) ; sur A, la réponse de l\'équipe remplace l\'envoi automatique encore planifié (REPONSE-REMPLACEE-1223)', async () => {
    const { dossierId } = await decor();
    const depot = depotEnvoiManuelReel(base.db);
    const q = (filId: string) => ({ auteur: 'equipe@browx.test', dossierId, filId, texte: TEXTE, maintenant: HORLOGE });
    assert.deepEqual(await preparerEnvoiManuel(depot, outilsApp(), q(B)), { issue: 'refus', code: 'reponse_en_cours_autre_fil', detail: null });
    assert.equal((await base.sql`select count(*)::int as n from envois_manuels`)[0]!.n, 0, 'aucune intention écrite');
    assert.equal((await preparerEnvoiManuel(depot, outilsApp(), q(A))).issue, 'accepte');
    assert.deepEqual((await base.sql`select fil_id, statut, detail from envois`).map((r) => `${r.fil_id}:${r.statut}:${r.detail}`), [`${A}:annule:remplace_equipe`]);
    // Une seule réponse en route pour le dossier : B reste refusé, un second message sur A aussi.
    assert.deepEqual(await preparerEnvoiManuel(depot, outilsApp(), q(B)), { issue: 'refus', code: 'reponse_en_cours_autre_fil', detail: null });
    assert.equal((await base.sql`select count(*)::int as n from envois_manuels`)[0]!.n, 1);
  });

  it('application : sur A, un envoi automatique déjà pris par un passage (`prevu`) n\'est jamais remplacé', async () => {
    const { dossierId } = await decor();
    await base.sql`update envois set statut = 'prevu' where fil_id = ${A}`;
    const q = { auteur: 'equipe@browx.test', dossierId, filId: A, texte: TEXTE, maintenant: HORLOGE };
    assert.deepEqual(await preparerEnvoiManuel(depotEnvoiManuelReel(base.db), outilsApp(), q), { issue: 'refus', code: 'reponse_automatique_en_attente', detail: null });
    assert.deepEqual((await base.sql`select statut from envois`).map((r) => r.statut), ['prevu']);
  });

  it('passage : manuel sur B (écrit avant la garde) et automatique `planifie` sur A : le geste humain part, l\'automatique est annulé avec exception, une seule réponse', async () => {
    const { passageId, dossierId } = await decor();
    await manuelDirect(B, 'b1', dossierId);
    const comptes = await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [B], `une seule réponse à la cliente (comptes ${JSON.stringify(comptes)})`);
    assert.deepEqual((await base.sql`select fil_id, statut from envois`).map((r) => `${r.fil_id}:${r.statut}`), [`${A}:annule`]);
    assert.deepEqual((await base.sql`select fil_id, statut from envois_manuels`).map((r) => `${r.fil_id}:${r.statut}`), [`${B}:envoye`]);
    assert.deepEqual(await exceptions(), [`${A}:envoi_annule_reponse_deja_partie_autre_fil`]);
  });

  it('passage : manuel `planifie` sur B qui attend (envoi manuel coupé) : l\'automatique de A est annulé avec exception, jamais envoyé', async () => {
    const { passageId, dossierId } = await decor();
    await manuelDirect(B, 'b1', dossierId);
    // Lot L15 : l'âge minimal et la fenêtre ne retardent plus un message de l'équipe ; c'est l'envoi manuel coupé qui le fait attendre. L'automatique de A ne part pas pour autant.
    await base.sql`update parametres set valeur = 'non' where cle = 'envoi_manuel_actif'`;
    await passage(passageId);
    assert.deepEqual(envois, []);
    assert.deepEqual((await base.sql`select statut from envois`).map((r) => r.statut), ['annule']);
    assert.deepEqual((await base.sql`select statut from envois_manuels`).map((r) => r.statut), ['planifie']);
    assert.deepEqual(await exceptions(), [`${A}:envoi_annule_reponse_en_cours_autre_fil`]);
  });

  it('passage : réponse de l\'équipe tapée dans Gmail sur B après la décision : l\'automatique de A est annulé avec exception', async () => {
    const { passageId } = await decor();
    const f = filsGmail[B];
    f.messages.push({ ...f.messages[0], id: 'equipe1', labelIds: ['SENT'], de: { nom: 'Équipe', adresse: BOITE }, entetes: { 'message-id': '<equipe1@boite.test>' }, date: Date.now() });
    await passage(passageId);
    assert.deepEqual(envois, []);
    assert.deepEqual(await exceptions(), [`${A}:envoi_annule_reponse_deja_partie_autre_fil`]);
  });

  it('passage : manuel sur B et automatique de A `ambigu` (peut-être parti) : le manuel est annulé avec exception, rien ne part', async () => {
    const { passageId, dossierId } = await decor({ autoA: 'ambigu' });
    await manuelDirect(B, 'b1', dossierId);
    await ecriture(passageId).traiterManuels();
    assert.deepEqual(envois, []);
    assert.deepEqual((await base.sql`select statut, detail from envois_manuels`).map((r) => `${r.statut}:${r.detail}`), ['annule:reponse_auto_autre_fil']);
    assert.deepEqual(await exceptions(), [`${B}:manuel_reponse_auto_autre_fil`]);
  });

  it('passage : deux manuels `planifie` sur A et B du même dossier (deux onglets) : le plus ancien part, l\'autre est annulé avec exception', async () => {
    const { passageId, dossierId } = await decor({ autoA: null });
    await manuelDirect(A, 'a1', dossierId);
    await manuelDirect(B, 'b1', dossierId);
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [A]);
    assert.deepEqual((await base.sql`select fil_id, statut from envois_manuels order by id`).map((r) => `${r.fil_id}:${r.statut}`), [`${A}:envoye`, `${B}:annule`]);
    assert.deepEqual(await exceptions(), [`${B}:manuel_reponse_deja_partie_autre_fil`]);
  });

  it('campagne : la cible B (dernière décision du dossier) est exclue, nommée ; aucune cible', async () => {
    const { dossierId } = await decor();
    const a = apercuDe(await lireApercu(base.db, CRITERES_VIDES, HORLOGE));
    assert.deepEqual(a.lignes.map((l) => ({ dossier: l.dossierId, fil: l.filId, exclusion: l.exclusion })), [{ dossier: dossierId, fil: B, exclusion: 'reponse_en_cours_autre_fil' }]);
    assert.deepEqual(a.cibles, []);
  });

  it('relance du flux : refusée sur B (application et garde du passage `fil`), la même règle', async () => {
    const { dossierId } = await decor();
    const r = await controlerRelance(depotRelanceReel(base.db), { boite: BOITE, lireFil: async (id: string) => ({ etat: 'ok' as const, valeur: filsGmail[id] }) },
      { role: 'admin', confirme: true, dossierId, filId: B });
    assert.deepEqual(r, { ok: false, code: 'reponse_en_cours_autre_fil', detail: null });
    // Garde du passage `fil` (jobs/passage.ts, preparer) : stockageReel.blocagesRelance = lireBlocagesRelance, puis motifRefusRelance.
    assert.equal(motifRefusRelance(await lireBlocagesRelance(base.db, B), false), 'reponse_en_cours_autre_fil');
    assert.equal(motifRefusRelance(await lireBlocagesRelance(base.db, A), false), 'envoi_automatique_en_attente');
  });

  it('passage `fil` sur B (relance du dossier, campagne `relance`) : vrai executerPassage, stockage réel ; refus nommé, aucune décision nouvelle', async () => {
    const { passageId } = await decor();
    const classe = {
      ok: true as const, modele: 'faux', usage: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
      sortie: { intention: 'retractation', sousType: null, numero: '15400', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: ['retourner la commande #15400'], raisonSociale: null },
    };
    const sources = {
      listerFils: async () => { throw new Error('aucune liste au passage fil'); },
      lireFil: async (id: string) => filsGmail[id],
      lireExpeditions: async () => [], commandeParNom: async () => null, commandesDuClient: async () => [],
      classifierA: async () => classe, classifierB: async () => classe,
    } as any;
    const avant = (await base.sql`select count(*)::int as n from decisions where fil_id = ${B}`)[0]!.n;
    const bilan = await executerPassage(sources, stockageReel(base.db), {
      boite: BOITE, maintenant: HORLOGE, curseur: null, passageId, passage: null, versionRouteur: 'v', fil: B, journal: () => {},
    });
    assert.equal(bilan.comptes.relance_refusee_reponse_en_cours_autre_fil, 1, JSON.stringify(bilan.comptes));
    assert.equal((await base.sql`select count(*)::int as n from decisions where fil_id = ${B}`)[0]!.n, avant, 'aucune décision nouvelle pour B');
  });

  it('deux commandes, deux dossiers, même cliente : deux réponses permises (la portée est le dossier, jamais le demandeur)', async () => {
    const { passageId } = await decor({});
    await base.sql`delete from dossiers_fils where fil_id = ${B}`;
    const [d2] = await base.sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15401') returning id`;
    await base.sql`insert into fils (id, etat, dernier_message) values (${C}, 'NOUVEAU', 'c1')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d2!.id}, ${C})`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${passageId}, ${C}, 'c1', 'v', 'aucune_action', 'aucune_action', '[]'::jsonb, 'retractation', 'x', false, ${d2!.id}, ${H}, now() - interval '50 minutes')`;
    assert.equal(motifRefusRelance(await lireBlocagesRelance(base.db, C), false), null, 'l\'envoi automatique de l\'autre dossier ne bloque pas C');
    const r = await preparerEnvoiManuel(depotEnvoiManuelReel(base.db), outilsApp(), { auteur: 'equipe@browx.test', dossierId: d2!.id, filId: C, texte: TEXTE, maintenant: HORLOGE });
    assert.equal(r.issue, 'accepte', JSON.stringify(r));
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil).sort(), [A, C], 'une réponse par dossier');
    assert.deepEqual(await exceptions(), []);
  });
  // --- Revue L12, P1 : une réponse déjà PARTIE sur un fil frère, après le message de la cliente auquel on répond (règle de controlerFilManuel
  // portée au dossier). Ancre : la date du message de la cliente, jamais la création de la ligne ni l'instant de la décision.
  async function autoAParti(passageId: number, dossierId: number, quand: string) {
    const [da] = await base.sql`select id from decisions where fil_id = ${A}`;
    await base.sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot, envoye_le, gmail_message_id)
      values (${passageId}, ${da!.id}, ${dossierId}, ${A}, 'a1', 'T3', 'x', '<auto-a@boite.test>', 'envoye', ${H}, '#15400', '2026-11-12T10:00:00Z', ${quand}, 'enva')`;
    const f = filsGmail[A];
    f.messages.push({ ...f.messages[0], id: 'enva', labelIds: ['SENT'], de: { nom: '', adresse: BOITE }, entetes: { 'message-id': '<auto-a@boite.test>' }, date: Date.parse(quand) });
  }

  it('P1 application : l\'automatique de A est parti à 11 h, après le message de B (8 h 20) : le message manuel sur B est refusé, nommé', async () => {
    const { passageId, dossierId } = await decor({ autoA: null });
    await autoAParti(passageId, dossierId, '2026-11-12T11:00:00Z');
    const r = await preparerEnvoiManuel(depotEnvoiManuelReel(base.db), outilsApp(), { auteur: 'equipe@browx.test', dossierId, filId: B, texte: TEXTE, maintenant: HORLOGE });
    assert.deepEqual(r, { issue: 'refus', code: 'reponse_deja_partie_autre_fil', detail: null });
    assert.equal((await base.sql`select count(*)::int as n from envois_manuels`)[0]!.n, 0, 'aucune intention écrite');
  });

  it('P1 témoin : la cliente récrit sur B à 12 h, après l\'automatique de A : le message manuel sur B est accepté', async () => {
    const { passageId, dossierId } = await decor({ autoA: null });
    await autoAParti(passageId, dossierId, '2026-11-12T11:00:00Z');
    filsGmail[B].messages.push({ ...filsGmail[B].messages[0], id: 'b2', entetes: { ...filsGmail[B].messages[0].entetes, 'message-id': '<b2@exemple.test>' }, date: Date.parse('2026-11-12T12:00:00Z') });
    const r = await preparerEnvoiManuel(depotEnvoiManuelReel(base.db), outilsApp(), { auteur: 'equipe@browx.test', dossierId, filId: B, texte: TEXTE, maintenant: HORLOGE });
    assert.equal(r.issue, 'accepte', JSON.stringify(r));
  });

  it('P1 passage : ligne manuelle sur B créée à 12 h, automatique de A parti à 11 h : le manuel est annulé avec exception, rien ne part', async () => {
    const { passageId, dossierId } = await decor({ autoA: null });
    await autoAParti(passageId, dossierId, '2026-11-12T11:00:00Z');
    const id = await manuelDirect(B, 'b1', dossierId);
    await base.sql`update envois_manuels set cree_le = '2026-11-12T12:00:00Z' where id = ${id}`;
    await ecriture(passageId).traiterManuels();
    assert.deepEqual(envois, []);
    assert.deepEqual((await base.sql`select statut, detail from envois_manuels`).map((r) => `${r.statut}:${r.detail}`), ['annule:reponse_deja_partie_autre_fil']);
    assert.deepEqual(await exceptions(), [`${B}:manuel_reponse_deja_partie_autre_fil`]);
  });

  it('P1 passage : message manuel de B parti à 9 h, avant la décision de A (10 h) mais après le message de A (8 h) : l\'automatique de A est annulé avec exception', async () => {
    const { passageId, dossierId } = await decor();
    await base.sql`update decisions set decide_le = '2026-11-12T10:00:00Z' where fil_id = ${A}`;
    const id = await manuelDirect(B, 'b1', dossierId);
    await base.sql`update envois_manuels set statut = 'envoye', envoye_le = '2026-11-12T09:00:00Z', cree_le = '2026-11-12T08:50:00Z' where id = ${id}`;
    await passage(passageId);
    assert.deepEqual(envois, []);
    assert.deepEqual((await base.sql`select statut from envois`).map((r) => r.statut), ['annule']);
    assert.deepEqual(await exceptions(), [`${A}:envoi_annule_reponse_deja_partie_autre_fil`]);
  });

  // --- Revue L12, P3 : un fil lié à plusieurs dossiers (un ancien dossier clos D1 relie A et B ; A rouvre D2, B rouvre D3) : deux commandes, deux
  // dossiers ouverts, deux réponses permises. Les fils frères sont ceux du dossier concerné, jamais ceux de tous les dossiers du fil.
  async function decorDeuxDossiers(o: { autoB?: boolean } = {}) {
    const sql = base.sql;
    const [p] = await sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const [d1] = await sql`insert into dossiers (demandeur_hache, flux, commande, clos_le, maj_le, ouvert_le) values (${H}, 'flux_2', '#15300', '2026-10-01T00:00:00Z', '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z') returning id`;
    const [d2] = await sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15400') returning id`;
    const [d3] = await sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15600') returning id`;
    await sql`insert into fils (id, etat, dernier_message) values (${A}, 'AUTO', 'a1'), (${B}, 'AUTO', 'b1')`;
    await sql`insert into dossiers_fils (dossier_id, fil_id) values (${d1!.id}, ${A}), (${d1!.id}, ${B}), (${d2!.id}, ${A}), (${d3!.id}, ${B})`;
    const [da] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${A}, 'a1', 'v', 'flux_2', 'flux_2', '[]'::jsonb, 'retractation', 'x', false, 'T3', ${d2!.id}, ${H}, '2026-11-12T10:00:00Z') returning id`;
    const [db2] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${B}, 'b1', 'v', 'flux_2', 'flux_2', '[]'::jsonb, 'retractation', 'x', false, 'T3', ${d3!.id}, ${H}, '2026-11-12T10:00:01Z') returning id`;
    await sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot)
      values (${p!.id}, ${da!.id}, ${d2!.id}, ${A}, 'a1', 'T3', 'x', '<auto-a@boite.test>', 'planifie', ${H}, '#15400', '2026-11-12T10:00:00Z')`;
    if (o.autoB) {
      await sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot)
        values (${p!.id}, ${db2!.id}, ${d3!.id}, ${B}, 'b1', 'T3', 'x', '<auto-b@boite.test>', 'planifie', ${H}, '#15600', '2026-11-12T10:00:01Z')`;
    }
    return { passageId: p!.id as number, d1: d1!.id as number, d2: d2!.id as number, d3: d3!.id as number };
  }

  it('P3 application, page et relance : B dans D3, l\'automatique de A dans D2 (seul D1 clos les relie) : rien ne bloque B', async () => {
    const { d3 } = await decorDeuxDossiers();
    const r = await preparerEnvoiManuel(depotEnvoiManuelReel(base.db), outilsApp(), { auteur: 'equipe@browx.test', dossierId: d3, filId: B, texte: TEXTE, maintenant: HORLOGE });
    assert.equal(r.issue, 'accepte', JSON.stringify(r));
    await base.sql`delete from envois_manuels`;
    // Lecture de la page dossier (même fonction que le refus du serveur) et garde du passage `fil` (dossier courant du fil : non clos d'abord).
    assert.equal(await reponseEnCoursAutreFil(base.db, B, d3), false);
    assert.equal(motifRefusRelance(await lireBlocagesRelance(base.db, B), false), null);
    const rel = await controlerRelance(depotRelanceReel(base.db), { boite: BOITE, lireFil: async (id: string) => ({ etat: 'ok' as const, valeur: filsGmail[id] }) },
      { role: 'admin', confirme: true, dossierId: d3, filId: B });
    assert.deepEqual(rel, { ok: true });
    const a = apercuDe(await lireApercu(base.db, CRITERES_VIDES, HORLOGE));
    assert.equal(a.lignes.find((l) => l.dossierId === d3)?.exclusion, null, JSON.stringify(a.lignes));
  });

  it('P3 passage : automatiques de A (D2) et de B (D3) : deux réponses, aucune exception', async () => {
    const { passageId } = await decorDeuxDossiers({ autoB: true });
    const comptes = await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil).sort(), [A, B], JSON.stringify(comptes));
    assert.deepEqual(await exceptions(), []);
  });

  it('P3 passage : message manuel de B (D3) face à l\'automatique de A `prevu` (D2) : le manuel part', async () => {
    const { passageId, d3 } = await decorDeuxDossiers();
    await base.sql`update envois set statut = 'prevu' where fil_id = ${A}`;
    await manuelDirect(B, 'b1', d3);
    await ecriture(passageId).traiterManuels();
    assert.deepEqual(envois.map((e) => e.fil), [B]);
    assert.deepEqual(await exceptions(), []);
  });
  it('dossier absent des lignes (dossier_id null, décision d\'avant les dossiers) : le dossier courant du fil borne les frères, la garde tient', async () => {
    const { passageId, dossierId } = await decor();
    await base.sql`update envois set dossier_id = null`;
    await base.sql`update decisions set dossier_id = null`;
    const id = await manuelDirect(B, 'b1', dossierId);
    await base.sql`update envois_manuels set dossier_id = null where id = ${id}`;
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [B], 'une seule réponse');
    assert.deepEqual(await exceptions(), [`${A}:envoi_annule_reponse_deja_partie_autre_fil`]);
  });
  it('ligne manuelle sans dossier (dossier_id null) et automatique frère `ambigu` : le dossier courant du fil borne les frères, le manuel est annulé', async () => {
    const { passageId, dossierId } = await decor({ autoA: 'ambigu' });
    const id = await manuelDirect(B, 'b1', dossierId);
    await base.sql`update envois_manuels set dossier_id = null where id = ${id}`;
    await ecriture(passageId).traiterManuels();
    assert.deepEqual(envois, []);
    assert.deepEqual(await exceptions(), [`${B}:manuel_reponse_auto_autre_fil`]);
  });
});
