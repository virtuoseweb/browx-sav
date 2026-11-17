// Fiche de validation (migration 0038) : lib/validation-dossier.ts appelé pour de vrai, avec les vrais contrôles de « Relancer le flux »
// (controlerRelance), la vraie analyse du fil (jobs/entree.ts analyserFil), la vraie lecture des signatures (core/lecture-pieces.ts formatDe) et la
// vraie saisie (store/validations.ts). Seuls Gmail (lecture du fil, téléchargement d'une pièce) et la base sont des doubles. Aucun réseau.
// Mutants attendus (chacun fait échouer ce fichier) : retirer le refus `fil_pris_en_main`, la comparaison au message décidé, la signature
// téléchargée (raisonOctets), le plafond de 5 Mo, ou le contrôle de « Relancer le flux ».
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FilGmail, MessageGmail, PieceJointe } from '../../connectors/gmail.ts';
import type { BlocagesRelance } from '../../store/relance-fil.ts';
import type { FicheOuverte } from '../../store/validations.ts';
import { valeurEmpreinte } from './pieces-jointes.ts';
import { piecesProposees, preparerValidation, raisonPieceAnnoncee } from './validation-dossier.ts';
import type { DemandeValidation, DepotValidation, OutilsValidation } from './validation-dossier.ts';
import type { Lecture } from './lecture-directe.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const BOITE = 'sav@browx.example';
const FIL = '18c2a3b4d5e6f708';
const MAINTENANT = new Date('2026-11-17T10:00:00Z');
const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2]);
const HEIC = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

const piece = (cle: string, o: Partial<PieceJointe> = {}): PieceJointe => ({ cle, nom: `photo-${cle}.jpg`, type: 'image/jpeg', taille: 8, attachmentId: `x${cle}`, enLigne: false, emailJoint: false, ...o });
const msg = (id: string, o: Partial<MessageGmail> = {}): MessageGmail => ({
  id, labelIds: [], date: Date.parse('2026-11-12T08:00:00Z'), entetes: { 'message-id': `<${id}@exemple.test>`, ...AUTH }, de: { nom: 'Cliente Test', adresse: 'cliente@exemple.test' },
  repondreA: null, a: [], objet: 'Erreur de produit', texte: 'Bonjour, j\'ai reçu la mauvaise teinte.', piecesJointes: false, ...o,
});
// m1 : la plainte ; m2 : la réponse avec les photos (dernier message, décidé par le routeur : pieces_rattachees).
const filDeBase = (): FilGmail => ({
  id: FIL, messages: [
    msg('m1'),
    msg('m2', { date: Date.parse('2026-11-13T08:00:00Z'), texte: 'Voici les photos.', piecesJointes: true, pieces: [piece('2'), piece('3', { nom: 'bon.pdf', type: 'application/pdf' }), piece('4', { nom: 'IMG.HEIC', type: 'image/heic' })] }),
  ],
} as FilGmail);

const FICHE_F2: FicheOuverte = { code: 'F2', messageVu: 'm2', commande: '#15400' };
const SANS: BlocagesRelance = { autos: [], manuels: [], ticketsF1: [] };

function monde(o: { fiche?: FicheOuverte | null; humain?: boolean; fil?: FilGmail; octets?: Record<string, Uint8Array | 'refus' | 'trop'>; arret?: boolean; blocages?: Partial<BlocagesRelance> } = {}) {
  const telecharges: string[] = [];
  const depot: DepotValidation = {
    arret: async () => o.arret ?? false,
    fils: async (id) => (id === 7 ? [FIL] : null),
    blocages: async () => ({ ...SANS, ...o.blocages }),
    nos: async () => ({ messageIds: [], gmailIds: [] }),
    humain: async () => o.humain ?? false,
    fiche: async () => (o.fiche === undefined ? FICHE_F2 : o.fiche),
  };
  const octets = o.octets ?? { x2: JPEG, x3: PDF, x4: HEIC };
  const outils: OutilsValidation = {
    boite: BOITE,
    lireFil: async (): Promise<Lecture<FilGmail>> => ({ etat: 'ok', valeur: o.fil ?? filDeBase() }),
    lirePiece: async (m, a): Promise<Lecture<Uint8Array>> => {
      telecharges.push(`${m}/${a}`);
      const v = octets[a];
      if (v === undefined || v === 'refus') return { etat: 'indisponible', raison: 'erreur', code: null };
      if (v === 'trop') return { etat: 'indisponible', raison: 'erreur', code: null, statut: 413 };
      return { etat: 'ok', valeur: v };
    },
  };
  return { depot, outils, telecharges };
}

