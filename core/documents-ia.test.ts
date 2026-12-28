// DOCUMENTS-IA-1223 : le document que le code joint à une réponse de l'IA, et la seule nouvelle demande quand l'attestation revient incomplète. Entrées typées,
// données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { FAIT_ATTESTATION, FAIT_COMPLEMENT, ETIQUETTE_DEJA_LA, FAIT_DELAI_PASSE, FAIT_JUSTIFICATIFS, FAIT_MANQUANT, FAIT_SANS_NUMERO, NUMERO_CONNU, PHOTO_DEJA_LA, REGLE_F3_PIECES_LUES, codeDuDocument, complementADemander, documentAJoindre, paragrapheDocument, photosDejaRecues, piecesDuDocument, reponseTypeDuDocument, sansDejaRecu, seulementCetteErreur } from './documents-ia.ts';
import { lireMd, fichierDuModele, rendreArticleManquant } from './modeles.ts';
import type { CodesPiece } from './route/pieces.ts';
import type { CommandeLue, Entree } from './route/types.ts';

const NUMERO = '#15432';
const commande = (p: Partial<CommandeLue> = {}): CommandeLue => ({
  numero: NUMERO, etat: 90, etatsColis: [90], carrierCode: 'GLS_DFR', etatRelu: true, livreeIlYaJours: 2, expedieeIlYaJours: 4, annulee: false, remboursement: false,
  retourExistant: false, articleRembourse: false, prenom: null, ...p,
}) as CommandeLue;
const codes = (p: Partial<CodesPiece> = {}): CodesPiece => ({
  type_piece: 'attestation', produit_visible: false, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'sans_objet', code_barres_concorde: 'sans_objet',
  attestation_formulaire: 'non_reception_gls', attestation_remplie: 'oui', attestation_signee: 'oui', nom_concordant: 'sans_objet', attestation_datee: 'oui', numero_concordant: 'oui', identite_visible: false, ...p,
});
interface Options { commande?: Partial<CommandeLue>; intention?: string; pieces?: CodesPiece[]; nonLue?: string | null; etat?: string; tickets?: string; modele?: string | null; historique?: string[]; authentifie?: boolean; texte?: string; aucuneLisible?: true }
const entree = (o: Options = {}): Entree => ({
  contexte: { ticketsFuturlog: { [NUMERO]: o.tickets ?? 'aucun' } },
  commandes: { [NUMERO]: commande(o.commande) },
  fil: { etat: o.etat ?? 'AUTO', numeroDossier: NUMERO, modeleDejaEnvoye: o.modele ?? null, dossierDejaTicket: false },
  messages: [{ texte: o.texte ?? 'Bonjour, il y a un problème avec ma commande.' }],
  historiqueEnvois: (o.historique ?? []).map((modele) => ({ modele, ilYaJours: 1 })),
  expediteur: { authentifie: o.authentifie ?? true, replyToDifferent: false, nomAffichage: null },
  piecesJointes: o.pieces === undefined ? 0 : 1,
  ...(o.pieces === undefined ? {} : { pieces: { lues: o.pieces.map((c, i) => ({ rang: i + 1, format: 'jpeg', codes: c })), nonLue: o.nonLue ?? null, ...(o.aucuneLisible === true ? { aucuneLisible: true } : {}) } }),
  A: { intention: o.intention ?? 'livre_non_recu' }, B: { intention: o.intention ?? 'livre_non_recu' },
}) as unknown as Entree;
const faits = (o: Options = {}, p: { reprise?: boolean; raison?: (cause: string) => void } = {}) => documentAJoindre(entree(o), { intention: (o.intention ?? 'livre_non_recu') as never, numeroRetenu: NUMERO, numerosStricts: 1, numerosNonAncres: 0 }, NUMERO, p);

