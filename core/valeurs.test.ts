// Valeurs proposées (H12 a, lot V) : garde du rendu réel, substitution en un seul point, forme fermée, règle d'usage, valeurs vides. Pur, sans base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { MODELES_CATALOGUE } from './catalogue-modeles.ts';
import { CODES_ENVOYABLES, lireMd, marqueursDe, marqueursDeclares, texteEnvoye, validerModele } from './modeles.ts';
import type { CodeModele } from './modeles.ts';
import { CATALOGUE, estCodeNouveauFiche } from './route/catalogue.ts';
import {
  appliquerValeurs, controlerValeur, DEMANDES_BLOQUEES, FORME_VALEUR, FRAICHEUR_VALEUR_MS, LIEN_MAX, REPONSES_RETIREES, VALEUR_MAX, VERIFICATION_OBLIGATOIRE,
  aConfirmer, codesDeValeur, produitDeLien, pretsAvecValeurProposee, sourcesRefusees, valeurRefusee, valeursDuTexte, valeursVides, valeurUtilisable,
} from './valeurs.ts';
import type { EntreePret, LigneValeur } from './valeurs.ts';

const racine = new URL('../', import.meta.url);
const lu = (f: string) => readFileSync(new URL(f, racine), 'utf8');
const PROPOSEES = (JSON.parse(lu('store/valeurs-proposees.json')) as { valeurs: { cle: string; valeur: unknown; confiance: string; sources: unknown[] }[] }).valeurs;
const MAINTENANT = new Date('2026-11-20T08:00:00Z');
const JOUR = 24 * 3600 * 1000;
const ligne = (x: Partial<Parameters<typeof valeurUtilisable>[0]> = {}) => ({
  cle: 'contenu_lot', origine: 'delegation' as const, relueLe: new Date(MAINTENANT.getTime() - JOUR) as Date | null, perimeeLe: null as Date | null,
  verifieePar: null as string | null, verifieeLe: null as Date | null, ...x,
});

// Codes que le service rend ou peut rendre à l'envoi aujourd'hui : messages du routeur, tickets F1 à F5 et fiches admissibles du moteur dont le choix
// peut être une route du jour. Une fiche d'un code nouveau du registre (flux manquants, 2026-11-22 : T33, T37, T39, T69, T76 portent des valeurs du
// texte) n'est jamais une route du jour (core/moteur.ts, prouvé par core/moteur-flux-manquants.test.ts) : elle n'est pas rendue à l'envoi. Le jour où
// l'exécuteur planifie un code nouveau choisi par le moteur, ce filtre tombe et la garde ci-dessous s'applique à elles.
export const CODES_RENDUS_REELS = (): string[] => [...new Set([...CODES_ENVOYABLES, ...CATALOGUE.filter((f) => !estCodeNouveauFiche(f.code)).map((f) => f.code)])];

describe('garde : aucune valeur proposée ne part par un chemin d\'envoi sans la condition qui la protège (suite VALEURS-BRANCHEMENT-RENDU)', () => {
  it('aucun code rendu à l\'envoi (CODES_ENVOYABLES, fiches du CATALOGUE) ne déclare de valeur d\'emplacement texte', () => {
    // Le jour où ce test rougit (une fiche à valeur du texte devient admissible), le lot qui la rend admissible branche la substitution sous un
    // interrupteur coupé, revalide le texte substitué au rendu et lie la valeur au prédicat de sa condition produit (conception §3.3).
    const declarants = CODES_RENDUS_REELS().filter((c) => marqueursDeclares(c).length > 0 || valeursDuTexte(c).length > 0);
    assert.deepEqual(declarants, []);
  });

  it('les modules d\'envoi n\'importent aucun module de valeurs ; contenuActif, sourceModelesReelle et codesIncomplets ne substituent rien', () => {
    const ENVOI = ['jobs/passage.ts', 'jobs/brouillons.ts', 'jobs/actions.ts', 'jobs/ombre-humain.ts', 'jobs/entree.ts', 'connectors/gmail-envoi.ts',
      'application/lib/envoi-manuel.ts', 'application/app/(app)/dossiers/[id]/commandes-envoi-manuel.ts', 'application/lib/proposer-base.ts'];
    for (const f of ENVOI) assert.doesNotMatch(lu(f), /valeurs(?:-lecture|-relecture)?\.ts|appliquerValeurs|lireValeursUtilisables/, f);
    const modeles = lu('store/modeles.ts');
    for (const nom of ['export async function contenuActif', 'export const sourceModelesReelle', 'export async function codesIncomplets']) {
      const i = modeles.indexOf(nom);
      assert.ok(i >= 0, nom);
      const corps = modeles.slice(i, modeles.indexOf('\n\n', i));
      assert.doesNotMatch(corps, /[Vv]aleurs?(?:Utilisables|Proposees)|appliquerValeurs/, nom);
    }
  });
});

