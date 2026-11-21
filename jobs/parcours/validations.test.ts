// Parcours des validations (h12/auto-parcours.md §7, écrits par H0.3, édités ensuite par le lot validations seul) : P3 (erreur de préparation, T4,
// photos, fiche), P6 en défaut (changement d'adresse coupé). Phases D0 puis A (D-H6). D et I hors todo ; F en todo VALIDATIONS. Les courses qui
// exigent le faux Shopify des gestes et les clics (P3 après la fiche, P4b, P5b, P6 en A, P7) attendent le suivi H0-GESTES-CLICS du rapport.
// Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FLUX } from '../../store/db.ts';
import {
  JOUR_MS, aFaire, aucunTodoDevenuVert, baseDuHarnais, classement, commande, expedition, monde, phase, photo, poser, toutAutomatique,
} from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

interface Course { p: Phase; p3: Cas; p6: Cas }
async function jouer(h: BaseHarnais, m: Monde, ph: string, n: number, avecP6: boolean): Promise<Course> {
  const p = phase(h, m);
  const c3 = `valid-${ph}-3@exemple.test`;
  const t3 = `Bonjour, j'ai reçu un mauvais produit dans ma commande ${n}03.`;
  const p3: Cas = {
    fil: `${ph}b000000000b003`, cliente: c3, id: `v${ph}3`, texte: t3, sortie: classement({ intention: 'erreur_preparation', numero: `${n}03`, passages: [t3] }),
    commande: commande(`#${n}03`, c3), expedition: expedition(`#${n}03`, 90, { expedieLe: new Date(Date.now() - 6 * JOUR_MS), lignes: true }),
  };
  const c6 = `valid-${ph}-6@exemple.test`;
  const t6 = `Bonjour, je voudrais modifier l'adresse de livraison de ma commande ${n}06 : 1 rue Fictive, 75001 Paris.`;
  const p6: Cas = {
    fil: `${ph}b000000000b006`, cliente: c6, id: `v${ph}6`, texte: t6, sortie: classement({ intention: 'modification', numero: `${n}06`, passages: [t6] }),
    commande: commande(`#${n}06`, c6, { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }), expedition: { numero: `#${n}06`, etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] },
  };
  poser(m, p3);
  if (avecP6) poser(m, p6);
  await p.passer(11);
  // P3 : la cliente envoie ses photos dans le même fil.
  const t = 'Voici les photos du produit reçu.';
  m.classements.push({ texte: t, sortie: classement({ intention: 'erreur_preparation', numero: `${n}03`, passages: [t] }) });
  const premier = m.fils.get(p3.fil)!.messages[0]!;
  m.ecrireMessage(p3.fil, { ...premier, id: `${p3.id}r`, date: Date.now(), texte: t, piecesJointes: true, entetes: { ...premier.entetes, 'message-id': `<${p3.id}r@exemple.test>` } });
  await p.passer(16);
  await p.passer(11);
  return { p, p3, p6 };
}

const envoisDu = async (h: BaseHarnais, fil: string) => [...await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule' order by id`];

describe('parcours des validations sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => {
    await h?.fermer();
  });

  describe('D0 : configuration de production, rien posé', () => {
    let d: Course;
    before(async () => {
      d = await jouer(h, monde(h, {}), 'd0', 390, true);
    });
    it('I : invariants de chaque passage, aucun appel d\'écriture ni lecture Shopify des gestes', () => {
      assert.deepEqual(d.p.manquements, []);
      assert.deepEqual(d.p.m.envoyes, []);
      assert.ok(!d.p.m.journalAppels.some((a) => a.outil === 'gesteCommande'));
    });
    it('P3 D : erreur de préparation puis photos, chaque message en exception à traiter, aucune réponse, aucune fiche réelle', async () => {
      const f = await photo(h);
      const x = await h.sql`select id, route from decisions where fil_id = ${d.p3.fil} order by id`;
      assert.equal(x.length, 2);
      for (const y of x) assert.ok(y.route === 'exception' && f.aTraiter.some((a) => a.id === y.id));
      assert.deepEqual(await envoisDu(h, d.p3.fil), []);
      assert.equal((await h.sql`select count(*)::int as n from validations_dossier`)[0]!.n, 0);
    });
    it('P6 D : changement d\'adresse, position coupée : exception visible, aucun geste, aucune adresse en base', async () => {
      const [x] = await h.sql`select id, route, motif from decisions where fil_id = ${d.p6.fil}`;
      assert.deepEqual([x!.route, x!.motif], ['exception', 'intention_modification_sans_flux']);
      assert.ok((await photo(h)).aTraiter.some((a) => a.id === x!.id));
      assert.equal((await h.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
      const fuite = await h.sql`select 1 from decisions d where d::text like '%rue Fictive%' union all select 1 from fils f where f::text like '%rue Fictive%' union all select 1 from dossiers o where o::text like '%rue Fictive%'`;
      assert.equal(fuite.length, 0);
    });
  });

  describe('A : tout automatique, avec les clés du lot validations', () => {
    let a: Course;
    let manquantes: string[];
    before(async () => {
      await h.horloge.avancer(4 * JOUR_MS);
      manquantes = (await toutAutomatique(h, {
        ...Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])), validation_preuves: 'service', constat_lu_futurlog: 'oui', perte_choix_cliente: 'oui',
      })).manquantes;
      a = await jouer(h, monde(h, { permis: ['envoyer', 'creerTicket'] }), 'a1', 391, false);
    });
    it('I : invariants de chaque passage', () => {
      assert.deepEqual(a.p.manquements, []);
    });
    aFaire('VALIDATIONS', 'P3 F : une T4, puis les photos ouvrent une fiche de validation, aucune réponse de plus (ruptures, dans l\'ordre : 1, commande_incomplete_r10, jobs/entree.ts:884-885 ; r10 levé à la main, sonde du 2026-11-21 avec les lignes Futurlog de la fixture : T4 part, puis les photos restent piece_jointe_inattendue, jobs/passage.ts ne rendant pas l\'attente T4 au routeur, stocke.conversation, L5-PASSAGE-STOCKE)', async () => {
      assert.deepEqual(manquantes, []);
      assert.deepEqual((await envoisDu(h, a.p3.fil)).map((x) => x.code_message), ['T4']);
      assert.equal((await h.sql`select count(*)::int as n from validations_dossier v join dossiers_fils f on f.dossier_id = v.dossier_id where f.fil_id = ${a.p3.fil}`)[0]!.n, 1);
    });
  });

  aucunTodoDevenuVert();
});
