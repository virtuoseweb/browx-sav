// Lot « catégorie jamais perdue » sur une vraie base Postgres jetable (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ignoré) : une décision `fil_humain`
// (réponse tapée dans Gmail : ni intention, ni n°, ni langue) n'efface plus ce qu'une décision antérieure du dossier savait. Les VRAIS lecteurs de l'écran
// sont appelés (sujetsDesDossiers, lireDemandes, faitsDeLaDemande, lireSousCategoriesDeDossiers, decisionsLuesDesDossiers), jamais une doublure.
// La colonne SQL du sujet (sujetEnBase) est comparée à sa version fonction (cleSujetDuDossier) sur chaque dossier, et à une valeur écrite à la main.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { lectureRetenue } from '../../store/categories.ts';
import * as s from '../../store/schema.ts';
import { sousCategories } from '../../store/schema-sous-categories.ts';
import { lireSousCategoriesDeDossiers } from '../../store/sous-categories-lues.ts';
import { decisionsLuesDesDossiers, faitsDeLaDemande, lireDemandes, sujetsDesDossiers } from './demandes-base.ts';
import { cleSujetDuDossier, sujetAffiche } from './demandes.ts';
import { intentionDeDossier, sujetDemandeEquipe } from './fiche-cliente.ts';
import { sujetAffine } from './vocabulaire-categories.ts';
import { SUJET_AUTRE } from './vocabulaire-equipe.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-13T14:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);

