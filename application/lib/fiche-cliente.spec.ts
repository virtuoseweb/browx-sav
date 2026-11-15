// Fiche cliente de l'équipe (lot U5) : rythme d'achat (date passée, future, moins de deux commandes, écart sous un jour), produits achetés
// comptés en commandes, phrase des demandes, fraîcheur Futurlog, retours en mots. Valeurs calculées à la main, `maintenant` fixe.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CommandeLegere } from '../../connectors/shopify.ts';
import { activite } from './business.ts';
import {
  achats, clienteDepuis, dateCourte, dateLongue, dateLue, demandeEnCours, duree, estPro, fraicheurFuturlog, issueRecherche, phraseCommandes, phraseDemandes, phrasePanierMoyen, phraseSansRythme,
  intentionDeDossier, remisLe, retoursEquipe, rythmeAchat, sujetDemandeEquipe, suiviFuturlog,
} from './fiche-cliente.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

const MAINTENANT = new Date('2026-11-13T12:00:00Z');
const J = 86_400_000;
const cmd = (joursAvant: number, annulee = false): CommandeLegere => {
  const creeeLe = new Date(MAINTENANT.getTime() - joursAvant * J).toISOString();
  return { numero: `#${joursAvant}`, creeeLe, annuleeLe: annulee ? creeeLe : null, total: { montant: '10.00', devise: 'EUR' } };
};

describe('rythme d\'achat', () => {
  it('date future : cadence en jours et date attendue, sans retard', () => {
    // 3 commandes à 100, 55 et 10 jours : écart moyen 45 j, attendue dans 35 j (18 décembre).
    const r = rythmeAchat(activite([cmd(10), cmd(55), cmd(100)], MAINTENANT), MAINTENANT);
    assert.deepEqual(r, { cadence: 'Elle rachète environ tous les 45 jours.', prochaine: 'Prochaine commande attendue vers le 18 décembre.', enRetard: false, retardJours: 0 });
  });

  it('date passée : retard en mois au-delà d\'un mois (exemple du §3.5 : 14 février, 9 mois)', () => {
    // Dernière le 31 décembre 2025, écart de 45 j : attendue le 14 février 2026, 272 jours plus tôt.
    const derniere = new Date('2025-12-31T12:00:00Z');
    const r = rythmeAchat({ cadenceJours: 45, prochaine: new Date(derniere.getTime() + 45 * J) }, MAINTENANT);
    assert.equal(r?.prochaine, 'Elle aurait dû recommander vers le 14 février : 9 mois de retard.');
    assert.equal(r?.enRetard, true);
    assert.equal(r?.retardJours, 272);
  });

  it('date passée de quelques jours : retard en jours ; année écrite hors de l\'année en cours', () => {
    const r = rythmeAchat({ cadenceJours: 30, prochaine: new Date(MAINTENANT.getTime() - 3.5 * J) }, MAINTENANT);
    assert.equal(r?.prochaine, 'Elle aurait dû recommander vers le 10 novembre : 3 jours de retard.');
    const vieux = rythmeAchat({ cadenceJours: 40, prochaine: new Date('2025-09-01T10:00:00Z') }, MAINTENANT);
    assert.equal(vieux?.prochaine, 'Elle aurait dû recommander vers le 1er septembre 2025 : 14 mois de retard.');
  });

  it('moins d\'un jour après la date attendue : pas encore en retard', () => {
    const r = rythmeAchat({ cadenceJours: 20, prochaine: new Date(MAINTENANT.getTime() - 0.5 * J) }, MAINTENANT);
    assert.equal(r?.enRetard, false);
    assert.match(r!.prochaine, /^Prochaine commande attendue vers le 13 novembre\.$/);
  });

  it('cadence de deux mois ou plus : en mois', () => {
    const r = rythmeAchat({ cadenceJours: 92, prochaine: new Date(MAINTENANT.getTime() + 10 * J) }, MAINTENANT);
    assert.equal(r?.cadence, 'Elle rachète environ tous les 3 mois.');
  });

  it('moins de deux commandes non annulées, ou écart sous un jour : rien', () => {
    assert.equal(rythmeAchat(activite([cmd(10)], MAINTENANT), MAINTENANT), null);
    assert.equal(rythmeAchat(activite([cmd(10), cmd(40, true)], MAINTENANT), MAINTENANT), null);
    assert.equal(rythmeAchat(activite([], MAINTENANT), MAINTENANT), null);
    assert.equal(rythmeAchat({ cadenceJours: 0.4, prochaine: MAINTENANT }, MAINTENANT), null);
  });
});

