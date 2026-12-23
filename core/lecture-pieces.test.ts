// Lecture des pièces par l'IA (core/lecture-pieces.ts) : schéma fermé, signatures, sélection, plafonds, coûts, report, jointure au ticket.
// Faux client Claude et faux Gmail seulement : aucun appel réel. Octets synthétiques (signatures seules, aucune image réelle).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import {
  BUDGET_PASSAGE_MS, CLE_LECTURE_PIECES, MODELE_PIECES, PDF_JETONS_MAX, PIECES_MAX_PAR_FIL, PIECES_MAX_PAR_PASSAGE, SCHEMA_JSON_PIECE, SCHEMA_PIECE, SIGNATURES,
  TAILLE_MAX_OCTETS, budgetNeuf, consignePiece, formatDe, lectureOuverte, lirePiecesDuFil, lireUnePiece, parametresPiece, piecesPourTicket, trierPieces,
} from './lecture-pieces.ts';
import type { AppelPiece, ClientPieces, ContexteLecture, DepsPieces, DescriptionPiece } from './lecture-pieces.ts';
import { MODELE_B } from './classifieurs.ts';
import type { CodesPiece, PieceLue } from './route/pieces.ts';
import { afficheEnLigne } from '../application/lib/pieces-jointes.ts';
import { MODELE_PIECES_COUTS } from '../store/appels-ia.ts';

const JPEG = (n = 32): Uint8Array => Uint8Array.from([0xff, 0xd8, 0xff, ...new Array(n).fill(0x11)]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0]);
const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const HEIC = Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);

const CODES: CodesPiece = {
  type_piece: 'photo_produit', produit_visible: true, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'oui',
  code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet',
  nom_concordant: 'sans_objet', attestation_datee: 'sans_objet', numero_concordant: 'sans_objet', identite_visible: false,
};
const CTX: ContexteLecture = { intention: 'erreur_preparation', carrierCode: 'GLS_DFR', prenom: null };

const reponse = (json: unknown, p: { stop?: string; usage?: Record<string, number> } = {}) => ({
  stop_reason: p.stop ?? 'end_turn',
  content: [{ type: 'text', text: typeof json === 'string' ? json : JSON.stringify(json) }],
  usage: p.usage ?? { input_tokens: 1800, output_tokens: 90, cache_creation_input_tokens: 0, cache_read_input_tokens: 600 },
});

interface Faux extends ClientPieces { appels: any[]; comptages: any[] }
function client(f: (n: number, params: any) => any, jetonsPdf = 3000): Faux {
  const appels: any[] = [];
  const comptages: any[] = [];
  return {
    appels, comptages,
    messages: {
      async create(params) { appels.push(params); return f(appels.length, params); },
      async countTokens(params) { comptages.push(params); return { input_tokens: jetonsPdf }; },
    },
  };
}

const desc = (i: number, p: Partial<DescriptionPiece> = {}): DescriptionPiece => ({
  messageId: `m${i}`, cle: `${i}`, type: 'image/jpeg', taille: 1000, attachmentId: `att${i}`, emailJoint: false, ...p,
});

function deps(c: ClientPieces, octets: (id: string) => Uint8Array = () => JPEG(), p: Partial<DepsPieces> = {}) {
  const lignes: AppelPiece[] = [];
  const comptes: Record<string, number> = {};
  const lectures: string[] = [];
  const d: DepsPieces = {
    client: c,
    lireOctets: async (m, a) => { lectures.push(`${m}/${a}`); return octets(a); },
    ecrireAppel: async (a) => { lignes.push(a); return true; },
    compter: (cle, n = 1) => { comptes[cle] = (comptes[cle] ?? 0) + n; },
    ...p,
  };
  return { d, lignes, comptes, lectures };
}

