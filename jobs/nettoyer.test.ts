import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  REQUETE_ENVOYES, acquitter, lireAcquittement, lireSolde, nettoyer, requeteAcquitter, requeteEmpreintes, requeteNonAcquittes, requeteSansResultat,
  requeteSolder, solder, sortieNettoyage, sortieVerification, verifier,
} from './nettoyer.ts';
import type { DepotNettoyage, GmailNettoyage, LigneNettoyage } from './nettoyer.ts';
import { LIGNE_TEST, empreinteTexte } from '../connectors/gmail-brouillons.ts';
import { ErreurGmail, decoderMessage } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';

// Faux dépôt et faux Gmail : aucune base ni réseau. Adresses et clé fictives (la clé avant tout calcul d'empreinte).
process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const BOITE = 'sav@boite.test';
const CREE_LE = 1_000; // cree_le des lignes, en millisecondes ; les messages sont datés à 1 ms par défaut, donc avant
const ligne = (id: number, brouillonGmailId: string, filId = `f${id}`, filGmailCree: string | null = filId, empreinte = `e${id}`): LigneNettoyage =>
  ({ id, brouillonGmailId, filId, filGmailCree, empreinte, creeLe: new Date(CREE_LE) });

// `envoyesAvant` : lignes déjà au statut envoye avant ce nettoyage (passage précédent), non acquittées.
// `creations` : ids des lignes « creation_… » sans id Gmail ; soldées, elles cessent de compter.
// `autres` : empreintes de lignes hors de `lignes` (déjà envoyées ou supprimées lors d'un passage précédent).
function faux(lignes: LigneNettoyage[], sansResultat = 0, envoyesAvant: number[] = [], creations: number[] = [],
  autres: { id: number; empreinte: string }[] = []) {
  const marques: [number, string, string | null][] = [];
  const acquittes: number[] = [];
  const soldes: number[] = [];
  const envoyes = () => [...envoyesAvant, ...marques.filter(([, s]) => s === 'envoye').map(([id]) => id)];
  const depot: DepotNettoyage = {
    aSupprimer: async () => lignes.filter((l) => !marques.some(([id]) => id === l.id)),
    empreintes: async () => [...lignes.flatMap((l) => (l.empreinte === null ? [] : [{ id: l.id, empreinte: l.empreinte }])), ...autres],
    marquer: async (id, statut, detail) => {
      marques.push([id, statut, detail]);
    },
    sansResultat: async () => sansResultat + creations.filter((id) => !soldes.includes(id)).length,
    envoyesNonAcquittes: async () => envoyes().filter((id) => !acquittes.includes(id)),
    acquitter: async (id) => {
      if (!envoyes().includes(id)) return false;
      acquittes.push(id);
      return true;
    },
    solder: async (id) => {
      if (!creations.includes(id) || soldes.includes(id)) return false;
      soldes.push(id);
      return true;
    },
  };
  return { depot, marques, acquittes, soldes };
}

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64url');
const message = (id: string, labelIds: string[], texte: string, date = 1) =>
  decoderMessage({ id, labelIds, internalDate: String(date), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }], body: { data: b64(texte) } } });
const filSans: FilGmail = { id: 'f2', messages: [message('m1', ['INBOX'], 'Où est mon colis ?')] };

function gmail(o: Partial<GmailNettoyage> = {}): GmailNettoyage & { appels: string[] } {
  const appels: string[] = [];
  return {
    appels,
    boite: BOITE,
    profil: async () => (appels.push('profil'), BOITE),
    supprimer: async (id, empreinte) => (appels.push(`supprimer:${id}:${empreinte}`), 'supprime'),
    existe: async (id) => (appels.push(`existe:${id}`), true),
    lireFil: async (id) => (appels.push(`fil:${id}`), { ...filSans, id }),
    chercherEnvoyes: async () => (appels.push('recherche'), []),
    ...o,
  };
}

