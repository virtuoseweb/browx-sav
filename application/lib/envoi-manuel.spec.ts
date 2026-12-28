// Envoi manuel depuis l'application (lot L6) : faux dépôt, faux Gmail (fetch global simulé, aucun appel réseau). L'application n'envoie jamais :
// seuls drafts.create, drafts.delete et des lectures sont appelés ; le texte n'arrive jamais au dépôt (empreinte seule).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { reessais } from '../../connectors/gmail.ts';
import { LIGNE_MANUEL, empreinteTexte } from '../../connectors/gmail-brouillons.ts';
import { hacherDemandeur, resumerEnvoisDuFil } from '../../store/db.ts';
import { SIGNATURE_EQUIPE, TEXTE_PREREMPLI } from './libelles.ts';
import { DOSSIER_MODELES, SIGNATURE_MODELE } from '../../core/modeles.ts';
import { lireAttestation } from './attestations.ts';
import { SIGNATURE_CODE } from '../../core/proposition.ts';
import { annulerEnvoiManuel, departPrevu, libelleDepart, outilsEnvoiManuelReels, preparerEnvoiManuel, texteProgramme, validerTexte, TEXTE_MAX } from './envoi-manuel.ts';
import type { DepotEnvoiManuel, OutilsEnvoiManuel } from './envoi-manuel.ts';
import { ATTESTATIONS } from './vocabulaire-factures.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const TEXTE = 'Bonjour,\nVotre colis part demain.';
const ENV = { GOOGLE_REFRESH_TOKEN: 'rt', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's', SAV_MAILBOX: BOITE };