describe('schéma fermé (§5)', () => {
  it('JSON Schema envoyé : enums et booléens seulement, aucun champ texte libre, aucune propriété additionnelle', () => {
    const schema = (parametresPiece(PNG, 'png', CTX) as any).output_config.format.schema;
    assert.equal(schema.type, 'object');
    assert.equal(schema.additionalProperties, false);
    const champs = Object.entries(schema.properties as Record<string, any>);
    assert.equal(champs.length, 13);
    for (const [nom, def] of champs) {
      assert.ok(def.type === 'boolean' || (def.type === 'string' && Array.isArray(def.enum) && def.enum.length > 0), `${nom} : ${JSON.stringify(def)}`);
    }
    assert.deepEqual([...schema.required].sort(), champs.map(([n]) => n).sort());
    assert.doesNotMatch(JSON.stringify(schema), /"type":"string"(?![^}]*"enum")/);
  });
  it('même domaine que le schéma zod de validation (chaque enum, chaque champ)', () => {
    const zod = zodOutputFormat(SCHEMA_PIECE).schema as any;
    assert.deepEqual(Object.keys(SCHEMA_JSON_PIECE.properties).sort(), Object.keys(zod.properties).sort());
    for (const [nom, def] of Object.entries(SCHEMA_JSON_PIECE.properties) as [string, any][]) {
      if (def.type === 'boolean') assert.equal(zod.properties[nom].type, 'boolean', nom);
      else assert.ok((SCHEMA_PIECE.shape[nom as keyof typeof SCHEMA_PIECE.shape] as unknown as { options: string[] }).options.join() === def.enum.join(), nom);
    }
  });
  it('validation côté client : un champ libre ou une valeur hors liste est refusé', () => {
    assert.equal(SCHEMA_PIECE.safeParse(CODES).success, true);
    assert.equal(SCHEMA_PIECE.safeParse({ ...CODES, nom: 'Camille' }).success, false);
    assert.equal(SCHEMA_PIECE.safeParse({ ...CODES, type_piece: 'passeport de Camille' }).success, false);
  });
});

describe('signatures et sélection', () => {
  it('égalité avec application/lib/pieces-jointes.ts (recopie : même liste de types, même réponse par octets)', () => {
    const source = readFileSync(new URL('../application/lib/pieces-jointes.ts', import.meta.url), 'utf8');
    const types = [...source.matchAll(/^ {2}'([a-z/]+)': \(o\) =>/gm)].map((m) => m[1]);
    assert.deepEqual(types.sort(), Object.keys(SIGNATURES).sort());
    for (const octets of [JPEG(), PNG, PDF, WEBP, GIF, HEIC, new Uint8Array(0), Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20])]) {
      for (const type of Object.keys(SIGNATURES) as (keyof typeof SIGNATURES)[]) assert.equal(SIGNATURES[type](octets), afficheEnLigne(type, octets), type);
    }
  });
  it('format par la signature, jamais par le type annoncé ; HEIC refusé', () => {
    assert.equal(formatDe(JPEG()), 'jpeg');
    assert.equal(formatDe(PDF), 'pdf');
    assert.equal(formatDe(WEBP), 'webp');
    assert.equal(formatDe(HEIC), null);
  });
  it('tri sans téléchargement : e-mail joint, sans attachmentId, type non lisible, taille annoncée > 5 Mo, plus de 5 pièces', () => {
    assert.deepEqual(trierPieces([desc(1), desc(2, { emailJoint: true, type: 'message/rfc822' })]).nonLue, 'format');
    assert.deepEqual(trierPieces([desc(1, { type: 'image/heic' })]).nonLue, 'format');
    assert.deepEqual(trierPieces([desc(1, { attachmentId: null })]).nonLue, 'format');
    assert.deepEqual(trierPieces([desc(1, { taille: TAILLE_MAX_OCTETS + 1 })]).nonLue, 'taille');
    assert.deepEqual(trierPieces([desc(1, { taille: TAILLE_MAX_OCTETS })]), { aLire: [desc(1, { taille: TAILLE_MAX_OCTETS })], nonLue: null });
    assert.deepEqual(trierPieces(Array.from({ length: PIECES_MAX_PAR_FIL + 1 }, (_, i) => desc(i))), { aLire: [], nonLue: 'nombre' });
  });
  it('interrupteur : absente ou oui, ouverte ; toute autre valeur, coupée', () => {
    assert.equal(CLE_LECTURE_PIECES, 'lecture_pieces_active');
    assert.equal(lectureOuverte(null), true);
    assert.equal(lectureOuverte(undefined), true);
    assert.equal(lectureOuverte('oui'), true);
    for (const v of ['non', 'Oui', 'ouvert', '', '1']) assert.equal(lectureOuverte(v), false, v);
  });
});

