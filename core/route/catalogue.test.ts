// Lot 3, tranche 2 : validation du catalogue fermé du moteur (core/route/catalogue.ts) et de ses conditions (core/route/conditions.ts).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { PROCESSUS_EQUIPE } from '../juge-concordance.ts';
import { DOSSIER_MODELES, fichierMessage } from '../modeles.ts';
import { FORMAT_CODE_MODELE_BASE } from '../../store/schema.ts';
import { CATALOGUE, CLE_MOTEUR, CONDITIONS, ETAPES_CONVERSATION, moteurOuvertDeValeur, SOURCES_VARIABLES } from './catalogue.ts';
import { conditionVraie, PREDICATS } from './conditions.ts';
import { NOEUDS } from './graphe.ts';
import { BROUILLONS_BROWX, INTENTIONS } from './types.ts';
import type { Entree, FaitsReprise } from './types.ts';

describe('catalogue du moteur : fiches fermées et cohérentes', () => {
  it('interrupteur : clé moteur_actif, seul « oui » ouvre', () => {
    assert.equal(CLE_MOTEUR, 'moteur_actif');
    assert.deepEqual([null, '', 'non', 'OUI', 'oui ', 'oui'].map(moteurOuvertDeValeur), [false, false, false, false, false, true]);
  });
  it('T15 (lot V4) puis T19 à T22, codes uniques ; T19 déclaré mais inatteignable (il exige suivi_colis, jamais « sans flux »)', () => {
    assert.deepEqual(CATALOGUE.map((f) => f.code), ['T15', 'T19', 'T20', 'T21', 'T22']);
    assert.equal(CATALOGUE.find((f) => f.code === 'T19')!.atteignable, false);
    assert.deepEqual(CATALOGUE.filter((f) => f.atteignable).map((f) => f.code), ['T15', 'T20', 'T21', 'T22']);
  });
  for (const f of CATALOGUE) {
    it(`${f.code} : fichier .md, code dans le CHECK de modeles_versions, listes fermées, clé de sortie d'un nœud du graphe`, () => {
      assert.ok(existsSync(new URL(fichierMessage(f.code), DOSSIER_MODELES)), fichierMessage(f.code));
      assert.match(f.code, new RegExp(FORMAT_CODE_MODELE_BASE));
      assert.ok(f.etapesEntree.length > 0 && f.etapesEntree.every((x) => (ETAPES_CONVERSATION as readonly string[]).includes(x)));
      assert.ok(f.intentions.length > 0 && f.intentions.every((x) => INTENTIONS.includes(x)));
      assert.ok(f.conditions.length > 0 && f.conditions.every((x) => (CONDITIONS as readonly string[]).includes(x)));
      assert.ok(f.conditions.includes('aucun_remboursement'), 'veto remboursement commun');
      for (const [nom, source] of Object.entries(f.variables)) assert.ok(SOURCES_VARIABLES.includes(source), `${nom} sans source`);
      if (f.porteNumeroLienOuPrenom || Object.keys(f.variables).some((v) => /numero|lien|prenom/.test(v)))
        assert.ok(f.conditions.includes('identite_confirmee') && f.conditions.includes('commande_ancree'));
      assert.deepEqual(f.operations, []);
      assert.ok(f.processusAttendu.length > 0 && f.processusAttendu.every((p) => (PROCESSUS_EQUIPE as readonly string[]).includes(p)));
      assert.ok(f.description.length > 10);
      const noeud = NOEUDS.find((n) => n.sorties.some((s) => s.route === f.routeChoisie && s.code === f.code && s.motif === f.motifChoisi && s.regle === f.regleChoisie));
      assert.ok(noeud !== undefined, `${f.code} : clé hors du graphe`);
      // Brouillons non validés par Brow.X : fermés par défaut (BROUILLONS_BROWX, double verrou avec la porte H8) ; T15 est un modèle ouvert du routeur.
      assert.equal(BROUILLONS_BROWX.includes(f.code as never), f.code !== 'T15');
    });
  }
});

const ENTREE = {
  expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
  fil: { etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null },
} as unknown as Entree;
const FAITS: FaitsReprise = {
  exceptionOrigine: 'intention_autre_sav_sans_flux', intention: 'autre_sav', numeroRetenu: null, numeroFaible: false, numerosStricts: 0, numerosNonAncres: 0,
  familles: [], signaux: [], sousType: null, citationPresente: false, objetDeReponse: false, commandeAvantMessage: false, remboursement: false,
  identiteConfirmee: null, vetosTexte: [], paysTiersListe: false,
};