describe('dates et durées', () => {
  it('dates courtes et longues, « 1er », année hors de l\'année en cours', () => {
    assert.equal(dateCourte(new Date('2026-11-05T10:00:00Z'), MAINTENANT), '5 nov.');
    assert.equal(dateCourte(new Date('2025-09-20T10:00:00Z'), MAINTENANT), '20 sept. 2025');
    assert.equal(dateLongue(new Date('2026-03-01T10:00:00Z'), MAINTENANT), '1er mars');
    // 23 h 30 UTC le 31 décembre : déjà le 1er janvier à Paris.
    assert.equal(dateLongue(new Date('2026-12-31T23:30:00Z'), MAINTENANT), '1er janvier 2027');
  });
  it('durée : jours sous un mois, mois au-delà', () => {
    assert.equal(duree(1), '1 jour');
    assert.equal(duree(12), '12 jours');
    assert.equal(duree(45), '1 mois');
    assert.equal(duree(272), '9 mois');
  });
});

describe('ce qu\'elle achète', () => {
  it('compte les commandes qui contiennent chaque produit, jamais les quantités ; annulées ignorées ; sans lignes comptées à part', () => {
    const a = achats([
      { annuleeLe: null, lignes: ['Henné - Brun', 'Fixateur', 'Henné - Brun'] },
      { annuleeLe: null, lignes: ['henné - brun '] },
      { annuleeLe: '2026-01-01', lignes: ['Fixateur', 'Fixateur'] },
      { annuleeLe: null, lignes: null },
      { annuleeLe: null, lignes: ['Crème'] },
    ]);
    assert.deepEqual(a.produits, [{ nom: 'Henné - Brun', commandes: 2 }, { nom: 'Crème', commandes: 1 }, { nom: 'Fixateur', commandes: 1 }]);
    assert.equal(a.commandesLues, 3);
    assert.equal(a.commandesSansLignes, 1);
    assert.equal(a.commandesAnnulees, 1);
  });
  it('limite le nombre de produits affichés', () => {
    const a = achats([{ annuleeLe: null, lignes: ['a', 'b', 'c', 'd'] }], 2);
    assert.equal(a.produits.length, 2);
  });
});

const c = (aVous: number, enCours: number, reglees: number, autres = 0) => ({ aVous, enCours, reglees, autres });
describe('ses demandes', () => {
  it('phrase d’état : plusieurs demandes, des parts disjointes comme les marqueurs des lignes', () => {
    assert.equal(phraseDemandes(c(1, 1, 2), 8), '4 demandes pour 8 commandes : 1 à vous de répondre, 1 en cours, 2 réglées.');
    assert.equal(phraseDemandes(c(1, 2, 1, 1), 3), '5 demandes pour 3 commandes : 1 à vous de répondre, 2 en cours, 1 réglée, 1 autre demande.');
    assert.equal(phraseDemandes(c(0, 0, 3), 8), '3 demandes pour 8 commandes : 3 réglées.');
    assert.equal(phraseDemandes(c(0, 2, 0), 1), '2 demandes pour 1 commande : 2 en cours.');
    assert.equal(phraseDemandes(c(2, 0, 1), null), '3 demandes : 2 à vous de répondre, 1 réglée.');
  });
  it('une seule demande : son état, sans « 1 en cours »', () => {
    assert.equal(phraseDemandes(c(0, 0, 1), null), '1 demande, réglée.');
    assert.equal(phraseDemandes(c(0, 1, 0), 3), '1 demande pour 3 commandes, en cours.');
    assert.equal(phraseDemandes(c(1, 0, 0), null), '1 demande, à vous de répondre.');
    assert.equal(phraseDemandes(c(0, 0, 0, 1), null), '1 demande, autre demande.');
  });
  it('aucune demande : la phrase vide', () => {
    assert.equal(phraseDemandes(c(0, 0, 0), 3), 'Aucune demande depuis que je lis vos e-mails.');
  });
  it('« autre demande » : citée seulement s’il y en a, jamais comptée en cours', () => {
    assert.equal(phraseDemandes(c(0, 1, 1, 0), null), '2 demandes : 1 en cours, 1 réglée.');
    assert.equal(phraseDemandes(c(0, 1, 1, 2), null), '4 demandes : 1 en cours, 1 réglée, 2 autres demandes.');
    assert.equal(phraseDemandes(c(0, 0, 0, 2), 4), '2 demandes pour 4 commandes : 2 autres demandes.');
  });
  it('demande en cours : « à vous de répondre » d’abord, même si une autre est plus récente', () => {
    const d = [{ id: 1, majLe: new Date(2), statut: 'enCours' as const }, { id: 3, majLe: new Date(9), statut: 'enCours' as const }, { id: 2, majLe: new Date(5), statut: 'aVous' as const }, { id: 4, majLe: new Date(4), statut: 'aVous' as const }];
    assert.equal(demandeEnCours(d)?.id, 2);
    assert.equal(demandeEnCours(d.filter((x) => x.statut === 'enCours'))?.id, 3, 'sans demande à vous : la plus récente');
    assert.equal(demandeEnCours([]), null);
  });
});

