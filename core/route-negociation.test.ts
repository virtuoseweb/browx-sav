// NEGO-1201 (2026-12-01) : négociation commerciale, T160 à T165 (docs/routage.md §3.1, docs/decisions-delegation.md décisions 17, 18 et 25).
// Chemin réel : router() sur une entrée typée, puis le rendu du gabarit. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CODES_NEGOCIATION, MODELES, MODELES_OMBRE_SEULE, NATURE_APRES_T9, router } from './route.ts';
import { FLUX_DU_CODE } from './flux.ts';
import { lireMd, rendreMessageDe } from './modeles.ts';
import { familleNegociation, familleProAnglaise, formateurADocumente, lecturePartenariat, relanceNegociation } from './route/negociation.ts';
import type { ReglagesSuite } from './suite.ts';
import type { Entree, Sortie, SortieClassifieur } from './route.ts';

const classifieur = (intention: SortieClassifieur['intention'], passage: string, p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention, sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [passage], raisonSociale: null, ...p,
});

const SUITE: ReglagesSuite = { envoi: 'ombre', toursMax: 6, leveeMoteur: true, leveeRedaction: true, fusion: true };

interface Options {
  intention?: SortieClassifieur['intention'];
  passage?: string;
  objet?: string;
  canal?: Entree['canal'];
  categorie?: string | null;
  entree?: (e: Entree) => void;
  suite?: { modele: string; type: 'relance' | 'nouvelle_demande' | 'autre' };
}

function decider(texte: string, o: Options = {}): Sortie {
  const intention = o.intention ?? 'hors_perimetre';
  const passage = o.passage ?? texte.slice(0, 40);
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: o.canal ?? 'email', categorie: o.categorie ?? null, objet: o.objet ?? '', messages: [{ texte, recuLe: '2026-11-10T09:00:00+01:00' }], texteMasque: '',
    piecesJointes: 0, imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false, envoiAmbigu: null,
    },
    A: classifieur(intention, passage), B: classifieur(intention, passage),
    commandes: {}, autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true }, corroboration: false,
  };
  if (o.suite !== undefined) {
    e.contexte.suite = SUITE;
    e.fil = { ...e.fil, etat: 'AUTO', messagesSortants: 1, modeleDejaEnvoye: o.suite.modele as Entree['fil']['modeleDejaEnvoye'] };
    e.lectureSuite = { type: o.suite.type, source: 'ia' };
  }
  o.entree?.(e);
  return router(e);
}

const AMBASSADRICE = 'Bonjour, je suis créatrice de contenu beauté et j\'aimerais collaborer avec votre marque en tant qu\'ambassadrice. Merci, Camille';
const REVENDEUR = 'Bonjour, je tiens un institut et je souhaite revendre vos produits. Avez-vous un tarif professionnel pour acheter en gros ? Merci, Camille';
const CODE = 'Bonjour, existe-t-il un code de réduction pour une première commande ? Merci, Camille';
const GESTE = 'Bonjour, pourriez-vous faire un geste commercial sur mes prochains achats ? Merci, Camille';
const FORMATEUR = 'Bonjour, je suis formatrice dans un centre de formation en esthétique et je souhaite connaître vos tarifs professionnels. Merci, Camille';


const code = (s: Sortie): string => `${s.route}>${s.routeAujourdhui}/${s.codeMessage ?? '-'}`;
const P_AMB = 'j\'aimerais devenir ambassadrice de votre marque';

describe('NEGO-1201 : une famille, un modèle (premier message)', () => {
  const CAS: { nom: string; texte: string; intention: SortieClassifieur['intention']; passage?: string; attendu: string }[] = [
    { nom: 'ambassadrice', texte: 'Bonjour, je suis créatrice de contenu beauté et j\'aimerais devenir ambassadrice de votre marque. Merci', intention: 'hors_perimetre', passage: P_AMB, attendu: 'T160' },
    { nom: 'revendeur', texte: REVENDEUR, intention: 'hors_perimetre', attendu: 'T161' },
    { nom: 'code première commande', texte: CODE, intention: 'autre_sav', attendu: 'T162' },
    { nom: 'geste commercial', texte: GESTE, intention: 'hors_perimetre', attendu: 'T163' },
    { nom: 'formateur', texte: FORMATEUR, intention: 'hors_perimetre', attendu: 'T164' },
  ];
  for (const c of CAS) {
    it(`${c.nom} : ${c.attendu}, route du jour toujours exception (ombre seule)`, () => {
      const s = decider(c.texte, { intention: c.intention, ...(c.passage === undefined ? {} : { passage: c.passage }) });
      assert.equal(code(s), `modele_brow_x>exception/${c.attendu}`, `${s.motif}`);
      assert.equal(s.regle.includes('NEGO-1201'), true);
    });
  }
  it('le catalogue : six codes, ombre seule, réponse, flux en fin de table', () => {
    assert.deepEqual([...CODES_NEGOCIATION], ['T160', 'T161', 'T162', 'T163', 'T164', 'T165']);
    for (const c of CODES_NEGOCIATION) {
      assert.ok(MODELES_OMBRE_SEULE.includes(c), c);
      assert.ok(c in MODELES, c);
      assert.ok(NATURE_APRES_T9[c] === 'reponse' || NATURE_APRES_T9[c] === 'demande', c);
      assert.ok(c in FLUX_DU_CODE, c);
    }
  });
});

