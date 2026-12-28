// FACTURE-1201 (décision n° 20 de Simon, 2026-12-01) : geste « tva », orderUpdate du SEUL attribut `vat_number`. Vrai module d'écriture (creerEcriture), vrais dépôts
// (depotReel, depotGestesReel) sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) ; seuls Gmail, Futurlog et Shopify sont des doublures qui notent
// chaque appel (aucun appel réel). N° de TVA fictif FR32123456789 (clé valide, SIREN fictif 123456789). Prouve : relecture avant l'appel (jamais Futurlog), intention
// avant l'appel, UN appel, réponse T170 seulement après l'écriture, aucune écriture hors passage en envoi, n° différent : l'équipe, identique : réponse sans écriture,
// issue inconnue réglée par la relecture, jamais rejouée, la valeur n'est dans aucune table ni message.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({ resolve: (specifier, context, next) => specifier === 'server-only' ? { url: 'data:text/javascript,export {}', shortCircuit: true } : next(specifier, context) });
process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir, hacherDemandeur } = await import('../store/db.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { creerEcriture, depotReel, depotGestesReel } = await import('./actions.ts');
const { creerGeste, confirmerGeste } = await import('../store/gestes.ts');

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const FIL = 'f0000000000000a1';
const HORLOGE = new Date('2026-11-19T13:00:00Z'); // jeudi 14 h, heure de Paris : dans la fenêtre d'envoi
const MYRIAM = 'myriam@exemple.test';
const TVA = 'FR32123456789';
const TEXTE = `Bonjour, pouvez-vous ajouter mon numéro de TVA ${TVA} à la facture de la commande #15432 ? Merci, Camille`;
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const msgClient = (id: string, quand: string, texte: string) => ({
  id, labelIds: ['INBOX'], internalDate: String(Date.parse(quand)),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Cliente <${CLIENTE}>` }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Commande 15432' }, { name: 'Message-ID', value: `<${id}@exemple.test>` }], body: { data: b64(texte) } },
});
const OUVERT = { geste_tva: 'confirme', envoi_manuel_actif: 'oui', preuve_orderupdate_tva: 'oui' };

describe('geste tva : orderUpdate du vat_number (FACTURE-1201) sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: ReturnType<typeof ouvrir>;
  let H: string;
  let appels: string[];
  let fil: any;
  let commande: any;
  let passageId: number;
  let dossierId: number;
  let decisionId: number;
  let messages: { message: string; destinataire: string }[];
  let demandesTva: any[];
  let tvaIssue: (d: any) => Promise<any>;
  let vuAvantAppel: unknown;

  before(async () => { base = ouvrir(URL_BASE!); H = hacherDemandeur(CLIENTE)!; });
  after(async () => { await base?.fermer(); });

  beforeEach(async () => {
    await base.sql`truncate gestes, tickets, envois, etapes_conversation, conversations, intentions_action, decisions, dossiers_fils, dossiers, fils, passages, parametres restart identity cascade`;
    appels = [];
    messages = [];
    demandesTva = [];
    vuAvantAppel = null;
    fil = decoderFil({ id: FIL, historyId: '1', messages: [msgClient('m1', '2026-11-19T08:00:00Z', TEXTE)] });
    commande = { id: 'gid://shopify/Order/1', numero: '#15432', annulee: false, financier: 'PAID', expedition: 'UNFULFILLED', sourceIdentifier: null, totalPaye: '30.00', dejaRembourse: '0.00', devise: 'EUR', client: null, adresse: null, modesLivraison: [], attributs: [{ key: 'gift_note', value: 'ok' }], retours: [], lignes: [] };
    tvaIssue = async () => ({ issue: 'ok', valeur: { pose: true } });
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'envoi') returning id`;
    passageId = p!.id as number;
    await base.sql`insert into fils (id, etat, dernier_message) values (${FIL}, 'AUTO', 'm1')`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (${H}, '#15432', 'AUTO', now()) returning id`;
    dossierId = d!.id as number;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${dossierId}, ${FIL})`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${passageId}, ${FIL}, 'm1', 'v', 'modele_brow_x', 'exception', '[]'::jsonb, 'facture_tva_a_ajouter', '§3.1', false, ${dossierId}, ${H}, now()) returning id`;
    decisionId = x!.id as number;
  });

  const reglages = async (r: Record<string, string>) => {
    for (const [cle, valeur] of Object.entries(r)) await base.sql`insert into parametres (cle, valeur) values (${cle}, ${valeur}) on conflict (cle) do update set valeur = excluded.valeur`;
  };
  async function fiche(o: { position?: 'confirme' | 'auto'; confirmer?: boolean } = {}): Promise<number> {
    const position = o.position ?? 'confirme';
    const c = await creerGeste(base.db, { dossierId, decisionId, filId: FIL, messageGmail: 'm1', commande: '#15432', type: 'tva', voie: 'orderupdate', position: 'confirme' });
    if (position === 'auto') await base.sql`update gestes set position = 'auto', etat = 'confirme' where id = ${c.id}`;
    else if (o.confirmer !== false) assert.equal((await confirmerGeste(base.db, c.id, MYRIAM, HORLOGE)).ok, true);
    return c.id;
  }
  function ecriture(mode: 'ombre' | 'brouillon' | 'envoi' = 'envoi') {
    return creerEcriture({
      depot: depotReel(base.db, passageId, 'v'), boite: BOITE, plafond: 60, passageMode: mode, journal: () => {},
      gestes: {
        depot: depotGestesReel(base.db, passageId, 'v'), passageId,
        outils: {
          async commande() { appels.push('commande'); return commande; },
          async montants() { appels.push('montants'); return null as any; },
          async resultatAnnulation() { appels.push('resultatAnnulation'); return null as any; },
          async remboursementRelu() { appels.push('remboursementRelu'); return null as any; },
          async annuler() { appels.push('annuler'); throw new Error('annuler non attendu'); },
          async rembourser() { appels.push('rembourser'); throw new Error('rembourser non attendu'); },
          async chercherRenvoi() { appels.push('chercherRenvoi'); return null; },
          async creerRenvoi() { appels.push('creerRenvoi'); throw new Error('creerRenvoi non attendu'); },
          async variantes() { appels.push('variantes'); return []; },
          async creerBrouillon() { appels.push('creerBrouillon'); throw new Error('creerBrouillon non attendu'); },
          async poserTva(d: any) {
            appels.push('poserTva');
            demandesTva.push(d);
            vuAvantAppel = (await base.sql`select type, resultat from intentions_action order by id`).map((r) => `${r.type}=${r.resultat ?? '-'}`);
            return tvaIssue(d);
          },
        },
      },
      outils: {
        async lireFil() { appels.push('fil'); return fil; },
        async envoyer(q: any) {
          appels.push('envoyer');
          messages.push({ message: q.corps ?? q.texte ?? JSON.stringify(q), destinataire: q.destinataire });
          return { id: `env${messages.length}`, threadId: FIL };
        },
        async commandeShopify() { appels.push('commandeShopify'); return { prenom: 'Camille', creeeLe: null, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, statutExpedition: 'UNFULFILLED' } as any; },
        async suivi() { appels.push('suivi'); throw new Error('Futurlog ne doit jamais être lu pour la TVA'); },
        async creerTicket() { appels.push('ticket'); throw new Error('ticket non attendu'); },
        horloge: () => HORLOGE,
        async attendre() {},
      },
    });
  }
  const gesteR = async (id: number) => {
    const g = (await base.sql`select etat, etape, detail from gestes where id = ${id}`)[0]!;
    return `${g.etat}:${g.etape ?? '-'}:${g.detail ?? '-'}`;
  };
  const lignesEnvois = async () => (await base.sql`select code_message, statut from envois order by id`).map((r) => `${r.code_message}:${r.statut}`);
  const exceptions = async () => (await base.sql`select motif from decisions where route = 'exception' and message_gmail like 'geste:%' order by id`).map((r) => r.motif as string);
  const intentions = async () => (await base.sql`select type, resultat from intentions_action order by id`).map((r) => `${r.type}=${r.resultat ?? '-'}`);
  const ecrits = () => appels.filter((a) => a === 'poserTva').length;

  it('nominal : fil et commande relus (jamais Futurlog), intention avant l\'appel, UN orderUpdate qui fusionne les attributs, puis T170 sans le n° ; second passage : rien', async () => {
    await reglages(OUVERT);
    const id = await fiche();
    const e = ecriture();
    await e.traiterGestes();
    assert.deepEqual(appels.slice(0, 3), ['fil', 'commande', 'poserTva'], 'relecture sans suivi Futurlog, puis un seul appel');
    assert.deepEqual(vuAvantAppel, [`geste:${id}:orderupdate=-`], 'intention écrite avant l\'appel');
    assert.equal(demandesTva.length, 1);
    assert.deepEqual([demandesTva[0].orderId, demandesTva[0].valeur, demandesTva[0].attributs], ['gid://shopify/Order/1', TVA, [{ key: 'gift_note', value: 'ok' }]]);
    assert.equal(await gesteR(id), 'fait:-:-');
    assert.deepEqual(await intentions(), [`geste:${id}:orderupdate=ok`]);
    assert.deepEqual(await lignesEnvois(), ['T170:envoye'], 'la réponse part après l\'écriture');
    assert.equal(messages.length, 1);
    assert.match(messages[0]!.message, /numéro de TVA à la commande n° #?15432/);
    assert.ok(!messages[0]!.message.includes('32123456789'), 'la réponse ne répète pas le n° de TVA');
    assert.equal((await base.sql`select valeur from parametres where cle = 'preuve_orderupdate_tva'`)[0]!.valeur, 'oui');
    assert.deepEqual(await exceptions(), []);
    // La valeur n'est dans aucune table.
    const dump = JSON.stringify(await base.sql`select (select json_agg(t) from gestes t) g, (select json_agg(t) from decisions t) d, (select json_agg(t) from envois t) e,
      (select json_agg(t) from intentions_action t) i, (select json_agg(t) from parametres t) p, (select json_agg(t) from etapes_conversation t) c, (select json_agg(t) from conversations t) v`);
    assert.ok(!dump.includes('32123456789') && !dump.includes(TVA), 'le n° de TVA n\'est jamais écrit en base');
    await e.traiterGestes();
    const e2 = ecriture();
    await e2.reconcilier();
    await e2.traiterGestes();
    assert.equal(ecrits(), 1, 'jamais un second orderUpdate');
    assert.equal(messages.length, 1);
  });

  it('passage d\'ombre ou de brouillon : AUCUN orderUpdate, même cliqué ; la fiche attend le passage en envoi', async () => {
    await reglages(OUVERT);
    const id = await fiche();
    for (const mode of ['ombre', 'brouillon'] as const) await ecriture(mode).traiterGestes();
    assert.equal(ecrits(), 0);
    assert.equal(await gesteR(id), 'confirme:orderupdate:-');
    assert.deepEqual(await intentions(), []);
    assert.deepEqual(await lignesEnvois(), []);
    await ecriture('envoi').traiterGestes();
    assert.equal(ecrits(), 1);
    assert.equal(await gesteR(id), 'fait:-:-');
  });

  it('fiche simulée ou position coupée ou sans clic : aucun appel', async () => {
    await reglages(OUVERT);
    const sansClic = await fiche({ confirmer: false });
    await ecriture().traiterGestes();
    assert.equal(ecrits(), 0, 'à confirmer, sans clic');
    assert.equal(await gesteR(sansClic), 'a_confirmer:orderupdate:-');
    await base.sql`truncate gestes, intentions_action restart identity cascade`;
    const id = await fiche();
    await reglages({ geste_tva: 'coupe' });
    await ecriture().traiterGestes();
    assert.equal(ecrits(), 0, 'position coupée');
    assert.notEqual(await gesteR(id), 'fait:-:-');
  });

  it('attribut déjà présent et DIFFÉRENT : rien n\'est écrit, geste clos, exception pour l\'équipe, aucune réponse', async () => {
    await reglages(OUVERT);
    commande = { ...commande, attributs: [{ key: 'vat_number', value: 'DE123456789' }] };
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.equal(ecrits(), 0);
    assert.equal(await gesteR(id), 'sans_objet:-:tva_differente');
    assert.deepEqual(await exceptions(), ['geste_tva_differente']);
    assert.deepEqual(await lignesEnvois(), []);
    assert.equal(messages.length, 0);
  });

  it('attribut déjà présent et IDENTIQUE (écrit autrement) : aucune écriture, la réponse part', async () => {
    await reglages(OUVERT);
    commande = { ...commande, attributs: [{ key: 'Vat_Number', value: 'fr 32 123 456 789' }] };
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.equal(ecrits(), 0);
    assert.equal(await gesteR(id), 'fait:-:-');
    assert.deepEqual(await lignesEnvois(), ['T170:envoye']);
    assert.deepEqual(await intentions(), [], 'aucune intention : aucun appel');
  });

  it('commande annulée, nouveau message de la cliente, message sans n° valide : aucune écriture, geste clos', async () => {
    await reglages(OUVERT);
    commande = { ...commande, annulee: true };
    const a = await fiche();
    await ecriture().traiterGestes();
    assert.equal(await gesteR(a), 'sans_objet:-:etat_change');
    await base.sql`truncate gestes, intentions_action, decisions restart identity cascade`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${passageId}, ${FIL}, 'm1', 'v', 'modele_brow_x', 'exception', '[]'::jsonb, 'facture_tva_a_ajouter', '§3.1', false, ${dossierId}, ${H}, now())`;
    decisionId = (await base.sql`select id from decisions order by id desc limit 1`)[0]!.id as number;
    commande = { ...commande, annulee: false };
    fil = decoderFil({ id: FIL, historyId: '2', messages: [msgClient('m1', '2026-11-19T08:00:00Z', TEXTE), msgClient('m2', '2026-11-19T09:00:00Z', 'Finalement, ne changez rien.')] });
    const b = await fiche();
    await ecriture().traiterGestes();
    assert.equal(await gesteR(b), 'sans_objet:-:nouveau_message');
    await base.sql`truncate gestes, intentions_action restart identity cascade`;
    fil = decoderFil({ id: FIL, historyId: '3', messages: [msgClient('m1', '2026-11-19T08:00:00Z', 'Bonjour, merci de refaire la facture de la commande #15432.')] });
    const c = await fiche();
    await ecriture().traiterGestes();
    assert.equal(await gesteR(c), 'sans_objet:-:tva_illisible');
    assert.equal(ecrits(), 0);
    assert.deepEqual(await lignesEnvois(), []);
  });

  it('refus sûr de Shopify : échec, exception, AUCUNE réponse, jamais rejoué', async () => {
    await reglages(OUVERT);
    tvaIssue = async () => ({ issue: 'refuse', code: 'INVALID' });
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.equal(await gesteR(id), 'echec:-:orderupdate_refuse');
    assert.deepEqual(await exceptions(), ['geste_orderupdate_refuse']);
    assert.deepEqual(await lignesEnvois(), []);
    assert.deepEqual(await intentions(), [`geste:${id}:orderupdate=refuse`]);
    assert.equal((await base.sql`select valeur from parametres where cle = 'preuve_orderupdate_tva'`)[0]!.valeur, 'oui', 'preuve posée à la main du test, jamais par un échec');
    const e2 = ecriture();
    await e2.reconcilier();
    await e2.traiterGestes();
    assert.equal(ecrits(), 1);
  });

  it('issue inconnue : la commande est relue ; le n° y figure : fait et T170 ; sinon `ambigu`, exception urgente, aucune réponse, jamais rejoué', async () => {
    await reglages(OUVERT);
    // Cas 1 : l'appel est ambigu mais l'attribut est bien posé à la relecture.
    tvaIssue = async () => { commande = { ...commande, attributs: [...commande.attributs, { key: 'vat_number', value: TVA }] }; return { issue: 'ambigu', code: 'tva_non_relue' }; };
    const a = await fiche();
    await ecriture().traiterGestes();
    assert.equal(await gesteR(a), 'fait:-:-');
    assert.deepEqual(await lignesEnvois(), ['T170:envoye']);
    assert.equal(ecrits(), 1);
    // Cas 2 : ambigu, l'attribut n'y est pas.
    await base.sql`truncate gestes, intentions_action, envois restart identity cascade`;
    await base.sql`delete from decisions where message_gmail like 'geste:%'`;
    commande = { ...commande, attributs: [{ key: 'gift_note', value: 'ok' }] };
    tvaIssue = async () => { throw new Error('socket hang up'); };
    appels = [];
    messages = [];
    const b = await fiche();
    await ecriture().traiterGestes();
    assert.equal(await gesteR(b), 'ambigu:-:orderupdate_ambigu');
    assert.deepEqual(await exceptions(), ['geste_orderupdate_ambigu']);
    assert.deepEqual(await lignesEnvois(), []);
    for (let i = 0; i < 2; i++) { const e = ecriture(); await e.reconcilier(); await e.traiterGestes(); }
    assert.equal(ecrits(), 1, 'jamais rejoué');
  });

  it('processus coupé après l\'intention : la réconciliation relit la commande ; posé : fait et T170 ; absent : `ambigu`, jamais un second appel', async () => {
    await reglages(OUVERT);
    const id = await fiche();
    await base.sql`insert into intentions_action (type, passage_id, commande) values (${`geste:${id}:orderupdate`}, ${passageId}, '#15432')`;
    commande = { ...commande, attributs: [{ key: 'vat_number', value: TVA }] };
    const e = ecriture();
    await e.reconcilier();
    assert.equal(await gesteR(id), 'fait:-:-');
    await e.traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T170:envoye']);
    assert.equal(ecrits(), 0, 'la réconciliation n\'appelle jamais Shopify en écriture');
    await base.sql`truncate gestes, intentions_action, envois restart identity cascade`;
    await base.sql`delete from decisions where message_gmail like 'geste:%'`;
    const id2 = await fiche();
    await base.sql`insert into intentions_action (type, passage_id, commande) values (${`geste:${id2}:orderupdate`}, ${passageId}, '#15432')`;
    commande = { ...commande, attributs: [] };
    const e2 = ecriture();
    await e2.reconcilier();
    await e2.traiterGestes();
    assert.equal(await gesteR(id2), 'ambigu:-:orderupdate_ambigu');
    assert.equal(ecrits(), 0);
    assert.deepEqual(await exceptions(), ['geste_orderupdate_ambigu']);
  });

  it('intention écrite mais commande illisible à la réconciliation : la fiche attend (jamais close, jamais rappelée) jusqu\'à une relecture qui tranche', async () => {
    await reglages(OUVERT);
    const id = await fiche();
    await base.sql`insert into intentions_action (type, passage_id, commande) values (${`geste:${id}:orderupdate`}, ${passageId}, '#15432')`;
    const lue = commande;
    commande = null;
    const e = ecriture();
    await e.reconcilier();
    await e.traiterGestes();
    assert.equal(await gesteR(id), 'confirme:orderupdate:-');
    assert.equal(e.comptes.geste_deja_pris, 1);
    assert.equal(ecrits(), 0);
    commande = { ...lue, attributs: [{ key: 'vat_number', value: TVA }] };
    const e2 = ecriture();
    await e2.reconcilier();
    assert.equal(await gesteR(id), 'fait:-:-');
  });

  it('automatique : sans preuve du premier appel et sans clic, rien n\'est écrit ; preuve posée : un appel', async () => {
    await reglages({ geste_tva: 'auto', envoi_manuel_actif: 'oui', envoi_actif: 'oui', gestes_max_par_jour: '5' });
    const id = await fiche({ position: 'auto' });
    await ecriture().traiterGestes();
    assert.equal(ecrits(), 0, 'sans preuve');
    assert.equal(await gesteR(id), 'confirme:orderupdate:-');
    assert.deepEqual(await intentions(), []);
    await reglages({ preuve_orderupdate_tva: 'oui' });
    await ecriture().traiterGestes();
    assert.equal(ecrits(), 1);
    assert.equal(await gesteR(id), 'fait:-:-');
    assert.deepEqual(await lignesEnvois(), ['T170:envoye']);
  });

  it('T170 n\'est jamais une ligne du routeur : dus() l\'exclut, reponsesDues() la porte avec son geste', async () => {
    await reglages(OUVERT);
    await fiche();
    await ecriture().traiterGestes();
    const lignes = await base.sql`select id, statut from envois where code_message = 'T170'`;
    assert.equal(lignes.length, 1);
    // On rend la ligne à l'état planifié (un envoi qui n'a pas abouti) pour observer les deux lecteurs.
    await base.sql`update envois set statut = 'planifie' where code_message = 'T170'`;
    const dus = await depotReel(base.db, passageId, 'v').dus(HORLOGE);
    assert.deepEqual(dus.filter((l: any) => l.codeMessage === 'T170'), [], 'dus() (lignes du routeur) ne porte jamais T170');
    const dues = await depotGestesReel(base.db, passageId, 'v').reponsesDues(HORLOGE);
    assert.deepEqual(dues.filter((r: any) => r.ligne.codeMessage === 'T170').map((r: any) => r.geste?.type), ['tva'], 'reponsesDues() la porte, avec son geste');
  });
});
