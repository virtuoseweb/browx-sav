// Parcours « positions de réponse » (PASSAGE-EMPREINTE-REPONSES, OMBRE-REPONSES-PARCOURS), même harnais que les autres parcours : le vrai main, le vrai stockage,
// le vrai executerOmbre (depsReelles), une base locale jetable (SAV_TEST_DATABASE_URL), faux Gmail, Shopify et Futurlog. Trois blocs :
// 1. version du passage : `reponse_reclamation_en_cours` et `cloture_sur_remerciement` ouvertes changent la version écrite avec la décision (chacune seule, les deux),
//    fermées elles laissent celle d'avant ;
// 2. référence : positions ouvertes et texte de T66 validé, le vrai passage décide T66 sur la réponse de la cliente après T2 et l'envoie ;
// 3. l'ombre sur une conversation équivalente (l'équipe y a repris la main, aucun envoi du service) : elle n'écrit rien dehors (aucun envoi, ticket, brouillon, aucune
//    autre table que ses lignes) ; OMBRE-T66-RECLAMATION-ABSENTE : elle route T66 comme le passage (rang 2, après T2 et F1 simulés), positions ouvertes et texte validé ;
//    inchangée réglages fermés (même décision que le passage fermé). Le rejeu ne lit pas de ticket en base : la réclamation vient de l'état simulé (F1 du rang 1,
//    sur l'unique n° lu du fil ; jobs/entree.ts reclamationsDeSimule).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { empreinteModele, fichierDuModele, lireMd } from '../../core/modeles.ts';
import { validerTexteEnVigueur } from '../../store/modeles.ts';
import { depsReelles, executerOmbre } from '../ombre-humain.ts';
import {
  BOITE, JOUR_MS, aucunTodoDevenuVert, bilanFinalDesPhases, baseDuHarnais, classement, commande, creneauSuivant, expedition, invariants, message, monde, passer, phase, poser, regler, toutAutomatique,
} from './harnais.test.ts';
import type { BaseHarnais, Monde } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

const TABLES = 'passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles, journal_reglages, simulations, routes_ombre, essais_ombre, observations_colis, modeles_versions';
const OUVERTES = { reponse_reclamation_en_cours: 'auto', cloture_sur_remerciement: 'auto' };
const SUITE = 'Merci, avez-vous des nouvelles de mon colis ?';

// Une demande de suivi sur un colis immobile (F1 et T2), classée par le faux Claude.
function demande(m: Monde, fil: string, cliente: string, numero: string): void {
  const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
  poser(m, {
    fil, cliente, id: `${fil}m1`, texte, sortie: classement({ intention: 'suivi_colis', numero, passages: [texte] }),
    commande: commande(`#${numero}`, cliente), expedition: expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
  });
}
// Réponse de la cliente dans le même fil. Par le passage, l'unité ne porte que ce message (sans n° : le classifieur n'en rend aucun). En rejeu, l'ombre lit
// tous les messages de la cliente (ceux de l'équipe sont retirés) : le texte vu par le classifieur cite aussi le n° du premier message, qu'il rend.
function suite(m: Monde, fil: string, numero: string | null = null): void {
  m.classements.push({ texte: SUITE, sortie: classement({ intention: 'suivi_colis', numero, passages: [SUITE] }) });
  const premier = m.fils.get(fil)!.messages[0]!;
  m.ecrireMessage(fil, { ...premier, id: `${fil}m2`, date: Date.now(), texte: SUITE, entetes: { ...premier.entetes, 'message-id': `<${fil}m2@exemple.test>` } });
}
// Réponse tapée par l'équipe dans Gmail (Message-ID inconnu du journal : fil repris).
function equipe(m: Monde, fil: string, cliente: string, id: string): void {
  m.ecrireMessage(fil, {
    ...message({ id: `${fil}${id}`, de: BOITE, nom: 'SAV', date: new Date(), texte: 'Bonjour, nous regardons cela.', entetes: { 'message-id': `<equipe-${fil}${id}@exemple.test>` } }),
    labelIds: ['SENT'], a: [{ nom: '', adresse: cliente }],
  });
}
async function remettreAZero(h: BaseHarnais): Promise<void> {
  await h.sql.unsafe(`truncate ${TABLES} restart identity cascade`);
  // L'horloge du harnais ne recule jamais : le lendemain 6 h (UTC) du bloc précédent, au plus tôt le 2026-12-01.
  const maintenant = new Date();
  await h.horloge.aller(new Date(Math.max(Date.parse('2026-12-01T06:00:00Z'), Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate() + 1, 6))));
}
const versionDuFil = async (h: BaseHarnais, fil: string) => [...new Set((await h.sql`select version_routeur from decisions where fil_id = ${fil}`).map((x) => x.version_routeur as string))];
const validerT66 = (h: BaseHarnais) => validerTexteEnVigueur(h.db, { auteur: 'equipe@exemple.test', code: 'T66', attendue: empreinteModele(lireMd(fichierDuModele('T66'))) });

