// Écran Aujourd'hui (lot U3) : fonctions pures de lib/aujourdhui.ts, et en fin de fichier la requête « répondu seule » sur base locale (lot 5). Heure de Paris, sujets en liste fermée, extrait de la cliente (jamais notre
// réponse), phrases « Depuis 24 h » (pluriels, zéros, comptes incohérents), ventes et colis sans valeur supposée, et aucun mot interdit.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import {
  CODES_HORS_REPONDU_SEULE, compteCommeReponduSeule, requeteReponduesSeule,
  DEUX_POINTS, autresColis, comparaisonVentes, dateDuJour, depuisQuand, extraitDeLaCliente, montant, nettoyerExtrait, nomReel, phraseColis, phraseEnlevements, phraseJournee,
  phraseRepondueSeule, phraseSansDossier, phraseSuiviInterrompu, prenomDe, reponduDansGmail, salutation, sujetDe, ventesAffichees,
} from './aujourdhui.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { AUJOURDHUI, NOM_INDISPONIBLE, PHRASES, SUJETS, SUJET_QUESTION_AVANT_ACHAT } from './vocabulaire-equipe.ts';

const FAMILLE = { suivi_colis: 'sav', livre_non_recu: 'sav', hors_perimetre: 'prospect', sans_demande: 'sans_demande', produit_defectueux: 'sav' };
const propre = (t: string | null) => assert.deepEqual(t === null ? [] : trouverMotsInterdits(t), [], String(t));
// Typographie française : espace fine insécable (U+202F) avant « : ; ! ? » % » et après « « », insécable entre un nombre et son unité. Une espace
// ordinaire à ces places est une faute (le retour à la ligne peut isoler le signe).
const typo = (t: string | null) => {
  if (t === null) return;
  assert.doesNotMatch(t, / [:;!?»%]/, `espace ordinaire avant un signe : ${t}`);
  assert.doesNotMatch(t, /« /, `espace ordinaire après « : ${t}`);
  assert.doesNotMatch(t, /\d (h|min|jours?|€)(?!\p{L})/u, `espace ordinaire entre nombre et unité : ${t}`);
};

describe('salutation', () => {
  it('prénom : premier mot du nom Google, rien pour une adresse ou un nom vide', () => {
    assert.equal(prenomDe('Cindy Exemple'), 'Cindy');
    assert.equal(prenomDe('  Myriam  '), 'Myriam');
    assert.equal(prenomDe('cindy@example.test'), null);
    assert.equal(prenomDe(''), null);
    assert.equal(prenomDe(null), null);
    assert.equal(salutation('Cindy'), 'Bonjour Cindy');
    assert.equal(salutation(null), 'Bonjour');
  });
  it('date et ancienneté à l’heure de Paris, pas à celle du serveur', () => {
    // 23 h 30 UTC le 12 novembre = 0 h 30 le 13 à Paris.
    const maintenant = new Date('2026-11-12T23:30:00Z');
    assert.equal(dateDuJour(maintenant), 'vendredi 13 novembre');
    assert.equal(dateDuJour(new Date('2026-12-01T10:00:00Z')), 'mardi 1er décembre');
    assert.equal(depuisQuand(new Date('2026-11-12T23:10:00Z'), maintenant), 'il y a 20\u00a0min');
    // 22 h 50 UTC le 12 = 23 h 50 le 12 à Paris : hier, bien que 40 minutes seulement.
    assert.equal(depuisQuand(new Date('2026-11-12T22:50:00Z'), maintenant), 'hier');
    assert.equal(depuisQuand(new Date('2026-11-10T09:00:00Z'), maintenant), 'il y a 3\u00a0jours');
    assert.equal(depuisQuand(new Date('2026-11-13T08:00:00Z'), new Date('2026-11-13T11:05:00Z')), 'il y a 3\u00a0h');
    assert.equal(depuisQuand(new Date('2026-11-13T11:05:00Z'), new Date('2026-11-13T11:05:20Z')), 'à l’instant');
  });
});

describe('sujet d’une demande', () => {
  it('liste fermée : la lecture A, prospect en « Question avant achat », rien en « Autre »', () => {
    assert.equal(sujetDe('suivi_colis', 'suivi_colis', FAMILLE), 'Suivi de colis');
    assert.equal(sujetDe('suivi_colis', 'livre_non_recu', FAMILLE), 'Suivi de colis');
    assert.equal(sujetDe('hors_perimetre', 'hors_perimetre', FAMILLE), SUJET_QUESTION_AVANT_ACHAT);
    assert.equal(sujetDe(null, 'hors_perimetre', FAMILLE), SUJET_QUESTION_AVANT_ACHAT);
    // Prospect pour A, SAV pour B : pas une question avant achat sûre, le sujet de A reste (« Autre » pour hors_perimetre).
    assert.equal(sujetDe('hors_perimetre', 'suivi_colis', FAMILLE), SUJETS.hors_perimetre);
    assert.equal(sujetDe(null, null, FAMILLE), 'Autre');
    assert.equal(sujetDe('code_inconnu', null, FAMILLE), 'Autre');
  });
});

