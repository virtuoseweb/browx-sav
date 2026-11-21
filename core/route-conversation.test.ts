// Lot conversation L2 (h12/auto-conversation.md §6, tests 4 à 10) : le routeur lit l'état de la conversation. Chemin réel : connectors/gmail.ts
// decoderMessage pour les images en ligne, jobs/entree.ts analyserFil puis construireEntree, puis router. Données fictives seulement (domaines
// .test et .example, n° et prénoms inventés). Chaque refus part du cas juste et ne change qu'un facteur.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decoderMessage } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { SANS_ETAT_STOCKE, analyserFil, construireEntree, etatDAttente, nosEnvois } from '../jobs/entree.ts';
import type { EtatStocke, FilAnalyse, ParametresEntree } from '../jobs/entree.ts';
import { ficheDeDecision } from '../store/validations.ts';
import { PIECE_MIN_KO, router } from './route.ts';
import type { CommandeLue, Sortie, SortieClassifieur } from './route.ts';

const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const NUMERO = '#15400';
const MAINTENANT = new Date('2026-11-10T10:00:00Z'); // mardi 11 h à Paris
const AR = 'mx.google.com;\r\n dkim=pass header.i=@exemple.test header.s=s1 header.b=AbCd;\r\n spf=pass smtp.mailfrom=cliente@exemple.test;\r\n ' +
  'dmarc=pass (p=NONE) header.from=exemple.test';

let n = 0;
function msg(p: { id?: string; de?: string; texte?: string; date?: string; piecesJointes?: boolean; objet?: string } = {}): MessageGmail {
  const de = p.de ?? CLIENTE;
  return {
    id: p.id ?? `m${++n}`, labelIds: [], date: Date.parse(p.date ?? '2026-11-10T08:00:00Z'), entetes: de === CLIENTE ? { 'authentication-results': AR } : {},
    de: { nom: de === CLIENTE ? 'Camille Fictive' : '', adresse: de }, repondreA: null, a: [], objet: p.objet ?? 'Re: Votre commande',
    texte: p.texte ?? 'Bonjour', piecesJointes: p.piecesJointes ?? false,
  };
}
const NOUS = 'nous1';
// Fil : notre envoi (id NOUS, reconnu comme le nôtre), puis la réponse de la cliente.
function filDe(reponse: MessageGmail, avecNotreEnvoi = true): FilAnalyse {
  const f: FilGmail = { id: 'fil-conv', messages: [...(avecNotreEnvoi ? [msg({ id: NOUS, de: BOITE, date: '2026-11-09T08:00:00Z', texte: 'Notre réponse.' })] : []), reponse] };
  const a = analyserFil(f, BOITE, nosEnvois({ messageIds: [], gmailIds: [NOUS] }));
  assert.equal(a.type, 'retenu');
  return (a as { fil: FilAnalyse }).fil;
}

const classe = (intention: SortieClassifieur['intention'], passage: string, numero: string | null = '15400'): SortieClassifieur => ({
  intention, sousType: null, numero, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [],
  passages: [passage], raisonSociale: null,
});

function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 90, etatsColis: [90], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 1, changementEtatDate: true, colisSuivi: [], preuveTransporteur: null, creeeIlYaJours: 6, creeeIlYaJO: 4, expedieeIlYaJours: 4,
    livreeIlYaJours: 2, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false,
    annulee: false, articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: false, lignes: null, casEnregistre: false,
    emailIdentique: true, codePostal: null, raisonSociale: null, prenom: 'Camille', ...p,
  };
}

type Attente = NonNullable<EtatStocke['conversation']>;
const enAttente = (modele: string, cmd: string | null = NUMERO): Attente => ({ attente: { modele, commande: cmd }, auRepos: false });
const AU_REPOS: Attente = { attente: null, auRepos: true };