interface Appel { url: string; init: RequestInit }
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const filGmail = (extra: object[] = []) => ({
  id: 'f1', historyId: '9', messages: [
    { id: 'c1', labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-10T07:00:00Z')),
      payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Cliente <${CLIENTE}>` }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Mon colis' }, { name: 'Message-ID', value: '<c1@exemple.test>' }], body: { data: b64('Où est mon colis ?') } } },
    ...extra,
  ],
});

const reseauReel = globalThis.fetch;
let appels: Appel[] = [];
const simule = (routes: [RegExp, (a: Appel) => Response][]): void => {
  appels = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const a = { url: String(url), init: init ?? {} };
    appels.push(a);
    const r = routes.find(([m]) => m.test(a.url));
    if (!r) throw new Error(`appel inattendu : ${a.url}`);
    return r[1](a);
  }) as typeof fetch;
};
beforeEach(() => {
  reessais.max = 0;
  globalThis.fetch = (async () => { throw new Error('réseau interdit dans les tests'); }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = reseauReel; });

interface Ligne { id: number; filId: string; dossierId: number | null; statut: string; brouillonId: string | null; empreinte: string; auteur: string; messageGmail?: string; apresMessage?: string | null; texteJamais?: never }
function depot(o: { actif?: boolean; arret?: boolean; demandeur?: string | null; fils?: string[]; autoEnAttente?: boolean; reglagesIllisibles?: boolean; nos?: Awaited<ReturnType<DepotEnvoiManuel['nos']>> } = {}): DepotEnvoiManuel & { lignes: Ligne[]; reglagesLus: number } {
  const lignes: Ligne[] = [];
  const d: DepotEnvoiManuel & { lignes: Ligne[]; reglagesLus: number } = {
    lignes, reglagesLus: 0,
    async reglages() { d.reglagesLus++; if (o.reglagesIllisibles) throw new Error('valeur inconnue'); return { arret: o.arret ?? false, actif: o.actif ?? true }; },
    async dossier(id) { return id === 7 ? { demandeurHache: o.demandeur === undefined ? hacherDemandeur(CLIENTE) : o.demandeur, fils: o.fils ?? ['f1'] } : null; },
    async nos() { return o.nos ?? { messageIds: [], gmailIds: [] }; },
    async autoEnAttente() { return o.autoEnAttente ?? false; },
    async enAttente(filId) {
      if (lignes.some((l) => l.filId === filId && ['brouillon_prevu', 'planifie', 'prevu'].includes(l.statut))) return true;
      return lignes.some((l) => l.filId === filId && l.statut === 'ambigu') ? 'ambigu' : false;
    },
    async reserver(l) {
      if (lignes.some((x) => x.filId === l.filId && ['brouillon_prevu', 'planifie', 'prevu'].includes(x.statut))) return null; // index unique partiel
      lignes.push({ id: lignes.length + 1, filId: l.filId, dossierId: l.dossierId ?? null, statut: 'brouillon_prevu', brouillonId: null, empreinte: l.empreinte, auteur: l.auteur, messageGmail: l.messageGmail, apresMessage: l.apresMessage ?? null });
      return lignes.length;
    },
    async lier(id, brouillonId) {
      const l = lignes.find((x) => x.id === id);
      if (l?.statut !== 'brouillon_prevu') return false;
      Object.assign(l, { statut: 'planifie', brouillonId });
      return true;
    },
    async echecCreation(id, detail) { Object.assign(lignes.find((x) => x.id === id)!, { statut: 'echec', detail }); },
    async ligne(id) { return lignes.find((x) => x.id === id) ?? null; },
    async annuler(id) {
      const l = lignes.find((x) => x.id === id);
      if (l?.statut !== 'planifie') return null;
      l.statut = 'annule';
      return { brouillonId: l.brouillonId, empreinte: l.empreinte };
    },
  };
  return d;
}
const q = { auteur: 'membre@exemple.test', dossierId: 7, filId: 'f1', texte: TEXTE };
const routesOk: [RegExp, (a: Appel) => Response][] = [
  [/oauth2\.googleapis\.com\/token$/, () => json({ access_token: 'at' })],
  [/\/threads\/f1\?/, () => json(filGmail())],
  [/\/drafts$/, () => json({ id: 'd1', message: { threadId: 'f1' } })],
];

describe('REMBOURSER-ET-PREVENIR-1225 : réponse qui attend un remboursement', () => {
  it('liée à sa fiche AVANT le brouillon ; lien refusé ou en échec : aucun brouillon, la ligne est close', async () => {
    simule(routesOk);
    const ordre: string[] = [];
    const d = depot();
    d.lierFiche = async (id, ficheId) => { ordre.push(`lien ${id} ${ficheId} ${d.lignes[0]!.statut}`); return true; };
    const r = await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV)!, { ...q, ficheId: 91 });
    assert.equal(r.issue, 'accepte');
    assert.deepEqual(ordre, ['lien 1 91 brouillon_prevu']);
    assert.equal(d.lignes[0]!.statut, 'planifie');
    for (const lier of [async () => false, async () => { throw new Error('table absente'); }, undefined]) {
      simule(routesOk);
      const e = depot();
      if (lier !== undefined) e.lierFiche = lier;
      assert.deepEqual(await preparerEnvoiManuel(e, outilsEnvoiManuelReels(ENV)!, { ...q, ficheId: 91 }), { issue: 'refus', code: 'ligne_changee', detail: null });
      assert.equal(e.lignes[0]!.statut, 'echec');
      assert.ok(!appels.some((a) => /\/drafts$/.test(a.url)), 'aucun brouillon');
    }
  });
});

describe('signature de l\'équipe (lot L15, Simon 2026-11-13)', () => {
  // Inversé à dessein le 2026-11-16 (décision G2 de Simon, docs/propositions-brow-x.md) : la signature porte désormais ✨ (U+2728 seul, sans U+FE0F).
  it('formule unique : « Belle journée à vous, » puis « L’équipe Brow.X Professionnel ✨ » (apostrophe typographique, U+2728 sans U+FE0F), comme les modèles de templates/ et la proposition de l\'IA', () => {
    assert.equal(SIGNATURE_EQUIPE, 'Belle journée à vous,\nL\u2019équipe Brow.X Professionnel \u2728');
    assert.equal(SIGNATURE_EQUIPE, SIGNATURE_CODE);
    assert.ok(SIGNATURE_EQUIPE.includes('\u2728'));
    assert.ok(!SIGNATURE_EQUIPE.includes('\uFE0F'));
    const modele = (nom: string) => readFileSync(new URL(`../../templates/${nom}`, import.meta.url), 'utf8');
    assert.ok(modele('client-colisee-en-attente.fr.md').includes('Belle journée à vous,'));
    assert.ok(modele('client-colis-en-acheminement.fr.md').includes(SIGNATURE_MODELE));
    assert.ok(SIGNATURE_EQUIPE.endsWith(SIGNATURE_MODELE));
    assert.equal(TEXTE_PREREMPLI, `\n\n${SIGNATURE_EQUIPE}`);
  });
  it('préremplie et modifiable : le texte et la formule passent tels quels, rien n\'est ajouté ; effacée, rien ne revient', () => {
    assert.deepEqual(validerTexte(`Bonjour,\n\nMerci.${TEXTE_PREREMPLI}`), { ok: true, texte: `Bonjour,\n\nMerci.\n\n${SIGNATURE_EQUIPE}` });
    assert.deepEqual(validerTexte('Merci de votre patience.'), { ok: true, texte: 'Merci de votre patience.' });
  });
  it('un clic sans rien écrire (formule seule, ou vide) est refusé : jamais la signature seule à la cliente', () => {
    assert.deepEqual(validerTexte(TEXTE_PREREMPLI), { ok: false, code: 'texte_vide' });
    assert.deepEqual(validerTexte(SIGNATURE_EQUIPE), { ok: false, code: 'texte_vide' });
    assert.deepEqual(validerTexte(''), { ok: false, code: 'texte_vide' });
  });
});

describe('validerTexte', () => {
  it('refuse vide, trop long, caractères de contrôle ou invisibles ; normalise les fins de ligne', () => {
    assert.deepEqual(validerTexte('  \n '), { ok: false, code: 'texte_vide' });
    assert.deepEqual(validerTexte('a'.repeat(TEXTE_MAX + 1)), { ok: false, code: 'texte_trop_long' });
    assert.deepEqual(validerTexte('a'.repeat(TEXTE_MAX)).ok, true);
    assert.deepEqual(validerTexte('bonjour\u0000'), { ok: false, code: 'texte_caracteres' });
    assert.deepEqual(validerTexte('bon​jour'), { ok: false, code: 'texte_caracteres' });
    assert.deepEqual(validerTexte('a\r\nb\tc  \n'), { ok: true, texte: 'a\nb\tc' });
  });
  it('émojis composés (ZWJ, ZWNJ) acceptés : le décodeur de Gmail les garde ; étiquettes Unicode et autres caractères de format refusés', () => {
    assert.equal(validerTexte('Merci 👩‍💻').ok, true);
    assert.equal(validerTexte('Bonjour ❤️‍🔥').ok, true);
    assert.equal(validerTexte('a\u200Cb').ok, true);
    assert.deepEqual(validerTexte('a\u{E0041}b'), { ok: false, code: 'texte_caracteres' });
    assert.deepEqual(validerTexte('a\u202Eb'), { ok: false, code: 'texte_caracteres' });
    assert.deepEqual(validerTexte('a\u00ADb'), { ok: false, code: 'texte_caracteres' });
  });
});

describe('lot « Répondre » : une variable non remplie ne part jamais', () => {
  it('validerTexte refuse « {prenom} », « {numero_commande} » restés dans le texte, mais pas une accolade sans nom de variable', () => {
    assert.deepEqual(validerTexte('Bonjour {prenom},\nMerci.'), { ok: false, code: 'variable_restante' });
    assert.deepEqual(validerTexte('Votre commande {numero_commande}.'), { ok: false, code: 'variable_restante' });
    assert.equal(validerTexte('Bonjour Camille, {on verra} (A-1).').ok, true);
  });
  it('chemin réel (fetch simulé) : le texte à variable est refusé avant tout appel Gmail et toute écriture', async () => {
    simule(routesOk);
    const d = depot();
    const issue = await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), { ...q, texte: 'Bonjour {prenom},\nVotre colis est en route.' });
    assert.deepEqual(issue, { issue: 'refus', code: 'variable_restante', detail: null });
    assert.equal(d.lignes.length, 0);
    assert.equal(appels.length, 0);
  });
});

describe('preparerEnvoiManuel : ordre C16 et refus', () => {
  it('chemin réel (fetch simulé) : intention, drafts.create (To = la boîte, marqueur), puis planifie ; jamais d\'envoi ni le texte en base', async () => {
    simule(routesOk);
    const d = depot();
    const issue = await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), { ...q, maintenant: new Date('2026-11-10T10:00:00Z') });
    assert.deepEqual(issue, { issue: 'accepte', id: 1, departAu: Date.parse('2026-11-10T10:03:00Z') });
    assert.deepEqual([d.lignes[0]!.statut, d.lignes[0]!.brouillonId, d.lignes[0]!.empreinte], ['planifie', 'd1', empreinteTexte(TEXTE)]);
    assert.doesNotMatch(JSON.stringify(d.lignes), /colis part demain/);
    const creation = appels.find((a) => a.init.method === 'POST' && /\/drafts$/.test(a.url))!;
    const brut = Buffer.from((JSON.parse(String(creation.init.body)) as { message: { raw: string } }).message.raw, 'base64url').toString('utf8');
    assert.match(brut, /^To: .*sav@boite\.test/m);
    assert.doesNotMatch(brut, /cliente@exemple\.test/);
    const corps = Buffer.from(brut.split('\r\n\r\n')[1]!.replace(/\r\n/g, ''), 'base64').toString('utf8');
    assert.match(corps, /NE PAS ENVOYER D'ICI/);
    assert.ok(corps.endsWith(TEXTE));
    // Liste blanche des appels : jeton, lecture du fil, création du brouillon. Rien d'autre (aucun envoi).
    assert.ok(appels.every((a) => /oauth2\.googleapis\.com\/token$|\/threads\/f1\?|\/drafts$/.test(a.url)), appels.map((a) => a.url).join(' '));
  });

  it('FACTURES-1219 : la facture cochée est jointe au brouillon en PDF ; Shopify muet : refus avant toute écriture', async () => {
    simule(routesOk);
    const d = depot();
    const docs: unknown[] = [];
    const avec = (pdf: Uint8Array | null): OutilsEnvoiManuel => ({
      ...outilsEnvoiManuelReels(ENV)!, documentPdf: async (f) => { docs.push(f); return pdf === null ? null : { nom: 'Facture-19749-R1.pdf', contenu: pdf }; },
    });
    const documents = [{ numero: '#19749', type: 'facture' as const, correction: { societe: 'Institut SAS' } }];
    assert.deepEqual(await preparerEnvoiManuel(d, avec(null), { ...q, documents }), { issue: 'refus', code: 'facture_indisponible', detail: '#19749' });
    assert.deepEqual([d.lignes.length, appels.filter((a) => /\/drafts$/.test(a.url)).length], [0, 0]);
    assert.equal((await preparerEnvoiManuel(d, avec(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])), { ...q, documents })).issue, 'accepte');
    const creation = appels.find((a) => a.init.method === 'POST' && /\/drafts$/.test(a.url))!;
    const brut = Buffer.from((JSON.parse(String(creation.init.body)) as { message: { raw: string } }).message.raw, 'base64url').toString('utf8');
    assert.match(brut, /Content-Type: multipart\/mixed/);
    assert.match(brut, /Content-Disposition: attachment; filename="Facture-19749-R1\.pdf"/);
    assert.deepEqual(docs[1], documents[0]);
  });

  it('une seconde demande sur le fil est refusée tant que la première attend, sans nouvel appel Gmail', async () => {
    simule(routesOk);
    const d = depot();
    await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q);
    const avant = appels.length;
    assert.deepEqual(await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q), { issue: 'refus', code: 'deja_en_attente', detail: null });
    assert.equal(appels.length, avant);
  });

  it('course : la ligne en attente apparaît entre la lecture et l\'intention (index unique) : refus, aucun brouillon créé', async () => {
    simule(routesOk);
    const d = depot();
    d.enAttente = async () => false;
    d.lignes.push({ id: 1, filId: 'f1', dossierId: 7, statut: 'planifie', brouillonId: 'd0', empreinte: 'e', auteur: 'x' });
    assert.deepEqual(await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q), { issue: 'refus', code: 'deja_en_attente', detail: null });
    assert.ok(appels.every((a) => !/\/drafts$/.test(a.url)), 'aucun drafts.create');
  });

  it('lot L7a : un message manuel d\'issue incertaine (`ambigu`) sur le fil : refus envoi_manuel_incertain, aucun appel Gmail, rien d\'écrit ; levé (annule), le fil se libère', async () => {
    simule(routesOk);
    const d = depot();
    d.lignes.push({ id: 1, filId: 'f1', dossierId: 7, statut: 'ambigu', brouillonId: 'd0', empreinte: 'e', auteur: 'x' });
    assert.deepEqual(await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q), { issue: 'refus', code: 'envoi_manuel_incertain', detail: null });
    assert.deepEqual([appels.length, d.lignes.length], [0, 1]);
    d.lignes[0]!.statut = 'annule';
    assert.equal((await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q)).issue, 'accepte');
  });

  it('REPONSE-REMPLACEE-1223 : la réponse du service encore planifiée est annulée, celle de l\'équipe la remplace ; prise par un passage ou en campagne : refus', async () => {
    simule(routesOk);
    let annulees = 0;
    const avec = (remplacable: boolean, annule: boolean) => Object.assign(depot({ autoEnAttente: true }), {
      autoRemplacable: async () => remplacable, annulerAuto: async () => { annulees++; return annule; },
    });
    const d = avec(true, true);
    assert.equal((await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q)).issue, 'accepte');
    assert.deepEqual([annulees, d.lignes.length], [1, 1]);
    const refuse = { issue: 'refus', code: 'reponse_automatique_en_attente', detail: null };
    const prise = avec(true, false);
    assert.deepEqual(await preparerEnvoiManuel(prise, outilsEnvoiManuelReels(ENV), q), refuse);
    assert.deepEqual([annulees, prise.lignes.length], [2, 0]);
    assert.deepEqual(await preparerEnvoiManuel(avec(false, true), outilsEnvoiManuelReels(ENV), q), refuse);
    assert.deepEqual(await preparerEnvoiManuel(avec(true, true), outilsEnvoiManuelReels(ENV), { ...q, campagneId: 3 }), refuse);
    assert.equal(annulees, 2);
  });

  it('attestations : le vrai PDF de chaque clé est joint ; illisible : refus avant toute écriture', async () => {
    simule(routesOk);
    const d = depot();
    const casse: OutilsEnvoiManuel = { ...outilsEnvoiManuelReels(ENV)!, attestationPdf: () => { throw new Error('illisible'); } };
    assert.deepEqual(await preparerEnvoiManuel(d, casse, { ...q, attestations: ['non_reception'] }), { issue: 'refus', code: 'attestation_indisponible', detail: 'non_reception' });
    assert.equal(d.lignes.length, 0);
    const vrai: OutilsEnvoiManuel = { ...outilsEnvoiManuelReels(ENV)!, attestationPdf: (cle) => lireAttestation(cle, DOSSIER_MODELES) };
    assert.equal((await preparerEnvoiManuel(d, vrai, { ...q, attestations: [...ATTESTATIONS] })).issue, 'accepte');
    const creation = appels.find((a) => a.init.method === 'POST' && /\/drafts$/.test(a.url))!;
    const brut = Buffer.from((JSON.parse(String(creation.init.body)) as { message: { raw: string } }).message.raw, 'base64url').toString('utf8');
    assert.equal(brut.match(/Content-Disposition: attachment; filename="attestation-[a-z-]+\.pdf"/g)?.length, ATTESTATIONS.length);
  });

  it('DOCUMENTS-EQUIPE-1228 : chaque refus d\'un fichier a son code, avant toute écriture et sans annuler la réponse automatique ; empreintes écrites avant le brouillon', async () => {
    const pdf = (n = 20) => { const c = new Uint8Array(n); c.set(Buffer.from('%PDF-1.7')); return c; };
    const f = (nom: string, contenu = pdf()) => ({ nom, contenu });
    const avec = (plus: Partial<DepotEnvoiManuel> = {}) => Object.assign(depot({ autoEnAttente: true }), {
      autoRemplacable: async () => true, annulerAuto: async () => { annulees++; return true; }, piecesPretes: async () => true, documentsEquipe: async () => null as never, lierPieces: async () => true, ...plus,
    });
    let annulees = 0;
    const refuse = async (d: ReturnType<typeof depot>, p: object, code: string) => {
      simule(routesOk);
      assert.deepEqual(await preparerEnvoiManuel(d, { ...outilsEnvoiManuelReels(ENV)!, attestationPdf: (c) => lireAttestation(c, DOSSIER_MODELES) }, { ...q, ...p }), { issue: 'refus', code, detail: null });
      assert.deepEqual([d.lignes.length, annulees, appels.some((a) => /\/drafts$/.test(a.url))], [0, 0, false], code);
    };
    await refuse(avec(), { fichiers: [f('a.exe')] }, 'fichier_type_refuse');
    await refuse(avec(), { fichiers: [f('a.pdf', new Uint8Array())] }, 'fichier_vide');
    await refuse(avec(), { fichiers: [f('a.pdf', pdf(2_000_001)), f('b.pdf', pdf(2_000_000))] }, 'fichiers_trop_lourds');
    await refuse(avec(), { fichiers: Array.from({ length: 10 }, (_, i) => f(`${i}.pdf`)), attestations: ['non_reception'] }, 'trop_de_documents');
    await refuse(avec({ documentsEquipe: async (ids) => ids.map(() => ({ titre: 'x', type: 'application/pdf', contenu: pdf(4_000_000) })) }), { documentsEquipe: [1, 2, 3, 4] }, 'documents_trop_lourds');
    await refuse(avec(), { documentsEquipe: [1] }, 'document_retire');
    await refuse(avec({ piecesPretes: async () => { throw new Error('base'); } }), { fichiers: [f('a.pdf')] }, 'fichiers_pas_prets');
    simule(routesOk);
    const casse = avec({ lierPieces: async () => { throw new Error('base'); } });
    assert.deepEqual(await preparerEnvoiManuel(casse, outilsEnvoiManuelReels(ENV), { ...q, fichiers: [f('a.pdf')] }), { issue: 'refus', code: 'fichiers_non_joints', detail: null });
    assert.deepEqual([casse.lignes[0]!.statut, appels.some((a) => /\/drafts$/.test(a.url))], ['echec', false]);
  });

  it('un envoi automatique du fil est planifié, prévu ou d\'issue inconnue : refus reponse_automatique_en_attente, aucun appel Gmail, rien d\'écrit', async () => {
    simule([]);
    const d = depot({ autoEnAttente: true });
    assert.deepEqual(await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q), { issue: 'refus', code: 'reponse_automatique_en_attente', detail: null });
    assert.deepEqual([appels.length, d.lignes.length], [0, 0]);
  });

  it('réglage illisible (valeur inconnue en base) : refus envoi_manuel_coupe, jamais une exception', async () => {
    simule([]);
    assert.deepEqual(await preparerEnvoiManuel(depot({ reglagesIllisibles: true }), outilsEnvoiManuelReels(ENV), q), { issue: 'refus', code: 'envoi_manuel_coupe', detail: null });
    assert.equal(appels.length, 0);
  });

  it('Gmail range le brouillon hors du fil (threadId rendu différent) : brouillon supprimé, ligne echec, refus tout de suite', async () => {
    simule(routesOk);
    const d = depot();
    const supprimes: string[] = [];
    const outils: OutilsEnvoiManuel = {
      ...outilsEnvoiManuelReels(ENV)!, creerBrouillon: async () => ({ id: 'dX', threadId: 'autre-fil' }),
      async supprimerBrouillon(id) { supprimes.push(id); return 'supprime'; },
    };
    assert.deepEqual(await preparerEnvoiManuel(d, outils, q), { issue: 'refus', code: 'brouillon_non_cree', detail: 'hors_fil' });
    assert.deepEqual([d.lignes[0]!.statut, d.lignes[0]!.brouillonId, supprimes], ['echec', null, ['dX']]);
    assert.match(String((d.lignes[0] as unknown as { detail: string }).detail), /brouillon_hors_fil/);
    // Un second essai n'est pas bloqué par l'index unique : la ligne n'est plus en attente.
    assert.equal(await d.enAttente('f1'), false);
  });

  const refus = (nom: string, d: () => DepotEnvoiManuel, code: string, plus: Partial<typeof q> = {}) =>
    it(`refus ${code} : ${nom}, aucun appel Gmail`, async () => {
      simule([]);
      const issue = await preparerEnvoiManuel(d(), outilsEnvoiManuelReels(ENV), { ...q, ...plus });
      assert.equal(issue.issue, 'refus');
      if (issue.issue === 'refus') assert.equal(issue.code, code);
      assert.equal(appels.length, 0);
    });
  refus('texte vide', () => depot(), 'texte_vide', { texte: ' ' });
  refus('arrêt général', () => depot({ arret: true }), 'arret_actif');
  refus('envoi manuel coupé', () => depot({ actif: false }), 'envoi_manuel_coupe');
  refus('dossier inconnu', () => depot(), 'dossier_inconnu', { dossierId: 99 });
  refus('fil étranger au dossier', () => depot(), 'fil_hors_dossier', { filId: 'autre' });
  refus('dossier sans demandeur', () => depot({ demandeur: null }), 'dossier_sans_demandeur');
  it('refus configuration_absente : accès ou boîte manquants', async () => {
    simule([]);
    assert.equal(outilsEnvoiManuelReels({ ...ENV, SAV_MAILBOX: undefined }), null);
    assert.deepEqual(await preparerEnvoiManuel(depot(), null, q), { issue: 'refus', code: 'configuration_absente', detail: null });
  });

  it('demandeur du dossier différent du destinataire du fil : fil_refuse, rien n\'est écrit dans Gmail', async () => {
    simule(routesOk);
    const d = depot({ demandeur: hacherDemandeur('autre@exemple.test') });
    const issue = await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q);
    assert.deepEqual([issue.issue, issue.issue === 'refus' ? issue.code : '', issue.issue === 'refus' ? issue.detail : ''], ['refus', 'fil_refuse', 'destinataire_change']);
    assert.equal(d.lignes.length, 0);
    assert.ok(appels.every((a) => a.init.method !== 'POST' || /token$/.test(a.url)));
  });

  it('l\'équipe a déjà répondu dans le fil : fil_refuse (nouveau_message)', async () => {
    simule([routesOk[0]!, [/\/threads\/f1\?/, () => json(filGmail([{
      id: 'e1', labelIds: ['SENT'], internalDate: String(Date.parse('2026-11-10T08:00:00Z')),
      payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }, { name: 'Subject', value: 'Re: Mon colis' }, { name: 'Message-ID', value: '<e1@boite.test>' }], body: { data: b64('Bonjour') } },
    }]))]]);
    const d = depot();
    const issue = await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q);
    assert.deepEqual(issue, { issue: 'refus', code: 'fil_refuse', detail: 'nouveau_message' });
    assert.equal(d.lignes.length, 0);
  });

  it('SUITE-EQUIPE-1221 : notre réponse est la dernière et la page la montrait : message de suite, ancré sur elle', async () => {
    const e1 = {
      id: 'e1', labelIds: ['SENT'], internalDate: String(Date.parse('2026-11-10T08:00:00Z')),
      payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }, { name: 'Subject', value: 'Re: Mon colis' }, { name: 'Message-ID', value: '<e1@boite.test>' }], body: { data: b64('Bonjour') } },
    };
    const routes = (): [RegExp, (a: Appel) => Response][] => [[/oauth2\.googleapis\.com\/token$/, () => json({ access_token: 'at' })], [/\/threads\/f1\?/, () => json(filGmail([e1]))], [/\/drafts$/, () => json({ id: 'd1', message: { threadId: 'f1' } })]];
    simule(routes());
    const avant = depot();
    assert.deepEqual(await preparerEnvoiManuel(avant, outilsEnvoiManuelReels(ENV), { ...q, vuFil: Date.parse('2026-11-10T07:30:00Z') }),
      { issue: 'refus', code: 'fil_refuse', detail: 'nouveau_message' }, 'la page ne montrait pas notre réponse : refus comme avant');
    assert.equal(avant.lignes.length, 0);
    simule(routes());
    const d = depot();
    const issue = await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), { ...q, vuFil: Date.parse('2026-11-10T08:00:00Z') });
    assert.equal(issue.issue, 'accepte');
    assert.equal((d.lignes[0] as { apresMessage?: string | null }).apresMessage, 'e1');
    assert.equal((d.lignes[0] as { messageGmail?: string }).messageGmail, 'c1');
  });

  // Lot 5 (2026-11-16) : réponse d'attente (MESSAGES_ATTENTE, T15) partie après le message de la cliente. Chemin du clic : nos du fil résumés par la
  // vraie fonction du dépôt (resumerEnvoisDuFil), passés par preparerEnvoiManuel à controlerFilManuel. T15 n'empêche pas la réponse promise ; T1 la refuse.
  for (const [code, attendu] of [['T15', 'accepte'], ['T1', 'reponse_deja_partie']] as const) {
    it(`réponse automatique ${code} partie après la cliente : ${attendu === 'accepte' ? 'la réponse de l\'équipe est réservée' : 'fil_refuse (reponse_deja_partie)'}`, async () => {
      simule([routesOk[0]!, [/\/threads\/f1\?/, () => json(filGmail([{
        id: 'a1', labelIds: ['SENT'], internalDate: String(Date.parse('2026-11-10T08:00:00Z')),
        payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }, { name: 'To', value: CLIENTE }, { name: 'Subject', value: 'Re: Mon colis' }, { name: 'Message-ID', value: '<a1@boite.test>' }], body: { data: b64('Bonjour,') } },
      }]))], routesOk[2]!]);
      const nos = resumerEnvoisDuFil([{ codeMessage: code, statut: 'envoye', le: new Date('2026-11-10T08:00:00Z'), messageId: '<a1@boite.test>', gmailMessageId: 'a1' }]).nos;
      const d = depot({ nos });
      const issue = await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q);
      if (attendu === 'accepte') {
        assert.notEqual(issue.issue, 'refus', JSON.stringify(issue));
        assert.equal(d.lignes.length, 1);
      } else {
        assert.deepEqual(issue, { issue: 'refus', code: 'fil_refuse', detail: 'reponse_deja_partie' });
        assert.equal(d.lignes.length, 0);
      }
    });
  }

  it('Gmail illisible : gmail_indisponible, rien d\'écrit', async () => {
    simule([routesOk[0]!, [/\/threads\//, () => json({ error: { code: 404, message: 'x', status: 'NOT_FOUND' } }, 404)]]);
    const d = depot();
    const issue = await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q);
    assert.equal(issue.issue === 'refus' && issue.code, 'gmail_indisponible');
    assert.equal(d.lignes.length, 0);
  });

  it('création du brouillon refusée (403) : ligne echec (refus), brouillon_non_cree ; coupure : ambigu', async () => {
    simule([routesOk[0]!, routesOk[1]!, [/\/drafts$/, () => json({ error: { code: 403, message: 'x', status: 'PERMISSION_DENIED' } }, 403)]]);
    let d = depot();
    assert.deepEqual(await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q), { issue: 'refus', code: 'brouillon_non_cree', detail: 'refus' });
    assert.equal(d.lignes[0]!.statut, 'echec');
    simule([routesOk[0]!, routesOk[1]!, [/\/drafts$/, () => json({ error: { code: 503, message: 'x', status: 'UNAVAILABLE' } }, 503)]]);
    d = depot();
    assert.deepEqual(await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q), { issue: 'refus', code: 'brouillon_non_cree', detail: 'ambigu' });
    assert.match(String((d.lignes[0] as unknown as { detail: string }).detail), /^ambigu:/);
    assert.equal(d.lignes[0]!.statut, 'echec', 'la ligne n\'est jamais planifiee : rien ne part');
  });
});

describe('annulerEnvoiManuel', () => {
  const outils = (supprime: string[], echec = false): OutilsEnvoiManuel => ({
    boite: BOITE, lireFil: async () => ({ etat: 'indisponible', raison: 'erreur', code: null }), creerBrouillon: async () => ({ id: 'x', threadId: null }),
    async supprimerBrouillon(id) { if (echec) throw new Error('boum'); supprime.push(id); return 'supprime'; },
  });
  it('planifie : annule, supprime le brouillon (au mieux) ; deux fois : plus_annulable', async () => {
    simule(routesOk);
    const d = depot();
    await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q);
    const supprimes: string[] = [];
    assert.deepEqual(await annulerEnvoiManuel(d, outils(supprimes), { auteur: 'a@exemple.test', dossierId: 7, id: 1 }), { issue: 'annule', brouillonSupprime: true });
    assert.deepEqual([d.lignes[0]!.statut, supprimes], ['annule', ['d1']]);
    // Contre-revue U4 : deux équipières, ou un double clic. La ligne est annulée : c'est ce qu'on dit, jamais « déjà parti ».
    assert.deepEqual(await annulerEnvoiManuel(d, outils(supprimes), { auteur: 'a@exemple.test', dossierId: 7, id: 1 }), { issue: 'annule', brouillonSupprime: false, deja: true });
    assert.deepEqual(supprimes, ['d1'], 'rien n\'est supprimé deux fois');
  });
  it('échec de suppression : la ligne reste annulée (brouillon inoffensif)', async () => {
    simule(routesOk);
    const d = depot();
    await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q);
    assert.deepEqual(await annulerEnvoiManuel(d, outils([], true), { auteur: 'a@exemple.test', dossierId: 7, id: 1 }), { issue: 'annule', brouillonSupprime: false });
    assert.equal(d.lignes[0]!.statut, 'annule');
  });
  it('ligne d\'un autre dossier ou inconnue : ligne_inconnue ; prevu : plus_annulable', async () => {
    const d = depot();
    d.lignes.push({ id: 1, filId: 'f1', dossierId: 8, statut: 'planifie', brouillonId: 'd1', empreinte: 'e', auteur: 'x' });
    d.lignes.push({ id: 2, filId: 'f2', dossierId: 7, statut: 'prevu', brouillonId: 'd2', empreinte: 'e', auteur: 'x' });
    assert.equal((await annulerEnvoiManuel(d, null, { auteur: 'a', dossierId: 7, id: 1 })).issue, 'refus');
    assert.deepEqual(await annulerEnvoiManuel(d, null, { auteur: 'a', dossierId: 7, id: 1 }), { issue: 'refus', code: 'ligne_inconnue', detail: null });
    assert.deepEqual(await annulerEnvoiManuel(d, null, { auteur: 'a', dossierId: 7, id: 2 }), { issue: 'refus', code: 'plus_annulable', detail: 'en_cours' });
    assert.deepEqual(await annulerEnvoiManuel(d, null, { auteur: 'a', dossierId: 7, id: 9 }), { issue: 'refus', code: 'ligne_inconnue', detail: null });
  });
  it('envoyée : plus_annulable sans cause (elle est partie) ; incertaine : en train de partir, jamais « partie »', async () => {
    const d = depot();
    d.lignes.push({ id: 1, filId: 'f1', dossierId: 7, statut: 'envoye', brouillonId: 'd1', empreinte: 'e', auteur: 'x' });
    d.lignes.push({ id: 2, filId: 'f2', dossierId: 7, statut: 'ambigu', brouillonId: 'd2', empreinte: 'e', auteur: 'x' });
    assert.deepEqual(await annulerEnvoiManuel(d, null, { auteur: 'a', dossierId: 7, id: 1 }), { issue: 'refus', code: 'plus_annulable', detail: null });
    assert.deepEqual(await annulerEnvoiManuel(d, null, { auteur: 'a', dossierId: 7, id: 2 }), { issue: 'refus', code: 'plus_annulable', detail: 'en_cours' });
  });
});

describe('contre-revue U4 : chaque refus dit sa vraie cause, aucun garde-fou assoupli', () => {
  it('la cliente a écrit après ce que la page montrait (date vue) : refus nouveau_message_cliente, rien n\'est réservé', async () => {
    const recent = { id: 'c2', labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-10T09:00:00Z')),
      payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Cliente <${CLIENTE}>` }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Re: Mon colis' }, { name: 'Message-ID', value: '<c2@exemple.test>' }], body: { data: b64('Toujours rien.') } } };
    simule([[/oauth2\.googleapis\.com\/token$/, () => json({ access_token: 'at' })], [/\/threads\/f1\?/, () => json(filGmail([recent]))]]);
    const d = depot();
    assert.deepEqual(await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), { ...q, vu: Date.parse('2026-11-10T07:00:00Z') }),
      { issue: 'refus', code: 'fil_refuse', detail: 'nouveau_message_cliente' });
    assert.equal(d.lignes.length, 0);
    simule([[/oauth2\.googleapis\.com\/token$/, () => json({ access_token: 'at' })], [/\/threads\/f1\?/, () => json(filGmail([recent]))], [/\/drafts$/, () => json({ id: 'd1', message: { threadId: 'f1' } })]]);
    assert.equal((await preparerEnvoiManuel(depot(), outilsEnvoiManuelReels(ENV), { ...q, vu: Date.parse('2026-11-10T09:00:00Z') })).issue, 'accepte');
  });
  it('un envoi incertain sur une autre conversation : cause « incertain », pas « en cours »', async () => {
    const d = { ...depot(), autreFil: async () => ({ motif: 'reponse_en_cours_autre_fil' as const, fils: ['f9'], incertain: true }) };
    assert.deepEqual(await preparerEnvoiManuel(d, outilsEnvoiManuelReels(ENV), q), { issue: 'refus', code: 'reponse_en_cours_autre_fil', detail: 'incertain' });
  });
  it('conversation postée par son empreinte (page de l\'équipe) : résolue parmi les fils de la demande, sinon refus', async () => {
    simule(routesOk);
    const { valeurFil } = await import('./demandes-base.ts');
    assert.equal((await preparerEnvoiManuel(depot(), outilsEnvoiManuelReels(ENV), { ...q, filId: valeurFil('f1') })).issue, 'accepte');
    assert.deepEqual(await preparerEnvoiManuel(depot(), outilsEnvoiManuelReels(ENV), { ...q, filId: valeurFil('f8') }), { issue: 'refus', code: 'fil_hors_dossier', detail: null });
  });
});