describe('NEGO-1201 : gardes qui restent fermées (exception, équipe)', () => {
  const exceptionDe = (texte: string, o: Options = {}): string => {
    const s = decider(texte, o);
    assert.equal(s.route, 'exception', `${texte} -> ${s.codeMessage} ${s.motif}`);
    assert.equal(s.codeMessage, null, texte);
    return s.motif;
  };
  it('litige : geste commercial avec colis abîmé, retard ou remboursement (décision 18)', () => {
    exceptionDe('Bonjour, mon colis est arrivé abîmé, je vous demande un geste commercial. Merci');
    exceptionDe('Bonjour, ma commande est en retard, pouvez-vous faire un geste commercial ? Merci');
    exceptionDe('Bonjour, je demande un remboursement et un geste commercial. Merci');
  });
  it('litige lu par le routeur (litigeLu) ou plainte : jamais un modèle', () => {
    exceptionDe('Bonjour, je dépose plainte et je veux un geste commercial. Merci');
    exceptionDe('Bonjour, mon avocat vous écrira au sujet du geste commercial. Merci');
  });
  it('mot de litige seul (justice, tribunal) : litigeLu garde la demande à l\'équipe', () => {
    exceptionDe(`${REVENDEUR} Sinon je saisirai la justice.`);
    exceptionDe(`${GESTE} Sinon je vais au tribunal.`);
    exceptionDe('Bonjour, un geste commercial svp, sinon litige. Merci');
  });
  it('instruction à l\'IA : l\'équipe garde la demande', () => {
    const s = decider(REVENDEUR, { entree: (e) => { e.A!.instructionDetectee = true; e.B!.instructionDetectee = true; } });
    assert.equal(s.route, 'exception');
    assert.equal(s.codeMessage, null);
  });
  it('expéditeur non authentifié ou Reply-To différent', () => {
    for (const exp of [{ authentifie: false }, { replyToDifferent: true }]) {
      const s = decider(REVENDEUR, { entree: (e) => { e.expediteur = { ...e.expediteur, ...exp }; } });
      assert.equal(s.route, 'exception', JSON.stringify(exp));
      assert.equal(s.codeMessage, null);
    }
  });
  it('fil pris en main par l\'équipe', () => {
    const s = decider(REVENDEUR, { entree: (e) => { e.fil = { ...e.fil, etat: 'HUMAIN', messagesSortants: 1 }; } });
    assert.equal(s.codeMessage, null);
    assert.equal(s.route, 'exception');
  });
  it('formateur qui a déjà fourni programme, élèves et marques : l\'équipe', () => {
    const t = `${FORMATEUR} Notre programme compte 12 modules, nous accueillons 40 élèves par an et nous utilisons plusieurs marques.`;
    assert.equal(formateurADocumente(t), true);
    exceptionDe(t);
    assert.equal(formateurADocumente(FORMATEUR), false);
  });
  // CODE-PARTENARIAT-1228 (948) : le code demandé dans un partenariat est pour sa communauté ; une cliente qui a déjà commandé n'a pas droit au code de première commande.
  it('code promo dans une proposition de partenariat, ou d\'une cliente qui a déjà commandé : jamais T162', () => {
    const partenariat = 'Bonjour, je tiens un institut et je publie des vidéos chaque jour. J\'aimerais vous proposer un partenariat, en échange d\'un code promo à partager à ma communauté. Merci, Camille';
    assert.equal(familleNegociation(partenariat), 'code_premiere_commande', 'lu ainsi avant la garde');
    assert.equal(exceptionDe(partenariat), 'intention_hors_perimetre_sans_flux');
    const dejaCliente = (e: Entree): void => {
      e.autresCommandes = [{ numero: '#15001', etat: 90, colise: true, creeeIlYaJours: 30, expedieeIlYaJours: 28, livreeIlYaJours: 25, colisLivres: true } as unknown as Entree['autresCommandes'][number]];
    };
    exceptionDe(CODE, { intention: 'autre_sav', entree: dejaCliente });
    assert.equal(decider(CODE, { intention: 'autre_sav' }).codeMessage, 'T162', 'contre-exemple : une nouvelle cliente garde sa réponse');
  });
  it('deux familles dans un même message : l\'équipe', () => {
    exceptionDe('Bonjour, je souhaite revendre vos produits et existe-t-il un code de réduction pour une première commande ? Merci');
    exceptionDe('Bonjour, un geste commercial et un tarif professionnel pour revendre vos produits ? Merci');
  });
  it('démarchage pur : toujours demarchage_sans_reponse, jamais un modèle de négociation', () => {
    const s = decider('Bonjour, nous proposons un devis pour votre référencement et nos services d\'agence. Merci');
    assert.equal(s.codeMessage, null);
    assert.equal(s.route, 'exception');
  });
  it('code qui ne fonctionne pas : problème de panier, pas T162', () => {
    exceptionDe('Bonjour, le code de réduction de première commande ne fonctionne pas. Merci', { intention: 'autre_sav' });
  });
  it('langue lue autre que le français, même avec des mots que le lexique lit : l\'équipe', () => {
    const t = 'Hello, do you have a discount code for my first order? Thanks';
    assert.equal(familleNegociation(t), 'code_premiere_commande');
    const s = decider(t, { intention: 'autre_sav', entree: (e) => { e.A!.langue = 'en'; e.B!.langue = 'en'; } });
    assert.equal(s.codeMessage, null);
    assert.equal(s.route, 'exception');
  });
  // PRO-PARTENARIAT-1202 (décision 38 de Simon, 2026-12-02, fil 25 : « y compris en anglais ») : un professionnel qui demande des prix en anglais reçoit T161 ;
  // tout autre mot (ici l'espagnol) garde l'exception.
  it('langue autre que le français et l\'anglais : l\'équipe', () => {
    const s = decider('Hola, quisiera revender sus productos, ¿tienen una lista de precios profesional?', { entree: (e) => { e.A!.langue = 'es'; e.B!.langue = 'es'; } });
    assert.equal(s.codeMessage, null);
  });
  it('un numéro de commande cité : jamais une négociation', () => {
    const s = decider('Bonjour, pour ma commande #15432, pourriez-vous faire un geste commercial ? Merci', { entree: (e) => { e.A!.numero = '15432'; e.B!.numero = '15432'; } });
    assert.equal(s.codeMessage, null);
  });
  it('ambassadrice : tout autre propos sur la collaboration reste à l\'équipe', () => {
    exceptionDe('Bonjour, je mets fin à notre collaboration, merci de me payer ma facture. Merci', { passage: 'fin de notre collaboration' });
    exceptionDe('Bonjour, je veux devenir ambassadrice et revendre vos produits à prix de gros. Merci', { passage: P_AMB });
  });
});