function decider(f: FilAnalyse, o: Omit<Partial<ParametresEntree>, 'stocke'> & { stocke?: Partial<EtatStocke> } = {}): Sortie {
  const { stocke, ...reste } = o;
  return router(construireEntree({
    fil: f, maintenant: MAINTENANT, passage: '11h', rang: 1, A: null, B: null, commandes: { [NUMERO]: commande() }, autresCommandes: [],
    doublons: { autresFils: 0, elu: true }, numerosConnusBase: [], ...reste, stocke: { ...SANS_ETAT_STOCKE, ...stocke },
  }));
}
const cle = (s: Sortie): string => `${s.route}/${s.codeMessage ?? '-'}/${s.motif}`;
const fiche = (s: Sortie) => ficheDeDecision({ route: s.route, motif: s.motif, actions: [...s.actions], messageGmail: 'm', numeroRetenu: s.diagnostic.numeroRetenu });

describe('D-C1 : l\'attente de la conversation donne l\'état du fil', () => {
  const photos = (): FilAnalyse => filDe(msg({ texte: 'Voici les photos demandées.', piecesJointes: true }));

  it('attente T4 avec la commande, puis des photos : pieces_rattachees en flux_3, n° du dossier retenu, fiche ouverte', () => {
    const s = decider(photos(), { stocke: { modeleDejaEnvoye: 'T4', conversation: enAttente('T4') } });
    assert.equal(cle(s), 'flux_3/-/pieces_rattachees');
    assert.deepEqual(s.actions, ['rattachement_pieces', 'fiche_validation_humaine']);
    assert.equal(s.diagnostic.numeroRetenu, NUMERO);
    assert.deepEqual(fiche(s), { code: 'F2', messageVu: 'm', commande: NUMERO });
  });

  it('attente T7 avec la commande, puis l\'attestation : flux_4, fiche F3', () => {
    const s = decider(photos(), { stocke: { modeleDejaEnvoye: 'T7', conversation: enAttente('T7') } });
    assert.equal(cle(s), 'flux_4/-/pieces_rattachees');
    assert.deepEqual(fiche(s), { code: 'F3', messageVu: 'm', commande: NUMERO });
  });

  it('attente T6, puis « ma commande 15400 » : T7 décidée (reprise du flux 4)', () => {
    const f = filDe(msg({ texte: 'Ma commande est la 15400.' }));
    const s = decider(f, { stocke: { modeleDejaEnvoye: 'T6', conversation: enAttente('T6', null) } });
    assert.equal(cle(s), 'flux_4/T7/livre_non_recu_verifications');
    // Sans l'attente lue (état d'avant) : la réponse après T6 reste une exception.
    assert.equal(decider(f, { stocke: { modeleDejaEnvoye: 'T6' } }).motif, 'reponse_apres_modele');
  });

  it('le dernier envoi du fil doit être le modèle attendu : attente T4 avec un dernier envoi T2 reste AUTO (exception d\'avant)', () => {
    const s = decider(photos(), { stocke: { modeleDejaEnvoye: 'T2', conversation: enAttente('T4') } });
    assert.equal(s.motif, 'piece_jointe_inattendue');
    assert.equal(etatDAttente({ modele: 'T4', commande: NUMERO }, 'T2'), null);
    assert.deepEqual(etatDAttente({ modele: 'T4', commande: NUMERO }, 'T4'), { etat: 'JUSTIFICATIFS_DEMANDES', numero: NUMERO, dossier: 'flux_3' });
    assert.equal(etatDAttente({ modele: 'T4', commande: null }, 'T4'), null, 'T4 sans commande du dossier : aucune fiche possible');
    assert.equal(etatDAttente({ modele: 'T9', commande: NUMERO }, 'T9'), null);
  });

  it('HUMAIN et VALIDE_HUMAIN priment sur l\'attente', () => {
    const humain = analyserFil({ id: 'h', messages: [msg({ id: 'e', de: 'equipe@browx.example', date: '2026-11-09T08:00:00Z' }), msg({ piecesJointes: true })] }, BOITE);
    const fh = (humain as { fil: FilAnalyse }).fil;
    assert.equal(decider(fh, { stocke: { modeleDejaEnvoye: 'T4', conversation: enAttente('T4') } }).motif, 'fil_humain');
    const v = construireEntree({
      fil: photos(), maintenant: MAINTENANT, passage: '11h', rang: 1, A: null, B: null, commandes: {}, autresCommandes: [], doublons: { autresFils: 0, elu: true },
      numerosConnusBase: [], stocke: { ...SANS_ETAT_STOCKE, modeleDejaEnvoye: 'T7', conversation: enAttente('T4'), validation: { dossier: 'flux_4', numero: '#15401', dejaTicket: false } },
    });
    assert.deepEqual([v.fil.etat, v.fil.numeroDossier, v.fil.dossier], ['VALIDE_HUMAIN', '#15401', 'flux_4']);
  });

  // Défaut trouvé par le parcours P7-AF (lot « parcours restants ») : la décision d'un dossier validé (T5, F3 seule) ne portait pas le n° retenu ; la dernière décision
  // non exécuteur du fil n'avait alors plus de commande, et un renvoi (constat lu de Futurlog, clic de l'équipe) ne pouvait plus être préparé après T5.
  it('dossier validé par une personne : la décision porte la commande du dossier, en flux_3 comme en flux_4', () => {
    for (const dossier of ['flux_3', 'flux_4'] as const) {
      const s = decider(photos(), {
        commandes: { '#15401': commande({ numero: '#15401' }) },
        stocke: { modeleDejaEnvoye: 'T7', conversation: AU_REPOS, validation: { dossier, numero: '#15401', dejaTicket: false } },
      });
      assert.equal(s.diagnostic.etape, 'dossier_valide', dossier);
      assert.equal(s.diagnostic.numeroRetenu, '#15401', `${dossier} : ${cle(s)}`);
    }
  });
});