describe('positions de réponse : version du passage, T66 au passage et à l\'ombre', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
  });
  after(async () => {
    await h?.fermer();
  });

  describe('version du passage (PASSAGE-EMPREINTE-REPONSES) : ouverte, elle change ; fermée, elle reste', () => {
    const versions: Record<string, string[]> = {};
    let manquements: string[] = [];
    before(async () => {
      await remettreAZero(h);
      await toutAutomatique(h, { reponse_reclamation_en_cours: 'coupe', cloture_sur_remerciement: 'coupe', lecture_pieces_active: 'non' });
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      const p = phase(h, m);
      // Un fil par état de la configuration, un passage par jour : chaque décision porte la version du passage qui l'a prise.
      const etats: [string, Record<string, string>][] = [
        ['fermees', {}], ['reclamation', { reponse_reclamation_en_cours: 'auto' }], ['merci', { reponse_reclamation_en_cours: 'coupe', cloture_sur_remerciement: 'auto' }],
        ['deux', { reponse_reclamation_en_cours: 'auto' }], ['refermees', { reponse_reclamation_en_cours: 'coupe', cloture_sur_remerciement: 'coupe' }],
      ];
      for (const [i, [nom, cles]] of etats.entries()) {
        await regler(h, cles);
        const fil = `e0c00000000000${i}0`;
        demande(m, fil, `version-${nom}@exemple.test`, `2970${i}`);
        await p.passer(11);
        versions[nom] = await versionDuFil(h, fil);
        await h.horloge.avancer(JOUR_MS);
      }
      manquements = p.manquements;
    });
    it('chaque position ouverte change la version, seule ou avec l\'autre ; refermées, la version redevient celle des positions fermées', () => {
      assert.deepEqual(manquements, []);
      for (const [nom, v] of Object.entries(versions)) assert.equal(v.length, 1, `${nom} : une version par passage`);
      const v = (nom: string) => versions[nom]![0]!;
      assert.equal(new Set([v('fermees'), v('reclamation'), v('merci'), v('deux')]).size, 4, JSON.stringify(versions));
      assert.equal(v('refermees'), v('fermees'), 'fermées de nouveau : la version d\'avant, rien d\'ajouté');
    });
  });

  describe('référence : le vrai passage décide T66 et l\'envoie (positions ouvertes, texte validé)', () => {
    const fil = 'e0a000000000a001';
    let decisions: string[][] = [];
    let envois: string[][] = [];
    before(async () => {
      await remettreAZero(h);
      await toutAutomatique(h, { ...OUVERTES, lecture_pieces_active: 'non' });
      await validerT66(h);
      const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
      const p = phase(h, m);
      demande(m, fil, 'ombre-ref@exemple.test', '29601');
      await p.passer(11);
      suite(m, fil);
      await p.passer(19);
      assert.deepEqual(p.manquements, []);
      decisions = (await h.sql`select route_aujourdhui, code_message, motif from decisions where fil_id = ${fil} order by id`).map((x) => [x.route_aujourdhui, x.code_message, x.motif]);
      envois = (await h.sql`select code_message, statut from envois where fil_id = ${fil} order by id`).map((x) => [x.code_message, x.statut]);
    });
    it('T2 puis T66 sur la réclamation F1, route du jour ouverte, T66 envoyée', () => {
      assert.deepEqual(decisions, [['flux_1_C', 'T2', 'colis_immobile_reclamation'], ['flux_1_C', 'T66', 'reclamation_en_cours']]);
      assert.deepEqual(envois, [['T2', 'envoye'], ['T66', 'envoye']]);
    });
  });

  describe('l\'ombre, mêmes positions et même texte : rien d\'écrit dehors ; elle route T66 comme le passage (OMBRE-T66-RECLAMATION-ABSENTE)', () => {
    const fil = 'e0b000000000b001';
    const cliente = 'ombre-un@exemple.test';
    let m: Monde;
    let avant: Record<string, string>;
    let apres: Record<string, string>;
    let simulations: (string | number | null)[][] = [];
    let issue = '';
    let manquements: string[] = [];
    // Tout le contenu public hors les écritures propres de l'ombre : une table de plus écrite ferait rougir la comparaison.
    const etat = async (): Promise<Record<string, string>> => {
      const tables = (await h.sql`select tablename from pg_tables where schemaname = 'public' order by tablename`).map((r) => r.tablename as string);
      const sortie: Record<string, string> = {};
      for (const t of tables.filter((x) => !['routes_ombre', 'essais_ombre', 'passages', 'sous_categories', 'simulations', 'appels_ia'].includes(x))) {
        sortie[t] = JSON.stringify((await h.sql.unsafe(`select * from "${t}"`)).map((l) => JSON.stringify(l)).sort());
      }
      return sortie;
    };
    before(async () => {
      await remettreAZero(h);
      await toutAutomatique(h, { ...OUVERTES, lecture_pieces_active: 'non' });
      await validerT66(h);
      await h.sql`insert into parametres (cle, valeur) values ('ombre_humain_active', 'oui'), ('recours_actif', 'non') on conflict (cle) do update set valeur = excluded.valeur`;
      // Aucune écriture permise : un appel d'écriture de l'ombre ou du passage serait refusé et noté dans m.violations.
      // Ce monde n'est pas rendu à bilanFinalDesPhases : son fil repris par l'équipe porte une exception `fil_humain` voulue (la cible de l'ombre). Passage et invariants sont joués ici.
      m = monde(h, {});
      demande(m, fil, cliente, '29602');
      // L'équipe a repris la main dès le début : r1 après la demande, la cliente relance, r2 ; le service n'a rien envoyé sur ce fil (cible de l'ombre).
      await h.horloge.avancer(1_800_000);
      equipe(m, fil, cliente, 'e1');
      await h.horloge.avancer(1_800_000);
      // S0 (lot suites, 2026-11-23) : le rang 2 se lit sur la suite seule, comme le passage de référence (`suite(m, fil)`) : le classifieur ne voit
      // plus le premier message recollé, donc pas son n° ; le n° reste connu par les messages d'avant (numerosConnusRejeu).
      suite(m, fil);
      await h.horloge.avancer(1_800_000);
      equipe(m, fil, cliente, 'e2');
      await h.horloge.aller(creneauSuivant(new Date(), 11));
      const passage = await passer(h, m);
      manquements = passage.code === 0 ? [] : [`passage_en_echec:${passage.journal.slice(-2).join(' ')}`];
      manquements.push(...(await invariants(h, m)));
      await h.horloge.avancer(3_600_000);
      avant = await etat();
      const r = await executerOmbre({ ...depsReelles(h, BOITE, () => m.deps.sources(undefined as never), () => {}), maintenant: () => new Date() }, { jours: 3, max: null, maxSimulations: null, source: 'chaine' });
      issue = r.issue;
      apres = await etat();
      simulations = (await h.sql`select rang, code_message, motif from simulations order by rang`).map((x) => [x.rang, x.code_message, x.motif]);
      manquements.push(...(await invariants(h, m)));
    });
    it('le fil est une cible : décidé fil_humain par le vrai passage, aucun envoi ni ticket du service', async () => {
      assert.deepEqual(manquements, []);
      assert.deepEqual((await h.sql`select motif, route from decisions where fil_id = ${fil}`).map((x) => [x.motif, x.route]), [['fil_humain', 'exception']]);
      assert.deepEqual([m.envoyes.length, m.tickets.length, m.violations], [0, 0, []]);
    });
    it('l\'ombre écrit ses lignes seulement : aucun envoi, ticket, brouillon, décision ni autre table ; aucun appel d\'écriture', () => {
      assert.equal(issue, 'fait');
      assert.ok(simulations.length === 2, JSON.stringify(simulations));
      assert.deepEqual(apres, avant);
      assert.deepEqual([m.envoyes.length, m.tickets.length, m.violations], [0, 0, []]);
    });
    it('l\'ombre route T66 comme le passage : rang 1 T2 (F1 simulé), rang 2 T66 sur la réclamation simulée, route du jour ouverte', () => {
      assert.deepEqual(simulations, [[1, 'T2', 'colis_immobile_reclamation'], [2, 'T66', 'reclamation_en_cours']]);
    });
  });

  // OMBRE-T66-RELECTURE-AB (corrections de la vague 5) : le rejeu relisait la réclamation simulée sur les n° lus après A et B (jobs/passage.ts) ; aucun mutant ne
  // tuait cette relecture. Elle ne change la décision que si A ou B rend un n° absent du texte (le rejeu ne lit ni n° de la base, ni attente, ni validation) :
  // deux n° lus, aucune réclamation, et le rang 2 sortait en `reponse_apres_modele`. Le passage, lui, lit les réclamations par n° et garde celle du n° du texte :
  // il atteint le contrôle des n° et sort en `divergence_numero_ab` (A ou B seul) ou `ecart_numero_schema_code` (les deux). Mesuré ici, référence comprise ;
  // la relecture est retirée, la réclamation du rejeu se lit sur les n° du texte seuls (mutant « relecture remise » : rouge).
  describe('référence : le vrai passage, B rend un n° que le texte ne cite pas : divergence_numero_ab (OMBRE-T66-RELECTURE-AB)', () => {
    const fil = 'e0d000000000d00f';
    let decisions: (string | null)[][] = [];
    before(async () => {
      await remettreAZero(h);
      await toutAutomatique(h, { ...OUVERTES, lecture_pieces_active: 'non' });
      await validerT66(h);
      let m: Monde | undefined = undefined;
      let actif = false;
      let n = 0;
      const texte = 'Merci, avez-vous des nouvelles de ma commande 29606 ?';
      const classer = (e: { texte: string }) => {
        const trouve = [...m!.classements].reverse().find((c) => e.texte.includes(c.texte))?.sortie ?? null;
        if (!actif || trouve === null) return trouve;
        n += 1;
        return n % 2 === 0 ? { ...trouve, numero: '29698' } : trouve;
      };
      m = monde(h, { classer, permis: ['envoyer', 'creerTicket'] });
      const p = phase(h, m);
      demande(m, fil, 'ombre-ref-b@exemple.test', '29606');
      await p.passer(11);
      m.classements.push({ texte, sortie: classement({ intention: 'suivi_colis', numero: '29606', passages: [texte] }) });
      const premier = m.fils.get(fil)!.messages[0]!;
      m.ecrireMessage(fil, { ...premier, id: `${fil}m2`, date: Date.now(), texte, entetes: { ...premier.entetes, 'message-id': `<${fil}m2@exemple.test>` } });
      actif = true;
      await p.passer(19);
      decisions = (await h.sql`select code_message, motif from decisions where fil_id = ${fil} order by id`).map((x) => [x.code_message, x.motif]);
    });
    it('T2, puis la réponse sur la réclamation sort en divergence_numero_ab (la réclamation du n° du texte est lue)', () => {
      assert.deepEqual(decisions, [['T2', 'colis_immobile_reclamation'], [null, 'divergence_numero_ab']]);
    });
  });
  for (const [voie, rang, motif, fil] of [['A', [1], 'divergence_numero_ab', 'e0d000000000d001'], ['B', [2], 'divergence_numero_ab', 'e0d000000000d002'], ['AB', [1, 2], 'ecart_numero_schema_code', 'e0d000000000d003']] as const) {
    describe(`l'ombre, ${voie} rend au rang 2 un n° que le texte ne cite pas : exception ${motif}, jamais T66 (OMBRE-T66-RELECTURE-AB)`, () => {
      const cliente = `ombre-${voie.toLowerCase()}@exemple.test`;
      let simulations: (string | number | null)[][] = [];
      let issue = '';
      let autres = 0;
      let actif = false;
      let n = 0;
      before(async () => {
        await remettreAZero(h);
        await toutAutomatique(h, { ...OUVERTES, lecture_pieces_active: 'non' });
        await validerT66(h);
        await h.sql`insert into parametres (cle, valeur) values ('ombre_humain_active', 'oui'), ('recours_actif', 'non') on conflict (cle) do update set valeur = excluded.valeur`;
        let m: Monde | undefined = undefined;
        // A puis B, appelés dans cet ordre (`rang` : 1 pour A, 2 pour B) : au rang 2 de l'ombre seulement, A, B ou les deux rendent 29698, que la cliente n'a jamais écrit.
        const classer = (e: { texte: string }) => {
          const trouve = [...m!.classements].reverse().find((c) => e.texte.includes(c.texte))?.sortie ?? null;
          if (!actif || !e.texte.includes(SUITE) || trouve === null) return trouve;
          n += 1;
          if (!(rang as readonly number[]).includes((n - 1) % 2 + 1)) return trouve;
          autres += 1;
          return { ...trouve, numero: '29698' };
        };
        m = monde(h, { classer });
        demande(m, fil, cliente, '29605');
        await h.horloge.avancer(1_800_000);
        equipe(m, fil, cliente, 'e1');
        await h.horloge.avancer(1_800_000);
        suite(m, fil, '29605');
        await h.horloge.avancer(1_800_000);
        equipe(m, fil, cliente, 'e2');
        await h.horloge.aller(creneauSuivant(new Date(), 11));
        await passer(h, m);
        await h.horloge.avancer(3_600_000);
        actif = true;
        const r = await executerOmbre({ ...depsReelles(h, BOITE, () => m!.deps.sources(undefined as never), () => {}), maintenant: () => new Date() }, { jours: 3, max: null, maxSimulations: null, source: 'chaine' });
        issue = r.issue;
        simulations = (await h.sql`select rang, code_message, motif from simulations order by rang`).map((x) => [x.rang, x.code_message, x.motif]);
      });
      it(`rang 1 T2 (F1 simulé), rang 2 ${motif} ; ${voie} a bien rendu l'autre n°`, () => {
        assert.equal(issue, 'fait');
        assert.ok(autres >= 1, `${voie} a rendu 29698 au rang 2`);
        assert.deepEqual(simulations, [[1, 'T2', 'colis_immobile_reclamation'], [2, null, motif]]);
      });
    });
  }

  describe('réglages fermés : l\'ombre décide comme le passage fermé (OMBRE-T66-RECLAMATION-ABSENTE, inchangé)', () => {
    const lignes = (rs: Record<string, unknown>[]) => rs.map((x) => [x.code_message, x.motif, x.route_aujourdhui] as (string | number | null)[]);
    let ombre: (string | number | null)[][] = [];
    let passage: (string | number | null)[][] = [];
    before(async () => {
      // Référence : le vrai passage, positions fermées, mêmes messages.
      await remettreAZero(h);
      await toutAutomatique(h, { reponse_reclamation_en_cours: 'coupe', cloture_sur_remerciement: 'coupe', lecture_pieces_active: 'non' });
      await validerT66(h);
      const m1 = monde(h, { permis: ['envoyer', 'creerTicket'] });
      const p = phase(h, m1);
      demande(m1, 'e0c10000000000c1', 'ombre-ferme-ref@exemple.test', '29603');
      await p.passer(11);
      suite(m1, 'e0c10000000000c1');
      await p.passer(19);
      passage = lignes(await h.sql`select code_message, motif, route_aujourdhui from decisions where fil_id = 'e0c10000000000c1' order by id`);
      // L'ombre, mêmes positions fermées, fil repris par l'équipe.
      await remettreAZero(h);
      await toutAutomatique(h, { reponse_reclamation_en_cours: 'coupe', cloture_sur_remerciement: 'coupe', lecture_pieces_active: 'non' });
      await validerT66(h);
      await h.sql`insert into parametres (cle, valeur) values ('ombre_humain_active', 'oui'), ('recours_actif', 'non') on conflict (cle) do update set valeur = excluded.valeur`;
      const m = monde(h, {});
      const fil = 'e0c20000000000c2';
      const cliente = 'ombre-ferme@exemple.test';
      demande(m, fil, cliente, '29604');
      await h.horloge.avancer(1_800_000);
      equipe(m, fil, cliente, 'e1');
      await h.horloge.avancer(1_800_000);
      // S0 (lot suites, 2026-11-23) : le rang 2 se lit sur la suite seule, comme le passage de référence (`suite(m, fil)`) : le classifieur ne voit
      // plus le premier message recollé, donc pas son n° ; le n° reste connu par les messages d'avant (numerosConnusRejeu).
      suite(m, fil);
      await h.horloge.avancer(1_800_000);
      equipe(m, fil, cliente, 'e2');
      await h.horloge.aller(creneauSuivant(new Date(), 11));
      await passer(h, m);
      await h.horloge.avancer(3_600_000);
      await executerOmbre({ ...depsReelles(h, BOITE, () => m.deps.sources(undefined as never), () => {}), maintenant: () => new Date() }, { jours: 3, max: null, maxSimulations: null, source: 'chaine' });
      ombre = (await h.sql`select rang, code_message, motif, route_aujourdhui from simulations order by rang`).map((x) => [x.rang, x.code_message, x.motif, x.route_aujourdhui] as (string | number | null)[]);
    });
    it('rang 2 de l\'ombre = seconde décision du passage fermé (même code, même motif, même route du jour) ; la route du jour n\'est jamais ouverte', () => {
      assert.equal(ombre.length, 2, JSON.stringify(ombre));
      assert.deepEqual(ombre[1]!.slice(1), passage[1], JSON.stringify({ ombre, passage }));
      assert.equal(ombre[1]![3], 'exception', 'fermée : la route du jour reste fermée, T66 ne part pas');
    });
  });

  bilanFinalDesPhases();
  aucunTodoDevenuVert();
});