describe('extrait du dernier message de la cliente', () => {
  const boite = 'sav@browx.example';
  const m = (date: number, adresse: string, texte: string, brouillon = false) => ({ date, adresse, texte, brouillon });
  it('le dernier message d’elle, jamais notre réponse ni un brouillon', () => {
    const fil = [
      m(1, 'cliente1@example.test', 'Bonjour, où est mon colis ?'),
      m(3, 'SAV@browx.example', 'Bonjour Camille, votre colis est en route.'),
      m(4, 'cliente1@example.test', 'Brouillon jamais envoyé', true),
      m(2, 'cliente1@example.test', 'Le suivi dit livré,\n\nmais je n’ai rien reçu.'),
    ];
    assert.equal(extraitDeLaCliente(fil, boite), 'Le suivi dit livré, mais je n’ai rien reçu.');
  });
  it('aucun message d’elle : null, rien d’inventé', () => {
    assert.equal(extraitDeLaCliente([m(1, boite, 'Notre réponse')], boite), null);
    assert.equal(extraitDeLaCliente([], boite), null);
  });
  it('règle du moteur (estAdresseBrowX) : une collègue du domaine de la boîte n’est pas la cliente', () => {
    const fil = [m(1, 'nadia@example.test', 'Puis-je échanger la teinte ?'), m(2, 'myriam@browx.example', 'Renvoyez-nous la teinte.')];
    assert.equal(extraitDeLaCliente(fil, boite), 'Puis-je échanger la teinte ?');
    // Boîte sur un webmail : seul son adresse exacte est de l'équipe, une autre adresse gmail reste une cliente.
    assert.equal(extraitDeLaCliente([m(1, 'cliente@gmail.com', 'Bonjour'), m(2, 'sav.browx@gmail.com', 'Réponse')], 'sav.browx@gmail.com'), 'Bonjour');
  });
  it('boîte inconnue : impossible de distinguer la cliente de l’équipe, aucun extrait', () => {
    assert.equal(extraitDeLaCliente([m(1, 'cliente1@example.test', 'Bonjour')], null), null);
    assert.equal(extraitDeLaCliente([m(1, 'cliente1@example.test', 'Bonjour')], '  '), null);
  });
  it('citations et historique retirés, texte long coupé au mot', () => {
    assert.equal(nettoyerExtrait('Merci !\n\nLe jeu. 12 nov. 2026, SAV Brow.X a écrit :\n> Bonjour'), 'Merci !');
    assert.equal(nettoyerExtrait('> cité\nVrai texte'), 'Vrai texte');
    const long = nettoyerExtrait('mot '.repeat(200));
    assert.ok(long.length <= 281 && long.endsWith('…'), long);
  });
});

describe('vous avez répondu dans Gmail', () => {
  const boite = 'sav@browx.example';
  const depuis = new Date(10);
  const m = (date: number, adresse: string, brouillon = false) => ({ date, adresse, texte: 't', brouillon });
  it('dernier message envoyé : de l’équipe (domaine compris), après l’exception la plus ancienne', () => {
    assert.equal(reponduDansGmail([m(5, 'c@example.test'), m(20, 'myriam@browx.example')], boite, depuis), true);
    assert.equal(reponduDansGmail([m(5, 'c@example.test'), m(20, 'SAV@browx.example ')], boite, depuis), true);
  });
  it('un brouillon n’est pas une réponse ; la cliente a réécrit depuis : pas de réponse', () => {
    assert.equal(reponduDansGmail([m(5, 'c@example.test'), m(20, boite, true)], boite, depuis), false);
    assert.equal(reponduDansGmail([m(5, 'c@example.test'), m(20, boite), m(30, 'c@example.test')], boite, depuis), false);
  });
  it('réponse antérieure à l’exception (réponse du service, puis envoi incertain) : pas « vous avez répondu »', () => {
    assert.equal(reponduDansGmail([m(5, 'c@example.test'), m(8, boite)], boite, depuis), false);
  });
  it('l’accusé automatique de la boîte n’est pas une réponse ; un message automatique reçu garde sa place', () => {
    const auto = (date: number, adresse: string) => ({ ...m(date, adresse), automatique: true });
    assert.equal(reponduDansGmail([m(15, 'c@example.test'), auto(20, boite)], boite, depuis), false);
    assert.equal(reponduDansGmail([m(15, boite), auto(20, 'c@example.test')], boite, depuis), false);
    assert.equal(reponduDansGmail([m(15, 'c@example.test'), auto(16, boite), m(20, boite)], boite, depuis), true);
  });
  it('boîte inconnue ou fil vide : jamais affirmé', () => {
    assert.equal(reponduDansGmail([m(20, boite)], null, depuis), false);
    assert.equal(reponduDansGmail([], boite, depuis), false);
  });
});