describe('R12 d : taille des images en ligne lue par le connecteur et l\'entrée', () => {
  const b64 = (t: string): string => Buffer.from(t, 'utf8').toString('base64url');
  // Message Gmail brut : corps texte et une image en ligne, nommée ou non, de taille donnée ou absente, citée ou non par un Content-ID.
  const brut = (image: { filename?: string; size?: number; disposition?: string; contentId?: string; mime?: string; type?: string; texte?: string; objet?: string; jpeg?: string }): MessageGmail => decoderMessage({
    id: `brut${++n}`, internalDate: String(Date.parse('2026-11-10T08:00:00Z')),
    payload: {
      mimeType: image.mime ?? 'multipart/related',
      headers: [{ name: 'From', value: `Camille Fictive <${CLIENTE}>` }, { name: 'Subject', value: image.objet ?? '' }, { name: 'Authentication-Results', value: AR }],
      parts: [
        { partId: '0', mimeType: 'text/plain', body: { data: b64(image.texte ?? 'Merci beaucoup'), size: 14 } },
        {
          partId: '1', mimeType: image.type ?? 'image/png', ...(image.filename === undefined ? {} : { filename: image.filename }),
          headers: [
            ...(image.disposition === undefined ? [] : [{ name: 'Content-Disposition', value: image.disposition }]),
            ...(image.contentId === undefined ? [] : [{ name: 'Content-ID', value: image.contentId }]),
          ],
          body: { attachmentId: 'ANGjdJ8exemple', ...(image.size === undefined ? {} : { size: image.size }) },
        },
      ],
    },
  });

  // Revue du 2026-11-21 : une image sans nom n'est lue en ligne que si le corps la cite (Content-ID) ou si elle est déclarée en ligne ; le test
  // d'origine (sans Content-ID) figeait un reclassement de toute image sans nom, corrigé ci-dessous.
  it('une image en ligne de 50 000 octets donne [49] ; sans taille, [PIECE_MIN_KO + 1] ; une image sans nom citée par le corps est lue en ligne', () => {
    assert.deepEqual(filDe(brut({ filename: 'logo.png', size: 50_000, disposition: 'inline' })).imagesEnLigneKo, [49]);
    assert.deepEqual(filDe(brut({ filename: 'logo.png', disposition: 'inline' })).imagesEnLigneKo, [PIECE_MIN_KO + 1]);
    assert.deepEqual(filDe(brut({ size: 50_000, contentId: '<capture@exemple.test>' })).imagesEnLigneKo, [49], 'image sans nom, Content-ID : en ligne');
    assert.deepEqual(filDe(brut({ size: 50_000, disposition: 'inline' })).imagesEnLigneKo, [49], 'image sans nom, disposition inline : en ligne');
    const sansNom = filDe(brut({ size: 50_000, contentId: '<capture@exemple.test>' }));
    assert.equal(sansNom.piecesJointes, 0, 'une image en ligne n\'est jamais une pièce jointe');
  });

  // Comportement de 8dc9f83 (sonde de la revue) : une photo sans nom, avec attachmentId, sans disposition ni Content-ID, de 20 Ko, dans un
  // multipart/mixed, est une pièce jointe : en suivi, piece_jointe_inattendue (jamais un ticket F1) ; en erreur de préparation, depuis L2, les photos
  // du premier message sont rattachées (P3b), jamais une T4 qui les redemande.
  it('photo sans nom ni Content-ID ni disposition, 20 Ko, multipart/mixed : pièce jointe : piece_jointe_inattendue en suivi, photos rattachées (P3b) en erreur de préparation, jamais une T4', () => {
    const photo = (texte: string): FilAnalyse => filDe(brut({ size: 20_000, mime: 'multipart/mixed', type: 'image/jpeg', texte, objet: 'Ma commande 15400' }), false);
    const suivi = photo('Bonjour, où est ma commande 15400 ? Merci');
    assert.ok(suivi.piecesJointes > 0, 'pièce jointe');
    assert.deepEqual(suivi.imagesEnLigneKo, []);
    const cmd = { [NUMERO]: commande({ etat: 40, etatsColis: [40], immobileJO: 9, livreeIlYaJours: null, preuveTransporteur: true }) };
    const s1 = decider(suivi, { A: classe('suivi_colis', 'où est ma commande 15400'), B: classe('suivi_colis', 'où est ma commande 15400'), commandes: cmd });
    assert.equal(s1.motif, 'piece_jointe_inattendue');
    const erreur = photo('Bonjour, la commande 15400 contient un mauvais produit.');
    const s3 = decider(erreur, { A: classe('erreur_preparation', 'la commande 15400 contient un mauvais produit'), B: classe('erreur_preparation', 'la commande 15400 contient un mauvais produit') });
    assert.deepEqual([s3.motif, s3.codeMessage], ['pieces_rattachees', null], 'les photos sont vues : aucune T4 qui les redemande');
  });

  it('un « Merci » avec une image en ligne de plus de 30 Ko n\'est jamais une clôture, réglage ouvert et conversation au repos', () => {
    const avecImage = decider(filDe(brut({ filename: 'photo.png', size: 50_000, disposition: 'inline' })), {
      reglages: { reponseReclamation: false, clotureFormule: true }, stocke: { modeleDejaEnvoye: 'T1', conversation: AU_REPOS },
    });
    assert.equal(avecImage.motif, 'piece_jointe_inattendue');
    // Témoin : sans l'image, la clôture passe.
    const sans = decider(filDe(msg({ texte: 'Merci beaucoup', objet: '' })), { reglages: { reponseReclamation: false, clotureFormule: true }, stocke: { modeleDejaEnvoye: 'T1', conversation: AU_REPOS } });
    assert.deepEqual([sans.route, sans.routeAujourdhui, sans.motif], ['aucune_action', 'aucune_action', 'cloture_formule']);
  });
});

