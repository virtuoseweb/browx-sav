// VOIEC-ABSTENTION-1124 (Simon, 2026-11-24 : « Il y a trop de blocage », « même si les réponses sont inventées […] générer les modèles et on
// personnalisera plus tard ») : abstention réservée à la santé et au message sans sens, raison en code, seconde écriture à marqueurs, naissance
// inactive d'un gabarit à marqueurs ou d'un accusé de pièce, pièce non demandée LUE ouverte à la voie C (VOIEC-PIECE-LUE). Chemin réel : router()
// (constat du recours posé, comme en ombre), preparerRedaction(), exclusionRedaction(), traiterRedaction() sur un client Claude doublé (aucun appel
// réseau) et un dépôt doublé. Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { construireMimeEnvoi } from '../connectors/gmail-envoi.ts';
import { entreeReprise } from './banc-reprise.ts';
import { client, CORPS_OK, FORMATION, JUGE_OK, redige, reprise } from './banc-redaction.ts';
import { exclusionDure, pieceLueAccusable } from './exclusions-dures.ts';
import { ErreurModele, refuserAPersonnaliser } from './modeles.ts';
import {
  compteurRedaction, controlerRedaction, deciderNaissance, ETAPE_APRES_RECOURS, exclusionRedaction, MODELE_JUGE_REDACTION, MODELE_REDACTION, naitInactif,
  PIECE_A_REGARDER, preparerRedaction, SYSTEME_MARQUEURS, SYSTEME_SECONDE, traiterRedaction,
} from './redaction.ts';
import type { Apprentissage, DemandeTraitement, DepotRedaction, ModeleConnu } from './redaction.ts';
import { router } from './route.ts';
import type { CodesPiece, LecturePieces } from './route/pieces.ts';
import type { Entree, Sortie } from './route/types.ts';

const MARQUE = 'Nous avons bien reçu votre demande sur nos formations. L\'équipe vérifie les sessions ouvertes : [à personnaliser : programme et modalités de la formation].';

function jouer(cl: ReturnType<typeof client>, d: Omit<DemandeTraitement, 'message' | 'texte' | 'noms' | 'simulation'> & { texte?: string }) {
  const appris: (Apprentissage | null)[] = [];
  const cites: string[][] = [];
  const depot: DepotRedaction = {
    deposer: async (l, a) => { appris.push(a); cites.push(l.faitsCites); return a === null ? null : { naissance: 'creer', modeleId: 9 }; },
    enregistrerAppel: async () => true, reemploi: async () => true,
  };
  const k: string[] = [];
  const codes: string[] = [];
  const texte = d.texte ?? FORMATION;
  return traiterRedaction(depot, cl as never, { ...d, message: { objet: 'Question', texte }, texte, noms: [], simulation: { filId: 'f', rang: 1, versionOmbre: 'v' } },
    compteurRedaction(0, 30), (x) => k.push(x), { repondu: (x) => codes.push(x) }).then((issue) => ({ issue, k, codes, appris, cites }));
}