describe('commandes', () => {
  it('fraîcheur Futurlog en minutes, heures puis jours', () => {
    const il = (min: number) => new Date(MAINTENANT.getTime() - min * 60_000);
    assert.equal(fraicheurFuturlog(il(0), MAINTENANT), 'Futurlog vérifié à l’instant');
    assert.equal(fraicheurFuturlog(il(12), MAINTENANT), 'Futurlog vérifié il y a 12 min');
    assert.equal(fraicheurFuturlog(il(125), MAINTENANT), 'Futurlog vérifié il y a 2 h');
    assert.equal(fraicheurFuturlog(il(3 * 1440 + 5), MAINTENANT), 'Futurlog vérifié il y a 3 jours');
  });
  it('retours en mots, jamais le code', () => {
    assert.equal(retoursEquipe(['CLOSED', 'REQUESTED']), 'retour en cours');
    assert.equal(retoursEquipe(['CLOSED']), 'retour terminé');
    assert.equal(retoursEquipe(['DECLINED']), 'retour refusé');
    assert.equal(retoursEquipe(['CANCELED']), 'retour annulé');
    assert.equal(retoursEquipe([]), null);
    assert.equal(retoursEquipe(['INCONNU']), null);
  });
  it('étiquette pro sans casse', () => {
    assert.equal(estPro(['salon', 'Pro'], 'pro'), true);
    assert.equal(estPro(['professeur'], 'pro'), false);
  });
});

describe('mots de l\'équipe', () => {
  it('aucune phrase composée ne contient un mot interdit', () => {
    const phrases = [
      rythmeAchat({ cadenceJours: 45, prochaine: new Date('2026-02-14T12:00:00Z') }, MAINTENANT)!.prochaine,
      rythmeAchat({ cadenceJours: 45, prochaine: new Date('2026-12-14T12:00:00Z') }, MAINTENANT)!.cadence,
      phraseDemandes(c(1, 1, 2), 8), phraseDemandes(c(0, 0, 0), null), phraseDemandes(c(0, 0, 0, 1), null), fraicheurFuturlog(MAINTENANT, MAINTENANT), retoursEquipe(['OPEN'])!,
    ];
    for (const p of phrases) assert.deepEqual(trouverMotsInterdits(p), [], p);
  });
});

// --- Correctifs de la contre-revue U5 ---

