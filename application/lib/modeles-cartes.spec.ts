// Chargeur des modèles des cartes (lib/modeles-cartes.ts), le même que la page d'une demande : T10 à T12 (réponses de suivi du routeur) se lisent depuis
// templates/, T1 à T9 et F1 à F5 par contenuActif (version active en base, sinon fichier). Base jetable locale (SAV_TEST_DATABASE_URL), lecture seule.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import type { CarteLue } from '../../store/revue-simulations.ts';
import { codesDesCartes, modelesDesCartes } from './modeles-cartes.ts';
import { carteVue } from './simulation-carte.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const TEMPLATES = new URL('../../templates/', import.meta.url);

const carte = (codeMessage: string | null, actions: string[] = []): CarteLue => ({
  cible: { genre: 'simulation', id: 1 }, filId: 'f', messageGmail: 'm', le: new Date('2026-11-13T09:00:00Z'), rang: 1, contexteEquipeRetire: false, versionRouteur: 'v1', route: 'modele_brow_x',
  routeAujourdhui: 'modele_brow_x', codeMessage: codeMessage as CarteLue['codeMessage'], actions: actions as CarteLue['actions'], motif: 'modele', regle: '§3.1 B, T11', urgente: false, flux: 'flux_1',
  intentionA: 'suivi_colis', intentionB: 'suivi_colis', numeroRetenu: '#15400', prenomPresent: true, variante: null, etape: 'table', signaux: [], familles: [], identiteConfirmee: true,
  clientConnu: null, retrouvePar: null, categorieFormulaire: null, sansClassifieur: false, agi: { envoye: false, ticket: false, brouillon: false }, reponseEquipeLe: null, reponseEquipe: true,
  reponseEquipeGmailId: null, concordance: null, avis: [],
});

describe('codes des cartes', () => {
  it('réponse puis réclamations, sans doublon ni geste simple', () => {
    assert.deepEqual(codesDesCartes([carte('T11'), carte('T1', ['F1', 'rattachement_pieces']), carte(null, ['F1'])]), ['T11', 'T1', 'F1']);
  });
});

describe('chargeur des modèles des cartes (chemin de la page)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('T10, T11, T12 lus depuis templates/ : la carte rend le texte, jamais « modèle illisible » ; T1 et F1 par contenuActif ; code inconnu : null', async () => {
    const cartes = [carte('T10'), carte('T11'), carte('T12'), carte('T1', ['F1']), carte('T199')];
    const modeles = await modelesDesCartes(base.db, cartes, TEMPLATES);
    for (const k of ['T10', 'T11', 'T12', 'T1', 'F1']) assert.equal(typeof modeles[k], 'string', k);
    assert.equal(modeles.T199, null);
    const v = carteVue(carte('T11'), modeles, 'moi@exemple.test');
    assert.equal(v.gestes[0]!.illisible, false);
    assert.match(v.gestes[0]!.texte!.corps.map((s) => ('texte' in s ? s.texte : s.valeur ?? '')).join(''), /Bonne nouvelle/);
  });
});