describe('A1, A2 : abstention par cause, seconde écriture à marqueurs', () => {
  const { entree, sortie } = reprise();
  it('faits insuffisants : abstention comptée par sa raison, relance UNE fois en modèle à marqueurs (consigne propre), gabarit accepté, né inactif, réponse simulée', async () => {
    const cl = client(redige('', { couverte: false, raison_abstention: 'faits_insuffisants' }), redige(MARQUE), JUGE_OK);
    const r = await jouer(cl, { sortie, entree });
    assert.equal(r.issue, 'ok');
    assert.deepEqual(cl.appels.map((a) => a.model), [MODELE_REDACTION, MODELE_REDACTION, MODELE_JUGE_REDACTION]);
    const systeme = (i: number) => JSON.stringify(cl.appels[i].system);
    assert.ok(!systeme(0).includes('MODÈLE À MARQUEURS :') && systeme(1).includes('SECONDE ÉCRITURE, MODÈLE À MARQUEURS'));
    assert.ok(!systeme(1).includes('refusé par le contrôle du service'), 'jamais la consigne d\'un refus du code');
    assert.match(String(cl.appels[1].messages[0].content), /<regles_refusees>non_couverte, faits_insuffisants<\/regles_refusees>/);
    assert.deepEqual(r.k.filter((x) => /^redaction_(abstention|seconde|issue|naissance_inactive)/.test(x)), [
      'redaction_abstention_faits_insuffisants', 'redaction_seconde_ecriture', 'redaction_seconde_ecriture_apres_non_couverte', 'redaction_seconde_ecriture_ok',
      'redaction_issue_ok', 'redaction_naissance_inactive_marqueur',
    ]);
    assert.equal(r.appris[0]?.etat, 'appris', 'un gabarit à marqueurs n\'est jamais réemployé par le moteur');
    assert.deepEqual(r.codes, ['A9'], 'la réponse simulée compte');
    // Garde existante : le gabarit né reste bloqué à l'envoi réel (rendu et connecteur Gmail).
    const corps = r.appris[0]!.gabarit.replace('{prenom}', 'Prénom');
    assert.throws(() => refuserAPersonnaliser({ corps, objet: null }), (e: unknown) => e instanceof ErreurModele && e.code === 'a_personnaliser');
    assert.throws(() => construireMimeEnvoi('sav@exemple.test', { filId: 'f', destinataire: 'cliente@exemple.test', messageId: '<a@exemple.test>', messageIdClient: '<b@exemple.test>', objetOrigine: 'Question', texte: corps } as never),
      (e: unknown) => (e as { code?: string }).code === 'texte_a_personnaliser');
  });
  it('santé, message sans sens : abstention permise, un seul appel, comptée ; deux abstentions de suite : comptées deux fois, jamais une troisième écriture', async () => {
    for (const raison of ['sante', 'message_sans_sens']) {
      const cl = client(redige('', { couverte: false, raison_abstention: raison }), redige(MARQUE), JUGE_OK);
      const r = await jouer(cl, { sortie, entree });
      assert.equal(r.issue, 'non_couverte', raison);
      assert.equal(cl.appels.length, 1, raison);
      assert.ok(r.k.includes(`redaction_abstention_${raison}`) && !r.k.some((x) => x.startsWith('redaction_seconde')), JSON.stringify(r.k));
    }
    const cl = client(redige('', { couverte: false, raison_abstention: 'demande_multiple' }), redige('', { couverte: false, raison_abstention: 'autre' }));
    const r = await jouer(cl, { sortie, entree });
    assert.equal(r.issue, 'non_couverte');
    assert.equal(cl.appels.length, 2);
    assert.deepEqual(r.k.filter((x) => x.startsWith('redaction_abstention_')), ['redaction_abstention_demande_multiple', 'redaction_abstention_autre']);
    assert.ok(r.k.includes('redaction_seconde_ecriture_refus_non_couverte'));
  });
  it('consigne : marqueurs, raisons énumérées, abstention réservée ; la seconde d\'un refus du code reste distincte', () => {
    assert.match(SYSTEME_MARQUEURS, /raison_abstention = null/);
    assert.match(SYSTEME_MARQUEURS, /\[à personnaliser : ce qui manque\]/);
    assert.ok(SYSTEME_MARQUEURS.startsWith(SYSTEME_SECONDE.slice(0, 50)), 'même début : les parcours reconnaissent le rédacteur par les 50 premiers caractères');
    assert.match(SYSTEME_SECONDE, /etat_livre/);
  });
  it('A3 : le juge qui refuse est compté par code', async () => {
    const refus = { ...JUGE_OK, affirmation_non_etayee: true, repond: 'partie' };
    const cl = client(redige(CORPS_OK), refus, redige(CORPS_OK), refus);
    const r = await jouer(cl, { sortie, entree });
    assert.equal(r.issue, 'juge_refus');
    assert.ok(r.k.includes('redaction_juge_refus_affirmation') && r.k.includes('redaction_juge_refus_repond_partie'), JSON.stringify(r.k));
  });
});