describe('rythme : jour calendaire de Paris et commandes réelles', () => {
  it('date attendue hier soir (moins de 24 h) : déjà le retard, jamais « attendue »', () => {
    // 12 novembre 23 h à Paris ; maintenant 13 novembre 13 h : 14 h d'écart, mais un jour calendaire.
    const r = rythmeAchat({ cadenceJours: 30, prochaine: new Date('2026-11-12T22:00:00Z') }, MAINTENANT);
    assert.equal(r?.prochaine, 'Elle aurait dû recommander vers le 12 novembre : 1 jour de retard.');
    assert.equal(r?.enRetard, true);
    assert.equal(r?.retardJours, 1);
  });
  it('date attendue aujourd\'hui : attendue, pas en retard', () => {
    const r = rythmeAchat({ cadenceJours: 30, prochaine: new Date('2026-11-12T23:30:00Z') }, MAINTENANT);
    assert.equal(r?.prochaine, 'Prochaine commande attendue vers le 13 novembre.');
  });
  it('sans rythme : phrase selon le nombre réel de commandes, même passées le même jour', () => {
    assert.equal(phraseSansRythme(0), 'Aucune commande pour l’instant.');
    assert.equal(phraseSansRythme(1), 'Une seule commande : pas encore de rythme d’achat.');
    assert.equal(phraseSansRythme(3), 'Ses commandes sont trop rapprochées pour en tirer un rythme.');
    // Deux commandes le même jour : activite() donne une cadence nulle, la phrase ne dit pas « une seule ».
    const a = activite([cmd(5), cmd(5)], MAINTENANT);
    assert.equal(rythmeAchat(a, MAINTENANT), null);
    assert.notEqual(phraseSansRythme(2), phraseSansRythme(1));
  });
});

describe('en-tête : cliente depuis, commandes et montant sur une même base', () => {
  it('cliente depuis : la plus ancienne date entre le compte et les commandes, annulées comprises ; illisible ignorée', () => {
    const cs = [{ creeeLe: '2026-04-15T10:00:00Z' }, { creeeLe: '2026-03-08T10:00:00Z' }, { creeeLe: 'illisible' }];
    assert.equal(clienteDepuis('2026-05-01T10:00:00Z', cs)?.toISOString(), '2026-03-08T10:00:00.000Z');
    assert.equal(clienteDepuis('2024-12-13T08:58:00Z', cs)?.toISOString(), '2024-12-13T08:58:00.000Z');
    assert.equal(clienteDepuis(null, []), null);
    assert.equal(clienteDepuis('n’importe quoi', []), null);
  });
  it('commandes et montant comptés sur les commandes lues, base dite', () => {
    assert.equal(phraseCommandes({ source: 'lues', nb: 6, montant: '762,00 €', annulees: 1, partiel: false }), '6 commandes, 762,00 € au total, sans celle annulée.');
    assert.equal(phraseCommandes({ source: 'lues', nb: 1, montant: '20,00 €', annulees: 2, partiel: false }), '1 commande, 20,00 € au total, sans les 2 annulées.');
    assert.equal(phraseCommandes({ source: 'lues', nb: 50, montant: null, annulees: 0, partiel: true }), '50 commandes sur les plus récentes lues.');
    assert.equal(phraseCommandes({ source: 'lues', nb: 0, montant: null, annulees: 0, partiel: false }), 'Aucune commande pour l’instant.');
    assert.equal(phraseCommandes({ source: 'compte', nb: 7, montant: '1 082,00 €', annulees: 0, partiel: false }), '7 commandes, 1 082,00 € au total selon son compte Shopify.');
    assert.equal(phraseCommandes({ source: 'compte', nb: null, montant: null, annulees: 0, partiel: false }), null);
  });
  it('panier moyen de l\u2019en-t\u00eate : avec son unit\u00e9 (TTC) et sa base ; inconnu : rien, jamais un chiffre invent\u00e9', () => {
    assert.equal(phrasePanierMoyen({ source: 'lues', montant: '67,13 \u20ac', partiel: false }), 'Panier moyen : 67,13 \u20ac TTC.');
    assert.equal(phrasePanierMoyen({ source: 'lues', montant: '67,13 \u20ac', partiel: true }), 'Panier moyen : 67,13 \u20ac TTC sur les plus r\u00e9centes lues.');
    assert.equal(phrasePanierMoyen({ source: 'compte', montant: '67,13 \u20ac', partiel: false }), 'Panier moyen : 67,13 \u20ac TTC selon son compte Shopify.');
    assert.equal(phrasePanierMoyen({ source: 'lues', montant: null, partiel: false }), null);
  });
});

