// Parcours du moteur en dernier recours, lot 1 (Simon, 2026-11-23), même harnais que les autres parcours : le vrai main (le passage décide le fil repris
// par l'équipe), le vrai executerOmbre (depsReelles), la vraie base jetable (SAV_TEST_DATABASE_URL, migrations dont 0064), les réglages posés par le vrai
// verbe de l'application (changerReglage, via `regler`), faux Gmail, Shopify, Futurlog et faux Claude (moteur et recours distingués par leur consigne).
// Chaque situation part d'une base vidée. La voie C est coupée partout (redaction_ombre_active = non) : seul le recours est mesuré ici.
//  1. sans flux, moteur coupé : le recours choisit T21 en ombre (route du jour : exception), un appel `recours` au passage d'ombre, rien envoyé ;
//  2. moteur ouvert qui passe la main : un seul appel d'IA pour le message (le moteur), aucun recours ;
//  3. exclusion dure (santé) : aucun appel, comptée à part ;
//  4. réglage coupé par l'équipe : aucun appel ; liste blanche sans ce motif : aucun appel ;
//  5. `recours_envoi` = `envoi` posé par l'administration : main n'appelle jamais le recours, rien envoyé, l'ombre garde la route du jour exception.
// Données synthétiques seulement.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEME_RECOURS } from '../../core/recours.ts';
import { depsReelles, executerOmbre } from '../ombre-humain.ts';
import { BOITE, baseDuHarnais, classement, creneauSuivant, message, monde, passer, poser, regler } from './harnais.test.ts';
import type { BaseHarnais } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

const TABLES = 'passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles, journal_reglages, simulations, routes_ombre, essais_ombre, observations_colis, redactions, appels_ia';
const MAGASIN = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
const CITE = 'avez-vous un magasin';
const marque = (systeme: string) => systeme.slice(0, 50);

interface Situation { texte?: string; reglages?: Record<string, string>; moteur?: string }

describe('moteur en dernier recours de bout en bout en ombre', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  let n = 0;
  before(async () => { h = await baseDuHarnais(URL_BASE!); });
  after(async () => { await h?.fermer(); });

  async function jouer(s: Situation = {}) {
    n += 1;
    await h.sql.unsafe(`truncate ${TABLES} restart identity cascade`);
    const maintenant = new Date();
    await h.horloge.aller(new Date(Math.max(Date.parse('2026-12-01T06:00:00Z'), Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate() + 1, 6))));
    await h.sql`insert into parametres (cle, valeur) values ('ombre_humain_active', 'oui')`;
    const { manquantes } = await regler(h, { moteur_actif: 'non', redaction_ombre_active: 'non', lecture_pieces_active: 'non', ...s.reglages });
    assert.deepEqual(manquantes, [], 'chaque réglage existe dans l\'application');
    const appels: string[] = [];
    const repondre = (requete: string): unknown => {
      if (requete.includes(marque(SYSTEME_RECOURS))) {
        appels.push('recours');
        return { decision: 'modele', codes: ['T21'], action: 'aucune', raison_equipe: 'aucune', citations: [CITE], confiance: 'haute' };
      }
      appels.push('moteur');
      return { modele: s.moteur ?? 'passer_equipe', citations: [CITE], confiance: 'haute' };
    };
    const m = monde(h, { permis: ['claude'], claude: repondre });
    const fil = `e0c0de000000a0${String(n).padStart(2, '0')}`;
    const cliente = `recours-${n}@exemple.test`;
    const texte = s.texte ?? MAGASIN;
    poser(m, { fil, cliente, id: `${fil}m1`, texte, objet: 'Question', sortie: classement({ intention: 'autre_sav', passages: [CITE] }) });
    await h.horloge.avancer(1_800_000);
    m.ecrireMessage(fil, { ...message({ id: `${fil}e1`, de: BOITE, nom: 'SAV', date: new Date(), texte: 'Bonjour, nous regardons cela.', entetes: { 'message-id': `<equipe-${fil}@exemple.test>` } }), labelIds: ['SENT'], a: [{ nom: '', adresse: cliente }] });
    await h.horloge.aller(creneauSuivant(new Date(), 11));
    const passage = await passer(h, m);
    assert.equal(passage.code, 0, passage.journal.slice(-3).join(' '));
    const appelsMain = [...appels];
    await h.horloge.avancer(3_600_000);
    const r = await executerOmbre({ ...depsReelles(h, BOITE, () => m.deps.sources(undefined as never), () => {}), maintenant: () => new Date() }, { jours: 3, max: null, maxSimulations: null, source: 'chaine' });
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual([m.envoyes.length, m.tickets.length, m.violations], [0, 0, []], 'rien envoyé, aucun ticket, aucun appel interdit');
    const [simulation] = await h.sql`select code_message, route, route_aujourdhui, etape, passage_id from simulations where fil_id = ${fil}`;
    const couts = (await h.sql`select usage, passage_id from appels_ia where usage in ('recours', 'moteur') order by id`).map((x) => [x.usage, x.passage_id]);
    return { comptes: r.comptes, appels, appelsMain, simulation, couts };
  }

  it('1. sans flux, moteur coupé : T21 choisi par le recours en ombre, route du jour exception, coût `recours` au passage d\'ombre ; main n\'appelle rien', async () => {
    const i = await jouer();
    assert.deepEqual(i.appelsMain, [], 'main : aucun appel du moteur ni du recours');
    assert.deepEqual(i.appels, ['recours']);
    assert.deepEqual([i.simulation!.code_message, i.simulation!.route, i.simulation!.route_aujourdhui, i.simulation!.etape], ['T21', 'modele_brow_x', 'exception', 'recours_modele']);
    assert.deepEqual(i.couts, [['recours', i.simulation!.passage_id]]);
    assert.equal(i.comptes.appels_recours, 1);
  });

  it('2. moteur ouvert qui passe la main : un seul appel d\'IA pour le message, le recours ne rappelle pas', async () => {
    const i = await jouer({ reglages: { moteur_actif: 'oui' } });
    assert.deepEqual(i.appels, ['moteur']);
    assert.equal(i.simulation!.etape, 'moteur_passe');
    assert.equal(i.comptes.appels_recours, undefined);
  });

  it('3. exclusion dure (santé) : aucun appel, comptée à part, ni succès ni échec', async () => {
    const i = await jouer({ texte: `${MAGASIN} J'ai eu une réaction allergique avec le produit.` });
    assert.deepEqual(i.appels, []);
    assert.equal(i.comptes.recours_exclusion_dure, 1, JSON.stringify(i.comptes));
    assert.equal(i.comptes.recours_exclu_sante, 1);
  });

  it('4. réglage coupé par l\'équipe ; liste blanche sans ce motif : aucun appel', async () => {
    const coupe = await jouer({ reglages: { recours_actif: 'non' } });
    assert.deepEqual(coupe.appels, []);
    assert.equal(coupe.comptes.appels_recours, undefined);
    const liste = await jouer({ reglages: { recours_motifs: 'aucune_action' } });
    assert.deepEqual(liste.appels, []);
    assert.equal(liste.comptes.recours_motif_souple, 1, JSON.stringify(liste.comptes));
  });

  it('5. `recours_envoi` = `envoi` (administration) : main n\'appelle jamais le recours, rien envoyé ; l\'ombre garde la route du jour exception', async () => {
    const i = await jouer({ reglages: { recours_envoi: 'envoi' } });
    assert.deepEqual(i.appelsMain, []);
    assert.deepEqual(i.appels, ['recours']);
    assert.equal(i.simulation!.route_aujourdhui, 'exception');
  });
});