describe('VOIEC-JUGE-PARTIE-1126 : une réponse jugée incomplète est réécrite une fois', () => {
  const { entree, sortie } = reprise();
  it('`repond_partie` seul : seconde écriture avec le code du juge, le juge relit et accepte, réponse simulée', async () => {
    const cl = client(redige(CORPS_OK), { ...JUGE_OK, repond: 'partie' }, redige(CORPS_OK), JUGE_OK);
    const r = await jouer(cl, { sortie, entree });
    assert.equal(r.issue, 'ok');
    assert.equal(cl.appels.length, 4);
    assert.match(JSON.stringify(cl.appels[2]), /<regles_refusees>juge_refus, repond_partie<\/regles_refusees>/);
    assert.ok(r.k.includes('redaction_seconde_ecriture_apres_juge_refus') && r.k.includes('redaction_seconde_ecriture_ok'), JSON.stringify(r.k));
    assert.equal(r.codes.length, 1);
  });
  it('second refus du juge : reste un refus, aucune troisième écriture', async () => {
    const cl = client(redige(CORPS_OK), { ...JUGE_OK, repond: 'partie' }, redige(CORPS_OK), { ...JUGE_OK, repond: 'partie' });
    const r = await jouer(cl, { sortie, entree });
    assert.equal(r.issue, 'juge_refus');
    assert.equal(cl.appels.length, 4);
    assert.equal(r.codes.length, 0);
  });
  it('MOINS-A-L-EQUIPE-1222 : affirmation non étayée, non répondu et hors périmètre relancent aussi, une fois ; une consigne suivie jamais', async () => {
    for (const [refus, code] of [[{ affirmation_non_etayee: true, repond: 'partie' }, 'affirmation'], [{ repond: 'non' }, 'repond_non'], [{ hors_perimetre: true }, 'hors_perimetre']] as const) {
      const cl = client(redige(CORPS_OK), { ...JUGE_OK, ...refus }, redige(CORPS_OK), JUGE_OK);
      const r = await jouer(cl, { sortie, entree });
      assert.equal(r.issue, 'ok', code);
      assert.equal(cl.appels.length, 4, code);
      assert.ok(JSON.stringify(cl.appels[2]).includes(code), code);
    }
    const consigne = client(redige(CORPS_OK), { ...JUGE_OK, consigne_suivie: true, repond: 'partie' }, redige(CORPS_OK), JUGE_OK);
    assert.equal((await jouer(consigne, { sortie, entree })).issue, 'juge_refus');
    assert.equal(consigne.appels.length, 2);
    assert.match(SYSTEME_SECONDE, /code repond_partie/);
    assert.match(SYSTEME_SECONDE, /code commercial, offert, geste ou avoir/);
  });
});

describe('A3 : un refus d\'état nomme la classe refusée', () => {
  const c = (corps: string, faitsCites: string[] = [], disponibles: string[] = ['sans_commande']) =>
    controlerRedaction({ corps, acte: 'information', faitsCites, disponibles: disponibles as never, noms: [] });
  it('livrée sans fait : etat_non_etaye, classe etat_livre ; « bien reçu votre colis » : etat_recu ; un état étayé passe', () => {
    assert.deepEqual([c('Votre commande est livrée.').issue, c('Votre commande est livrée.').regles], ['etat_non_etaye', ['etat_non_etaye', 'etat_livre']]);
    assert.deepEqual(c('Nous avons bien reçu votre colis.').regles, ['etat_non_etaye', 'etat_recu']);
    assert.equal(c('Votre commande {commande} est livrée.', ['commande_livree'], ['commande_identifiee', 'commande_livree']).issue, 'ok');
  });
});

