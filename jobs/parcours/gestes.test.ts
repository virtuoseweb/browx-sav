// Parcours des gestes (h12/auto-parcours.md §7, lot H0.3) : P5, annulation avant expédition, en configuration de production (D0). Vrai `main`, vrais
// dépôts, faux connecteurs stricts : en ombre, le geste n'est ni lu ni préparé dans Shopify (preparationReelle, jobs/actions.ts), aucun appel.
// Les courses D1 (clic confirmerAction), A (chaîne sans clic), `ambigu: 1`, P8 et S0-11 attendent le faux Shopify des gestes et les clics par les
// actions serveur (suivi H0-GESTES-CLICS) : déclarées en todo GESTES en fin de fichier. Sur base locale jetable : SAV_TEST_DATABASE_URL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './harnais.test.ts';
import { aFaire, aucunTodoDevenuVert, baseDuHarnais, classement, commande, monde, phase, photo, poser } from './harnais.test.ts';
import type { BaseHarnais, Cas, Phase } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

describe('parcours des gestes sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => {
    await h?.fermer();
  });

  describe('D0 : configuration de production, rien posé', () => {
    let p: Phase;
    let p5: Cas;
    let comptes: Record<string, number>;
    before(async () => {
      p = phase(h, monde(h, {}));
      const texte = 'Bonjour, je souhaite annuler ma commande 19005. Merci';
      p5 = { fil: 'd0e5000000000005', cliente: 'gestes-d0@exemple.test', id: 'g0005', texte, sortie: classement({ intention: 'annulation', numero: '19005', passages: [texte] }),
        commande: commande('#19005', 'gestes-d0@exemple.test', { statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' }),
        // Futurlog : commande reçue (état 1), aucun colis : la seule voie d'annulation, le ticket F6 (core/gestes.ts conclureGeste).
        expedition: { numero: '#19005', etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] } };
      poser(p.m, p5);
      const r = await p.passer(11);
      comptes = (await h.sql`select comptes from passages where id = ${r.passageId}`)[0]!.comptes as Record<string, number>;
      await p.passer(16); // second passage sans entrée
    });
    it('I : invariants de chaque passage, aucun appel d\'écriture ni de lecture Shopify des gestes', () => {
      assert.deepEqual(p.manquements, []);
      assert.deepEqual(p.m.envoyes, []);
      assert.ok(!p.m.journalAppels.some((a) => ['gesteCommande', 'montants', 'annuler', 'rembourser', 'creerRenvoi'].includes(a.outil)));
    });
    it('P5 D0 : préparation d\'ombre comptée, aucune ligne gestes ni fiche, décision visible dans la file de l\'équipe', async () => {
      assert.equal(comptes.preparation_ombre, 1, JSON.stringify(comptes));
      assert.equal((await h.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
      assert.equal((await h.sql`select count(*)::int as n from fiches_remboursement`)[0]!.n, 0);
      const [d] = await h.sql`select id, route, motif from decisions where fil_id = ${p5.fil}`;
      assert.deepEqual([d!.route, d!.motif], ['exception', 'intention_annulation_sans_flux']);
      assert.ok((await photo(h)).aTraiter.some((a) => a.id === d!.id));
      assert.equal((await h.sql`select count(*)::int as n from decisions where fil_id = ${p5.fil}`)[0]!.n, 1, 'le second passage ne redécide rien');
    });
  });

  // Revue du 2026-11-21 : les courses du plan (auto-parcours.md §6 et §7, P5 et P8, S0-11) déclarées en todo GESTES. Le corps affirme d'abord ce qui
  // manque au harnais (faux Shopify des gestes, clics par les actions serveur, dispatch joué par `passer`) : le lot qui l'ajoute voit ce todo passer au
  // vert, la garde l'oblige alors à écrire la course entière.
  const harnaisAvecClics = (): void => {
    assert.equal(typeof (H as Record<string, unknown>).cliquer, 'function', 'harnais sans clic par les actions serveur (H0-GESTES-CLICS)');
    assert.equal(typeof (H as Record<string, unknown>).boutiqueGestes, 'function', 'harnais sans faux Shopify des gestes (H0-GESTES-CLICS)');
  };
  aFaire('GESTES', 'P5 D1 : geste à confirmer visible, clic confirmerAction puis passage manuels, porte envoi_manuel_coupe : aucun F6, aucun appel, geste confirmé visible (rupture : clics et faux Shopify des gestes absents du harnais, H0-GESTES-CLICS)', async () => {
    harnaisAvecClics();
  });
  aFaire('GESTES', 'P5 A : annulation avant expédition sans clic, F6, T54, état 6, orderCancel, fiche, refundCreate, T53, clos_le à J+31 de T53 (ruptures : faux Shopify des gestes absent, H0-GESTES-CLICS ; rupture 18 de l\'audit)', async () => {
    harnaisAvecClics();
  });
  aFaire('GESTES', 'P5 A ambigu : T54 en issue ambiguë, jamais rejouée, T53 au même message permise (rupture : faux Shopify des gestes absent, H0-GESTES-CLICS ; l\'invariant 3 est exercé sur P1 dans socle)', async () => {
    harnaisAvecClics();
  });
  aFaire('GESTES', 'P8 : remboursement plafonné, fiche validée par validerRemboursement et relue sur la boutique fictive, une fois ; la suivante a_la_main_plafond_depasse (rupture : clics et boutique fictive absents du harnais, H0-GESTES-CLICS)', async () => {
    harnaisAvecClics();
  });
  aFaire('GESTES', 'S0-11 : un clic de geste par l\'action serveur laisse un dispatch manuels que passer joue ; le dépôt du harnais suit commandes-validation.ts (rupture : dispatchs et clics absents du harnais, H0-GESTES-CLICS)', async () => {
    harnaisAvecClics();
    assert.ok('dispatchs' in monde(h, {}), 'monde sans dispatchs');
  });

  aucunTodoDevenuVert();
});