describe('nettoyage des brouillons de test', () => {
  it('supprime chaque brouillon enregistré avec son empreinte, marque supprimé ; déjà absent et non envoyé : marqué aussi', async () => {
    const f = faux([ligne(1, 'd1'), ligne(2, 'd2')]);
    const g = gmail({ supprimer: async (id, empreinte) => (g.appels.push(`supprimer:${id}:${empreinte}`), id === 'd1' ? 'supprime' : 'absent') });
    const b = await nettoyer(f.depot, g, () => {});
    assert.deepEqual(g.appels, ['profil', 'supprimer:d1:e1', 'supprimer:d2:e2', 'fil:f2', 'recherche']);
    assert.deepEqual(f.marques, [[1, 'supprime', null], [2, 'supprime', 'deja_absent']]);
    assert.deepEqual(b, { supprimes: 1, dejaAbsents: 1, envoyes: 0, refuses: 0, echecs: 0, restants: 0, sansResultat: 0, nonAcquittes: [] });
    assert.equal(sortieNettoyage(b), 0);
  });

  it('brouillon absent (404) et message SENT du fil qui commence par la ligne de test : statut envoye, journal explicite, sortie 1', async () => {
    const texte = `${LIGNE_TEST}\nRéponse prévue…`;
    const f = faux([ligne(1, 'd1', 'f1', 'f1', empreinteTexte(texte))]);
    const envoye: FilGmail = {
      id: 'f1', messages: [message('m1', ['INBOX'], 'Où est mon colis ?'), message('m2', ['SENT', 'INBOX'], texte, CREE_LE + 1)],
    };
    const journal: string[] = [];
    const b = await nettoyer(f.depot, gmail({ supprimer: async () => 'absent', lireFil: async () => envoye }), (l) => journal.push(l));
    assert.deepEqual(f.marques, [[1, 'envoye', null]]);
    assert.deepEqual(b, { supprimes: 0, dejaAbsents: 0, envoyes: 1, refuses: 0, echecs: 0, restants: 0, sansResultat: 0, nonAcquittes: [1] });
    assert.equal(sortieNettoyage(b), 1);
    assert.equal(journal.length, 1);
    assert.match(journal[0]!, /^ligne 1 : brouillon de test ENVOYÉ/);
    assert.doesNotMatch(journal[0]!, /f1/); // id de fil haché seulement
  });

  it('brouillon absent, fil illisible : échec compté, ligne gardée (ni deja_absent ni envoye)', async () => {
    const f = faux([ligne(1, 'd1')]);
    const b = await nettoyer(f.depot, gmail({
      supprimer: async () => 'absent', lireFil: async () => { throw new ErreurGmail(500, 'x', 'backendError'); },
    }), () => {});
    assert.deepEqual(f.marques, []);
    assert.deepEqual([b.echecs, b.restants, sortieNettoyage(b)], [1, 1, 1]);
  });

  it('profil d\'un autre compte : refus avant tout appel de suppression, aucune mise à jour ; --verifier aussi', async () => {
    for (const autre of ['autre@boite.test', 'sav@boite.test.autre']) {
      const f = faux([ligne(1, 'd1'), ligne(2, 'd2')]);
      const g = gmail({ profil: async () => (g.appels.push('profil'), autre) });
      await assert.rejects(nettoyer(f.depot, g, () => {}), /^Error: jeton Gmail d'une autre boîte que SAV_MAILBOX/);
      await assert.rejects(verifier(f.depot, g), /^Error: jeton Gmail d'une autre boîte/);
      assert.deepEqual(g.appels, ['profil', 'profil']);
      assert.deepEqual(f.marques, []);
    }
    const f = faux([ligne(1, 'd1')]);
    await nettoyer(f.depot, gmail({ boite: 'SAV@Boite.test' }), () => {}); // casse de la configuration ignorée
    assert.deepEqual(f.marques, [[1, 'supprime', null]]);
  });

  it('brouillon qui n\'est pas à nous : refusé, ligne gardée ; panne : comptée, ligne gardée', async () => {
    const f = faux([ligne(1, 'd1'), ligne(2, 'd2')], 1);
    const b = await nettoyer(f.depot, gmail({
      supprimer: async (id) => {
        throw id === 'd1' ? new ErreurGmail(0, 'x', 'brouillon_etranger') : new ErreurGmail(500, 'x', 'backendError');
      },
    }), () => {});
    assert.deepEqual(f.marques, []);
    assert.deepEqual(b, { supprimes: 0, dejaAbsents: 0, envoyes: 0, refuses: 1, echecs: 1, restants: 2, sansResultat: 1, nonAcquittes: [] });
    assert.equal(sortieNettoyage(b), 1);
  });

  it('accès refusé (401, 403) : arrêt, y compris à la relecture du fil', async () => {
    const f = faux([ligne(1, 'd1')]);
    await assert.rejects(nettoyer(f.depot, gmail({ supprimer: async () => { throw new ErreurGmail(401, 'x', 'unauthorized'); } }), () => {}),
      (e: ErreurGmail) => e.statut === 401);
    await assert.rejects(nettoyer(f.depot, gmail({
      supprimer: async () => 'absent', lireFil: async () => { throw new ErreurGmail(403, 'x', 'insufficientPermissions'); },
    }), () => {}), (e: ErreurGmail) => e.statut === 403);
    assert.deepEqual(f.marques, []);
  });

  it('--verifier : lignes restantes, dont encore présentes dans Gmail, créations sans résultat connu, envois non acquittés', async () => {
    const f = faux([ligne(1, 'd1'), ligne(2, 'd2')], 3, [9]);
    const v = await verifier(f.depot, gmail({ existe: async (id) => id === 'd1' }));
    assert.deepEqual(v, { restants: 2, encoreDansGmail: 1, sansResultat: 3, nonAcquittes: [9] });
    assert.deepEqual(f.marques, []);
    assert.equal(sortieVerification(v), 1);
    assert.equal(sortieVerification({ restants: 0, encoreDansGmail: 0, sansResultat: 0, nonAcquittes: [9] }), 1); // envoi seul : 1
    assert.equal(sortieVerification({ restants: 0, encoreDansGmail: 0, sansResultat: 0, nonAcquittes: [] }), 0);
  });

  it('brouillon hors_fil envoyé (sonde S3) : son fil réel (fil_gmail_cree) est relu, envoi constaté, sortie 1', async () => {
    const texte = `${LIGNE_TEST}\nRéponse prévue…`;
    const f = faux([ligne(1, 'd1', 'f1', 'X', empreinteTexte(texte))]);
    const fils: Record<string, FilGmail> = {
      f1: { id: 'f1', messages: [message('m1', ['INBOX'], 'Où est mon colis ?')] },
      X: { id: 'X', messages: [message('m2', ['SENT'], texte, CREE_LE + 1)] },
    };
    const g = gmail({ supprimer: async () => 'absent', lireFil: async (id) => (g.appels.push(`fil:${id}`), fils[id]!) });
    const journal: string[] = [];
    const b = await nettoyer(f.depot, g, (l) => journal.push(l));
    assert.deepEqual(g.appels, ['profil', 'fil:f1', 'fil:X']);
    assert.deepEqual(f.marques, [[1, 'envoye', null]]);
    assert.deepEqual([b.envoyes, b.dejaAbsents, sortieNettoyage(b)], [1, 0, 1]);
    assert.doesNotMatch(journal.join('\n'), /\bX\b|f1/); // ids de fil hachés seulement
  });

  it('brouillon absent, fil inconnu ou sans envoi : recherche in:sent dans toute la boîte (une fois par nettoyage), envoi retrouvé ailleurs, ' +
    'attribué à la seule ligne dont l\'empreinte égale celle du message (sonde S5)', async () => {
    const texteY = `${LIGNE_TEST}\nRéponse prévue…`;
    const f = faux([ligne(1, 'd1', 'f1', null, empreinteTexte(texteY)), ligne(2, 'd2', 'f2', 'f2')]);
    const fils: Record<string, FilGmail> = {
      f1: { id: 'f1', messages: [message('m1', ['INBOX'], 'Où est mon colis ?')] },
      f2: { id: 'f2', messages: [message('m3', ['INBOX'], 'Bonjour')] },
      Y: { id: 'Y', messages: [message('m2', ['SENT'], texteY)] },
      Z: { id: 'Z', messages: [message('m4', ['SENT'], 'Bonjour, votre colis est parti.')] },
    };
    const g = gmail({
      supprimer: async () => 'absent',
      lireFil: async (id) => (g.appels.push(`fil:${id}`), fils[id]!),
      chercherEnvoyes: async () => (g.appels.push('recherche'), ['Z', 'Y', 'f1']),
    });
    const journal: string[] = [];
    const b = await nettoyer(f.depot, g, (l) => journal.push(l));
    assert.deepEqual(g.appels, ['profil', 'fil:f1', 'recherche', 'fil:Z', 'fil:Y', 'fil:f2']);
    assert.deepEqual(f.marques, [[1, 'envoye', null], [2, 'supprime', 'deja_absent']]);
    assert.deepEqual([b.envoyes, b.dejaAbsents, b.nonAcquittes, sortieNettoyage(b)], [1, 1, [1], 1]);
    assert.match(journal[0]!, /ENVOYÉ.*recherche in:sent/);
    assert.equal(journal.length, 1);
  });

  it('recherche in:sent sans envoi : deja_absent ; recherche en échec : échec, jamais deja_absent ; 401/403 : arrêt', async () => {
    const vide = faux([ligne(1, 'd1')]);
    const b0 = await nettoyer(vide.depot, gmail({ supprimer: async () => 'absent', chercherEnvoyes: async () => ['f1'] }), () => {});
    assert.deepEqual([vide.marques, b0.dejaAbsents], [[[1, 'supprime', 'deja_absent']], 1]);

    const f = faux([ligne(1, 'd1'), ligne(2, 'd2')]);
    const journal: string[] = [];
    const b = await nettoyer(f.depot, gmail({
      supprimer: async () => 'absent', chercherEnvoyes: async () => { throw new ErreurGmail(500, 'x', 'backendError'); },
    }), (l) => journal.push(l));
    assert.deepEqual(f.marques, []);
    assert.deepEqual([b.echecs, b.dejaAbsents, b.restants, sortieNettoyage(b)], [2, 0, 2, 1]);
    assert.match(journal[0]!, /backendError/);

    await assert.rejects(nettoyer(faux([ligne(1, 'd1')]).depot, gmail({
      supprimer: async () => 'absent', chercherEnvoyes: async () => { throw new ErreurGmail(403, 'x', 'insufficientPermissions'); },
    }), () => {}), (e: ErreurGmail) => e.statut === 403);
  });

  it('sonde S5 : un envoi acquitté resté dans la boîte n\'est pas attribué au brouillon d\'un autre fil supprimé à la main', async () => {
    const texte = `${LIGNE_TEST}\nréponse T1 du fil f1`;
    const lignes = [ligne(1, 'd1', 'f1', 'f1', empreinteTexte(texte))];
    const f = faux(lignes);
    const fils: Record<string, FilGmail> = {
      f1: { id: 'f1', messages: [message('m2', ['SENT'], texte, 2_000)] },
      f2: { id: 'f2', messages: [message('m3', ['INBOX'], 'autre client', 2_000)] },
    };
    const g = gmail({ supprimer: async () => 'absent', lireFil: async (id) => fils[id]!, chercherEnvoyes: async () => ['f1'] });
    await nettoyer(f.depot, g, () => {});
    await acquitter(f.depot, 1);
    lignes.push(ligne(2, 'd2', 'f2', 'f2'));
    const b = await nettoyer(f.depot, g, () => {});
    assert.deepEqual(f.marques, [[1, 'envoye', null], [2, 'supprime', 'deja_absent']]);
    assert.deepEqual([b.envoyes, b.dejaAbsents, b.nonAcquittes, sortieNettoyage(b)], [0, 1, [], 0]);
  });

  it('sonde S2 : brouillon retouché (ligne de test retirée) puis envoyé dans son fil : envoi possible (statut envoye), compté jusqu\'à --acquitter', async () => {
    for (const [filId, filGmailCree] of [['f1', 'f1'], ['f1', 'X']] as const) {
      const f = faux([ligne(1, 'd1', filId, filGmailCree)]);
      const fils: Record<string, FilGmail> = {
        f1: { id: 'f1', messages: [message('c', ['INBOX'], 'Bonjour, où est ma commande ?')] },
        X: { id: 'X', messages: [] },
      };
      fils[filGmailCree]!.messages.push(message('m', ['SENT'], 'Bonjour Camille, votre colis est en route.', CREE_LE + 1));
      const journal: string[] = [];
      const b = await nettoyer(f.depot, gmail({ supprimer: async () => 'absent', lireFil: async (id) => fils[id]! }), (l) => journal.push(l));
      assert.deepEqual(f.marques, [[1, 'envoye', 'envoi_possible']]);
      assert.deepEqual([b.envoyes, b.dejaAbsents, b.nonAcquittes, sortieNettoyage(b)], [1, 0, [1], 1]);
      assert.equal(journal.length, 1);
      assert.match(journal[0]!, /^ligne 1 : envoi possible : vérifier à la main que ce n'est pas notre brouillon/);
      assert.match(journal[0]!, /--acquitter 1/);
      assert.doesNotMatch(journal[0]!, /\bX\b|f1/); // ids de fil hachés seulement
      assert.equal(sortieVerification(await verifier(f.depot, gmail())), 1);
      await acquitter(f.depot, 1);
      assert.equal(sortieVerification(await verifier(f.depot, gmail())), 0);
    }
  });

  it('témoin S2 : aucun SENT postérieur à cree_le dans ses fils (SENT antérieur, brouillon DRAFT, réception) : deja_absent, sortie 0', async () => {
    const f = faux([ligne(1, 'd1', 'f1', 'X')]);
    const fils: Record<string, FilGmail> = {
      f1: { id: 'f1', messages: [message('a', ['SENT'], 'Réponse d\'avant le brouillon.', CREE_LE), message('c', ['INBOX'], 'Merci', CREE_LE + 5)] },
      X: { id: 'X', messages: [message('d', ['SENT', 'DRAFT'], 'Brouillon en cours', CREE_LE + 5)] },
      Z: { id: 'Z', messages: [message('z', ['SENT'], 'Réponse à un autre client.', CREE_LE + 5)] },
    };
    const b = await nettoyer(f.depot, gmail({ supprimer: async () => 'absent', lireFil: async (id) => fils[id]!, chercherEnvoyes: async () => ['Z'] }), () => {});
    assert.deepEqual(f.marques, [[1, 'supprime', 'deja_absent']]);
    assert.deepEqual([b.envoyes, b.dejaAbsents, sortieNettoyage(b)], [0, 1, 0]);
  });

  it('sonde N1 : brouillon retouché (ligne de test gardée, un mot changé) envoyé dans un autre fil, trouvé par la recherche : envoi possible, sortie 1', async () => {
    const f = faux([ligne(1, 'd1', 'f1', 'f1', empreinteTexte(`${LIGNE_TEST}\nBonjour Camille, votre colis`))]);
    const fils: Record<string, FilGmail> = {
      f1: { id: 'f1', messages: [message('c', ['INBOX'], 'Où ?')] },
      X: { id: 'X', messages: [message('s', ['SENT'], `${LIGNE_TEST}\nBonjour Camille, ton colis`, CREE_LE + 1)] },
    };
    const journal: string[] = [];
    const b = await nettoyer(f.depot, gmail({ supprimer: async () => 'absent', lireFil: async (id) => fils[id]!, chercherEnvoyes: async () => ['X'] }),
      (l) => journal.push(l));
    assert.deepEqual(f.marques, [[1, 'envoye', 'envoi_possible']]);
    assert.deepEqual([b.envoyes, b.dejaAbsents, b.nonAcquittes, sortieNettoyage(b)], [1, 0, [1], 1]);
    assert.match(journal[0]!, /^ligne 1 : envoi possible : vérifier à la main que ce n'est pas notre brouillon \(fil [0-9a-f]{16} trouvé par la recherche/);
    assert.match(journal[0]!, /commence par la ligne de test, empreinte différente/);
    assert.doesNotMatch(journal[0]!, /\bX\b|f1/); // ids de fil hachés seulement
  });

  it('témoin N1 : message à ligne de test déjà attribué à une autre ligne (son empreinte) ou antérieur : ignoré ; un retouché ambigu alerte chaque ligne', async () => {
    const texte = `${LIGNE_TEST}\nBonjour Camille, ton colis`;
    const fils: Record<string, FilGmail> = {
      f1: { id: 'f1', messages: [] }, f2: { id: 'f2', messages: [] },
      X: { id: 'X', messages: [message('s', ['SENT'], texte, CREE_LE + 1)] },
      A: { id: 'A', messages: [message('a', ['SENT'], `${LIGNE_TEST}\nAncienne réponse`, CREE_LE)] },
    };
    const g = () => gmail({ supprimer: async () => 'absent', lireFil: async (id) => fils[id]!, chercherEnvoyes: async () => ['A', 'X'] });
    // empreinte d'une ligne envoyée lors d'un passage précédent (absente de aSupprimer)
    const f = faux([ligne(1, 'd1', 'f1')], 0, [], [], [{ id: 9, empreinte: empreinteTexte(texte) }]);
    const b = await nettoyer(f.depot, g(), () => {});
    assert.deepEqual([f.marques, sortieNettoyage(b)], [[[1, 'supprime', 'deja_absent']], 0]);
    // deux lignes absentes, un seul message retouché, qu'on ne sait rattacher à aucune : les deux sont alertées (sens sûr ; réserver
    // le message à la première solderait la vraie, traitée après, en deja_absent : cas X5 de jobs/nettoyer-envois.test.ts)
    const deux = faux([ligne(1, 'd1', 'f1'), ligne(2, 'd2', 'f2')]);
    await nettoyer(deux.depot, g(), () => {});
    assert.deepEqual(deux.marques, [[1, 'envoye', 'envoi_possible'], [2, 'envoye', 'envoi_possible']]);
  });

  it('sonde N2 : dans ses fils, ligne de test postérieure d\'empreinte égale = envoi ; différente = envoi possible ; antérieure : ignorée', async () => {
    const texte = `${LIGNE_TEST}\nRéponse A`;
    const cas: [string, number, [number, string, string | null][]][] = [
      [texte, CREE_LE + 1, [[1, 'envoye', null]]],
      [`${LIGNE_TEST}\nRéponse B`, CREE_LE + 1, [[1, 'envoye', 'envoi_possible']]],
      [texte, CREE_LE, [[1, 'supprime', 'deja_absent']]],
      [`${LIGNE_TEST}\nRéponse B`, CREE_LE - 1, [[1, 'supprime', 'deja_absent']]],
    ];
    for (const [corps, date, attendu] of cas) {
      const f = faux([ligne(1, 'd1', 'f1', 'f1', empreinteTexte(texte))]);
      const fil: FilGmail = { id: 'f1', messages: [message('m', ['SENT'], corps, date)] };
      await nettoyer(f.depot, gmail({ supprimer: async () => 'absent', lireFil: async () => fil, chercherEnvoyes: async () => ['f1'] }), () => {});
      assert.deepEqual(f.marques, attendu, `${corps} à ${date}`);
    }
  });

  it('sonde N2 : deux brouillons du même fil, envoi de l\'un attribué par son empreinte : pas d\'envoi possible pour l\'autre', async () => {
    const texte = `${LIGNE_TEST}\nRéponse A`;
    const f = faux([ligne(1, 'd1', 'f1', 'f1', empreinteTexte(texte)), ligne(2, 'd2', 'f1', 'f1', empreinteTexte(`${LIGNE_TEST}\nRéponse B`))]);
    const fil: FilGmail = { id: 'f1', messages: [message('m', ['SENT'], texte, CREE_LE + 1)] };
    const b = await nettoyer(f.depot, gmail({ supprimer: async () => 'absent', lireFil: async () => fil, chercherEnvoyes: async () => ['f1'] }), () => {});
    assert.deepEqual(f.marques, [[1, 'envoye', null], [2, 'supprime', 'deja_absent']]);
    assert.deepEqual([b.envoyes, b.dejaAbsents], [1, 1]);
  });

  it('SQL réel : empreintes de toutes les lignes, tous statuts, pour ne pas attribuer un envoi à une autre ligne', () => {
    const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });
    const s = requeteEmpreintes(db).toSQL();
    assert.match(s.sql, /^select "id", "empreinte" from "brouillons" where "brouillons"\."empreinte" is not null$/);
    assert.deepEqual(s.params, []);
  });

  it('--verifier avec --acquitter ou --solder : usage', () => {
    for (const argv of [['--verifier', '--acquitter', '3'], ['--acquitter', '3', '--verifier']]) {
      assert.throws(() => lireAcquittement(argv), /^Error: usage/);
    }
    for (const argv of [['--solder', '7', '--verifier'], ['--verifier', '--solder', '7']]) {
      assert.throws(() => lireSolde(argv), /^Error: usage/);
    }
    assert.equal(lireAcquittement(['--verifier']), null);
    assert.equal(lireSolde(['--verifier']), null);
  });

  it('--solder <id> : création sans résultat vérifiée à la main, cesse de compter ; id inconnu ou déjà soldé : erreur', async () => {
    const f = faux([], 0, [], [7, 8]);
    assert.deepEqual([(await verifier(f.depot, gmail())).sansResultat, sortieNettoyage(await nettoyer(f.depot, gmail(), () => {}))], [2, 1]);
    await solder(f.depot, 7);
    await assert.rejects(solder(f.depot, 7), /^Error: ligne 7 : aucune création sans résultat à solder$/);
    await assert.rejects(solder(f.depot, 9), /^Error: ligne 9 : aucune création sans résultat à solder$/);
    await solder(f.depot, 8);
    assert.deepEqual(f.soldes, [7, 8]);
    assert.equal(sortieVerification(await verifier(f.depot, gmail())), 0);
    assert.equal(lireSolde(['--solder', '7']), 7);
    assert.equal(lireSolde(['--verifier']), null);
    for (const argv of [['--solder'], ['--solder', '0'], ['--solder', 'x'], ['--solder', '7', '--acquitter', '3']]) {
      assert.throws(() => lireSolde(argv), /^Error: usage/);
    }
  });

  it('SQL réel : --solder pose creation_verifiee sur une ligne creation_… sans id Gmail, statut inchangé ; sansResultat l\'exclut', () => {
    const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });
    const s = requeteSolder(db, 7).toSQL();
    assert.match(s.sql, /^update "brouillons" set "detail" = \$1 where \("brouillons"\."id" = \$2 and \("brouillons"\."detail" like \$3 and "brouillons"\."brouillon_gmail_id" is null and "brouillons"\."detail" <> \$4\)\) returning "id"$/);
    assert.deepEqual(s.params, ['creation_verifiee', 7, 'creation\\_%', 'creation_verifiee']);
    assert.doesNotMatch(s.sql, /"statut"/);
    const r = requeteSansResultat(db).toSQL();
    assert.match(r.sql, /"brouillons"\."detail" like \$1 and "brouillons"\."brouillon_gmail_id" is null and "brouillons"\."detail" <> \$2/);
    assert.deepEqual(r.params, ['creation\\_%', 'creation_verifiee']);
  });

  it('cree_le est lu en base pour chaque ligne à supprimer', () => {
    const source = readFileSync(new URL('./nettoyer.ts', import.meta.url), 'utf8');
    assert.match(source, /empreinte: brouillons\.empreinte, creeLe: brouillons\.creeLe/);
  });

  it('requête de recherche : envoyés de la boîte, ligne de test entre guillemets', () => {
    assert.equal(REQUETE_ENVOYES, `in:sent "${LIGNE_TEST}"`);
    assert.doesNotMatch(LIGNE_TEST, /"/); // la ligne ne ferme pas les guillemets
    const source = readFileSync(new URL('./nettoyer.ts', import.meta.url), 'utf8');
    assert.match(source, /chercherEnvoyes: \(\) => listThreadIds\(token, REQUETE_ENVOYES\)/);
  });

  it('envoi constaté : compté par le nettoyage et --verifier jusqu\'à --acquitter <id> (detail acquitte, statut inchangé), puis sortie 0', async () => {
    const f = faux([], 0, [4]);
    const b1 = await nettoyer(f.depot, gmail(), () => {});
    assert.deepEqual([b1.envoyes, b1.nonAcquittes, sortieNettoyage(b1)], [0, [4], 1]); // envoi d'un nettoyage précédent : encore 1
    assert.equal(sortieVerification(await verifier(f.depot, gmail())), 1);
    await assert.rejects(acquitter(f.depot, 5), /^Error: ligne 5 : aucun brouillon envoye à acquitter$/);
    await acquitter(f.depot, 4);
    assert.deepEqual(f.acquittes, [4]);
    assert.equal(sortieNettoyage(await nettoyer(f.depot, gmail(), () => {})), 0);
    assert.equal(sortieVerification(await verifier(f.depot, gmail())), 0);
  });

  it('--acquitter <id> : entier positif exigé ; absent : null', () => {
    assert.equal(lireAcquittement(['--acquitter', '12']), 12);
    assert.equal(lireAcquittement(['--verifier']), null);
    for (const argv of [['--acquitter'], ['--acquitter', 'x'], ['--acquitter', '0'], ['--acquitter', '--verifier']]) {
      assert.throws(() => lireAcquittement(argv), /^Error: usage/);
    }
  });

  it('SQL réel : acquitte seulement une ligne envoye ; non acquittés = envoye dont detail n\'est pas acquitte (null ou hors_fil compris)', () => {
    const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });
    const a = requeteAcquitter(db, 4).toSQL();
    assert.match(a.sql, /^update "brouillons" set "detail" = \$1 where \("brouillons"\."id" = \$2 and "brouillons"\."statut" = \$3\) returning "id"$/);
    assert.deepEqual(a.params, ['acquitte', 4, 'envoye']);
    const n = requeteNonAcquittes(db).toSQL();
    assert.match(n.sql, /"brouillons"\."statut" = \$1 and "brouillons"\."detail" is distinct from \$2/);
    assert.deepEqual(n.params, ['envoye', 'acquitte']);
  });

  it('le CLI ne migre pas : il exige la table brouillons', () => {
    const source = readFileSync(new URL('./nettoyer.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /appliquerMigrations|from '\.\.\/store\/migrer\.ts'/);
    assert.match(source, /exigerTables\(base\.sql, \['brouillons'\]\)/);
  });
});