describe('appel (faux client)', () => {
  it('modèle Haiku 5.5 (TOUT-HAIKU-1219), une pièce par appel, image avant la consigne, aucun nom ni identifiant Gmail transmis', async () => {
    assert.equal(MODELE_PIECES, MODELE_B);
    assert.equal(MODELE_PIECES, 'claude-haiku-5-5');
    assert.equal(MODELE_PIECES_COUTS, MODELE_PIECES);
    const c = client(() => reponse(CODES));
    const r = await lireUnePiece(c, JPEG(), 'jpeg', { intention: 'livre_non_recu', carrierCode: 'GLS_DEU', prenom: 'Camille' });
    assert.equal(r.ok, true);
    const p = c.appels[0];
    assert.equal(p.model, MODELE_PIECES);
    assert.equal(p.output_config.effort, 'low');
    assert.equal(p.tools, undefined);
    assert.equal(p.tool_choice, undefined);
    assert.equal(p.thinking, undefined);
    const contenu = p.messages[0].content;
    assert.equal(contenu.length, 2);
    assert.equal(contenu[0].type, 'image');
    assert.equal(contenu[0].source.media_type, 'image/jpeg');
    assert.match(contenu[1].text, /Prénom attendu sur l'attestation et sur la pièce d'identité : Camille/);
    assert.match(contenu[1].text, /non-réception GLS/);
    assert.doesNotMatch(JSON.stringify(p), /CNI_Canari|att1|m1\b/);
  });
  it('PDF : bloc document, compté d\'abord ; au-delà de 20 000 jetons, refusé sans appel facturé', async () => {
    const c = client(() => reponse(CODES), PDF_JETONS_MAX + 1);
    const r = await lireUnePiece(c, PDF, 'pdf', CTX);
    assert.deepEqual(r.ok ? null : r.motif, 'pdf_long');
    assert.equal(c.appels.length, 0);
    assert.equal(c.comptages.length, 1);
    assert.equal(c.comptages[0].messages[0].content[0].type, 'document');
    const ok = client(() => reponse(CODES));
    assert.equal((await lireUnePiece(ok, PDF, 'pdf', CTX)).ok, true);
    assert.equal(ok.appels[0].messages[0].content[0].source.media_type, 'application/pdf');
  });
  it('refus, tronqué, champ libre, JSON invalide : échec de la pièce, jamais une valeur inventée', async () => {
    const motif = async (f: () => any) => { const r = await lireUnePiece(client(f), JPEG(), 'jpeg', CTX); return r.ok ? 'ok' : r.motif; };
    assert.equal(await motif(() => reponse(CODES, { stop: 'refusal' })), 'refus');
    assert.equal(await motif(() => reponse(CODES, { stop: 'max_tokens' })), 'tronque');
    assert.equal(await motif(() => reponse({ ...CODES, nom_lu: 'Camille Exemple' })), 'hors_schema');
    assert.equal(await motif(() => reponse('pas du json')), 'json_invalide');
  });
  it('pièce non demandée (G4) : consigne neutre, ni formulaire attendu ni prénom ; la pièce demandée garde la sienne', () => {
    const neutre = consignePiece({ intention: 'non_demandee', carrierCode: 'GLS_DFR', prenom: 'Alice' });
    assert.match(neutre, /aucune pièce n'était demandée : décris-la seulement/);
    assert.doesNotMatch(neutre, /Formulaire attendu|Prénom attendu|Alice|demandée par ce flux/);
    const flux4 = consignePiece({ intention: 'livre_non_recu', carrierCode: 'GLS_DFR', prenom: 'Alice' });
    assert.match(flux4, /Pièce demandée par ce flux/);
    assert.match(flux4, /Formulaire attendu : attestation de non-réception GLS/);
    // DOCUMENTS-IA-1223 : le n° de la commande ou du colis, comparé par la lecture ; aucun autre caractère que ceux d'un n°.
    assert.doesNotMatch(flux4, /Numéros attendus/);
    assert.match(consignePiece({ intention: 'livre_non_recu', carrierCode: 'GLS_DFR', prenom: null, numeros: ['#15432', '00 12\n<b>'] }), /Numéros attendus sur l'attestation \(commande ou colis, un seul suffit\) : 15432, 0012b\./);
    assert.doesNotMatch(consignePiece({ intention: 'non_demandee', carrierCode: null, prenom: null, numeros: ['#15432'] }), /15432/);
  });
  it('paramètres : schéma fermé dans output_config, aucun forçage d\'outil (les modèles 5.5 le refusent)', () => {
    const p = parametresPiece(PNG, 'png', CTX) as any;
    assert.equal(p.output_config.format.type, 'json_schema');
    assert.equal(p.output_config.format.schema.additionalProperties, false);
  });
});

describe('lecture d\'un fil : plafonds, coûts, report, arrêt', () => {
  it('une ligne appels_ia par appel, comptes de jetons, codes rendus dans l\'ordre', async () => {
    const c = client(() => reponse(CODES));
    const { d, lignes, comptes } = deps(c);
    const r = await lirePiecesDuFil([desc(1), desc(2)], CTX, budgetNeuf(), d);
    assert.equal(r.type, 'lu');
    assert.deepEqual(r.type === 'lu' ? r.lecture.lues.map((p) => p.rang) : null, [1, 2]);
    assert.equal(c.appels.length, 2);
    assert.equal(lignes.length, 2);
    for (const l of lignes) assert.deepEqual(l, { modele: MODELE_PIECES, jetons: { inputTokens: 1800, outputTokens: 90, cacheCreationTokens: 0, cacheReadTokens: 600 } });
    assert.equal(comptes.pieces_appels, 2);
    assert.equal(comptes.pieces_jetons_entree, 3600);
    assert.equal(comptes.pieces_lues, 2);
  });
  it('écriture appels_ia en échec (rend faux ou lève) : jetons de l\'appel gardés dans les comptes pieces_cout_en_echec_*, jamais perdus', async () => {
    for (const ecrire of [async () => false, async () => { throw new Error('base'); }]) {
      const c = client(() => reponse(CODES, { usage: { input_tokens: 1500, output_tokens: 80, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } }));
      const { d, comptes } = deps(c, undefined, { ecrireAppel: ecrire });
      await lirePiecesDuFil([desc(1), desc(2)], CTX, budgetNeuf(), d);
      assert.equal(comptes.pieces_cout_en_echec, 2);
      assert.equal(comptes.pieces_cout_en_echec_jetons_entree, 3000);
      assert.equal(comptes.pieces_cout_en_echec_jetons_sortie, 160);
    }
    const ok = deps(client(() => reponse(CODES)));
    await lirePiecesDuFil([desc(1)], CTX, budgetNeuf(), ok.d);
    assert.equal(Object.keys(ok.comptes).some((k) => k.startsWith('pieces_cout_en_echec')), false);
  });
  it('panne passagère (deux fois de suite) : report, la décision attend ; une passagère isolée est réessayée', async () => {
    const limite = () => { throw new Anthropic.RateLimitError(429, {}, 'x', new Headers()); };
    const c = client(limite);
    const { d, comptes } = deps(c);
    assert.deepEqual(await lirePiecesDuFil([desc(1)], CTX, budgetNeuf(), d), { type: 'reporte' });
    assert.equal(comptes.pieces_reportees, 1);
    const une = client((n) => (n === 1 ? limite() : reponse(CODES)));
    const r = await lirePiecesDuFil([desc(1)], CTX, budgetNeuf(), deps(une).d);
    assert.equal(r.type === 'lu' && r.lecture.nonLue, null);
  });
  it('erreur fatale (clé) : plus aucun appel du passage ; une requête refusée (400) ne vise qu\'une pièce', async () => {
    const b = budgetNeuf();
    const cle = client(() => { throw new Anthropic.AuthenticationError(401, {}, 'x', new Headers()); });
    const r = await lirePiecesDuFil([desc(1)], CTX, b, deps(cle).d);
    assert.equal(r.type === 'lu' && r.lecture.nonLue, 'arret');
    assert.equal(b.arrete, true);
    const apres = client(() => reponse(CODES));
    const r2 = await lirePiecesDuFil([desc(2)], CTX, b, deps(apres).d);
    assert.equal(r2.type === 'lu' && r2.lecture.nonLue, 'arret');
    assert.equal(apres.appels.length, 0);
    const b2 = budgetNeuf();
    const mauvaise = client(() => { throw new Anthropic.BadRequestError(400, {}, 'x', new Headers()); });
    const r3 = await lirePiecesDuFil([desc(1)], CTX, b2, deps(mauvaise).d);
    assert.equal(r3.type === 'lu' && r3.lecture.nonLue, 'echec_modele');
    assert.equal(b2.arrete, false);
  });
  it('plafonds : PIECES_MAX_PAR_PASSAGE pièces par passage (500 depuis le 2026-11-24), BUDGET_PASSAGE_MS au total ; au-delà, pieces_non_lues sans appel', async () => {
    const b = budgetNeuf();
    const c = client(() => reponse(CODES));
    for (let f = 0; f < PIECES_MAX_PAR_PASSAGE / 4; f++) await lirePiecesDuFil([1, 2, 3, 4].map((i) => desc(10 * f + i)), CTX, b, deps(c).d);
    assert.equal(c.appels.length, PIECES_MAX_PAR_PASSAGE);
    const r = await lirePiecesDuFil([desc(99)], CTX, b, deps(c).d);
    assert.equal(r.type === 'lu' && r.lecture.nonLue, 'plafond');
    let t = 0;
    const lent = client(() => reponse(CODES));
    const b2 = budgetNeuf();
    const { d } = deps(lent, undefined, { maintenantMs: () => t });
    await lirePiecesDuFil([desc(1)], CTX, b2, d);
    t = BUDGET_PASSAGE_MS + 1;
    const r2 = await lirePiecesDuFil([desc(2)], CTX, b2, d);
    assert.equal(r2.type === 'lu' && r2.lecture.nonLue, 'budget');
    assert.equal(lent.appels.length, 1);
  });
  it('contenu non conforme à sa signature, ou plus grand que 5 Mo constatés : non lu, sans appel', async () => {
    const c = client(() => reponse(CODES));
    const r = await lirePiecesDuFil([desc(1)], CTX, budgetNeuf(), deps(c, () => HEIC).d);
    assert.equal(r.type === 'lu' && r.lecture.nonLue, 'format');
    const r2 = await lirePiecesDuFil([desc(1)], CTX, budgetNeuf(), deps(c, () => JPEG(TAILLE_MAX_OCTETS)).d);
    assert.equal(r2.type === 'lu' && r2.lecture.nonLue, 'taille');
    const r3 = await lirePiecesDuFil([desc(1)], CTX, budgetNeuf(), deps(c, () => { throw Object.assign(new Error('x'), { statut: 413 }); }).d);
    assert.equal(r3.type === 'lu' && r3.lecture.nonLue, 'taille');
    assert.equal(c.appels.length, 0);
  });
  it('cache de l\'ombre : une pièce déjà lue dans l\'exécution ne rappelle pas le modèle et n\'écrit aucune ligne', async () => {
    const c = client(() => reponse(CODES));
    const cache = new Map<string, CodesPiece>();
    const a = deps(c, undefined, { cache });
    await lirePiecesDuFil([desc(1)], CTX, budgetNeuf(), a.d);
    const b = deps(c, undefined, { cache });
    const r = await lirePiecesDuFil([desc(1)], CTX, budgetNeuf(), b.d);
    assert.equal(c.appels.length, 1);
    assert.equal(b.lignes.length, 0);
    assert.equal(b.comptes.pieces_cache, 1);
    assert.deepEqual(r.type === 'lu' ? r.lecture.lues[0]!.codes : null, CODES);
  });
});

describe('jointure au ticket Futurlog (fonction pure, non branchée)', () => {
  const lue = (rang: number, format: PieceLue['format'], type: CodesPiece['type_piece'] = 'photo_produit'): PieceLue => ({ rang, format, codes: { ...CODES, type_piece: type } });
  it('.jpeg devient .jpg, noms générés, webp et gif exclus, type attendu seulement', () => {
    assert.deepEqual(piecesPourTicket([lue(1, 'jpeg'), lue(2, 'webp'), lue(3, 'png'), lue(4, 'gif'), lue(5, 'pdf', 'facture')], 'flux_3'), [
      { rang: 1, nom: 'piece-1.jpg', type: 'image/jpeg' }, { rang: 3, nom: 'piece-2.png', type: 'image/png' },
    ]);
    assert.deepEqual(piecesPourTicket([lue(1, 'pdf', 'attestation'), lue(2, 'jpeg', 'piece_identite'), lue(3, 'jpeg')], 'flux_4'), [
      { rang: 1, nom: 'piece-1.pdf', type: 'application/pdf' }, { rang: 2, nom: 'piece-2.jpg', type: 'image/jpeg' },
    ]);
  });
  it('flux 3 : les deux attestations de T4 ne sont pas jointes au ticket (seules les photos le sont) et ne comptent pas dans les 3 pièces', () => {
    assert.deepEqual(piecesPourTicket([lue(1, 'jpeg'), lue(2, 'pdf', 'attestation'), lue(3, 'pdf', 'attestation'), lue(4, 'png'), lue(5, 'jpeg')], 'flux_3'), [
      { rang: 1, nom: 'piece-1.jpg', type: 'image/jpeg' }, { rang: 4, nom: 'piece-2.png', type: 'image/png' }, { rang: 5, nom: 'piece-3.jpg', type: 'image/jpeg' },
    ]);
  });
  it('plus de 3 pièces retenues : null (traitement humain, aucune fusion)', () => {
    assert.equal(piecesPourTicket([1, 2, 3, 4].map((i) => lue(i, 'jpeg')), 'flux_3'), null);
    assert.equal(piecesPourTicket([1, 2, 3].map((i) => lue(i, 'jpeg')), 'flux_3')?.length, 3);
  });
});