// Objet vide : un objet « Re: <origine> » entre dans l'unité (core/route.ts partiesDeLUnite), et « Votre commande Merci beaucoup » n'est pas une formule.
describe('D-C8 : « Merci » seul, cloture_sur_remerciement', () => {
  const merci = (): FilAnalyse => filDe(msg({ texte: 'Merci beaucoup', objet: '' }));
  const OUVERT = { reponseReclamation: false, clotureFormule: true };
  const jour = (s: Sortie): string => `${s.route}>${s.routeAujourdhui}/${s.motif}`;

  it('après T1 : coupé, exception ; ouvert et au repos, aucune action ; pas au repos, exception ; après T15, exception', () => {
    assert.equal(jour(decider(merci(), { stocke: { modeleDejaEnvoye: 'T1', conversation: AU_REPOS } })), 'aucune_action>exception/cloture_formule');
    assert.equal(jour(decider(merci(), { reglages: OUVERT, stocke: { modeleDejaEnvoye: 'T1', conversation: AU_REPOS } })), 'aucune_action>aucune_action/cloture_formule');
    assert.equal(jour(decider(merci(), { reglages: OUVERT, stocke: { modeleDejaEnvoye: 'T1', conversation: { attente: null, auRepos: false } } })),
      'aucune_action>exception/cloture_formule');
    assert.equal(jour(decider(merci(), { reglages: OUVERT, stocke: { modeleDejaEnvoye: 'T1', conversation: null } })), 'aucune_action>exception/cloture_formule',
      'sans conversation lue : exception');
    assert.equal(jour(decider(merci(), { reglages: OUVERT, stocke: { modeleDejaEnvoye: 'T15', conversation: AU_REPOS } })), 'aucune_action>exception/cloture_formule',
      'après une réponse d\'attente (T15) : l\'équipe reprend');
  });

  it('le réglage seul ne suffit pas : construireEntree pose clotureFormuleActive seulement avec la conversation au repos', () => {
    const e = (c: EtatStocke['conversation']) => construireEntree({
      fil: merci(), maintenant: MAINTENANT, passage: '11h', rang: 1, A: null, B: null, commandes: {}, autresCommandes: [], doublons: { autresFils: 0, elu: true },
      numerosConnusBase: [], reglages: OUVERT, stocke: { ...SANS_ETAT_STOCKE, conversation: c },
    }).contexte.clotureFormuleActive;
    assert.deepEqual([e(AU_REPOS), e({ attente: null, auRepos: false }), e(null)], [true, false, false]);
  });
});