describe('appliquerValeurs : un seul point de substitution', () => {
  const t78 = lireMd('client-commande-conforme-lot.fr.md');
  it('remplace la valeur du texte de T78 dans le bloc, jamais dans les sections de documentation ; le texte substitué passe le parseur', () => {
    assert.ok(marqueursDe(texteEnvoye('T78', t78)).includes('contenu_lot'));
    const r = appliquerValeurs('T78', t78, new Map([['contenu_lot', '2 tubes de 10 ml de la solution Step 1']]));
    assert.deepEqual(marqueursDe(texteEnvoye('T78', r)), []);
    assert.ok(r.includes('`{A_RENSEIGNER:contenu_lot}` (texte)'), 'section de documentation intacte');
    validerModele('T78', r);
  });
  it('ignore une clé non déclarée pour le code, une valeur de condition, et titres_livraison_express (condition pour T19 et T65)', () => {
    const md = 'Objet : `Lot {A_RENSEIGNER:contenu_lot}`\n\n```\n{A_RENSEIGNER:contenu_lot} {A_RENSEIGNER:produit_lot} {A_RENSEIGNER:zone_principale}\n```\n';
    const v = new Map([['contenu_lot', 'X'], ['produit_lot', 'Y'], ['zone_principale', 'Z']]);
    assert.equal(appliquerValeurs('T78', md, v), 'Objet : `Lot X`\n\n```\nX {A_RENSEIGNER:produit_lot} {A_RENSEIGNER:zone_principale}\n```\n');
    for (const code of ['T19', 'T65']) {
      const m = '```\n{A_RENSEIGNER:titres_livraison_express}\n```';
      assert.equal(appliquerValeurs(code, m, new Map([['titres_livraison_express', 'Express']])), m, code);
    }
  });
  it('une valeur vide ou d\'espaces laisse le marqueur', () => {
    const md = '```\n{A_RENSEIGNER:contenu_lot}\n```';
    assert.equal(appliquerValeurs('T78', md, new Map([['contenu_lot', '  ']])), md);
  });
});