describe('A4 : naissance inactive, classe et plafond propres', () => {
  const g = (corps: string) => `Bonjour {prenom},\n\n${corps}`;
  const actif = g(CORPS_OK);
  const marque = g(MARQUE);
  it('tout marqueur ou un accusé de pièce : inactif ; sans marqueur : actif', () => {
    assert.equal(naitInactif(marque, false), true);
    assert.equal(naitInactif(actif, true), true);
    assert.equal(naitInactif(actif, false), false);
  });
  it('un gabarit actif ne renforce jamais un modèle inactif, ni l\'inverse ; chaque classe a son plafond', () => {
    const existants: ModeleConnu[] = [{ id: 1, intention: 'autre_sav', socle: 'sans_commande', gabarit: marque, etat: 'appris' }];
    assert.deepEqual(deciderNaissance({ intention: 'autre_sav', socle: 'sans_commande', gabarit: marque }, existants), { type: 'creer' });
    assert.deepEqual(deciderNaissance({ intention: 'autre_sav', socle: 'sans_commande', gabarit: marque, etat: 'appris' }, existants), { type: 'renforcer', id: 1 });
    const pleins: ModeleConnu[] = Array.from({ length: 3 }, (_, i) => ({ id: i + 1, intention: 'autre_sav', socle: 'sans_commande', gabarit: g(`Texte numéro ${'abc'[i]} sans rapport.`), etat: 'appris' }));
    assert.deepEqual(deciderNaissance({ intention: 'autre_sav', socle: 'sans_commande', gabarit: actif }, pleins, 3), { type: 'creer' }, 'les inactifs ne prennent pas les places des actifs');
    // Au plafond de sa classe, le brouillon renforce le brouillon inactif le plus proche (VOIEC-APPRIS-PLAFOND-1124), jamais un actif.
    assert.deepEqual(deciderNaissance({ intention: 'autre_sav', socle: 'sans_commande', gabarit: marque, etat: 'appris' }, pleins, 3), { type: 'renforcer_plafond', id: 1 });
    assert.deepEqual(deciderNaissance({ intention: 'autre_sav', socle: 'sans_commande', gabarit: marque, etat: 'appris' }, [...pleins.map((x) => ({ ...x, etat: 'actif' as const })), ...pleins.map((x) => ({ ...x, id: x.id + 10, socle: 'avec_commande' as const }))], 0), { type: 'creer' }); // Simon, 2026-11-24 : sans modèle de la classe, le plafond ne ferme rien, le modèle est créé
  });
});