describe('D-C10, P3b : premier message erreur_preparation avec de vraies pièces jointes', () => {
  const texte = 'Bonjour, la commande 15400 contient un mauvais produit, voici les photos.';
  const ab = classe('erreur_preparation', 'contient un mauvais produit');
  const premier = (pieces: boolean): FilAnalyse => filDe(msg({ texte, objet: 'Erreur de produit', piecesJointes: pieces }), false);

  it('avec une pièce jointe : pieces_rattachees en flux_3, fiche F2 ; sans pièce : T4', () => {
    const s = decider(premier(true), { A: ab, B: ab });
    assert.equal(cle(s), 'flux_3/-/pieces_rattachees');
    assert.equal(s.regle, 'flux 3 §3 étape 2');
    assert.deepEqual(fiche(s), { code: 'F2', messageVu: 'm', commande: NUMERO });
    assert.equal(cle(decider(premier(false), { A: ab, B: ab })), 'flux_3/T4/erreur_preparation_justificatifs');
  });

  it('prudence : commande déjà remboursée, résolution annoncée ou texte sous un en-tête de la boutique : la pièce reste inattendue', () => {
    assert.equal(decider(premier(true), { A: ab, B: ab, commandes: { [NUMERO]: commande({ remboursement: true }) } }).motif, 'piece_jointe_inattendue');
    const resolu = 'Bonjour, la commande 15400 contient un mauvais produit, voici les photos. Finalement j\'ai retrouvé le bon produit dans le carton.';
    const f = filDe(msg({ texte: resolu, objet: 'Erreur de produit', piecesJointes: true }), false);
    assert.equal(decider(f, { A: ab, B: ab }).motif, 'piece_jointe_inattendue');
    const boutique = { ...premier(true), lecture: { sousEnteteBoutique: 1, masquesDansOriginal: 0, nonLatineRetiree: 0 } };
    assert.equal(decider(boutique, { A: ab, B: ab }).motif, 'piece_jointe_inattendue');
  });

  it('pas au premier message (après une T9) : jamais la fiche directe, la pièce reste inattendue', () => {
    const apresT9 = filDe(msg({ texte, objet: 'Erreur de produit', piecesJointes: true }));
    assert.equal(decider(apresT9, { A: ab, B: ab, stocke: { modeleDejaEnvoye: 'T9' } }).motif, 'piece_jointe_inattendue');
  });

  it('une image en ligne seule (pas une pièce jointe) ne suffit pas : piece_jointe_inattendue', () => {
    const f = { ...premier(false), imagesEnLigneKo: [80] };
    assert.equal(decider(f, { A: ab, B: ab }).motif, 'piece_jointe_inattendue');
  });
});
