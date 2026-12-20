// Catégories de la File (lot L16). Deux parties :
// 1. sans base : tables fermées et exhaustives (chaque intention, chaque exclusion du graphe du routeur a exactement une catégorie ; chaque
//    catégorie est atteinte ; l'ordre de priorité) ;
// 2. sur une vraie base Postgres jetable (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ignoré) : la catégorie SQL (categorieEnBase) égale
//    categorieDe sur chaque sortie du graphe croisée avec urgence, intentions et état du fil ; chaque filtre de la File (catégorie, intention,
//    exclusion, client) rend exactement l'ensemble attendu ; les compteurs égalent un recomptage en JS ; les écartés se lisent à part.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { MOTIFS_DU_GRAPHE, SORTIES } from '../core/route/graphe.ts';
import { INTENTIONS } from '../core/route/types.ts';
import { SOUS_CATEGORIE_DU_MOTIF, sousCategorieDuMotif } from '../core/sous-categorie-codes.ts';
import {
  CATEGORIES, CATEGORIE_EXCLUSION, EXCLUSIONS, FAMILLE_INTENTION, INTENTIONS_PRECISES, INTENTION_DU_FORMULAIRE, MOTIFS_EQUIPE, categorieDe, familleRetenue,
  intentionDuFormulaire, intentionsSansFamille, lectureRetenue,
} from './categories.ts';
import type { DecisionLue, LigneCategorisable } from './categories.ts';
import { categorieCanonique } from '../core/route.ts';
import { INTENTIONS_SAV_IA } from '../core/sous-categorie-codes.ts';
import { FLUX, ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { CLIENTS, SANS_FILTRE, requeteCompteEcartes, requeteComptesCategories, requeteEcartes, requeteFile } from './tableau.ts';

const ligne = (o: Partial<LigneCategorisable>): LigneCategorisable => ({
  motif: 'colisee_en_attente', route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', codeMessage: 'T1', urgente: false,
  intentionA: 'suivi_colis', intentionB: 'suivi_colis', etatFil: 'AUTO', ...o,
});

describe('tables fermées et exhaustives', () => {
  it('chaque intention de INTENTIONS a exactement une famille, et aucune famille ne vise une intention disparue', () => {
    assert.deepEqual(intentionsSansFamille(), []);
    assert.deepEqual(Object.keys(FAMILLE_INTENTION).sort(), [...INTENTIONS].sort());
    assert.equal(FAMILLE_INTENTION.hors_perimetre, 'prospect');
    assert.equal(FAMILLE_INTENTION.sans_demande, 'sans_demande');
  });

  it('chaque motif exclusion_* du graphe du routeur a exactement une catégorie (spam ou automatique), et aucune entrée morte', () => {
    const duGraphe = MOTIFS_DU_GRAPHE.filter((m) => m.startsWith('exclusion_')).map((m) => m.slice('exclusion_'.length)).sort();
    assert.ok(duGraphe.length >= 7, 'la garde lit bien les exclusions du graphe');
    assert.deepEqual([...EXCLUSIONS].sort(), duGraphe);
    for (const e of duGraphe) assert.equal(categorieDe(ligne({ motif: `exclusion_${e}`, route: 'aucune_action', routeAujourdhui: 'aucune_action', codeMessage: null })), CATEGORIE_EXCLUSION[e as keyof typeof CATEGORIE_EXCLUSION]);
    assert.equal(CATEGORIE_EXCLUSION.spam, 'spam');
  });

  it('les motifs de reprise humaine existent dans le graphe (une garde sur un nom disparu serait vide)', () => {
    for (const m of MOTIFS_EQUIPE) assert.ok(MOTIFS_DU_GRAPHE.includes(m), m);
  });

  it('chaque sortie du graphe a une catégorie de la liste fermée, et chaque catégorie est atteinte', () => {
    const vues = new Set<string>();
    for (const s of SORTIES) {
      for (const urgente of [false, true]) for (const etatFil of ['AUTO', 'HUMAIN']) for (const [a, b] of [['suivi_colis', 'suivi_colis'], ['hors_perimetre', null], [null, 'sans_demande'], [null, null]]) {
        const c = categorieDe(ligne({ motif: s.motif, route: s.route, routeAujourdhui: s.route, codeMessage: s.code, urgente, etatFil, intentionA: a, intentionB: b }));
        assert.ok((CATEGORIES as readonly string[]).includes(c), `${s.motif} : ${c}`);
        vues.add(c);
      }
    }
    // Flux déclarés au lot 1 (2026-11-16 : T16, T18), aucun nœud du graphe ne les émet encore : leur catégorie n'est pas atteinte. Liste exacte,
    // à réduire par le lot qui branche chacun (un flux branché sans retrait ici fait rougir l'égalité). question_produit retiré au lot 5 (T15 branché),
    // produit_defectueux et partenariat au lot 6 (T16, T18 branchés) : la liste est vide.
    const nonEmis: string[] = [];
    assert.deepEqual([...vues].sort(), CATEGORIES.filter((c) => !nonEmis.map((f) => `sav_${f}`).includes(c)).sort());
    for (const f of FLUX) assert.equal(vues.has(`sav_${f}`), !nonEmis.includes(f), f);
  });
});

describe('ordre de priorité', () => {
  it('exclusion > équipe > urgente > prospect, sans demande > exception > flux > autre', () => {
    assert.equal(categorieDe(ligne({ motif: 'exclusion_spam', etatFil: 'HUMAIN', urgente: true })), 'spam');
    assert.equal(categorieDe(ligne({ motif: 'exclusion_notification', etatFil: 'HUMAIN' })), 'automatique');
    assert.equal(categorieDe(ligne({ etatFil: 'HUMAIN', urgente: true })), 'pris_equipe', 'fil repris après la décision');
    assert.equal(categorieDe(ligne({ motif: 'fil_humain', etatFil: null })), 'pris_equipe');
    assert.equal(categorieDe(ligne({ urgente: true, intentionA: 'hors_perimetre', intentionB: null })), 'urgente');
    assert.equal(categorieDe(ligne({ intentionA: 'hors_perimetre', intentionB: 'hors_perimetre', route: 'exception', routeAujourdhui: 'exception' })), 'prospect');
    assert.equal(categorieDe(ligne({ intentionA: null, intentionB: 'sans_demande', route: 'aucune_action', routeAujourdhui: 'aucune_action' })), 'sans_demande');
    assert.equal(categorieDe(ligne({ route: 'flux_1_C', routeAujourdhui: 'exception', codeMessage: 'T2' })), 'exception', 'bloquée aujourd\'hui');
    assert.equal(categorieDe(ligne({})), 'sav_flux_1');
    assert.equal(categorieDe(ligne({ route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T9' })), 'sav_precision');
    assert.equal(categorieDe(ligne({ motif: 'doublon_rattache', route: 'aucune_action', routeAujourdhui: 'aucune_action', codeMessage: null })), 'sav_autre');
  });

  it('A et B : famille retenue quand elles s\'accordent, aucune si elles divergent (la décision reste exception ou flux)', () => {
    assert.equal(familleRetenue('hors_perimetre', null), 'prospect');
    assert.equal(familleRetenue(null, 'hors_perimetre'), 'prospect');
    assert.equal(familleRetenue('suivi_colis', 'livre_non_recu'), 'sav');
    assert.equal(familleRetenue('hors_perimetre', 'suivi_colis'), null);
    assert.equal(familleRetenue('inventee', null), null);
    assert.equal(categorieDe(ligne({ intentionA: 'hors_perimetre', intentionB: 'suivi_colis', route: 'exception', routeAujourdhui: 'exception' })), 'exception');
  });
});

describe('sous-catégorie du motif : cohérente avec la catégorie de la File (vue seulement, le routeur n\'en lit rien)', () => {
  it('une exclusion « spam » est un spam, une autre exclusion une notification ou une liste ; la reprise humaine dit « répondu dans Gmail »', () => {
    for (const e of EXCLUSIONS) {
      const sous = sousCategorieDuMotif(`exclusion_${e}`);
      assert.ok(sous !== null, e);
      const c = CATEGORIE_EXCLUSION[e];
      assert.ok(c === 'spam' ? sous === 'spam' : ['notification_automatique', 'liste_diffusion'].includes(sous!), `${e} : ${c} / ${sous}`);
    }
    assert.equal(categorieDe(ligne({ motif: 'fil_humain', etatFil: null })), 'pris_equipe');
    assert.equal(sousCategorieDuMotif('fil_humain'), 'repondu_dans_gmail');
  });

  it('aucun motif de la table n\'est un motif de flux : la sous-catégorie ne concerne que « Autre » (exclusions, reprise humaine, message illisible)', () => {
    for (const m of Object.keys(SOUS_CATEGORIE_DU_MOTIF)) {
      const c = categorieDe(ligne({ motif: m, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, intentionA: null, intentionB: null, etatFil: 'AUTO' }));
      assert.ok(['spam', 'automatique', 'pris_equipe', 'exception'].includes(c), `${m} : ${c}`);
    }
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('catégorie SQL = catégorie JS, filtres et compteurs (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: Base;
  type Attendu = LigneCategorisable & { id: number; clientConnu: boolean | null };
  const attendus: Attendu[] = [];

  before(async () => {
    base = ouvrir(URL_BASE!);
    const sql = base.sql;
    await sql`truncate passages, fils, decisions, ecartes restart identity cascade`;
    const [p] = await sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    // Fils : un par état (AUTO, HUMAIN), un fil inconnu de `fils` est impossible (clé étrangère des décisions).
    await sql`insert into fils (id, etat) values ('f-auto', 'AUTO'), ('f-humain', 'HUMAIN')`;
    const intentions: [string | null, string | null][] = [['suivi_colis', 'suivi_colis'], ['hors_perimetre', null], [null, 'sans_demande'], ['hors_perimetre', 'retractation'], [null, null]];
    let n = 0;
    const lignes: Record<string, unknown>[] = [];
    // Codes déclarés au lot 1 (2026-11-16), qu'aucune sortie du graphe n'émet encore : une décision synthétique chacun, pour que la catégorie SQL de leur
    // flux (sav_produit_defectueux…) soit comparée à categorieDe dès maintenant, avant le lot qui les branche. T13 et T15 : sorties du graphe (lot 5).
    const declares = (['T16', 'T18'] as const).map((code) => ({ route: 'modele_brow_x' as const, code, motif: `modele_declare_${code}`, regle: 'lot 1' }));
    for (const s of [...SORTIES, ...declares]) for (const urgente of [false, true]) for (const fil of ['f-auto', 'f-humain']) for (const [a, b] of intentions) {
      n++;
      // Route du jour : celle de la sortie, sauf une décision sur trois d'un flux, bloquée aujourd'hui (exception), comme T2.
      const routeAujourdhui = s.route.startsWith('flux_') && n % 3 === 0 ? 'exception' : s.route;
      const clientConnu = [true, false, null][n % 3]!;
      lignes.push({
        passage_id: p!.id, fil_id: fil, message_gmail: `m${n}`, version_routeur: 'v', route: s.route, route_aujourdhui: routeAujourdhui, code_message: s.code,
        actions: '[]', motif: s.motif, regle: s.regle, urgente, intention_a: a, intention_b: b, client_connu: clientConnu,
      });
      attendus.push({ id: n, motif: s.motif, route: s.route, routeAujourdhui, codeMessage: s.code, urgente, intentionA: a, intentionB: b, etatFil: fil === 'f-humain' ? 'HUMAIN' : 'AUTO', clientConnu });
    }
    for (let i = 0; i < lignes.length; i += 500) await sql`insert into decisions ${sql(lignes.slice(i, i + 500))}`;
    // Une décision de rejeu : jamais dans la File ni ses compteurs.
    await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente)
      values (${p!.id}, 'f-auto', 'rejeu1', 'v-rejeu', 'exception', 'exception', '[]'::jsonb, 'fil_humain', 'x', false)`;
    await sql`insert into ecartes (passage_id, fil_id, message_gmail, raison, vu_le) values
      (${p!.id}, 'e1', 'x1', 'rebond', now()), (${p!.id}, 'e2', 'x2', 'reponse_automatique', now()), (${p!.id}, 'e3', 'aucun', 'vide', now() - interval '40 days')`;
  });
  after(async () => {
    await base?.fermer();
  });

  const toutes = async (f: typeof SANS_FILTRE) => {
    const sortie: { id: number; categorie: string; clientConnu: boolean | null }[] = [];
    let avant: number | null = null;
    for (;;) {
      const page = await requeteFile(base.db, f, avant, 500);
      sortie.push(...page);
      if (page.length < 500) return sortie;
      avant = page.at(-1)!.id;
    }
  };

  it('chaque ligne : la catégorie SQL égale categorieDe (sorties du graphe × urgence × état du fil × intentions)', async () => {
    const lues = await toutes(SANS_FILTRE);
    assert.equal(lues.length, attendus.length, 'le rejeu est exclu, rien d\'autre');
    const parId = new Map(lues.map((l) => [l.id, l]));
    const ecarts = attendus.filter((a) => parId.get(a.id)!.categorie !== categorieDe(a)).map((a) => `${a.id} ${a.motif} : sql ${parId.get(a.id)!.categorie}, js ${categorieDe(a)}`);
    assert.deepEqual(ecarts.slice(0, 5), []);
    assert.deepEqual(new Set(lues.map((l) => l.categorie)), new Set(CATEGORIES), 'toutes les catégories sont représentées');
  });

  it('filtre catégorie : exactement les lignes de cette catégorie ; compteurs = recomptage JS ; une catégorie inconnue est refusée', async () => {
    const comptes = new Map((await requeteComptesCategories(base.db, SANS_FILTRE)).map((c) => [c.categorie, c.n]));
    for (const c of CATEGORIES) {
      const ids = (await toutes({ ...SANS_FILTRE, categorie: c })).map((l) => l.id).sort((x, y) => x - y);
      const attendu = attendus.filter((a) => categorieDe(a) === c).map((a) => a.id);
      assert.deepEqual(ids, attendu, c);
      assert.equal(comptes.get(c) ?? 0, attendu.length, `compte ${c}`);
    }
    assert.throws(() => requeteFile(base.db, { ...SANS_FILTRE, categorie: "x' or 1=1" }, null, 1), /catégorie inconnue/);
  });

  it('compteurs : suivent les autres filtres (ici urgente et client), jamais la catégorie elle-même', async () => {
    const f = { ...SANS_FILTRE, urgente: true, client: 'connu' as const, categorie: 'exception' };
    const comptes = new Map((await requeteComptesCategories(base.db, f)).map((c) => [c.categorie, c.n]));
    for (const c of CATEGORIES) assert.equal(comptes.get(c) ?? 0, attendus.filter((a) => a.urgente && a.clientConnu === true && categorieDe(a) === c).length, c);
  });

  it('filtres intention (A ou B), exclusion (motif exclusion_<x>), client (connu, sans commande, non vérifié)', async () => {
    for (const i of ['hors_perimetre', 'sans_demande', 'retractation'] as const) {
      const ids = (await toutes({ ...SANS_FILTRE, intention: i })).map((l) => l.id).sort((x, y) => x - y);
      assert.deepEqual(ids, attendus.filter((a) => a.motif !== 'piece_jointe_inattendue' && (a.intentionA === i || a.intentionB === i)).map((a) => a.id), i); // pièce non demandée : lecture du texte (mesure), jamais un sujet
    }
    for (const e of EXCLUSIONS) {
      const ids = (await toutes({ ...SANS_FILTRE, exclusion: e })).map((l) => l.id).sort((x, y) => x - y);
      const attendu = attendus.filter((a) => a.motif === `exclusion_${e}`).map((a) => a.id);
      assert.ok(attendu.length > 0, e);
      assert.deepEqual(ids, attendu, e);
    }
    for (const c of CLIENTS) {
      const valeur = c === 'connu' ? true : c === 'nouveau' ? false : null;
      const lues = await toutes({ ...SANS_FILTRE, client: c });
      assert.deepEqual(lues.map((l) => l.id).sort((x, y) => x - y), attendus.filter((a) => a.clientConnu === valeur).map((a) => a.id), c);
      assert.ok(lues.every((l) => l.clientConnu === valeur), c);
    }
  });

  it('écartés : lus à part, période comprise, jamais dans les décisions', async () => {
    const depuis = new Date(Date.now() - 7 * 86_400_000);
    assert.deepEqual((await requeteEcartes(base.db, depuis, null, 50)).map((e) => e.raison), ['reponse_automatique', 'rebond']);
    assert.equal((await requeteCompteEcartes(base.db, depuis))[0]!.n, 2);
    assert.equal((await requeteCompteEcartes(base.db, null))[0]!.n, 3);
    assert.deepEqual((await requeteEcartes(base.db, null, 2, 50)).map((e) => e.id), [1], 'page suivante par id');
    assert.equal((await toutes(SANS_FILTRE)).length, attendus.length);
  });
});

// --- Catégorie affichée d'un dossier (lot « catégorie jamais perdue ») : sans base ---
const J = 86_400_000;
const dec = (jours: number, o: Partial<DecisionLue> = {}): DecisionLue => ({
  id: 100 - jours, le: new Date(Date.UTC(2026, 10, 14) - jours * J), a: null, b: null, retenu: null, extraits: [], langue: null, formulaire: null, ...o,
});
const FIL_HUMAIN = (jours: number, o: Partial<DecisionLue> = {}): DecisionLue => dec(jours, o); // décision `fil_humain` : ni intention, ni n°, ni langue

describe('pièce jointe non demandée : A et B lisent le texte pour la mesure, la catégorie et le sujet du dossier ne bougent pas', () => {
  it('categorieDe : prospect et sans_demande lus sur le texte ne sortent pas la décision de « exception »', () => {
    const piece = { motif: 'piece_jointe_inattendue', route: 'exception', routeAujourdhui: 'exception', codeMessage: null };
    assert.equal(categorieDe(ligne({ ...piece, intentionA: 'hors_perimetre', intentionB: 'hors_perimetre' })), 'exception');
    assert.equal(categorieDe(ligne({ ...piece, intentionA: 'sans_demande', intentionB: 'sans_demande' })), 'exception');
    assert.equal(categorieDe(ligne({ ...piece, intentionA: 'hors_perimetre', intentionB: 'hors_perimetre', urgente: true })), 'urgente');
    assert.equal(categorieDe(ligne({ ...piece, motif: 'hors_perimetre_x', intentionA: 'hors_perimetre', intentionB: 'hors_perimetre' })), 'prospect', 'témoin : un autre motif garde sa famille');
  });
  it('lectureRetenue : la lecture d\'une décision de ce motif n\'est ni l\'intention, ni la dernière lecture, ni une lecture précise', () => {
    const piece = dec(1, { a: 'suivi_colis', b: 'suivi_colis', motif: 'piece_jointe_inattendue' });
    assert.equal(lectureRetenue([piece]).intention, null);
    assert.equal(lectureRetenue([dec(5, { a: 'facture' }), piece]).intention, 'facture');
    assert.equal(lectureRetenue([dec(5, { a: 'autre_sav' }), piece]).intention, 'autre_sav');
    assert.equal(lectureRetenue([dec(1, { a: 'suivi_colis', motif: 'colisee_en_attente' })]).intention, 'suivi_colis', 'témoin : un autre motif se lit');
  });
});

describe('lectureRetenue : une décision fil_humain n\'efface rien', () => {
  it('intention précise antérieure + fil_humain plus récent : l\'intention, le n°, la langue et la décision source restent', () => {
    const r = lectureRetenue([dec(3, { a: 'suivi_colis', b: 'suivi_colis', retenu: '#15300', extraits: ['#15300', '#15301'], langue: 'es' }), FIL_HUMAIN(1)]);
    assert.deepEqual(r, { intention: 'suivi_colis', numeros: ['#15300', '#15301'], langue: 'es', formulaire: null, source: 97 });
  });

  it('la dernière précise l\'emporte ; A d\'abord, B à défaut ; une lecture vague plus récente ne l\'écrase pas', () => {
    assert.equal(lectureRetenue([dec(5, { a: 'facture' }), dec(2, { a: null, b: 'retractation' }), dec(1, { a: 'autre_sav', b: 'sans_demande' })]).intention, 'retractation');
    assert.equal(lectureRetenue([dec(5, { a: 'facture' }), dec(1, { a: 'autre_sav' })]).intention, 'facture');
  });

  it('hors_perimetre, autre_sav et sans_demande ne sont pas précises ; la liste fermée de l\'IA égale les précises', () => {
    assert.deepEqual([...INTENTIONS_PRECISES].sort(), INTENTIONS.filter((i) => !['hors_perimetre', 'autre_sav', 'sans_demande'].includes(i)).sort());
    assert.deepEqual([...INTENTIONS_SAV_IA].sort(), [...INTENTIONS_PRECISES].sort());
  });

  it('sans précise : le formulaire (sans IA) passe devant une lecture prospect, puis la lecture prospect, puis la lecture vague', () => {
    assert.equal(lectureRetenue([dec(2, { a: 'hors_perimetre', formulaire: 'Livraison / Suivi de colis' }), FIL_HUMAIN(1)]).intention, 'suivi_colis', 'un formulaire « suivi de colis » ne cède pas à une lecture hors périmètre');
    assert.equal(lectureRetenue([dec(2, { a: 'hors_perimetre' }), FIL_HUMAIN(1)]).intention, 'hors_perimetre');
    assert.equal(lectureRetenue([FIL_HUMAIN(1, { formulaire: 'Livraison / Suivi de colis' })]).intention, 'suivi_colis');
    assert.equal(lectureRetenue([dec(2, { a: 'autre_sav' }), FIL_HUMAIN(1, { formulaire: 'Livraison / Suivi de colis' })]).intention, 'suivi_colis');
    assert.equal(lectureRetenue([dec(2, { a: 'sans_demande' }), FIL_HUMAIN(1)]).intention, 'sans_demande');
    assert.equal(lectureRetenue([FIL_HUMAIN(1)]).intention, null);
    assert.equal(lectureRetenue([]).intention, null);
  });

  it('formulaire : la dernière valeur non nulle ; « Autre demande » et un texte libre n\'apprennent rien', () => {
    assert.equal(lectureRetenue([dec(3, { formulaire: 'Retour / Remboursement' }), FIL_HUMAIN(1)]).formulaire, 'Retour / Remboursement');
    assert.equal(intentionDuFormulaire('Autre demande'), null);
    assert.equal(intentionDuFormulaire('Produit défectueux'), 'produit_defectueux');
    assert.equal(intentionDuFormulaire(null), null);
    assert.equal(intentionDuFormulaire('texte libre'), null);
  });

  it('n° : la dernière décision classée qui en porte un (numero_retenu d\'abord, sans doublon) ; une classée sans n° ne l\'efface pas', () => {
    const r = lectureRetenue([dec(4, { a: 'suivi_colis', extraits: ['#1', '#2'], retenu: '#2' }), dec(2, { a: 'facture' }), FIL_HUMAIN(1)]);
    assert.deepEqual(r.numeros, ['#2', '#1']);
    assert.equal(r.source, 96);
  });

  it('la table du formulaire ne contient que des libellés canoniques du routeur (core/route.ts categorieCanonique)', () => {
    for (const k of Object.keys(INTENTION_DU_FORMULAIRE)) assert.equal(categorieCanonique(k), k);
  });
});