describe('Futurlog : une seule règle pour la fiche et la page commande', () => {
  const recente = { creeeLe: new Date(MAINTENANT.getTime() - 10 * J).toISOString(), annuleeLe: null };
  const ancienne = { creeeLe: new Date(MAINTENANT.getTime() - 61 * J).toISOString(), annuleeLe: null };
  it('vue, annulée, hors suivi, en attente, inconnue', () => {
    assert.equal(suiviFuturlog(ancienne, true, MAINTENANT), 'vue');
    assert.equal(suiviFuturlog({ ...recente, annuleeLe: recente.creeeLe }, false, MAINTENANT), 'annulee');
    assert.equal(suiviFuturlog(ancienne, false, MAINTENANT), 'hors-suivi');
    assert.equal(suiviFuturlog(recente, false, MAINTENANT), 'attente');
    assert.equal(suiviFuturlog(null, false, MAINTENANT), 'inconnu');
  });
  it('date illisible : aucune exception, état inconnu, rien de daté', () => {
    assert.equal(dateLue('31/02/2026 pas une date'), null);
    assert.equal(dateLue(null), null);
    assert.doesNotThrow(() => suiviFuturlog({ creeeLe: 'zzz', annuleeLe: null }, false, MAINTENANT));
    assert.equal(suiviFuturlog({ creeeLe: 'zzz', annuleeLe: null }, false, MAINTENANT), 'inconnu');
    assert.equal(remisLe('pas une date', MAINTENANT), null);
    assert.equal(remisLe('2026-11-10', MAINTENANT), 'remis le 10 novembre');
  });
});

describe('sujet d\'une demande', () => {
  it('le flux d\'abord, puis l\'intention en mots de l\'équipe ; rien de connu : « Demande »', () => {
    assert.equal(sujetDemandeEquipe('flux_2', 'suivi_colis'), 'Rétractation');
    assert.equal(sujetDemandeEquipe(null, 'produit_defectueux'), 'Produit défectueux');
    assert.equal(sujetDemandeEquipe(null, 'facture'), 'Facture');
    assert.equal(sujetDemandeEquipe(null, 'hors_perimetre'), 'Question avant achat'); // catégorie prospect (docs/ux-equipe.md, Sujets)
    assert.equal(sujetDemandeEquipe(null, 'autre_sav'), 'Autre');
    assert.equal(sujetDemandeEquipe(null, 'code_inconnu'), 'Demande');
    assert.equal(sujetDemandeEquipe(null, null), 'Demande');
  });
});

describe('page par empreinte : ce que la recherche Shopify permet d\'affirmer', () => {
  it('fiche trouvée, sans compte, non retrouvée, non cherchée, indisponible', () => {
    assert.deepEqual(issueRecherche({ cherchee: true, lue: true, trouve: { id: '1002' } }), { genre: 'fiche', id: '1002' });
    assert.deepEqual(issueRecherche({ cherchee: true, lue: true, trouve: { id: null } }), { genre: 'sans-compte' });
    assert.deepEqual(issueRecherche({ cherchee: true, lue: true, trouve: undefined }), { genre: 'non-retrouvee' });
    assert.deepEqual(issueRecherche({ cherchee: false, lue: true, trouve: undefined }), { genre: 'non-cherchee' });
    assert.deepEqual(issueRecherche({ cherchee: true, lue: false, trouve: undefined }), { genre: 'indisponible' });
  });
});

describe('intention retenue d\'une demande', () => {
  it('la dernière intention précise (A, sinon B) ; une décision plus récente sans lecture (fil_humain) n\'efface rien ; aucune : null', () => {
    const le = (j: number) => new Date(MAINTENANT.getTime() - j * J);
    assert.equal(intentionDeDossier([{ a: 'suivi_colis', b: null, le: le(5) }, { a: 'produit_defectueux', b: null, le: le(1) }]), 'produit_defectueux');
    assert.equal(intentionDeDossier([{ a: null, b: 'facture', le: le(1) }]), 'facture');
    // Avant le lot « catégorie jamais perdue », ce cas rendait null : la réponse tapée dans Gmail effaçait l'intention connue (« Autre » à l'écran).
    assert.equal(intentionDeDossier([{ a: null, b: null, le: le(1) }, { a: 'annulation', b: null, le: le(3) }]), 'annulation');
    assert.equal(intentionDeDossier([{ a: null, b: null, le: le(1) }]), null);
    assert.equal(intentionDeDossier([{ a: 'autre_sav', b: null, le: le(1) }, { a: 'facture', b: null, le: le(3) }]), 'facture');
    assert.equal(intentionDeDossier([{ a: 'hors_perimetre', b: null, le: le(1) }, { a: null, b: null, le: le(0) }]), 'hors_perimetre');
    assert.equal(intentionDeDossier([]), null);
  });
});