interface Cas {
  flux?: string;
  decisions: { motif: string; heures: number; a?: string | null; b?: string | null; retenu?: string | null; extraits?: string[]; langue?: string | null; formulaire?: string | null; message?: string; ia?: string }[];
  sujet: string | null; // clé de sujet attendue (sujetEnBase)
  libelle: string; // ce que l'écran dit (sujet affiné par la sous-catégorie)
}
const HUMAIN = { motif: 'fil_humain' };
const CAS: Record<string, Cas> = {
  // Le cas de Simon : suivi de colis lu avec son n° (formulaire espagnol), puis réponse de l'équipe dans Gmail.
  precisePuisHumain: { decisions: [{ motif: 'colisee_en_attente', heures: 30, a: 'suivi_colis', b: 'suivi_colis', retenu: '#15300', extraits: ['#15300'], langue: 'es' }, { ...HUMAIN, heures: 5 }], sujet: 'suivi_colis', libelle: 'Suivi de colis' },
  // L'autre cas : jamais classé, mais le formulaire (espagnol, ramené au libellé canonique) dit le sujet.
  formulaireSeul: { decisions: [{ ...HUMAIN, heures: 5, formulaire: 'Livraison / Suivi de colis' }], sujet: 'suivi_colis', libelle: 'Suivi de colis' },
  retour: { decisions: [{ ...HUMAIN, heures: 5, formulaire: 'Retour / Remboursement' }], sujet: 'retractation', libelle: 'Rétractation' },
  produitManquant: { decisions: [{ ...HUMAIN, heures: 5, formulaire: 'Produit manquant ou erreur de commande' }], sujet: 'erreur_preparation', libelle: 'Erreur de produit' },
  questionProduit: { decisions: [{ ...HUMAIN, heures: 5, formulaire: 'Question sur un produit' }], sujet: 'question_avant_achat', libelle: 'Question avant achat' },
  // « Autre demande » n'apprend rien : la sous-catégorie IA dit « Remerciement » (« Thank you so much »).
  autreDemandeIa: { decisions: [{ ...HUMAIN, heures: 5, formulaire: 'Autre demande', ia: 'remerciement' }], sujet: null, libelle: 'Remerciement' },
  // L'IA rend une intention SAV pour un fil repris sans formulaire.
  iaIntention: { decisions: [{ ...HUMAIN, heures: 5, ia: 'suivi_colis' }], sujet: null, libelle: 'Suivi de colis' },
  // Rien de connu nulle part : le motif (d) reste le dernier recours.
  rienDuTout: { decisions: [{ ...HUMAIN, heures: 5 }], sujet: null, libelle: 'Répondu dans Gmail avant ma lecture' },
  // Le formulaire (b) passe devant une lecture hors périmètre (a') : « Envío / Seguimiento » mal lu en prospect reste un suivi de colis.
  formulairePrimeProspect: { decisions: [{ motif: 'hors_perimetre', heures: 30, a: 'hors_perimetre', b: 'hors_perimetre' }, { ...HUMAIN, heures: 5, formulaire: 'Livraison / Suivi de colis' }], sujet: 'suivi_colis', libelle: 'Suivi de colis' },
  prospectSansFormulaire: { decisions: [{ motif: 'hors_perimetre', heures: 30, a: 'hors_perimetre', b: 'hors_perimetre' }, { ...HUMAIN, heures: 5 }], sujet: 'question_avant_achat', libelle: 'Question avant achat' },
  // Une lecture vague ne vaut pas le formulaire.
  vagueEtFormulaire: { decisions: [{ motif: 'hors_perimetre', heures: 30, a: 'autre_sav', b: 'autre_sav' }, { ...HUMAIN, heures: 5, formulaire: 'Livraison / Suivi de colis' }], sujet: 'suivi_colis', libelle: 'Suivi de colis' },
  vagueSeule: { decisions: [{ motif: 'hors_perimetre', heures: 30, a: 'autre_sav', b: 'autre_sav' }, { ...HUMAIN, heures: 5 }], sujet: 'autre_sav', libelle: 'Répondu dans Gmail avant ma lecture' },
  // La dernière intention précise l'emporte, quel que soit l'ordre ; A d'abord.
  plusRecentePrecise: { decisions: [{ motif: 'x', heures: 30, a: 'facture' }, { motif: 'x', heures: 10, a: 'suivi_colis' }, { ...HUMAIN, heures: 5 }], sujet: 'suivi_colis', libelle: 'Suivi de colis' },
  plusAncienneVague: { decisions: [{ motif: 'x', heures: 30, a: 'suivi_colis' }, { motif: 'x', heures: 10, a: 'autre_sav' }], sujet: 'suivi_colis', libelle: 'Suivi de colis' },
  // Le flux de la réponse reste le premier mot.
  fluxDabord: { flux: 'flux_2', decisions: [{ ...HUMAIN, heures: 5, formulaire: 'Livraison / Suivi de colis' }], sujet: 'retractation', libelle: 'Rétractation' },
  // Une exception de l'exécuteur des envois (message `manuel:`) n'est pas une lecture : rien n'en sort.
  executeur: { decisions: [{ motif: 'envoi_manuel_echec', heures: 2, a: 'facture', message: 'manuel:7' }, { ...HUMAIN, heures: 5 }], sujet: null, libelle: 'Répondu dans Gmail avant ma lecture' },
  // Pièce jointe non demandée (R2.2, mesure) : A et B ont lu le TEXTE, mais cette lecture n'entre ni dans le sujet ni dans la catégorie du dossier.
  pieceTexteLu: { decisions: [{ motif: 'piece_jointe_inattendue', heures: 5, a: 'suivi_colis', b: 'suivi_colis' }], sujet: null, libelle: 'Pièce jointe non demandée' },
  pieceNePasseDevant: { decisions: [{ motif: 'x', heures: 30, a: 'facture' }, { motif: 'piece_jointe_inattendue', heures: 5, a: 'suivi_colis', b: 'suivi_colis' }], sujet: 'facture', libelle: 'Facture' },
  // La ligne de sous_categories d'une décision antérieure n'est pas masquée par le motif d'une décision plus récente.
  ligneAnterieure: { decisions: [{ motif: 'hors_perimetre', heures: 30, ia: 'candidature' }, { ...HUMAIN, heures: 5 }], sujet: null, libelle: 'Candidature' },
};

let base: Base;
const ids: Record<string, number> = {};