describe('forme fermée et contrôle d\'une valeur', () => {
  it('FORME_VALEUR couvre exactement les noms du catalogue ; T76 porte deux montants', () => {
    const noms = [...new Set(MODELES_CATALOGUE.flatMap((m) => m.valeurs.map((v) => v.nom)))].sort();
    assert.deepEqual(Object.keys(FORME_VALEUR).sort(), noms);
    assert.equal(noms.length, 35); // REPONSES-BROWX-1215 : tailles_suivantes retirée avec le texte de T81
    assert.deepEqual(valeursDuTexte('T76').filter((n) => n.startsWith('tarif')), ['tarif_livraison_zone', 'tarif_livraison_iles']);
    assert.equal(FORME_VALEUR.titres_livraison_express, 'textes');
    assert.equal(FORME_VALEUR.produit_lot, 'produits');
  });
  // Revue adverse du lot V (V9) : aucun montant proposé par le service ; 14,99 € ne vaut que pour l'Union européenne, rien ne le lie à la zone choisie.
  it('le fichier de chargement : 13 valeurs, toutes acceptées, aucune source corpus, chacune relisible, aucun montant', () => {
    assert.equal(PROPOSEES.length, 13);
    assert.ok(!PROPOSEES.some((p) => p.cle.startsWith('tarif')));
    for (const p of PROPOSEES) {
      const r = controlerValeur(p.cle, p.valeur);
      assert.ok('valeur' in r, `${p.cle} ${JSON.stringify(r)}`);
      assert.ok(!sourcesRefusees(p.sources, 'delegation'), p.cle);
      assert.ok(p.sources.every((s) => ['shopify', 'web'].includes((s as { type: string }).type)), p.cle);
      assert.ok(['sur', 'probable'].includes(p.confiance), p.cle);
    }
    assert.doesNotMatch(lu('store/valeurs-proposees.json'), /corpus|"reference"|\d+\/\d\b/);
  });
  it('refus : forme produits reçue en chaînes, lien de produit hors boutique, montant mal écrit, adresse, n° de commande, valeur vide, pièce jointe', () => {
    assert.deepEqual(controlerValeur('produit_lot', ['Duo Pack']), { refus: 'forme_invalide' });
    assert.deepEqual(controlerValeur('produit_lot', [{ handle: 'duo', titre: null, url: 'https://ailleurs.test/products/duo' }]), { refus: 'forme_invalide' });
    assert.deepEqual(controlerValeur('tarif_livraison_zone', '25 €'), { refus: 'valeur_montant' });
    // Une valeur « texte » n'est jamais autre chose qu'une chaîne (nombre ou liste refusés, jamais convertis).
    assert.deepEqual(controlerValeur('contenu_lot', 42), { refus: 'forme_invalide' });
    assert.deepEqual(controlerValeur('contenu_lot', ['2 tubes']), { refus: 'forme_invalide' });
    assert.deepEqual(controlerValeur('tarif_livraison_zone', '25,00 €'), { valeur: '25,00 €' });
    assert.deepEqual(controlerValeur('contenu_lot', 'voir brow-x.fr/lot'), { refus: 'valeur_adresse' });
    assert.deepEqual(controlerValeur('contenu_lot', 'commande #15400'), { refus: 'donnee_personnelle' });
    assert.deepEqual(controlerValeur('contenu_lot', '  '), { refus: 'valeur_vide' });
    assert.deepEqual(controlerValeur('fichier_certificat', 'x.pdf'), { refus: 'non_saisissable' });
    assert.deepEqual(controlerValeur('inconnue', 'x'), { refus: 'cle_inconnue' });
    assert.deepEqual(controlerValeur('noms_reconnus_iles', ['Canaries', 'a'.repeat(VALEUR_MAX + 1)]), { refus: 'valeur_longue' });
    // Revue adverse du lot V (V7) : forme « textes » (pas de phrase relue par le parseur) : accolades, crochets, balises refusés à l'entrée.
    for (const x of ['{prenom}', '<b>Canaries</b>', '[lien]', '`code`']) assert.deepEqual(controlerValeur('noms_reconnus_iles', ['Canaries', x]), { refus: 'forme_invalide' }, x);
    assert.deepEqual(controlerValeur('noms_reconnus_iles', ['Canaries', 'Islas Canarias']), { valeur: ['Canaries', 'Islas Canarias'] });
    assert.ok(sourcesRefusees([{ type: 'equipe', url: null, extrait: null, lu_le: null }], 'delegation'));
    assert.ok(!sourcesRefusees([{ type: 'equipe', url: null, extrait: null, lu_le: null }], 'equipe'));
  });
  it('lien de fiche saisi : la boutique seulement', () => {
    assert.deepEqual(produitDeLien(' https://browxprofessionnel.com/products/kit-a/ '), { handle: 'kit-a', titre: null, url: 'https://browxprofessionnel.com/products/kit-a' });
    assert.equal(produitDeLien('https://browxprofessionnel.com.ailleurs.test/products/kit-a'), null);
    assert.equal(produitDeLien('http://browxprofessionnel.com/products/kit-a'), null);
  });
  it('bornes déménagées de la lib : comportement inchangé', () => {
    assert.equal(valeurRefusee({ lien_formation: `https://${'a'.repeat(LIEN_MAX)}` }), 'valeur_longue');
    assert.equal(valeurRefusee({ lien_formation: 'http://x.test' }), 'valeur_lien');
    assert.equal(valeurRefusee({ zone_livree: 'en Espagne' }), null);
  });
});

