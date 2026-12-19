// Demandes « Par cliente » : clé de la cliente, regroupement, ordre du temps, tri des cartes, borne, adresses de la liste, mots de l'équipe ;
// et la forme des requêtes en base (drizzle.mock : aucune base). La concordance sur une vraie base est dans lib/demandes-clientes-base.spec.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drizzle } from 'drizzle-orm/postgres-js';
import {
  cleCliente, cleClienteBase, clientesRetenues, ficheDeCle, hrefDemandes, libelleTri, lireAffichage, lireNonReglees, lireTri, lireVerifier, phraseVide, phraseVideSimule, regrouperParCliente, trisDe,
} from './demandes-clientes.ts';
import type { DemandeACle } from './demandes-clientes.ts';
import { requeteClientesDuSegment, requeteDemandes, requeteHistoriqueClientes } from './demandes-base.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import type { ComptesEtat } from './demandes-etat.ts';
import { DEMANDES, SIMULE } from './vocabulaire-equipe.ts';

const MAINTENANT = new Date('2026-11-15T14:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);
const E1 = 'a'.repeat(64);
const E2 = 'b'.repeat(64);
const E3 = 'c'.repeat(64);
const d = (id: number, client: string | null, cle: string, heures: number, commande: string | null = null): DemandeACle => ({ id, client, cle, recuLe: h(heures), commande });

describe('clé d’une cliente', () => {
  it('identité gardée, sinon empreinte, sinon la demande seule', () => {
    assert.equal(cleClienteBase({ empreinte: E1, idIdentite: '42', demande: 1 }), 's:42');
    assert.equal(cleClienteBase({ empreinte: E1, idIdentite: null, demande: 1 }), `e:${E1}`);
    assert.equal(cleClienteBase({ empreinte: null, idIdentite: null, demande: 7 }), 'd:7');
  });
  it('l’identifiant de la commande citée passe devant la clé de base ; une valeur mal formée est écartée', () => {
    assert.equal(cleCliente('s:42', '99'), 's:99');
    assert.equal(cleCliente(`e:${E1}`, '99'), 's:99');
    assert.equal(cleCliente(`e:${E1}`, null), `e:${E1}`);
    assert.equal(cleCliente(`e:${E1}`, '../admin'), `e:${E1}`);
  });
  it('fiche : Shopify, sinon par empreinte, jamais pour une demande sans adresse', () => {
    assert.equal(ficheDeCle('s:42'), '/clients/shopify/42');
    assert.equal(ficheDeCle(`e:${E1}`), `/clients/${E1}`);
    assert.equal(ficheDeCle('d:7'), null);
  });
});

describe('regroupement par cliente', () => {
  it('deux empreintes, même client Shopify : un seul groupe, ses deux adresses, ses deux commandes', () => {
    const g = regrouperParCliente([d(1, E1, 's:42', 5, '#15400'), d(2, E2, 's:42', 1, '#15211')], [], 'recentes');
    assert.equal(g.length, 1);
    assert.deepEqual(g[0]!.empreintes, [E1, E2]);
    assert.equal(g[0]!.commandes, 2);
    assert.equal(g[0]!.cle, 's:42');
  });
  it('sans identifiant : un groupe par empreinte ; sans adresse : une demande par groupe, jamais réunies', () => {
    const g = regrouperParCliente([d(1, E1, `e:${E1}`, 5), d(2, E2, `e:${E2}`, 4), d(3, E1, `e:${E1}`, 3), d(4, null, 'd:4', 2), d(5, null, 'd:5', 1)], [], 'recentes');
    assert.equal(g.length, 4);
    assert.deepEqual(g.find((x) => x.cle === `e:${E1}`)!.demandes.map((x) => x.id), [1, 3]);
  });
  it('la commande citée réunit deux cartes que la base séparait', () => {
    const seg = [d(1, E1, `e:${E1}`, 5), d(2, E2, 's:42', 1)];
    assert.equal(regrouperParCliente(seg, [], 'recentes').length, 2);
    const g = regrouperParCliente(seg, [], 'recentes', { [E1]: '42' });
    assert.equal(g.length, 1);
    assert.deepEqual(g[0]!.demandes.map((x) => x.id), [1, 2]);
  });
  it('ordre du temps dans une carte : la plus ancienne d’abord, quel que soit l’ordre lu ; à égalité, l’id', () => {
    const g = regrouperParCliente([d(3, E1, 's:42', 1), d(1, E1, 's:42', 9), d(2, E2, 's:42', 9)], [], 'recentes');
    assert.deepEqual(g[0]!.demandes.map((x) => x.id), [1, 2, 3]);
    assert.equal(g[0]!.derniere.getTime(), h(1).getTime());
    assert.equal(g[0]!.premiere.getTime(), h(9).getTime());
  });
  it('tri des cartes : la plus récente d’abord, ou celle qui attend depuis le plus longtemps', () => {
    const seg = [d(1, E1, `e:${E1}`, 10), d(2, E1, `e:${E1}`, 1), d(3, E2, `e:${E2}`, 3), d(4, E3, `e:${E3}`, 20)];
    assert.deepEqual(regrouperParCliente(seg, [], 'recentes').map((g) => g.cle), [`e:${E1}`, `e:${E2}`, `e:${E3}`]);
    assert.deepEqual(regrouperParCliente(seg, [], 'attente').map((g) => g.cle), [`e:${E3}`, `e:${E1}`, `e:${E2}`]);
  });
  it('historique : ses autres demandes dans l’ordre du temps, sans répéter celles de la carte ; celles d’une autre cliente ignorées', () => {
    const seg = [d(5, E1, 's:42', 1)];
    const hist = [d(9, E2, 's:42', 2), d(5, E1, 's:42', 1), d(7, E1, 's:42', 40), d(8, E3, `e:${E3}`, 3)];
    const [g] = regrouperParCliente(seg, hist, 'recentes', {}, new Map([['s:42', 22]]));
    assert.deepEqual(g!.historique.map((x) => x.id), [7, 9]);
    assert.equal(g!.historiqueTotal, 22, 'le compte dit toutes ses autres demandes, pas seulement celles lues');
    const [sans] = regrouperParCliente(seg, hist, 'recentes');
    assert.equal(sans!.historiqueTotal, 2);
  });
});

const etat = (aVous: number, enCours: number, reglees = 0, autres = 0): ComptesEtat => ({ aVous, enCours, reglees, autres });

describe('tri « le plus de demandes non réglées d’abord » et bilan par cliente', () => {
  const seg = [d(1, E1, `e:${E1}`, 1), d(2, E2, `e:${E2}`, 5), d(3, E3, `e:${E3}`, 9)];
  const etats = new Map([[`e:${E1}`, etat(0, 1, 7)], [`e:${E2}`, etat(1, 2)], [`e:${E3}`, etat(0, 4, 0, 4)]]);
  it('plus de demandes non réglées d’abord ; à égalité, la plus récente ; « autre » et « réglée » ne comptent pas', () => {
    assert.deepEqual(regrouperParCliente(seg, [], 'nombre', {}, new Map(), etats).map((g) => g.cle), [`e:${E3}`, `e:${E2}`, `e:${E1}`]);
    assert.deepEqual(regrouperParCliente(seg, [], 'recentes', {}, new Map(), etats).map((g) => g.cle), [`e:${E1}`, `e:${E2}`, `e:${E3}`]);
  });
  it('somme exacte de deux clés de base réunies par la commande citée ; une clé non réunie garde son bilan', () => {
    const g = regrouperParCliente([d(1, E1, `e:${E1}`, 5), d(2, E2, 's:42', 1), d(3, E3, `e:${E3}`, 2)], [], 'nombre', { [E1]: '42' }, new Map(),
      new Map([[`e:${E1}`, etat(1, 1, 2)], ['s:42', etat(0, 2, 1, 1)], [`e:${E3}`, etat(0, 4)]]));
    assert.equal(g.length, 2);
    const reunie = g.find((x) => x.cle === 's:42')!;
    assert.deepEqual(reunie.etat, etat(1, 3, 3, 1));
    assert.deepEqual(g.map((x) => x.cle), ['s:42', `e:${E3}`], 'quatre non réglées chacune : à égalité, la plus récente d’abord');
    assert.deepEqual(g[1]!.etat, etat(0, 4));
  });
  it('sans bilan lu : zéros, jamais déduit des lignes lues', () => {
    assert.deepEqual(regrouperParCliente(seg, [], 'recentes')[0]!.etat, etat(0, 0));
  });
  it('le bilan est copié, pas partagé : la somme d’une carte ne modifie pas la lecture', () => {
    const lu = new Map([[`e:${E1}`, etat(1, 0)]]);
    regrouperParCliente([d(1, E1, `e:${E1}`, 1)], [], 'recentes', {}, new Map(), lu);
    assert.deepEqual(lu.get(`e:${E1}`), etat(1, 0));
  });
});

describe('filtre « Demandes non réglées » et tri `nombre` dans l’adresse', () => {
  it('aller-retour : seuils 2 et 3 seulement ; absent, inconnu ou mal formé : pas de filtre', () => {
    assert.equal(lireNonReglees({ nonreglees: '2' }), 2);
    assert.equal(lireNonReglees({ nonreglees: '3' }), 3);
    for (const v of ['1', '4', '5', '0', '', '02', '2.0', 'abc', '2 or 1=1', undefined]) assert.equal(lireNonReglees({ nonreglees: v }), null, String(v));
    assert.equal(lireNonReglees({ nonreglees: ['3', '2'] }), 3);
    for (const n of [2, 3] as const) {
      const href = hrefDemandes({ vue: 'traitees', sujet: 'facture', affichage: 'clientes', tri: 'nombre', nonReglees: n, page: 1 });
      assert.equal(href, `/dossiers?vue=traitees&sujet=facture&nonreglees=${n}&affichage=clientes&tri=nombre`);
      const q = Object.fromEntries(new URL(href, 'http://x').searchParams);
      assert.equal(lireNonReglees(q), n);
      assert.equal(lireTri(q, lireAffichage(q)), 'nombre');
    }
    assert.equal(hrefDemandes({ vue: 'a-vous', sujet: null, affichage: 'demandes', tri: 'recentes', nonReglees: null }), '/dossiers');
    assert.equal(hrefDemandes({ vue: 'a-vous', sujet: null, affichage: 'demandes', tri: 'recentes', nonReglees: 2 }), '/dossiers?nonreglees=2');
  });
  it('`tri=nombre` n’existe qu’en Par cliente : en Par demande il retombe sur « récentes », et ne suit pas le lien vers Par demande', () => {
    assert.equal(lireTri({ tri: 'nombre' }, 'clientes'), 'nombre');
    assert.equal(lireTri({ tri: 'nombre' }, 'demandes'), 'recentes');
    assert.equal(lireTri({ tri: 'nombre' }), 'recentes');
    assert.equal(lireTri({ tri: 'attente' }, 'demandes'), 'attente');
    assert.deepEqual(trisDe('clientes'), ['recentes', 'attente', 'nombre']);
    assert.deepEqual(trisDe('demandes'), ['recentes', 'attente']);
    assert.equal(hrefDemandes({ vue: 'a-vous', sujet: null, affichage: 'demandes', tri: 'nombre', nonReglees: 2 }), '/dossiers?nonreglees=2');
    assert.equal(libelleTri('nombre', 'a-vous'), 'Le plus de demandes non réglées d’abord');
    assert.equal(libelleTri('nombre', 'reglees'), 'Le plus de demandes non réglées d’abord');
  });
});

describe('borne : des clientes entières', () => {
  it('s’arrête avant de couper une cliente ; la première est toujours montrée', () => {
    const gr = [{ cle: 'a', n: 120, cumul: 120 }, { cle: 'b', n: 70, cumul: 190 }, { cle: 'c', n: 30, cumul: 220 }, { cle: 'd', n: 1, cumul: 221 }];
    assert.deepEqual(clientesRetenues(gr, 200), ['a', 'b']);
    assert.deepEqual(clientesRetenues([{ cle: 'x', n: 300, cumul: 300 }], 200), ['x']);
    assert.deepEqual(clientesRetenues([], 200), []);
  });
});

describe('adresses de la liste : segment, sujet, affichage et tri se suivent', () => {
  it('les valeurs par défaut ne s’écrivent pas : /dossiers reste /dossiers', () => {
    assert.equal(hrefDemandes({ vue: 'a-vous', sujet: null, affichage: 'demandes', tri: 'recentes' }), '/dossiers');
    assert.equal(hrefDemandes({ vue: 'traitees', sujet: 'facture', affichage: 'clientes', tri: 'attente' }), '/dossiers?vue=traitees&sujet=facture&affichage=clientes&tri=attente');
    assert.equal(hrefDemandes({ vue: 'a-vous', sujet: null, affichage: 'demandes', tri: 'recentes', page: 2 }), '/dossiers?page=2');
  });
  it('lecture des paramètres : une valeur inconnue rend le défaut', () => {
    assert.equal(lireAffichage({ affichage: 'clientes' }), 'clientes');
    assert.equal(lireAffichage({ affichage: 'autre' }), 'demandes');
    assert.equal(lireTri({ tri: 'attente' }), 'attente');
    assert.equal(lireTri({ tri: ['x'] }), 'recentes');
  });
});

describe('état vide de la liste', () => {
  it('le vide cite le filtre qui le cause : sujet seul, filtre seul, ou les deux', () => {
    assert.equal(phraseVide('aVous', null, null), DEMANDES.vide.aVous);
    assert.equal(phraseVide('aVous', 'retractation', null), 'Aucune demande sur ce sujet ici.');
    assert.equal(phraseVide('aVous', null, 2), 'Aucune cliente n’a au moins 2 demandes non réglées ici.');
    assert.equal(phraseVide('attente', 'retractation', 3), 'Aucune demande sur ce sujet ici, parmi les clientes qui ont au moins 3 demandes non réglées.');
  });
});

describe('mots de l’équipe', () => {
  it('aucun mot interdit dans les libellés et phrases de l’affichage par cliente', () => {
    const textes = [
      DEMANDES.affichage, ...Object.values(DEMANDES.affichages), DEMANDES.tri, ...Object.values(DEMANDES.tris), DEMANDES.legendeTri('Attendent depuis le plus longtemps d’abord'),
      DEMANDES.parCliente.region('À vous de répondre'), DEMANDES.parCliente.compte(11, 8), DEMANDES.parCliente.borne(200, 150, 240), DEMANDES.parCliente.voirParDemande,
      DEMANDES.parCliente.resume(2, 2), DEMANDES.parCliente.dernierMessage('hier à 9 h'), DEMANDES.parCliente.enAttenteDepuis('il y a 3 jours'), DEMANDES.parCliente.ficheCliente,
      DEMANDES.parCliente.sesDemandes, DEMANDES.parCliente.sansCommande, DEMANDES.parCliente.historique, DEMANDES.parCliente.historiqueNombre(3),
      DEMANDES.parCliente.historiqueListe, DEMANDES.parCliente.historiqueBorne(20),
      DEMANDES.nonReglees.libelle, DEMANDES.nonReglees.toutes, DEMANDES.nonReglees.seuil(2), DEMANDES.nonReglees.vide(3), DEMANDES.nonReglees.videSujet(2), DEMANDES.nonReglees.limite,
      DEMANDES.parCliente.bilan(etat(2, 1, 1, 1)),
    ];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
  it('accords et phrases', () => {
    assert.equal(DEMANDES.parCliente.compte(1, 1), '1 demande de 1 cliente.');
    assert.equal(DEMANDES.parCliente.compte(11, 8), '11 demandes de 8 clientes.');
    assert.equal(DEMANDES.parCliente.resume(2, 2), '2 demandes, sur 2 commandes différentes');
    assert.equal(DEMANDES.parCliente.resume(2, 1), '2 demandes');
    assert.equal(DEMANDES.parCliente.enAttenteDepuis('il y a 3 jours'), 'en attente depuis 3 jours');
    assert.equal(DEMANDES.parCliente.enAttenteDepuis('à l’instant'), 'en attente depuis un instant');
    assert.equal(DEMANDES.parCliente.dernierMessage('le 13 novembre à 10 h 08'), 'dernier message le 13 novembre à 10\u00a0h\u00a008');
    assert.equal(libelleTri('attente', 'reglees'), 'Plus anciennes d’abord');
    assert.equal(libelleTri('attente', 'a-vous'), 'Attendent depuis le plus longtemps d’abord');
  });
});

describe('requêtes de l’affichage par cliente (forme du SQL)', () => {
  const db = drizzle.mock();
  it('tri « en attente » : le dernier message le plus ancien d’abord ; défaut inchangé', () => {
    assert.match(requeteDemandes(db, 'aVous', null, MAINTENANT, 51, 0, 'attente').toSQL().sql, /order by coalesce\(\(select "fc"\."dernier_message_le"[^]*"dmx"\."decide_le"[^]*\) asc, "dossiers"\."id" asc/);
    assert.match(requeteDemandes(db, 'aVous', null, MAINTENANT, 51, 0).toSQL().sql, /order by coalesce\(\(select "fc"\."dernier_message_le"[^]*"dmx"\."decide_le"[^]*\) desc, "dossiers"\."id" desc/);
  });
  it('clientes du segment : clé par identité gardée, cumul et total calculés en base, e-mails ignorés exclus', () => {
    const t = requeteClientesDuSegment(db, 'aVous', 'suivi_colis', MAINTENANT, 'attente', 201).toSQL().sql;
    assert.match(t, /"dci"\."demandeur_hache" = "dossiers"\."demandeur_hache" and "dci"\."retrouve_par" is not null/);
    assert.match(t, /sum\(count\(\*\)\) over \(order by min\(/);
    assert.match(t, /count\(\*\) over \(\)/);
    assert.match(t, /like 'exclusion\\_%'/);
    assert.match(t, /group by 1/);
  });
  it('historique : hors du segment, borné par cliente', () => {
    const q = requeteHistoriqueClientes(db, ['s:42', `e:${E1}`], 'aVous', null, MAINTENANT).toSQL();
    assert.match(q.sql, /row_number\(\) over \(partition by coalesce\('s:'/);
    assert.match(q.sql, /not coalesce\(/);
    assert.ok(q.params.includes('s:42'), 'clés passées en paramètres, jamais écrites dans la requête');
  });
});

describe('filtre « À vérifier » de l’onglet Simulé (JUGE-A-VERIFIER)', () => {
  const base = { sujet: null, affichage: 'demandes', tri: 'recentes', nonReglees: null } as const;
  it('verifier=1 seul active le filtre ; absent, 0, doublé ou autre chose : toutes les demandes', () => {
    assert.equal(lireVerifier({ verifier: '1' }), true);
    assert.equal(lireVerifier({ verifier: ['1', '0'] }), true);
    for (const v of [undefined, '0', 'oui', '', 'true']) assert.equal(lireVerifier({ verifier: v }), false);
  });
  it('adresse : écrit dans l’onglet Simulé seulement, suit la pagination, jamais vers un autre onglet', () => {
    assert.equal(hrefDemandes({ ...base, vue: 'simule', verifier: true }), '/dossiers?vue=simule&verifier=1');
    assert.equal(hrefDemandes({ ...base, vue: 'simule', verifier: true, page: 2 }), '/dossiers?vue=simule&verifier=1&page=2');
    assert.equal(hrefDemandes({ ...base, vue: 'simule', verifier: false }), '/dossiers?vue=simule');
    assert.equal(hrefDemandes({ ...base, vue: 'a-vous', verifier: true }), '/dossiers');
    assert.equal(hrefDemandes({ ...base, vue: 'traitees', verifier: true }), '/dossiers?vue=traitees');
  });
  it('onglet Simulé vide : « À vérifier » avec un sujet nomme le sujet (il peut rester des étapes ailleurs) ; sans filtre, les phrases de toujours', () => {
    assert.equal(phraseVideSimule(true, null), 'Rien à vérifier cette semaine.');
    assert.equal(phraseVideSimule(true, 'retractation'), 'Rien à vérifier cette semaine sur ce sujet.');
    assert.equal(phraseVideSimule(false, 'retractation'), DEMANDES.videSujet);
    assert.equal(phraseVideSimule(false, null), SIMULE.vide);
    // Le contrôle ne répète pas le bouton « Afficher » du filtre Sujet, juste à côté.
    assert.notEqual(SIMULE.filtre, DEMANDES.afficher);
    assert.equal(SIMULE.filtre, 'Voir');
  });
  it('textes de l’équipe : aucun mot interdit', () => {
    for (const t of [SIMULE.aVerifier, SIMULE.aVerifierExplication, SIMULE.aVerifierVide, SIMULE.aVerifierVideSujet, SIMULE.toutes, SIMULE.filtre]) assert.deepEqual(trouverMotsInterdits(t), [], t);
    assert.match(SIMULE.aVerifierExplication, /C’est juste/);
    assert.doesNotMatch(SIMULE.aVerifierExplication, /hasard/);
  });
});