describe('départ annoncé (lot L15) : un message de l\'équipe part dès que possible, hors fenêtre comprise', () => {
  const recu = new Date('2026-11-10T07:00:00Z'); // 8 h Paris
  it('toujours dans quelques minutes (le lancement du passage) : 11 h, 18 h, vendredi soir', () => {
    assert.equal(departPrevu(new Date('2026-11-10T10:00:00Z'), recu).toISOString(), '2026-11-10T10:03:00.000Z');
    assert.equal(departPrevu(new Date('2026-11-10T17:00:00Z'), recu).toISOString(), '2026-11-10T17:03:00.000Z'); // 18 h : plus de report au lendemain
    assert.equal(departPrevu(new Date('2026-11-13T17:00:00Z'), recu).toISOString(), '2026-11-13T17:03:00.000Z');
  });
  it('message de la cliente de moins de 30 minutes : aucune attente (plus d\'âge minimal)', () => {
    assert.equal(departPrevu(new Date('2026-11-10T10:00:00Z'), new Date('2026-11-10T09:50:00Z')).toISOString(), '2026-11-10T10:03:00.000Z');
  });
  it('libelleDepart : heure de Paris ; valeur invalide : rien', () => {
    assert.match(libelleDepart(String(Date.parse('2026-11-11T10:00:00Z')))!, /^le 11\/11 à 11 h 00$/);
    assert.equal(libelleDepart('abc'), null);
    assert.equal(libelleDepart(null), null);
  });
});

