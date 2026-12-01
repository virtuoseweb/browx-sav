// NEGO-1201 (2026-12-01) : négociation commerciale, T160 à T165 (docs/routage.md §3.1, docs/decisions-delegation.md décisions 17, 18 et 25).
// Chemin réel : router() sur une entrée typée, puis le rendu du gabarit. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CODES_NEGOCIATION, MODELES, MODELES_OMBRE_SEULE, NATURE_APRES_T9, router } from './route.ts';
import { FLUX_DU_CODE } from './flux.ts';
import { lireMd, rendreMessageDe } from './modeles.ts';
import { familleNegociation, formateurADocumente, relanceNegociation } from './route/negociation.ts';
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
  it('langue autre que le français : l\'équipe', () => {
    const s = decider('Hello, I would like to resell your products, do you have a professional price list?', { entree: (e) => { e.A!.langue = 'en'; e.B!.langue = 'en'; } });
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
      // T162 reprend la pratique de l'équipe (10 % à l'inscription à la newsletter) ; aucun autre modèle ne chiffre ni prix ni délai.
      assert.doesNotMatch(c === 'T162' ? r.corps.replace('10 %', '') : r.corps, /\d\s*(?:%|€|euros?)|\d+\s*(?:jours?|heures?)/i);
    });
  }
  it('T163 : renvoie à la page retours et échanges', () => {
    const r = rendreMessageDe('T163', lireMd(FICHIERS.T163!), { prenom: null, numero_commande: null, variante: null, transporteur: null, colis: undefined, lien_suivi: null });
    assert.ok(r.corps.includes('https://browxprofessionnel.com/pages/retours-echanges'));
    assert.ok(r.corps.startsWith('Bonjour,'));
  });
});