describe('NEGO-1201 : lecture des familles (négociation.ts)', () => {
  it('chaque famille, une seule à la fois', () => {
    assert.equal(familleNegociation(REVENDEUR), 'revendeur');
    assert.equal(familleNegociation(CODE), 'code_premiere_commande');
    assert.equal(familleNegociation(GESTE), 'geste_commercial');
    assert.equal(familleNegociation(FORMATEUR), 'formateur');
    assert.equal(familleNegociation('Bonjour, merci pour votre réponse.'), null);
  });
  it('code qui ne fonctionne pas : aucune famille (panier)', () => {
    assert.equal(familleNegociation('Le code de réduction de ma première commande ne fonctionne pas'), null);
    assert.equal(familleNegociation('Mon code de réduction est refusé pour ma première commande'), null);
  });
  it('offre de service ou faute alléguée : aucune famille', () => {
    assert.equal(familleNegociation('Nous proposons un devis pour revendre vos produits'), null);
    assert.equal(familleNegociation('Mon colis est abîmé, un geste commercial svp'), null);
  });
  it('relance : sujet de prix repris, jamais avec faute alléguée', () => {
    assert.equal(relanceNegociation('Pouvez-vous reconsidérer votre dernier prix ? Merci'), true);
    assert.equal(relanceNegociation('Je reviens vers vous au sujet d\'une remise'), true);
    assert.equal(relanceNegociation('Mon colis est abîmé, pouvez-vous reconsidérer le prix ?'), false);
    assert.equal(relanceNegociation('Merci beaucoup, bonne journée'), false);
  });
});