describe('règle d\'usage (valeurUtilisable)', () => {
  it('relue depuis moins de 7 jours : utilisable ; 8 jours : non ; jamais relue : non', () => {
    assert.equal(valeurUtilisable(ligne(), MAINTENANT), true);
    assert.equal(valeurUtilisable(ligne({ relueLe: new Date(MAINTENANT.getTime() - FRAICHEUR_VALEUR_MS) }), MAINTENANT), true);
    assert.equal(valeurUtilisable(ligne({ relueLe: new Date(MAINTENANT.getTime() - 8 * JOUR) }), MAINTENANT), false);
    assert.equal(valeurUtilisable(ligne({ relueLe: null }), MAINTENANT), false);
  });
  it('périmée : jamais utilisable, même de l\'équipe', () => {
    assert.equal(valeurUtilisable(ligne({ perimeeLe: MAINTENANT }), MAINTENANT), false);
    assert.equal(valeurUtilisable(ligne({ origine: 'equipe', relueLe: null, perimeeLe: MAINTENANT }), MAINTENANT), false);
  });
  it('valeur de l\'équipe : utilisable sans relecture', () => {
    assert.equal(valeurUtilisable(ligne({ origine: 'equipe', relueLe: null }), MAINTENANT), true);
  });
  // Revue adverse du lot V (V1) : « C'est juste » n'est pas une relecture ; la confirmation sert 7 jours par sa propre règle, puis se redemande.
  it('confirmée sans relecture : utilisable 7 jours après la confirmation, puis à confirmer de nouveau, jamais en silence', () => {
    const confirmee = (jours: number) => ligne({ relueLe: null, verifieePar: 'myriam@exemple.test', verifieeLe: new Date(MAINTENANT.getTime() - jours * JOUR) });
    assert.equal(valeurUtilisable(confirmee(3), MAINTENANT), true);
    assert.equal(aConfirmer(confirmee(3), MAINTENANT), false);
    assert.equal(valeurUtilisable(confirmee(8), MAINTENANT), false);
    assert.equal(aConfirmer(confirmee(8), MAINTENANT), true);
    // Relue récemment : la confirmation ancienne ne la rend pas « à confirmer ».
    assert.equal(aConfirmer({ ...confirmee(8), relueLe: new Date(MAINTENANT.getTime() - JOUR) }, MAINTENANT), false);
    // Jamais confirmée : à confirmer ; valeur de l'équipe ou suspendue : jamais.
    assert.equal(aConfirmer(ligne(), MAINTENANT), true);
    assert.equal(aConfirmer(ligne({ origine: 'equipe', verifieePar: 'myriam@exemple.test', verifieeLe: new Date(MAINTENANT.getTime() - 30 * JOUR) }), MAINTENANT), false);
    assert.equal(aConfirmer(ligne({ perimeeLe: MAINTENANT }), MAINTENANT), false);
  });
  it('chimie et montants : « C\'est juste » obligatoire avant tout usage, même relus', () => {
    assert.deepEqual([...VERIFICATION_OBLIGATOIRE].sort(), ['produit_brow_lift', 'produit_rehaussement_coreen', 'tarif_livraison_iles', 'tarif_livraison_zone', 'tarifs_hors_france']);
    for (const cle of VERIFICATION_OBLIGATOIRE) {
      assert.equal(valeurUtilisable(ligne({ cle }), MAINTENANT), false, cle);
      assert.equal(valeurUtilisable(ligne({ cle, verifieePar: 'myriam@exemple.test' }), MAINTENANT), true, cle);
    }
  });
});