const CHAMPS_F2 = { sku: 'LL1274980', quantite: '1', produit_et_quantite_commandes: '1 × Teinte brune', produit_et_quantite_recus: '1 × Teinte blonde' };
const demande = (o: Partial<DemandeValidation> = {}): DemandeValidation => ({
  role: 'equipe', auteur: 'membre@exemple.test', confirme: true, dossierId: 7, filId: FIL, vu: valeurEmpreinte('m2'), champs: CHAMPS_F2,
  cite: valeurEmpreinte('m1'), pieces: [`${valeurEmpreinte('m2')}/2`, `${valeurEmpreinte('m2')}/3`], maintenant: MAINTENANT, ...o,
});

describe('preparerValidation : la ligne de 0038, sinon un refus nommé', () => {
  it('F2 : code, commande et message vu pris de la décision ; pièces téléchargées, format lu dans les octets, nom généré ; message cité par son identifiant', async () => {
    const w = monde();
    const r = await preparerValidation(w.depot, w.outils, demande());
    assert.deepEqual(r, {
      ok: true,
      ligne: {
        dossierId: 7, filId: FIL, codeAction: 'F2', commande: '#15400', auteur: 'membre@exemple.test', messageVu: 'm2', messageCite: 'm1', variables: CHAMPS_F2,
        pieces: [
          { message: 'm2', partie: '2', rang: 1, fichier: 'piece-1.jpg', format: 'jpeg', taille: JPEG.byteLength },
          { message: 'm2', partie: '3', rang: 2, fichier: 'piece-2.pdf', format: 'pdf', taille: PDF.byteLength },
        ],
      },
    });
    assert.deepEqual(w.telecharges, ['m2/x2', 'm2/x3']);
  });

  it('F3 : date et signature ; aucun message cité', async () => {
    const w = monde({ fiche: { code: 'F3', messageVu: 'm2', commande: '#15400' } });
    const r = await preparerValidation(w.depot, w.outils, demande({ champs: { date_livraison: '2026-11-05', signature_livraison: 'sans signature' }, cite: '' }));
    assert.ok(r.ok);
    assert.deepEqual([r.ligne.codeAction, r.ligne.messageCite, r.ligne.variables], ['F3', null, { date_livraison: '05/11/2026', signature_livraison: 'sans signature' }]);
  });

  it('jamais sur un fil pris en main, sans fiche du routeur, ni quand la cliente a écrit après la décision ou après ce que la page montrait', async () => {
    const pris = monde({ humain: true });
    assert.deepEqual(await preparerValidation(pris.depot, pris.outils, demande()), { ok: false, code: 'fil_pris_en_main', detail: null });
    const sansFiche = monde({ fiche: null });
    assert.deepEqual(await preparerValidation(sansFiche.depot, sansFiche.outils, demande()), { ok: false, code: 'fiche_inconnue', detail: null });
    const fil = filDeBase();
    fil.messages.push(msg('m3', { date: Date.parse('2026-11-14T08:00:00Z'), texte: 'Finalement je garde le produit.' }));
    const apres = monde({ fil });
    assert.deepEqual(await preparerValidation(apres.depot, apres.outils, demande()), { ok: false, code: 'validation_perimee', detail: null });
    const page = monde();
    assert.deepEqual(await preparerValidation(page.depot, page.outils, demande({ vu: valeurEmpreinte('m1') })), { ok: false, code: 'validation_perimee', detail: null });
    assert.deepEqual(page.telecharges, [], 'aucun téléchargement avant les contrôles');
  });

  it('les contrôles de « Relancer le flux » d\'abord : confirmation, arrêt, réponse en cours sur le fil', async () => {
    const w = monde();
    assert.equal((await preparerValidation(w.depot, w.outils, demande({ confirme: false })) as { code: string }).code, 'confirmation_requise');
    const arret = monde({ arret: true });
    assert.equal((await preparerValidation(arret.depot, arret.outils, demande()) as { code: string }).code, 'arret_actif');
    const encours = monde({ blocages: { autos: ['planifie'] } });
    assert.equal((await preparerValidation(encours.depot, encours.outils, demande()) as { code: string }).code, 'envoi_automatique_en_attente');
    assert.deepEqual(encours.telecharges, []);
  });

  it('une pièce écartée l\'est avec sa raison et son nom, jamais en silence : HEIC, webp, trop lourde, illisible, introuvable', async () => {
    const heic = monde();
    assert.deepEqual(await preparerValidation(heic.depot, heic.outils, demande({ pieces: [`${valeurEmpreinte('m2')}/4`] })), { ok: false, code: 'piece_type_refuse', detail: 'IMG.HEIC' });
    assert.deepEqual(heic.telecharges, [], 'type annoncé refusé sans téléchargement');
    const deguisee = monde({ octets: { x2: WEBP } });
    assert.deepEqual(await preparerValidation(deguisee.depot, deguisee.outils, demande({ pieces: [`${valeurEmpreinte('m2')}/2`] })), { ok: false, code: 'piece_type_refuse', detail: 'photo-2.jpg' });
    const lourde = monde({ octets: { x2: 'trop' } });
    assert.deepEqual(await preparerValidation(lourde.depot, lourde.outils, demande({ pieces: [`${valeurEmpreinte('m2')}/2`] })), { ok: false, code: 'piece_trop_lourde', detail: 'photo-2.jpg' });
    const grosse = new Uint8Array(5 * 1024 * 1024 + 1);
    grosse.set(JPEG);
    const lourdeLue = monde({ octets: { x2: grosse } });
    assert.deepEqual(await preparerValidation(lourdeLue.depot, lourdeLue.outils, demande({ pieces: [`${valeurEmpreinte('m2')}/2`] })), { ok: false, code: 'piece_trop_lourde', detail: 'photo-2.jpg' });
    const panne = monde({ octets: { x2: 'refus' } });
    assert.deepEqual(await preparerValidation(panne.depot, panne.outils, demande({ pieces: [`${valeurEmpreinte('m2')}/2`] })), { ok: false, code: 'piece_illisible', detail: 'photo-2.jpg' });
    const inconnue = monde();
    assert.deepEqual(await preparerValidation(inconnue.depot, inconnue.outils, demande({ pieces: [`${valeurEmpreinte('m2')}/9`] })), { ok: false, code: 'piece_introuvable', detail: '1' });
  });

  it('saisie, message cité et nombre de pièces : refus nommés', async () => {
    const w = monde();
    assert.deepEqual(await preparerValidation(w.depot, w.outils, demande({ champs: { ...CHAMPS_F2, sku: 'LL 12' } })), { ok: false, code: 'saisie_invalide', detail: 'sku' });
    assert.deepEqual(await preparerValidation(w.depot, w.outils, demande({ cite: valeurEmpreinte('inconnu') })), { ok: false, code: 'message_cite_absent', detail: null });
    assert.deepEqual(await preparerValidation(w.depot, w.outils, demande({ pieces: [] })), { ok: false, code: 'aucune_piece', detail: null });
    const v = `${valeurEmpreinte('m2')}/2`;
    assert.deepEqual(await preparerValidation(w.depot, w.outils, demande({ pieces: [v, v] })), { ok: false, code: 'piece_en_double', detail: null });
    assert.deepEqual(await preparerValidation(w.depot, w.outils, demande({ pieces: [v, `${valeurEmpreinte('m2')}/3`, `${valeurEmpreinte('m2')}/4`, `${valeurEmpreinte('m1')}/1`] })),
      { ok: false, code: 'trop_de_pieces', detail: null });
  });
});