describe('nom lu par le lecteur d’écran', () => {
  it('un vrai nom ; sinon « cette demande », jamais « Nom indisponible »', () => {
    assert.equal(nomReel('Camille Exemple'), 'Camille Exemple');
    assert.equal(nomReel(NOM_INDISPONIBLE), null);
    assert.equal(nomReel(PHRASES.clienteSansCompte), null);
    assert.equal(nomReel(null), null);
    assert.equal(AUJOURDHUI.aCliente(nomReel(NOM_INDISPONIBLE)), ' à cette demande');
    assert.equal(AUJOURDHUI.aCliente('Camille Exemple'), ' à Camille Exemple');
    assert.equal(AUJOURDHUI.pourCliente(null), ' pour cette demande');
  });
});

describe('demandes sans page', () => {
  it('comptées et dites en mots ; aucune : rien', () => {
    assert.equal(phraseSansDossier(0), null);
    assert.equal(phraseSansDossier(1), 'Une autre demande attend aussi\u202f: Simon doit la régler lui-même.');
    assert.equal(phraseSansDossier(3), '3 autres demandes attendent aussi\u202f: Simon doit les régler lui-même.');
  });
  it('liste nommée vide : ni « autre » ni « aussi » (rien au-dessus)', () => {
    assert.equal(phraseSansDossier(1, true), 'Une demande attend Simon\u202f: il doit la régler lui-même.');
    assert.equal(phraseSansDossier(2, true), '2 demandes attendent Simon\u202f: il doit les régler lui-même.');
    for (const n of [1, 2]) assert.doesNotMatch(String(phraseSansDossier(n, true)), /autre|aussi/);
  });
});

describe('Depuis 24 h', () => {
  // Contre-revue : un seul compte de demandes en attente à l'écran, celui de la liste. La phrase ne dit plus combien attendent (un compte
  // d'e-mails des 24 h, qui contredisait la liste des demandes juste au-dessus), ni « aucun n'attend » (faux dès qu'une demande plus ancienne attend).
  it('phrase rédigée : lus et ignorés, pluriels et zéros, aucun compte d’attente', () => {
    assert.equal(phraseJournee({ lus: 14, ignores: 2 }), 'Depuis 24\u00a0h, j’ai lu 14 e-mails, dont 2 ignorés (publicité, robots).');
    assert.equal(phraseJournee({ lus: 1, ignores: 0 }), 'Depuis 24\u00a0h, j’ai lu 1 e-mail.');
    assert.equal(phraseJournee({ lus: 5, ignores: 1 }), 'Depuis 24\u00a0h, j’ai lu 5 e-mails, dont 1 ignoré (publicité, robots).');
    assert.equal(phraseJournee({ lus: 0, ignores: 0 }), AUJOURDHUI.aucunEmail);
    for (const t of [phraseJournee({ lus: 14, ignores: 2 }), phraseJournee({ lus: 4, ignores: 0 })]) assert.doesNotMatch(String(t), /attend/);
  });
  it('comptes incohérents : aucune phrase plutôt qu’un chiffre faux', () => {
    assert.equal(phraseJournee({ lus: 3, ignores: 4 }), null);
    assert.equal(phraseJournee({ lus: -1, ignores: 0 }), null);
    assert.equal(phraseJournee({ lus: 2.5, ignores: 0 }), null);
  });
  it('répondu seule : la phrase, au singulier et au pluriel', () => {
    assert.equal(phraseRepondueSeule(9), 'J’ai répondu seule à 9 clientes.');
    assert.equal(phraseRepondueSeule(1), 'J’ai répondu seule à 1 cliente.');
    assert.equal(phraseRepondueSeule(0), AUJOURDHUI.repondueSeuleAucune);
    assert.equal(phraseRepondueSeule(-2), null);
  });
});