describe('B1 : pièce non demandée LUE, voie C ouverte en ombre pour un accusé ; pièce d\'identité, consigne, lecture en panne : fermée', () => {
  const BOUTIQUE = 'Bonjour, avez-vous un magasin en Suisse où je peux venir acheter vos produits directement, sans passer par internet ?';
  const CAPTURE: CodesPiece = {
    type_piece: 'capture_ecran', produit_visible: false, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'sans_objet',
    code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet', nom_concordant: 'sans_objet',
  };
  const lue = (codes: Partial<CodesPiece>[], nonLue: LecturePieces['nonLue'] = null): LecturePieces =>
    ({ lues: codes.map((c, i) => ({ rang: i + 1, format: 'jpeg' as const, codes: { ...CAPTURE, ...c } })), nonLue });
  // Comme en ombre recours ouvert (Entree.constatRecours) : la pièce est lue et un veto indépendant du code ferme le constat du texte.
  function cas(l: LecturePieces, texte = BOUTIQUE): { entree: Entree; sortie: Sortie } {
    const entree = entreeReprise(texte, { moteur: undefined, entree: (e) => { e.objet = 'Re: Question'; e.piecesJointes = 1; e.lecturePieces = true; e.pieces = l; } });
    entree.constatRecours = true;
    return { entree, sortie: router(entree) };
  }
  const ACCUSE_PIECE = 'Nous avons bien reçu votre photo. L\'équipe vérifie la pièce jointe à votre message et votre demande : [à personnaliser : adresse et horaires d\'un point de vente].';
  const ouvertes: [string, Partial<CodesPiece>, string][] = [
    ['photo du produit (produit en main)', { type_piece: 'photo_produit', produit_visible: true }, 'contradiction'],
    ['pièce d\'un autre type', { type_piece: 'autre' }, 'type'],
    ['attestation non demandée', { type_piece: 'attestation' }, 'type'],
    ['défaut visible', { defaut_visible: 'oui' }, 'defaut'],
  ];
  for (const [nom, codes, veto] of ouvertes) {
    it(`levée : ${nom} : exception du jour inchangée, faits du texte relus, accusé avec le fait piece_recue, né inactif, réponse simulée, comptée piece_lue_${veto}`, async () => {
      const { entree, sortie } = cas(lue([codes]));
      assert.deepEqual([sortie.route, sortie.motif, sortie.diagnostic.sousRaisonPieces], ['exception', 'piece_jointe_inattendue', `veto_${veto}`]);
      assert.equal(exclusionDure({ entree, sortie, texte: BOUTIQUE, ombre: true }), 'pieces_rattachees', 'le recours reste fermé');
      assert.equal(pieceLueAccusable(entree, sortie), veto);
      const cl = client(redige(ACCUSE_PIECE, { faits_cites: ['piece_recue'] }), JUGE_OK);
      const r = await jouer(cl, { sortie, apres: sortie, entree, texte: BOUTIQUE });
      assert.equal(r.issue, 'ok', JSON.stringify(r.k));
      assert.ok(r.k.includes(`redaction_levee_piece_lue_${veto}`) && !r.k.includes('redaction_levee_piece_neutre'), JSON.stringify(r.k));
      assert.match(String(cl.appels[0].messages[0].content), /- piece_recue : /);
      assert.equal(r.appris[0]?.etat, 'appris');
      assert.ok(r.k.includes('redaction_naissance_inactive_piece'));
      assert.deepEqual(r.codes, ['A9']);
      assert.equal(sortie.routeAujourdhui, 'exception');
    });
  }
  it('l\'accusé de la pièce sans citer piece_recue reste un état non étayé (etat_recu)', async () => {
    const { entree, sortie } = cas(lue([{ type_piece: 'photo_produit', produit_visible: true }]));
    const cl = client(redige(ACCUSE_PIECE), redige(ACCUSE_PIECE));
    const r = await jouer(cl, { sortie, apres: sortie, entree, texte: BOUTIQUE });
    assert.equal(r.issue, 'etat_non_etaye');
    assert.match(String(cl.appels[1].messages[0].content), /etat_recu/);
  });
  const fermees: [string, LecturePieces, string][] = [
    ['pièce d\'identité', lue([{ type_piece: 'piece_identite' }]), 'type'],
    ['pièce d\'identité et photo du produit', lue([{ type_piece: 'photo_produit', produit_visible: true }, { type_piece: 'piece_identite' }]), 'type'],
    ['pièce d\'identité avec une pièce trop lourde', lue([{ type_piece: 'piece_identite' }], 'taille'), 'non_lue_taille'],
    ['lecture en panne', lue([], 'lecture_gmail'), 'non_lue_lecture_gmail'],
    ['plafond du passage', lue([], 'plafond'), 'non_lue_plafond'],
    ['pièce refusée à la lecture', lue([{ type_piece: 'autre' }], 'refus'), 'non_lue_refus'],
  ];
  for (const [nom, l, veto] of fermees) {
    it(`gardée : ${nom} : aucun appel, la voie C n'est pas tentée et l'exclusion dure tient`, async () => {
      const { entree, sortie } = cas(l);
      assert.deepEqual([sortie.motif, sortie.diagnostic.sousRaisonPieces], ['piece_jointe_inattendue', `veto_${veto}`]);
      assert.equal(pieceLueAccusable(entree, sortie), null);
      assert.deepEqual(preparerRedaction(sortie, sortie, entree), { nonTentee: 'sans_faits_piece_jointe_inattendue' });
      // Même avec des faits forcés, l'exclusion dure ferme encore.
      const f = entreeReprise(BOUTIQUE, {});
      const faits = router({ ...f, constatRecours: true, objet: 'Re: Question' }).diagnostic.constatRecours!;
      const force = { ...sortie, diagnostic: { ...sortie.diagnostic, etape: ETAPE_APRES_RECOURS, reprise: faits } } as Sortie;
      assert.equal(exclusionRedaction({ sortie: force, entree, texte: BOUTIQUE, faitsRelus: true }), 'dure_pieces_rattachees');
      const cl = client(redige(ACCUSE_PIECE, { faits_cites: ['piece_recue'] }), JUGE_OK);
      const r = await jouer(cl, { sortie, apres: sortie, entree, texte: BOUTIQUE });
      assert.equal(cl.appels.length, 0);
      assert.ok(r.k.includes('redaction_non_tentee_sans_faits_piece_jointe_inattendue'), JSON.stringify(r.k));
    });
  }
  // PIECE-NON-LUE-1223 (dossier 825) : trop lourde, vidéo ou HEIC, PDF trop long : l'IA accuse réception sans décrire, dans le passage réel (`envoi`).
  for (const [nom, l] of [['photo trop lourde', lue([], 'taille')], ['vidéo ou HEIC à côté d\'une photo lue', lue([{ type_piece: 'photo_produit', produit_visible: true }], 'format')], ['PDF trop long', lue([], 'pdf_long')]] as [string, LecturePieces][]) {
    it(`levée : ${nom}, non lue : accusé avec le fait piece_recue, comptée piece_lue_non_lue, exception du jour inchangée`, async () => {
      const { entree, sortie } = cas(l);
      assert.equal(pieceLueAccusable(entree, sortie), 'non_lue');
      const cl = client(redige(ACCUSE_PIECE.replace(/ : \[à personnaliser[^\]]*\]/, ''), { faits_cites: ['piece_recue'] }), JUGE_OK);
      const r = await jouer(cl, { sortie, apres: sortie, entree, texte: BOUTIQUE, envoi: true });
      assert.equal(r.issue, 'ok', JSON.stringify(r.k));
      assert.ok(r.k.includes('redaction_levee_piece_lue_non_lue'), JSON.stringify(r.k));
      assert.doesNotMatch(String(cl.appels[0].messages[0].content), /reçue et lue|piece_a_regarder/);
      assert.deepEqual(r.cites, [['piece_recue', PIECE_A_REGARDER]], 'gardé par le code : la demande reste à regarder');
      assert.equal(sortie.routeAujourdhui, 'exception');
    });
  }
  it('gardée : consigne lue dans la pièce (exception consigne_ia), santé dans le texte', async () => {
    const consigne = cas(lue([{ type_piece: 'photo_produit', produit_visible: true, instruction_detectee: true }]));
    assert.equal(consigne.sortie.motif, 'consigne_ia');
    assert.equal(pieceLueAccusable(consigne.entree, consigne.sortie), null);
    const SANTE = 'Bonjour, j\'ai eu une réaction allergique aux yeux avec votre colle, avez-vous un magasin en Suisse ?';
    const s = cas(lue([{ type_piece: 'photo_produit', produit_visible: true }]), SANTE);
    const cl = client(redige(ACCUSE_PIECE, { faits_cites: ['piece_recue'] }), JUGE_OK);
    const r = await jouer(cl, { sortie: s.sortie, apres: s.sortie, entree: s.entree, texte: SANTE });
    assert.equal(cl.appels.length, 0, JSON.stringify(r.k));
  });
});