// Commande #15432 de l'entrée avec un statut financier lu (undefined : non lu).
const payee = (statut: string | null | undefined) => (e: Entree): Entree =>
  ({ ...e, commandes: { '#15432': statut === undefined ? {} : { statutFinancier: statut } } }) as unknown as Entree;

describe('conditions : vrai, faux, non évaluable (faux)', () => {
  const vrais: Record<string, [Partial<FaitsReprise>, ((e: Entree) => Entree) | null]> = {
    aucun_numero: [{}, null], aucune_famille: [{}, null], aucun_signal: [{}, null], sans_sous_type: [{}, null], expediteur_authentifie: [{}, null],
    sans_reply_to_different: [{}, null], sans_citation: [{}, null], premier_message: [{}, null], aucune_commande_avant_message: [{}, null],
    historique_lu: [{}, null], aucun_remboursement: [{}, null], identite_confirmee: [{ identiteConfirmee: true }, null],
    commande_ancree: [{ numeroRetenu: '#15432' }, null], aucun_veto_texte: [{}, null], pays_tiers_liste: [{ paysTiersListe: true }, null],
    commande_payee: [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee('PAID')],
  };
  const faux: Record<string, [Partial<FaitsReprise>, ((e: Entree) => Entree) | null][]> = {
    aucun_numero: [[{ numeroRetenu: '#15432' }, null], [{ numeroFaible: true }, null], [{ numerosStricts: 1 }, null], [{ numerosNonAncres: 1 }, null]],
    aucune_famille: [[{ familles: ['sante'] }, null]],
    aucun_signal: [[{ signaux: ['autre_commande'] }, null]],
    sans_sous_type: [[{ sousType: 'colis_vide' }, null]],
    expediteur_authentifie: [[{}, (e) => ({ ...e, expediteur: { ...e.expediteur, authentifie: false } })]],
    sans_reply_to_different: [[{}, (e) => ({ ...e, expediteur: { ...e.expediteur, replyToDifferent: true } })]],
    sans_citation: [[{ citationPresente: true }, null]],
    premier_message: [[{ objetDeReponse: true }, null], [{}, (e) => ({ ...e, fil: { ...e.fil, messagesSortants: 1 } })], [{}, (e) => ({ ...e, fil: { ...e.fil, etat: 'AUTO' } })], [{}, (e) => ({ ...e, fil: { ...e.fil, modeleDejaEnvoye: 'T21' } })]],
    aucune_commande_avant_message: [[{ commandeAvantMessage: true }, null]],
    historique_lu: [[{}, (e) => ({ ...e, historiqueLu: false })]],
    aucun_remboursement: [[{ remboursement: true }, null]],
    identite_confirmee: [[{ identiteConfirmee: false }, null], [{ identiteConfirmee: null }, null]],
    commande_ancree: [[{ numeroRetenu: null }, null], [{ numeroRetenu: '#15432', numeroFaible: true }, null]],
    aucun_veto_texte: [[{ vetosTexte: ['chiffre'] }, null], [{ vetosTexte: undefined as unknown as string[] }, null]],
    pays_tiers_liste: [[{ paysTiersListe: false }, null], [{ paysTiersListe: undefined as unknown as boolean }, null]],
    // Lot D : autorisée, en attente, annulée avant encaissement ou non lue : faux ; payée mais commande non ancrée ou identité non confirmée : faux.
    commande_payee: [
      [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee('PENDING')], [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee('VOIDED')],
      [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee(null)], [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee(undefined)],
      [{ numeroRetenu: '#15432', identiteConfirmee: false }, payee('PAID')], [{ numeroRetenu: '#15432', numeroFaible: true, identiteConfirmee: true }, payee('PAID')],
      [{ numeroRetenu: '#15499', identiteConfirmee: true }, payee('PAID')],
    ],
  };
  it('chaque condition du catalogue a un prédicat, un cas vrai et au moins un cas faux', () => {
    assert.deepEqual(Object.keys(PREDICATS).sort(), [...CONDITIONS].sort());
    assert.deepEqual(Object.keys(vrais).sort(), [...CONDITIONS].sort());
    assert.deepEqual(Object.keys(faux).sort(), [...CONDITIONS].sort());
  });
  for (const c of CONDITIONS) {
    it(`${c}`, () => {
      const [f, m] = vrais[c]!;
      assert.equal(conditionVraie(c, m ? m(ENTREE) : ENTREE, { ...FAITS, ...f }), true, 'vrai');
      for (const [ff, mm] of faux[c]!) assert.equal(conditionVraie(c, mm ? mm(ENTREE) : ENTREE, { ...FAITS, ...ff }), false, `faux ${JSON.stringify(ff)}`);
      // Non évaluable : aucun fait, ou faits mal formés.
      assert.equal(conditionVraie(c, ENTREE, undefined), false);
      assert.equal(conditionVraie(c, {} as Entree, {} as FaitsReprise), false, 'faits vides');
    });
  }
});