describe('Server Actions de l\'envoi manuel (garde de source : le fichier a le \'use server\', il ne tourne pas sous node --test)', () => {
  const source = readFileSync(new URL('../app/(app)/dossiers/[id]/commandes-envoi-manuel.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  const corps = (nom: string): string => {
    const debut = source.indexOf(`export async function ${nom}(`);
    assert.ok(debut >= 0, nom);
    const suite = source.indexOf('\nexport async function ', debut + 1);
    return source.slice(debut, suite < 0 ? undefined : suite);
  };
  it('chaque action exportée relit la session côté serveur avant tout le reste (une action se poste sans passer par la page)', () => {
    const exportees = [...source.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]!);
    assert.deepEqual(exportees.sort(), ['annuler', 'repondre']);
    for (const nom of exportees) assert.match(corps(nom), /\{\s*const auteur = await membre\(\);/, `${nom} : membre() en premier`);
    assert.match(source, /async function membre\(\)[\s\S]*?roleDe\(adresse, autorisee\(adresse\), process\.env\.ADRESSES_ADMIN\) === null\) redirect\('\/connexion'\)/);
  });
  it('repondre : le lancement est journalisé AVANT l\'appel de l\'API, l\'issue après, la redirection hors de tout try', () => {
    const c = corps('repondre');
    const [j, l, n] = [c.indexOf('journaliserLancementManuel('), c.indexOf("lancerPassage(jeton, 'manuels')"), c.indexOf('noterIssueLancement(')];
    assert.ok(j > 0 && l > j && n > l, `${j} ${l} ${n}`);
    assert.ok(c.indexOf('preparerEnvoiManuel(') < j, 'les règles passent avant le journal et le lancement');
    assert.doesNotMatch(c, /\btry\b/);
  });
  it('annuler : n\'appelle ni le lancement d\'un passage ni le journal', () => {
    assert.doesNotMatch(corps('annuler'), /lancerPassage|journaliserLancement/);
  });
});

describe('texte de la réponse programmée (826, 2026-12-28)', () => {
  const le = new Date('2026-12-28T09:37:15Z');
  const m = (minutes: number, texte: string, brouillon = true) => ({ brouillon, texte, date: le.getTime() + minutes * 60_000 });
  const ancien = m(-310, `${LIGNE_MANUEL}\n\nAncien texte, réponse annulée.`);
  it('un ancien brouillon annulé n\'est jamais montré à la place : le bon, ou rien', () => {
    assert.equal(texteProgramme([ancien], le), null, 'lecture de Gmail plus vieille que la réponse');
    assert.equal(texteProgramme([ancien, m(-0.05, `${LIGNE_MANUEL}\n\nNouveau texte.`)], le), 'Nouveau texte.');
    assert.equal(texteProgramme([m(0.1, 'Brouillon tapé dans Gmail.'), m(0.1, `${LIGNE_MANUEL}\n\nParti.`, false)], le), null);
  });
});