describe('NEGO-1201 : la suite (relance et jamais deux fois le même modèle)', () => {
  const RELANCE = 'Bonjour, je reviens vers vous : pouvez-vous reconsidérer le tarif ? C\'est important pour moi. Merci';
  it('relance après T160 à T163 : T165, position inchangée', () => {
    for (const m of ['T160', 'T161', 'T162', 'T163']) {
      const s = decider(RELANCE, { suite: { modele: m, type: 'relance' } });
      assert.equal(s.codeMessage, 'T165', `${m} : ${s.motif}`);
      assert.equal(s.routeAujourdhui, 'exception');
    }
  });
  it('deuxième relance (après T165) : l\'équipe, jamais le même modèle', () => {
    const s = decider(RELANCE, { suite: { modele: 'T165', type: 'relance' } });
    assert.equal(s.codeMessage === 'T165', false);
    assert.equal(s.route, 'exception');
  });
  it('relance avec une faute alléguée ou après une prise en main : l\'équipe', () => {
    const faute = decider('Bonjour, mon colis est abîmé, reconsidérez le prix. Merci', { suite: { modele: 'T161', type: 'relance' } });
    assert.equal(faute.codeMessage === 'T165', false);
    const humain = decider(RELANCE, { suite: { modele: 'T161', type: 'relance' }, entree: (e) => { e.fil = { ...e.fil, etat: 'HUMAIN' }; } });
    assert.equal(humain.codeMessage === 'T165', false);
  });
  it('nouvelle demande après un modèle de négociation : position inchangée (T165), jamais le même modèle deux fois', () => {
    const autre = decider(CODE, { intention: 'autre_sav', suite: { modele: 'T161', type: 'nouvelle_demande' } });
    assert.equal(autre.codeMessage, 'T165', autre.motif);
    const meme = decider(REVENDEUR, { suite: { modele: 'T161', type: 'nouvelle_demande' } });
    assert.equal(meme.route === 'modele_brow_x' && meme.routeAujourdhui === 'modele_brow_x', false);
    assert.equal(meme.codeMessage === 'T161' && meme.motif === 'revendeur_prix_professionnels' && meme.route === 'exception', false);
  });
  it('relance après un modèle étranger à la négociation : pas de T165', () => {
    const s = decider(RELANCE, { suite: { modele: 'T2', type: 'relance' } });
    assert.equal(s.codeMessage === 'T165', false);
  });
  it('type de suite « autre » : pas de négociation', () => {
    const s = decider(RELANCE, { suite: { modele: 'T161', type: 'autre' } });
    assert.equal(s.codeMessage === 'T165', false);
  });
});

describe('NEGO-1201 : rendu des gabarits', () => {
  const FICHIERS: Record<string, string> = {
    T160: 'client-ambassadrice-programme-complet.fr.md', T161: 'client-revendeur-prix-professionnels.fr.md', T162: 'client-code-premiere-commande.fr.md',
    T163: 'client-geste-commercial-refuse.fr.md', T164: 'client-formateur-trois-questions.fr.md', T165: 'client-negociation-position-inchangee.fr.md',
  };
  for (const [c, f] of Object.entries(FICHIERS)) {
    it(`${c} : se rend, salue par le prénom, signe, aucun prix ni pourcentage`, () => {
      const r = rendreMessageDe(c as 'T160', lireMd(f), { prenom: 'Camille', numero_commande: null, variante: null, transporteur: null, colis: undefined, lien_suivi: null });
      assert.ok(r.corps.startsWith('Bonjour Camille,'), r.corps);
      assert.ok(r.corps.endsWith('L’équipe Brow.X Professionnel ✨'), r.corps);
      // T162 reprend la pratique de l'équipe (10 % à l'inscription à la newsletter) ; T161 dit le minimum de redistribution (REVENDEURS-1228) ; aucun autre modèle ne chiffre ni prix ni délai.
      assert.doesNotMatch(c === 'T162' ? r.corps.replace('10 %', '') : c === 'T161' ? r.corps.replace('Minimum de commande : 1 000 €.', '') : r.corps, /\d\s*(?:%|€|euros?)|\d+\s*(?:jours?|heures?)/i);
    });
  }
  it('T163 : renvoie à la page retours et échanges', () => {
    const r = rendreMessageDe('T163', lireMd(FICHIERS.T163!), { prenom: null, numero_commande: null, variante: null, transporteur: null, colis: undefined, lien_suivi: null });
    assert.ok(r.corps.includes('https://browxprofessionnel.com/pages/retours-echanges'));
    assert.ok(r.corps.startsWith('Bonjour,'));
  });
});