describe('document joint à une réponse de l\'IA', () => {
  it('livré non reçu, colis livré, aucune réclamation : l\'attestation du transporteur (T7)', () => {
    assert.deepEqual(faits(), { code: 'T7', faits: [FAIT_ATTESTATION] });
    assert.equal(piecesDuDocument('T7', 'GLS_DFR', 1).length, 1);
    assert.match(paragrapheDocument([FAIT_ATTESTATION])!, /attestation sur l’honneur de non-réception jointe, complétée, datée et signée/);
  });
  it('LIVREE-APRES-1225 : colis livré après son message : aucune attestation ; elle le dit « livré » : l\'attestation', () => {
    const causes: string[] = [];
    const recu = (texte: string) => documentAJoindre({ ...entree({ commande: { livreeConnueLe: '2026-12-17T10:05:00Z' } }), messages: [{ texte, recuLe: '2026-12-15T07:07:00Z' }] } as unknown as Entree,
      { intention: 'livre_non_recu', numeroRetenu: NUMERO, numerosStricts: 1, numerosNonAncres: 0 } as never, NUMERO, { raison: (c) => { causes.push(c); } });
    assert.equal(recu('Je n’ai pas reçu ma commande'), null);
    assert.deepEqual(causes, ['livree_apres_message']);
    assert.equal(recu('Mon colis est indiqué livré, je n’ai rien reçu.')?.code, 'T7');
  });
  it('erreur de préparation : photos et deux attestations (T4), sans redemander la photo déjà reçue', () => {
    assert.deepEqual(faits({ intention: 'erreur_preparation' }), { code: 'T4', faits: [FAIT_JUSTIFICATIFS] });
    const avecPhoto = faits({ intention: 'erreur_preparation', pieces: [codes({ type_piece: 'photo_produit', produit_visible: true, etiquette_lisible: 'oui' })] })!;
    const p = paragrapheDocument(avecPhoto.faits)!;
    assert.doesNotMatch(p, /photo/);
    assert.match(p, /deux attestations/);
    assert.equal(piecesDuDocument('T4', null, 1).length, 2);
    assert.deepEqual(photosDejaRecues(avecPhoto.faits), ['photo_produit', 'photo_etiquette'], 'le contrôle au retour ne les exige pas');
    assert.deepEqual(photosDejaRecues([FAIT_JUSTIFICATIFS]), []);
  });
  it('PRODUIT-MANQUANT-1228 : article manquant : la seule attestation de non-détention et le délai de 7 jours ; la réponse type de Brow.X part telle quelle', () => {
    const manque = (o: Options = {}) => faits({ intention: 'erreur_preparation', texte: 'il y a pas tout les produits', ...o });
    assert.deepEqual(manque(), { code: 'T4', faits: [FAIT_JUSTIFICATIFS, FAIT_MANQUANT] });
    assert.deepEqual(piecesDuDocument('T4', null, 1, manque()!.faits).map((x) => x.nom), ['attestation-non-detention-produits.pdf']);
    assert.match(paragrapheDocument(manque()!.faits)!, /attestation sur l’honneur de non-détention du produit[\s\S]*7 jours/);
    assert.equal(reponseTypeDuDocument(manque()!.faits), 'T200');
    assert.equal(reponseTypeDuDocument(faits({ intention: 'erreur_preparation' })!.faits), 'T4', 'mauvais produit : les deux attestations');
    // Livrée depuis plus de sept jours, ou date inconnue : la phrase du délai est retirée, le reste part.
    const tard = manque({ commande: { livreeIlYaJours: 12 } })!;
    assert.deepEqual(tard.faits, [FAIT_JUSTIFICATIFS, FAIT_MANQUANT, FAIT_DELAI_PASSE]);
    assert.doesNotMatch(paragrapheDocument(tard.faits)!, /7 jours/);
    assert.equal(reponseTypeDuDocument(tard.faits), 'T200');
    assert.deepEqual(manque({ commande: { livreeIlYaJours: null, expedieeIlYaJours: 20 } })?.faits, tard.faits, 'date de livraison inconnue, parti depuis longtemps');
    assert.deepEqual(manque({ commande: { livreeIlYaJours: null, expedieeIlYaJours: 6 } })?.faits, [FAIT_JUSTIFICATIFS, FAIT_MANQUANT], 'date inconnue, parti il y a peu');
    assert.doesNotMatch(sansDejaRecu(rendreArticleManquant(lireMd(fichierDuModele('T200')), null).corps, tard.faits), /7 jours|\n{3}/);
    // Le mot « manque » ne suffit pas.
    for (const texte of ['Il ne manque rien, mais la colle reçue n’est pas la bonne.', 'Rien ne manque mais vous avez envoyé la mauvaise teinte.', 'J’ai manqué le livreur, puis reçu le mauvais produit.', 'Quel est le sujet de votre demande ?: Produit manquant ou erreur de commande. J’ai reçu une autre teinte.'])
      assert.deepEqual(faits({ intention: 'erreur_preparation', texte })?.faits, [FAIT_JUSTIFICATIFS], texte);
    // Une lecture dit « mauvais produit » : le texte seul ne tranche pas.
    const e = { ...entree({ intention: 'erreur_preparation', texte: 'il manque la bonne colle' }), A: { intention: 'erreur_preparation', sousType: 'mauvais_produit' } } as unknown as Entree;
    assert.deepEqual(documentAJoindre(e, { intention: 'erreur_preparation', numeroRetenu: NUMERO, numerosStricts: 1, numerosNonAncres: 0 }, NUMERO)?.faits, [FAIT_JUSTIFICATIFS]);
  });
  it('926 (#19451) : colis déjà renvoyé et ticket du premier colis : l\'erreur du second se documente ; l\'attestation de non-réception, elle, reste fermée', () => {
    const renvoi = { commande: { renvoi: true }, tickets: 'en_cours' };
    assert.deepEqual(faits({ intention: 'erreur_preparation', texte: 'il manque des produits', ...renvoi })?.faits, [FAIT_JUSTIFICATIFS, FAIT_MANQUANT]);
    assert.equal(faits(renvoi), null);
    assert.equal(faits({ intention: 'erreur_preparation', texte: 'il manque des produits', tickets: 'en_cours', commande: { renvoi: true, etat: 60, etatsColis: [60] } }), null, 'renvoi encore en route : il est déjà la solution');
    assert.equal(faits({ intention: 'erreur_preparation', tickets: 'en_cours' }), null, 'sans renvoi : le ticket parle de ce colis');
    assert.equal(faits({ intention: 'erreur_preparation', ...renvoi, commande: { renvoi: true, remboursement: true } }), null);
  });
  it('réponse type seulement si le message ne parle que de cette erreur ; au moindre doute, l\'IA et son juge', () => {
    for (const t of ['Bonjour, il manque la colle dans mon colis.', 'j\'ai recup ma commande dans un locker sans scotch et renversé mais il ya pas tout les produits', 'Il manque un produit. Pouvez-vous me le renvoyer ? Merci, cordialement.', 'Il manque un pinceau, que dois-je faire ?', 'Quel est le sujet de votre demande ?: Produit manquant ou erreur de commande\nJe n\'ai reçu qu\'un exemplaire.'])
      assert.equal(seulementCetteErreur(t, ['famille', 'piece_lue_photo_produit']), true, t);
    for (const t of ['Il manque la colle. Combien de temps se conserve la teinture ouverte ?', 'Il manque la colle. Merci aussi d’annuler l’autre commande.', 'Il manque la colle, je veux être remboursée.', 'Il manque la colle, sinon je dépose plainte.', 'Il manque la colle. Quand allez-vous l’envoyer ?', 'Il manque la colle et ma facture.', 'Il manque la colle et le pinceau est cassé.', 'Il manque le pinceau, et le Reset ne fonctionne pas.', 'x'.repeat(601)])
      assert.equal(seulementCetteErreur(t, []), false, t);
    for (const l of ['mixte', 'litige', 'remboursement', 'urgence', 'langue_etrangere']) assert.equal(seulementCetteErreur('Il manque la colle.', [l]), false, l);
  });
  it('T200 : ce que la cliente a déjà envoyé n\'est pas redemandé ; un texte modifié par l\'équipe reste entier', () => {
    const r = rendreArticleManquant(lireMd(fichierDuModele('T200')), 'Camille');
    assert.match(r.corps, /^Bonjour Camille,[\s\S]*Une photo de l’ensemble des articles reçus[\s\S]*étiquette[\s\S]*non-détention[\s\S]*7 jours/);
    assert.equal(r.pieces.length, 1);
    const court = sansDejaRecu(r.corps, [PHOTO_DEJA_LA, ETIQUETTE_DEJA_LA]);
    assert.doesNotMatch(court, /photo de l’ensemble|étiquette/);
    assert.match(court, /• Une photo ou un scan de l’attestation/);
    assert.equal(sansDejaRecu('Bonjour,\n\nEnvoyez-nous vos photos.', [PHOTO_DEJA_LA]), 'Bonjour,\n\nEnvoyez-nous vos photos.');
  });
  it('article manquant sans n° : le n° et les justificatifs dans le même message (décision 47), sans retenir ni nommer une commande', () => {
    const sans = (p: { commandes?: object[]; envoyes?: number; authentifie?: boolean; sousType?: string; strict?: number; pieces?: CodesPiece[] } = {}) => {
      const e = entree({ intention: 'erreur_preparation', ...(p.pieces === undefined ? {} : { pieces: p.pieces }), ...(p.authentifie === undefined ? {} : { authentifie: p.authentifie }) }) as any;
      const lu = { intention: 'erreur_preparation', sousType: p.sousType ?? 'produit_manquant' };
      return documentAJoindre({ ...e, commandes: {}, fil: { ...e.fil, numeroDossier: null, messagesSortants: p.envoyes ?? 0 }, autresCommandes: p.commandes ?? [], A: lu, B: { ...lu, sousType: 'Article manquant' } },
        { intention: 'erreur_preparation', numeroRetenu: null, numerosStricts: p.strict ?? 0, numerosNonAncres: 0 }, null);
    };
    const livree = { numero: NUMERO, etat: 90, livreeIlYaJours: 3, expedieeIlYaJours: 5 };
    assert.deepEqual(sans(), { code: 'T183', faits: [FAIT_SANS_NUMERO, FAIT_MANQUANT] }, 'adresse inconnue');
    assert.match(paragrapheDocument([FAIT_SANS_NUMERO, FAIT_MANQUANT])!, /• le numéro de votre commande ;\n• une photo de l’ensemble[\s\S]*attestation sur l’honneur de non-détention du produit[\s\S]*7 jours/);
    const connue = sans({ commandes: [livree], pieces: [codes({ type_piece: 'photo_produit', produit_visible: true })] })!;
    assert.deepEqual(connue.faits, [FAIT_SANS_NUMERO, FAIT_MANQUANT, NUMERO_CONNU, PHOTO_DEJA_LA]);
    assert.doesNotMatch(paragrapheDocument(connue.faits)!, /numéro de votre commande|photo de l’ensemble|15432/, 'une seule commande connue : son n° n\'est ni redemandé ni écrit');
    assert.deepEqual(sans({ commandes: [livree, { ...livree, numero: '#15000' }] })?.faits, [FAIT_SANS_NUMERO, FAIT_MANQUANT], 'deux commandes : laquelle ?');
    assert.deepEqual(piecesDuDocument('T183', null, 0, [FAIT_SANS_NUMERO, FAIT_MANQUANT]).map((x) => x.nom), ['attestation-non-detention-produits.pdf']);
    for (const p of [{ commandes: [{ ...livree, etat: 60 }] }, { commandes: [{ ...livree, livreeIlYaJours: 60 }] }, { envoyes: 1 }, { authentifie: false }, { sousType: 'mauvais_produit' }, { strict: 1 }, { pieces: [codes()] }])
      assert.equal(sans(p), null, JSON.stringify(p).slice(0, 80));
  });
  it('au moindre doute, aucun document : colis en route, ticket ouvert ou non relu, commande remboursée, demande déjà faite, attestation déjà là, colis ancien', () => {
    for (const o of [
      { commande: { etat: 60, etatsColis: [60] } }, { commande: { etatsColis: [90, 60] } }, { tickets: 'ouvert' }, { tickets: 'recent' }, { tickets: 'ancien' }, { tickets: 'inconnu' }, { commande: { remboursement: true } },
      { modele: 'T7' }, { historique: ['T4'] }, { pieces: [codes()] }, { pieces: [], nonLue: 'format' }, { commande: { livreeIlYaJours: 45 } }, { commande: { carrierCode: 'INCONNU' } }, { intention: 'suivi_colis' },
      { intention: 'erreur_preparation', texte: 'Voici l’attestation sur l’honneur, dûment complétée et signée.' },
    ] as Options[]) assert.equal(faits(o), null, JSON.stringify(o));
    const causes: string[] = [];
    const raison = (cause: string): void => { causes.push(cause); };
    assert.equal(faits({}, { reprise: true, raison }), null, 'conversation reprise par l\'équipe : gelée, personne ne suivrait la pièce');
    assert.equal(faits({ commande: { etatsColis: [90, 90] } }, { raison }), null, 'deux colis : la réclamation doit nommer le bon');
    assert.equal(faits({ intention: 'suivi_colis' }, { raison }), null);
    assert.deepEqual(causes, ['reprise', 'plusieurs_colis'], 'raison comptée seulement quand la demande appelait un document');
    assert.equal(faits({ intention: 'erreur_preparation', commande: { etatsColis: [90, 90] } })?.code, 'T4', 'les justificatifs ne nomment aucun colis');
  });
});