describe('ventes et colis', () => {
  it('montant en euros français, sans centimes au-delà de 1 000 €', () => {
    assert.equal(montant(1_840_000, 'EUR').replace(/\s/g, ' '), '18 400 €');
    assert.equal(montant(24_550, 'EUR').replace(/\s/g, ' '), '245,50 €');
    assert.equal(montant(1000, 'ZZZ1'), '10.00 ZZZ1');
  });
  it('ventes : « au moins » si partiel, commandes si le total est illisible, comparaison seulement si calculée', () => {
    const v = { commandes: 52, total: 1_840_000, devise: 'EUR', partiel: false };
    assert.equal(ventesAffichees(v, { commandes: 4, total: 12.5, panier: 1 }).comparaison, '13\u202f% de plus que les 30\u00a0jours d’avant');
    assert.equal(ventesAffichees(v, { commandes: -4, total: -8, panier: 1 }).comparaison, '8\u202f% de moins que les 30\u00a0jours d’avant');
    // Même arrondi que Mes chiffres (« −1 % ») : 0,8 % se dit 1 %, 0,4 % se dit « autant ».
    assert.equal(ventesAffichees(v, { commandes: -1, total: -0.8, panier: 1 }).comparaison, '1\u202f% de moins que les 30\u00a0jours d’avant');
    assert.equal(ventesAffichees(v, { commandes: 0, total: 0.4, panier: 1 }).comparaison, AUJOURDHUI.ventesAutant);
    assert.equal(ventesAffichees(v, null).comparaison, null);
    assert.equal(comparaisonVentes({ commandes: 0, total: null, panier: null }), null);
    assert.equal(comparaisonVentes({ commandes: 0, total: 0, panier: 0 }), AUJOURDHUI.ventesAutant);
    assert.match(ventesAffichees({ ...v, partiel: true }, null).valeur, /^au moins 18/);
    assert.equal(ventesAffichees({ ...v, total: null, devise: null }, null).valeur, '52 commandes');
  });
  it('colis : rien sans mesure, « aucun » sinon, puis le compte', () => {
    assert.equal(phraseColis({ nombre: 0, enRoute: 0, seuilJours: 5, partiel: false }), null);
    assert.equal(phraseColis({ nombre: 0, enRoute: 7, seuilJours: 5, partiel: false }), 'Aucun colis immobile depuis 5\u00a0jours, sur 7 en chemin');
    assert.equal(phraseColis({ nombre: 4, enRoute: 7, seuilJours: 5, partiel: false }), '4 colis n’ont pas bougé depuis 5\u00a0jours ou plus');
    assert.equal(phraseColis({ nombre: 1, enRoute: 7, seuilJours: 5, partiel: false }), '1 colis n’a pas bougé depuis 5\u00a0jours ou plus');
    assert.equal(phraseColis({ nombre: 9, enRoute: 9, seuilJours: 5, partiel: true }), 'Au moins 9 colis n’ont pas bougé depuis 5\u00a0jours ou plus');
  });
  it('suivi interrompu et enlèvements : phrase du groupe à part, mention discrète, rien à zéro', () => {
    assert.equal(phraseSuiviInterrompu({ nombre: 0, seuilJours: 15 }), null);
    assert.equal(phraseSuiviInterrompu({ nombre: 18, seuilJours: 15 }), 'Suivi interrompu chez Futurlog\u00a0: 18 colis expédiés il y a plus de 15\u00a0jours sans nouvelle étape');
    assert.equal(phraseSuiviInterrompu({ nombre: 1, seuilJours: 15 }), 'Suivi interrompu chez Futurlog\u00a0: 1 colis expédié il y a plus de 15\u00a0jours sans nouvelle étape');
    assert.equal(phraseEnlevements(0), null);
    assert.equal(phraseEnlevements(3), '3 enlèvements à l’entrepôt écartés (sans suivi)');
    assert.equal(phraseEnlevements(1), '1 enlèvement à l’entrepôt écarté (sans suivi)');
  });
  it('« Les voir » : la liste dit qu’elle s’arrête quand la phrase en annonce davantage', () => {
    assert.equal(autresColis(4, 4), null);
    assert.equal(autresColis(25, 20), 'et 5 autres');
    assert.equal(autresColis(21, 20), 'et 1 autre');
  });
});