describe('ce que la fiche propose', () => {
  it('messages de la cliente et toutes leurs pièces, chacune avec sa raison ; jamais un identifiant Gmail ; nos messages et brouillons exclus', () => {
    const p = piecesProposees([
      { id: 'm1', adresse: 'cliente@exemple.test', date: 1, pieces: [] },
      { id: 'n1', adresse: BOITE, date: 2, pieces: [{ cle: '1', nom: 'facture.pdf', type: 'application/pdf', taille: 10, telechargeable: true, emailJoint: false }] },
      { id: 'b1', adresse: 'cliente@exemple.test', date: 3, brouillon: true },
      { id: 'm2', adresse: 'cliente@exemple.test', date: 4, pieces: [
        { cle: '2', nom: 'a.jpg', type: 'image/jpeg', taille: 10, telechargeable: true, emailJoint: false },
        { cle: '3', nom: 'b.heic', type: 'image/heic', taille: 10, telechargeable: true, emailJoint: false },
        { cle: '4', nom: 'c.png', type: 'image/png', taille: 6 * 1024 * 1024, telechargeable: true, emailJoint: false },
        { cle: '5', nom: 'd.eml', type: 'message/rfc822', taille: 10, telechargeable: false, emailJoint: true },
      ] },
    ], BOITE);
    assert.deepEqual(p.messages.map((m) => m.valeur), [valeurEmpreinte('m1'), valeurEmpreinte('m2')]);
    assert.deepEqual(p.pieces.map((x) => [x.nom, x.raison]), [['a.jpg', null], ['b.heic', 'piece_type_refuse'], ['c.png', 'piece_trop_lourde'], ['d.eml', 'piece_illisible']]);
    assert.ok(!JSON.stringify(p).includes('"m2"') && !JSON.stringify(p).includes('"n1"'));
  });

  it('types annoncés : jpeg, png, pdf (et octet-stream à vérifier) ; webp et heic refusés tels quels', () => {
    for (const [type, raison] of [['image/jpeg', null], ['image/png', null], ['application/pdf', null], ['application/octet-stream', null], ['image/webp', 'piece_type_refuse'], ['image/heic', 'piece_type_refuse'], ['image/gif', 'piece_type_refuse']] as const) {
      assert.equal(raisonPieceAnnoncee({ type, taille: 10, telechargeable: true, emailJoint: false }), raison, type);
    }
  });
});