describe('attestation revenue incomplète : ce que la seule nouvelle demande nomme', () => {
  const manque = (pieces: CodesPiece[], o: Options = {}, motif = 'pieces_non_conformes') => complementADemander(entree({ etat: 'ATTESTATION_ATTENDUE', texte: 'Bonjour, voici le document demandé.', pieces, ...o }), { route: 'exception', motif } as never);
  it('non signée, non remplie, les deux, illisible, absente, fichier impossible à ouvrir', () => {
    assert.deepEqual(manque([codes({ attestation_signee: 'non' })]), [FAIT_COMPLEMENT, 'manque_signature']);
    assert.deepEqual(manque([codes({ attestation_remplie: 'non' })]), [FAIT_COMPLEMENT, 'manque_champs']);
    assert.deepEqual(manque([codes({ attestation_remplie: 'non', attestation_signee: 'non' })]), [FAIT_COMPLEMENT, 'manque_champs', 'manque_signature']);
    assert.deepEqual(manque([codes({ attestation_datee: 'non' })]), [FAIT_COMPLEMENT, 'manque_date']);
    assert.deepEqual(manque([codes({ attestation_signee: 'illisible' })]), [FAIT_COMPLEMENT, 'manque_lisibilite']);
    assert.deepEqual(manque([codes({ type_piece: 'illisible' })]), [FAIT_COMPLEMENT, 'manque_lisibilite']);
    assert.deepEqual(manque([codes({ type_piece: 'capture_ecran' })]), [FAIT_COMPLEMENT, 'manque_attestation']);
    assert.deepEqual(manque([], { nonLue: 'format', aucuneLisible: true }, 'pieces_non_lues'), [FAIT_COMPLEMENT, 'manque_format']);
  });
  it('une personne regarde : autre formulaire signé, nom contraire, consigne, panne de lecture, autre état, expéditeur non authentifié, commande remboursée', () => {
    assert.equal(manque([codes({ attestation_formulaire: 'non_reception_dpd' })]), null);
    assert.equal(manque([codes({ attestation_signee: 'non' }), codes({ type_piece: 'piece_identite', nom_concordant: 'non' })]), null);
    assert.equal(manque([codes({ attestation_signee: 'non', instruction_detectee: true })]), null);
    assert.equal(manque([codes({ attestation_signee: 'non', nom_concordant: 'non' })]), null, 'au nom d\'une autre personne');
    assert.equal(manque([codes({ numero_concordant: 'non' })]), null, 'n° d\'un autre colis');
    assert.equal(manque([], { nonLue: 'echec_modele' }, 'pieces_non_lues'), null);
    assert.equal(manque([], { nonLue: 'format' }, 'pieces_non_lues'), null, 'un autre fichier du message est peut-être la bonne attestation');
    assert.equal(manque([codes({ attestation_signee: 'non' })], { texte: 'C\'est bon, j\'ai mon colis, je vous envoie quand même le document.' }), null, 'le message dit autre chose');
    assert.equal(manque([codes({ attestation_signee: 'non' })], { nonLue: 'format' }, 'pieces_non_lues'), null, 'la page signée est peut-être la pièce non lue');
    assert.equal(manque([codes({ attestation_signee: 'non' })], { etat: 'JUSTIFICATIFS_DEMANDES' }), null);
    assert.equal(manque([codes({ attestation_signee: 'non' })], { authentifie: false }), null);
    assert.equal(manque([codes({ attestation_signee: 'non' })], { commande: { remboursement: true } }), null);
    assert.equal(manque([codes({ attestation_signee: 'non' })], {}, 'consigne_ia'), null);
  });
  it('le texte nomme ce qui manque ; il vaut une demande T7 ; aucun chiffre de délai ni date', () => {
    const p = paragrapheDocument([FAIT_COMPLEMENT, 'manque_champs', 'manque_signature', 'manque_date'])!;
    assert.match(p, /^Il manque encore trois points .*complétée \(nom, adresse, numéro du colis ou de la commande\), la date de l’attestation n’est pas indiquée et l’attestation n’est pas signée\./);
    assert.equal(codeDuDocument([FAIT_COMPLEMENT, 'manque_signature']), 'T7');
    assert.equal(paragrapheDocument([FAIT_COMPLEMENT]), null, 'sans raison, rien à écrire');
    assert.doesNotMatch(p, /\d/);
  });
  it('la règle qui ouvre F3 sans clic est celle, exacte, du routeur', () => {
    assert.ok(readFileSync(new URL('./route.ts', import.meta.url), 'utf8').includes(`'${REGLE_F3_PIECES_LUES}'`));
  });
});