describe('valeurs vides : ce qu\'il manque au service', () => {
  it('22 valeurs vides une fois les 13 propositions posées, triées par demandes bloquées ; pièces jointes et T85 sans saisie', () => {
    const vides = valeursVides(new Set(PROPOSEES.map((p) => p.cle)));
    assert.equal(vides.length, 22); // REPONSES-BROWX-1215 : 23 avant le retrait de tailles_suivantes (T81)
    assert.deepEqual(vides.map((v) => v.cle).sort(), Object.keys(DEMANDES_BLOQUEES).filter((k) => k !== 'gammes_distribution_ouvertes').sort());
    for (let i = 1; i < vides.length; i += 1) assert.ok(vides[i - 1]!.demandes >= vides[i]!.demandes);
    assert.equal(vides.at(-1)!.cle, 'tarifs_hors_france');
    assert.deepEqual(vides.filter((v) => !v.saisissable).map((v) => v.cle).sort(), ['fichier_certificat', 'fichier_notification', 'marque_non_distribuee']);
    assert.deepEqual(Object.keys(REPONSES_RETIREES), ['T85']);
  });
  // Revue adverse du lot V (V4) : une valeur écrite dans le texte de chaque réponse qui la porte n'est plus « à écrire ».
  it('valeur écrite dans le texte de toutes ses réponses : plus listée ; encore dans un texte, ou code inconnu de la carte : listée', () => {
    const codes = codesDeValeur('tarif_livraison_iles');
    assert.ok(codes.length > 0);
    const ecrite = new Map(codes.map((c) => [c, new Set<string>(valeursDuTexte(c).filter((n) => n !== 'tarif_livraison_iles'))] as const));
    assert.ok(!valeursVides(new Set(), ecrite).some((v) => v.cle === 'tarif_livraison_iles'));
    const encore = new Map(codes.map((c) => [c, new Set<string>(valeursDuTexte(c))] as const));
    assert.ok(valeursVides(new Set(), encore).some((v) => v.cle === 'tarif_livraison_iles'));
    assert.ok(valeursVides(new Set(), new Map()).some((v) => v.cle === 'tarif_livraison_iles'));
    // Une valeur de condition ne s'écrit jamais dans le texte : toujours listée.
    const cond = 'tarifs_hors_france';
    assert.ok(valeursVides(new Set(), new Map(codesDeValeur(cond).map((c) => [c, new Set<string>()] as const))).some((v) => v.cle === cond));
  });
  it('les codes d\'une valeur vide sont ceux du catalogue', () => {
    const v = valeursVides(new Set()).find((x) => x.cle === 'tarifs_hors_france')!;
    assert.deepEqual(v.codes, ['T55', 'T57']);
    assert.ok((['T76'] as CodeModele[]).every((c) => valeursDuTexte(c).includes('zone_principale')));
  });
});

describe('mesure stricte « prêt avec valeur proposée »', () => {
  const l = (x: Partial<LigneValeur> & { cle: string }): LigneValeur => ({
    valeur: 'v', origine: 'delegation', confiance: 'sur', sources: [], poseePar: 'service', poseeLe: MAINTENANT, verifieePar: null, verifieeLe: null,
    relueLe: new Date(MAINTENANT.getTime() - JOUR), perimeeLe: null, motifPeremption: null, version: 1, ...x,
  });
  const e = (x: Partial<EntreePret> = {}): EntreePret => ({ code: 'T78', admissible: true, valide: true, marqueurs: ['contenu_lot'], ...x });
  it('prêt : admissible, validé, toutes les cases couvertes, une au moins par le service non vérifiée', () => {
    assert.deepEqual(pretsAvecValeurProposee([e()], [l({ cle: 'contenu_lot' })], MAINTENANT), ['T78']);
  });
  it('pas prêt : case vide, valeur non relue, non admissible, non validé, valeur vérifiée, aucune case', () => {
    assert.deepEqual(pretsAvecValeurProposee([e({ marqueurs: ['contenu_lot', 'zone_principale'] })], [l({ cle: 'contenu_lot' })], MAINTENANT), []);
    assert.deepEqual(pretsAvecValeurProposee([e()], [l({ cle: 'contenu_lot', relueLe: null })], MAINTENANT), []);
    assert.deepEqual(pretsAvecValeurProposee([e({ admissible: false })], [l({ cle: 'contenu_lot' })], MAINTENANT), []);
    assert.deepEqual(pretsAvecValeurProposee([e({ valide: false })], [l({ cle: 'contenu_lot' })], MAINTENANT), []);
    assert.deepEqual(pretsAvecValeurProposee([e()], [l({ cle: 'contenu_lot', verifieePar: 'myriam@exemple.test' })], MAINTENANT), []);
    assert.deepEqual(pretsAvecValeurProposee([e({ marqueurs: [] })], [], MAINTENANT), []);
  });
  it('sur le vrai catalogue : seul T69 est « prêt avec valeur proposée » (gammes_distribution_ouvertes, décision 38 du 2026-12-02), aucune autre fiche', () => {
    const entrees = CATALOGUE.map((f) => ({ code: f.code, admissible: true, valide: true, marqueurs: valeursDuTexte(f.code) }));
    const toutes = PROPOSEES.map((p) => l({ cle: p.cle, valeur: p.valeur as LigneValeur['valeur'] }));
    assert.deepEqual(pretsAvecValeurProposee(entrees, toutes, MAINTENANT), ['T69']);
  });
});