describe('mots et typographie de l’équipe', () => {
  const phrases = () => [
    phraseJournee({ lus: 14, ignores: 2 }), phraseJournee({ lus: 5, ignores: 0 }), AUJOURDHUI.aucunEmail,
    phraseRepondueSeule(9), phraseRepondueSeule(0), phraseColis({ nombre: 4, enRoute: 7, seuilJours: 5, partiel: false }),
    phraseColis({ nombre: 0, enRoute: 7, seuilJours: 5, partiel: false }), phraseSuiviInterrompu({ nombre: 18, seuilJours: 15 }), phraseEnlevements(3), AUJOURDHUI.colisVerifie(depuisQuand(new Date(0), new Date())),
    comparaisonVentes({ commandes: 1, total: 3, panier: 1 }), AUJOURDHUI.voirToutes(12), AUJOURDHUI.aCliente('Camille Exemple'),
    AUJOURDHUI.aCliente(null), AUJOURDHUI.pourCliente(null), AUJOURDHUI.reponduDansGmail, autresColis(25, 20), phraseSansDossier(2), phraseSansDossier(1, true),
    salutation('Cindy'), depuisQuand(new Date(0), new Date()), depuisQuand(new Date(Date.now() - 3 * 3_600_000), new Date()),
    `${AUJOURDHUI.ventes}${DEUX_POINTS}${montant(1_840_000, 'EUR')}`,
  ];
  it('aucune phrase produite ne contient un mot interdit', () => {
    for (const t of phrases()) propre(t);
  });
  it('espaces insécables aux bonnes places', () => {
    for (const t of phrases()) typo(t);
  });
});

// « J'ai répondu seule » (lot 5, 2026-11-16) : une réponse d'attente (MESSAGES_ATTENTE, T15, T18 au lot 6) rend la demande à l'équipe, elle n'est pas comptée.
describe('répondu seule : la réponse d\'attente n\'est pas une réponse', () => {
  it('T15 et T18 hors du compte, les autres modèles dedans (T16 compris : la demande de photos attend la cliente)', () => {
    assert.deepEqual([...CODES_HORS_REPONDU_SEULE], ['T15', 'T18', 'T93', 'T95', 'T111', 'T112', 'T115', 'T140', 'T141', 'T142', 'T143']); // T140 à T143 : accusés des signalements (2026-11-24) ; T93 et T95 : flux manquants ; T111, T112, T115 : argent (2026-11-23)
    assert.equal(compteCommeReponduSeule('T15'), false);
    assert.equal(compteCommeReponduSeule('T18'), false);
    for (const c of ['T1', 'T6', 'T13', 'T16']) assert.equal(compteCommeReponduSeule(c), true, c);
  });
});

// Même requête que l'écran (components/aujourdhui.tsx, compterJournee), sur une base locale jetable déjà migrée (SAV_TEST_DATABASE_URL) ;
// sans elle, ce bloc ne fait rien. Tables vidées au début. Clientes synthétiques : empreintes « h-… », adresses en example.test.
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
describe('répondu seule en base : T15 exclu, une cliente comptée une fois', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const MAINTENANT = new Date('2026-11-16T15:00:00Z');
  const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: h(30), fin: h(30), comptes: {} }).returning();
    const lignes: { code: string; statut: 'envoye' | 'prevu'; demandeur: string | null; envoye: Date | null }[] = [
      { code: 'T1', statut: 'envoye', demandeur: 'h-a', envoye: h(2) }, // comptée
      { code: 'T15', statut: 'envoye', demandeur: 'h-b', envoye: h(3) }, // attente seule : pas comptée
      { code: 'T15', statut: 'envoye', demandeur: null, envoye: h(4) }, // attente sans empreinte : pas comptée
      { code: 'T6', statut: 'envoye', demandeur: 'h-a', envoye: h(5) }, // même cliente que T1 : une seule fois
      { code: 'T13', statut: 'prevu', demandeur: 'h-c', envoye: null }, // pas partie
      { code: 'T1', statut: 'envoye', demandeur: 'h-d', envoye: h(30) }, // hors des 24 h
    ];
    let n = 0;
    for (const l of lignes) {
      n += 1;
      const filId = `fil-rs-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [dec] = await db.insert(s.decisions).values({
        passageId: p!.id, filId, messageGmail: `m-rs-${n}`, versionRouteur: 'v-test', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: l.code as never,
        actions: [], motif: 'test', regle: '§3.1', urgente: false, decideLe: h(30),
      }).returning();
      await db.insert(s.envois).values({
        passageId: p!.id, decisionId: dec!.id, filId, messageGmail: `m-rs-${n}`, codeMessage: l.code as never, modele: 'm.md', messageId: `<rs-${n}@example.test>`,
        statut: l.statut, demandeurHache: l.demandeur, envoyeLe: l.envoye,
      });
    }
  });
  after(async () => { await base?.fermer(); });

  it('compte 1 cliente : T1 et T6 de la même cliente, les deux T15, le prévu et l\'ancien hors du compte', async () => {
    const [r] = await requeteReponduesSeule(base.db, h(24));
    assert.equal(r!.n, 1);
  });
});