// PRO-PARTENARIAT-1202 (2026-12-02, décision 38 de Simon, fils 1, 11, 12 et 25) : professionnels et partenariats. Chemin réel : router() sur une entrée typée.
describe('PRO-PARTENARIAT-1202 : professionnels et partenariats (décision 38)', () => {
  const PRO_FR = 'Bonjour, je suis esthéticienne et je gère un institut. Pourriez-vous m\'envoyer votre catalogue et votre grille de prix ? Merci';
  const PRO_EN = 'Hello, I own a beauty salon and I would like to know your professional pricing. Do you offer a wholesale account? Thank you';
  const DEBUTANTE_AMB = 'Bonjour, je viens de me former au rehaussement de cils et je voudrais devenir ambassadrice de votre marque. Merci';
  const DEBUTANTE_REV = 'Bonjour, je débute en tant qu\'esthéticienne et j\'aimerais revendre vos produits. Merci';
  const DISTRIB = 'Bonjour, je souhaiterais devenir distributrice de votre marque en Belgique. Merci';
  const PORTEUR = 'Bonjour, je dirige un centre de formation avec une soixantaine d\'élèves par an et je souhaiterais un partenariat durable avec des tarifs préférentiels pour équiper le centre. Merci';
  const en = (e: Entree): void => { e.A!.langue = 'en'; e.B!.langue = 'en'; };

  it('A : professionnel qui demande catalogue ou grille, sans mot de tarif pro : T161 (formulaire comme e-mail)', () => {
    assert.equal(code(decider(PRO_FR)), 'modele_brow_x>exception/T161');
    assert.equal(code(decider(PRO_FR, { intention: 'autre_sav' })), 'modele_brow_x>exception/T161');
    const formulaire = decider(`Commande : partenariat\n${PRO_FR}`, { canal: 'formulaire', categorie: 'Autre demande', passage: 'je suis esthéticienne' });
    assert.equal(code(formulaire), 'modele_brow_x>exception/T161', formulaire.motif);
  });
  it('A : une cliente qui demande le catalogue, sans se dire professionnelle : pas T161', () => {
    assert.equal(decider('Bonjour, pourriez-vous m\'envoyer votre catalogue ? Merci').codeMessage, null);
  });
  it('A : en anglais (professional pricing, wholesale account) : T161, ombre seule', () => {
    const s = decider(PRO_EN, { entree: en });
    assert.equal(code(s), 'modele_brow_x>exception/T161', s.motif);
    assert.equal(familleProAnglaise(PRO_EN), 'revendeur');
    assert.equal(code(decider('Hello, I would like to resell your products, do you have a professional price list?', { entree: en })), 'modele_brow_x>exception/T161');
  });
  it('A : en anglais, plainte ou mot hors du vocabulaire fermé : l\'équipe', () => {
    for (const t of [
      'Hello, I ordered wholesale products and they arrived broken, I want a refund. Thanks',
      'Hello, I never received my wholesale order, please answer. Thanks',
      'Hello, we would like to become the distributor of your brand, do you offer wholesale pricing? Thanks',
    ]) {
      assert.equal(familleProAnglaise(t), null, t);
      assert.equal(decider(t, { entree: en }).codeMessage, null, t);
    }
  });
  it('B : débutante qui demande l\'ambassadrice ou la revente : T160 (pas T161)', () => {
    for (const t of [DEBUTANTE_AMB, DEBUTANTE_REV, 'Bonjour, je sors de l\'école d\'esthétique et j\'aimerais devenir ambassadrice de votre marque. Merci']) {
      assert.equal(lecturePartenariat(t), 'debutante', t);
      assert.equal(code(decider(t)), 'modele_brow_x>exception/T160', t);
    }
  });
  it('B : débutante avec contrat, faute alléguée ou code demandé : l\'équipe', () => {
    for (const t of [
      'Bonjour, je débute et je veux mettre fin à mon contrat d\'ambassadrice. Merci',
      'Bonjour, je débute, mon colis est abîmé et je voulais devenir ambassadrice. Merci',
      'Bonjour, je débute, je voudrais devenir ambassadrice et un code de réduction pour ma première commande. Merci',
    ]) assert.equal(decider(t).codeMessage, null, t);
  });
  it('C : distribution de la marque : jamais T161, l\'exception d\'avant (le moteur y choisit T69)', () => {
    for (const t of [DISTRIB, 'Bonjour, nous aimerions distribuer votre marque en Suisse. Merci', `${REVENDEUR.replace('revendre', 'distribuer')}`]) {
      const s = decider(t);
      assert.equal(lecturePartenariat(t), 'distribution', t);
      assert.equal(s.codeMessage, null, `${t} -> ${s.motif}`);
      assert.equal(s.motif, 'intention_hors_perimetre_sans_flux', t);
    }
  });
  it('C : « distribuez-vous en Belgique ? » est une question de livraison, pas une revente : jamais T161', () => {
    const s = decider('Bonjour, distribuez-vous en Belgique ? Merci', { intention: 'autre_sav' });
    assert.equal(s.codeMessage, null, s.motif);
  });
  it('D : partenariat porteur (centre, école, élèves ou volumes) : exception partenariat_porteur, urgente', () => {
    for (const t of [
      PORTEUR,
      'Bonjour, notre école forme 40 élèves par session, nous voudrions une collaboration avec votre marque. Merci',
      'Bonjour, je dirige une académie et nous commandons en grande quantité, avez-vous des tarifs préférentiels ? Merci',
    ]) {
      const s = decider(t);
      assert.equal(lecturePartenariat(t), 'porteur', t);
      assert.equal(s.route, 'exception', t);
      assert.equal(s.motif, 'partenariat_porteur', t);
      assert.equal(s.urgente, true, t);
      assert.match(s.regle, /PRO-PARTENARIAT-1202/);
    }
  });
  it('D prime sur A, B et C ; une formatrice employée dans un centre reste T164', () => {
    assert.equal(lecturePartenariat('Bonjour, je dirige un centre de formation, je débute et je voudrais un partenariat. Merci'), 'porteur');
    assert.equal(lecturePartenariat('Bonjour, notre école voudrait distribuer vos produits avec un partenariat durable. Merci'), 'porteur');
    assert.equal(lecturePartenariat(FORMATEUR), null);
    assert.equal(code(decider(FORMATEUR)), 'modele_brow_x>exception/T164');
    // « Volume » est une technique de pose (volume russe) : une prothésiste qui demande les tarifs pro reste T161, jamais un porteur.
    const volumeRusse = 'Bonjour, je suis prothésiste cils, je fais du volume russe, avez-vous des tarifs professionnels ? Merci';
    assert.equal(lecturePartenariat(volumeRusse), null);
    assert.equal(code(decider(volumeRusse)), 'modele_brow_x>exception/T161');
    // Un institut qui demande les tarifs pro n'est pas un porteur : T161.
    assert.equal(code(decider('Bonjour, dans mon institut nous aimerions connaître vos tarifs professionnels. Merci')), 'modele_brow_x>exception/T161');
  });
  it('C prime sur B : une débutante qui veut distribuer la marque n\'est pas T160', () => {
    const t = 'Bonjour, je débute et je voudrais devenir distributrice de votre marque. Merci';
    assert.equal(lecturePartenariat(t), 'distribution');
    assert.equal(decider(t).codeMessage, null);
  });
  it('gardes communes : n° de commande, expéditeur non authentifié, fil repris : aucune des quatre lectures ne répond', () => {
    for (const t of [PRO_FR, DEBUTANTE_AMB, PORTEUR]) {
      assert.equal(decider(t, { entree: (e) => { e.expediteur = { ...e.expediteur, authentifie: false }; } }).motif === 'partenariat_porteur', false, t);
      assert.equal(decider(t, { entree: (e) => { e.expediteur = { ...e.expediteur, authentifie: false }; } }).codeMessage, null, t);
      assert.equal(decider(t, { entree: (e) => { e.fil = { ...e.fil, etat: 'HUMAIN', messagesSortants: 1 }; } }).codeMessage, null, t);
      assert.equal(decider(t, { entree: (e) => { e.fil = { ...e.fil, etat: 'HUMAIN', messagesSortants: 1 }; } }).motif === 'partenariat_porteur', false, t);
    }
  });
});