describe('catégorie jamais perdue, sur base réelle', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages, sous_categories restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: h(50), fin: h(50), comptes: {} }).returning();
    let n = 0;
    for (const [nom, c] of Object.entries(CAS)) {
      n += 1;
      const filId = `fil-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'HUMAIN' });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: c.flux ?? null, ouvertLe: h(48), majLe: h(1) }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      ids[nom] = d!.id;
      for (const [i, x] of c.decisions.entries()) {
        const [dec] = await db.insert(s.decisions).values({
          passageId: p!.id, filId, messageGmail: x.message ?? `m-${n}-${i}`, versionRouteur: 'v-test', route: 'aucune_action', routeAujourdhui: 'aucune_action', codeMessage: null, actions: [],
          motif: x.motif, regle: '§test', urgente: false, intentionA: x.a ?? null, intentionB: x.b ?? null, numeroRetenu: x.retenu ?? null, numerosExtraits: x.extraits ?? [],
          langue: x.langue ?? null, categorieFormulaire: x.formulaire ?? null, dossierId: d!.id, decideLe: h(x.heures),
        }).returning();
        if (x.ia !== undefined) await db.insert(sousCategories).values({ decisionId: dec!.id, source: 'ia', sousCategorie: x.ia, modele: 'claude-haiku-5-5', tokensEntree: 10, tokensSortie: 2 });
      }
    }
  });
  after(async () => { await base?.fermer(); });

  it('sujet SQL : la valeur attendue pour chaque cas, et la même que la version fonction (concordance)', async () => {
    const tous = Object.values(ids);
    const sql = await sujetsDesDossiers(base.db, tous);
    const lues = await decisionsLuesDesDossiers(base.db, tous);
    for (const [nom, c] of Object.entries(CAS)) {
      const id = ids[nom]!;
      assert.equal(sql.get(id) ?? null, c.sujet, `${nom} : SQL`);
      assert.equal(cleSujetDuDossier(c.flux ?? null, lues.get(id) ?? []), c.sujet, `${nom} : fonction`);
    }
  });

  it('ce que dit l\'écran (Demandes, page de la demande, détail de « Autre ») : le sujet précis, la sous-catégorie, jamais « Autre » quand une source existe', async () => {
    const detail = await lireSousCategoriesDeDossiers(base.db, Object.values(ids));
    for (const [nom, c] of Object.entries(CAS)) {
      const cle = (await faitsDeLaDemande(base.db, ids[nom]!, MAINTENANT))!.sujet;
      const dit = sujetAffine(cle === null ? SUJET_AUTRE : sujetAffiche(cle), detail.get(ids[nom]!));
      assert.equal(dit, c.libelle, nom);
    }
    // La liste des Demandes (vrai lireDemandes, les trois groupes) porte la même clé et le même détail que la page.
    const lignes = (await Promise.all((['aVous', 'attente', 'traitees', 'reglees', 'autre'] as const).map((g) => lireDemandes(base.db, g, null, MAINTENANT, 1)))).flatMap((x) => x.lignes);
    const ligne = (nom: string) => lignes.find((x) => x.id === ids[nom]);
    assert.equal(ligne('precisePuisHumain')?.sujet, 'suivi_colis');
    assert.equal(ligne('formulaireSeul')?.sujet, 'suivi_colis');
    assert.equal(ligne('autreDemandeIa')?.sousCategorie?.sousCategorie, 'remerciement');
    assert.equal(ligne('ligneAnterieure')?.sousCategorie?.sousCategorie, 'candidature');
  });

  it('n°, langue et décision source : ceux de la dernière décision classée, pas ceux de la réponse tapée dans Gmail', async () => {
    const lues = await decisionsLuesDesDossiers(base.db, [ids.precisePuisHumain!, ids.rienDuTout!]);
    const r = lectureRetenue(lues.get(ids.precisePuisHumain!)!);
    assert.deepEqual([r.intention, r.numeros, r.langue], ['suivi_colis', ['#15300'], 'es']);
    const classee = lues.get(ids.precisePuisHumain!)!.find((d) => d.a === 'suivi_colis')!;
    assert.equal(r.source, classee.id, 'la cliente et le n° se lisent sur la décision classée');
    assert.deepEqual(lectureRetenue(lues.get(ids.rienDuTout!)!), { intention: null, numeros: [], langue: null, formulaire: null, source: null });
  });
  it('fiche cliente : la ligne de sous_categories (c) dit le sujet comme dans Demandes, et « Répondu dans Gmail » ne remplace pas « Demande »', async () => {
    const detail = await lireSousCategoriesDeDossiers(base.db, Object.values(ids));
    const lues = await decisionsLuesDesDossiers(base.db, Object.values(ids));
    const fiche = (nom: string) => {
      const id = ids[nom]!;
      const ds = lues.get(id) ?? [];
      return sujetDemandeEquipe(CAS[nom]!.flux ?? null, intentionDeDossier(ds), lectureRetenue(ds).formulaire, detail.get(id) ?? null);
    };
    assert.equal(fiche('autreDemandeIa'), 'Remerciement');
    assert.equal(fiche('iaIntention'), 'Suivi de colis');
    assert.equal(fiche('ligneAnterieure'), 'Candidature');
    assert.equal(fiche('precisePuisHumain'), 'Suivi de colis');
    assert.equal(fiche('rienDuTout'), 'Demande', 'un état n\'est pas une catégorie');
  });
});