describe('catalogue H10 : chaque modèle du registre est une fiche admissible ou nommée avec ce qui lui manque', () => {
  it('71 modèles : T19 à T22 au CATALOGUE, les 67 autres non admissibles, chacun avec au moins le manque de conditions ; aucun en double', async () => {
    const { MODELES_CATALOGUE } = await import('../catalogue-modeles.ts');
    const { FICHES_NON_ADMISSIBLES, MANQUE_CONDITIONS } = await import('./catalogue.ts');
    const admis = new Set<string>(CATALOGUE.map((f) => f.code));
    const non = new Map(FICHES_NON_ADMISSIBLES.map((f) => [f.code, f.manques]));
    assert.equal(FICHES_NON_ADMISSIBLES.length, 67);
    for (const m of MODELES_CATALOGUE) {
      assert.ok(admis.has(m.code) !== non.has(m.code), m.code);
      if (non.has(m.code)) assert.ok(non.get(m.code)!.includes(MANQUE_CONDITIONS), m.code);
    }
    // Une variable sans source est nommée (montant, n° de renvoi…) ; F6 et F7 : opération hors du moteur.
    const t = (nom: string) => non.get(MODELES_CATALOGUE.find((m) => m.nomRegistre === nom)!.code)!;
    assert.ok(t('PRODUIT_ENDOMMAGE_REMBOURSE').some((x) => x.includes('montant_rembourse')));
    assert.ok(non.get('F6')!.some((x) => x.startsWith('opération Futurlog')));
    assert.ok(t('RELANCE_PIECES').some((x) => x.includes('rang 2')));
    assert.ok(t('LIVRAISON_ZONE_OUI').some((x) => x.includes('noms_reconnus_zone_livree')));
    // Décision V-T85 (lot V, 2026-11-19) : une réponse retirée n'entre jamais au CATALOGUE du moteur, et son retrait est nommé dans ses manques.
    const { REPONSES_RETIREES } = await import('../valeurs.ts');
    assert.deepEqual(Object.keys(REPONSES_RETIREES), ['T85']);
    for (const c of Object.keys(REPONSES_RETIREES)) {
      assert.ok(!admis.has(c), c);
      assert.ok(non.get(c)!.some((x) => x.startsWith('retirée du choix du moteur')), c);
    }
    // Tranche 3b : prénom, n° de commande, n° sans « # » et lien de suivi ont une source ; pays de livraison et titre de produit n'en ont pas (suites).
    const sansSource = (code: string) => (non.get(code) ?? []).find((x) => x.startsWith('variables sans source')) ?? '';
    for (const [code] of non) assert.doesNotMatch(sansSource(code), /\b(prenom|numero_commande|order_number|lien_suivi)\b/, code);
    // Lot D : le pays de livraison a une source (countryCodeV2 lu, table fermée) ; le titre d'un produit reconnu dans le message n'en a pas (tranche 6).
    assert.doesNotMatch(sansSource(MODELES_CATALOGUE.find((m) => m.nomRegistre === 'DOUANE_A_CHARGE_DESTINATAIRE')!.code), /pays_livraison/);
    assert.match(sansSource(MODELES_CATALOGUE.find((m) => m.nomRegistre === 'PRODUIT_INDISPONIBLE')!.code), /nom_produit/);
    assert.match(sansSource('F7'), /adresse_livraison/);
  });
});
