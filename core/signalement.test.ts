// Signalements (Simon, 2026-11-24) : lecture (core/route/lexiques.ts signalementLu) et effet sur la sortie (core/signalement.ts traiterSignalement).
// Le parcours de bout en bout est prouvé dans jobs/ombre-humain.test.ts (« signalements, 2026-11-24 »).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { signalementLu } from './route/lexiques.ts';
import { accuseSeulOmbre, traiterSignalement } from './signalement.ts';
import type { Entree, Sortie } from './route/types.ts';

describe('signalementLu', () => {
  it('lit les quatre signalements, dans l\'ordre paiement contesté, menace, montant, plainte', () => {
    // FACTURE-MONTANT-1126 : une simple demande de facture qui cite un montant n'est pas un signalement.
    assert.equal(signalementLu('Bonjour, j\'ai payé 89 € hier, pouvez-vous m\'envoyer la facture ?'), null);
    assert.equal(signalementLu('Ma facture indique 89 € au lieu de 59 €.'), 'montant');
    assert.equal(signalementLu('Facture de 89 € : j\'ai été prélevée deux fois.'), 'montant');
    assert.equal(signalementLu('Ma commande de 89 € n\'est pas arrivée.'), 'montant');
    // LIVRAISON-MONTANT-1201 : montants de la commande et de la livraison choisie, sans mot de paiement : plainte de livraison, pas un paiement à contrôler.
    assert.equal(signalementLu('J\'ai passé commande pour plus de 200 € de produits et j\'ai sélectionné une livraison express à 35 € ! Elle n\'est jamais arrivée en express, c\'est inadmissible.'), 'plainte');
    assert.equal(signalementLu('Livraison express à 35 € : je suis déçue du délai.'), null);
    assert.equal(signalementLu('J\'ai payé la livraison express 35 € et vous m\'avez prélevé deux fois.'), 'montant');
    assert.equal(signalementLu('Livraison à 35 € trop chère, remboursez-moi.'), 'montant');
    assert.equal(signalementLu('Je conteste le paiement de ma commande.'), 'paiement_conteste');
    assert.equal(signalementLu('Je vais faire opposition auprès de ma banque.'), 'paiement_conteste');
    assert.equal(signalementLu('Sinon je laisse un avis négatif sur Trustpilot.'), 'menace');
    assert.equal(signalementLu('Mon avocat est prévenu.'), 'menace');
    assert.equal(signalementLu('Je vais saisir l\'association de consommateurs.'), 'menace');
    assert.equal(signalementLu('J\'ai payé 89 € et rien reçu.'), 'montant');
    assert.equal(signalementLu('J\'ai été prélevée deux fois.'), 'montant');
    assert.equal(signalementLu('C\'est inadmissible, je suis très mécontente.'), 'plainte');
    assert.equal(signalementLu('J\'ai payé 89 €, c\'est inadmissible.'), 'montant', 'le montant prime sur la plainte');
  });
  it('rien pour un message ordinaire, « litige avec le transporteur », un ingrédient « avocat » ou « que choisir »', () => {
    assert.equal(signalementLu('Bonjour, où est mon colis ?'), null);
    assert.equal(signalementLu('Il y a un litige avec le transporteur.'), null);
    assert.equal(signalementLu('La crème à l\'avocat est-elle disponible ?'), null);
    assert.equal(signalementLu('Que choisir entre les deux kits ?'), null);
  });
});

describe('traiterSignalement', () => {
  const sortie = (p: Partial<Sortie> & { signalement?: string; fusion?: unknown }): Sortie => ({
    route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T11', urgente: false, actions: [], envoiAuPlusTot: null, ...p,
    diagnostic: { ...(p.signalement === undefined ? {} : { signalement: p.signalement }), ...(p.fusion === undefined ? {} : { fusion: p.fusion }) },
  }) as unknown as Sortie;
  const entree = (envoyes: string[]): Entree => ({ historiqueEnvois: envoyes.map((modele) => ({ modele })), fil: { modeleDejaEnvoye: null }, A: { intention: 'suivi_colis' }, B: null }) as unknown as Entree;
  const jouer = (s: Sortie, e: Entree | null) => { const c: string[] = []; return { r: traiterSignalement(s, e, (k) => c.push(k)), c }; };

  it('sans signalement : sortie inchangée, rien compté', () => {
    const s = sortie({});
    const { r, c } = jouer(s, entree([]));
    assert.equal(r, s);
    assert.deepEqual(c, []);
  });
  it('réponse de fond : accusé fusionné en tête, urgent, route du jour exception, code de fond gardé', () => {
    const { r, c } = jouer(sortie({ signalement: 'plainte' }), entree([]));
    assert.deepEqual([r.route, r.routeAujourdhui, r.codeMessage, r.urgente], ['modele_brow_x', 'exception', 'T11', true]);
    assert.deepEqual(r.diagnostic.fusion, { codes: ['T140', 'T11'], intentions: ['suivi_colis', 'suivi_colis'] });
    assert.deepEqual(c, ['signalement_plainte', 'signalement_accuse_fusionne']);
  });
  it('accusé déjà envoyé dans le dossier : jamais deux fois, pas de fusion, toujours urgent', () => {
    const { r, c } = jouer(sortie({ signalement: 'plainte' }), entree(['T140']));
    assert.equal(r.diagnostic.fusion, undefined);
    assert.equal(r.urgente, true);
    assert.deepEqual(c, ['signalement_plainte', 'signalement_accuse_deja_envoye']);
  });
  // Menace seule (Simon, 2026-12-01 soir, point 19) : la demande de fond est traitée normalement, ni urgence ni route du jour forcées ; l'accusé T141 reste fusionné.
  it('menace seule : route du jour de la demande de fond gardée, pas d\'urgence forcée, accusé T141 fusionné', () => {
    const { r, c } = jouer(sortie({ signalement: 'menace' }), entree([]));
    assert.deepEqual([r.route, r.routeAujourdhui, r.codeMessage, r.urgente], ['modele_brow_x', 'modele_brow_x', 'T11', false]);
    assert.deepEqual(r.diagnostic.fusion, { codes: ['T141', 'T11'], intentions: ['suivi_colis', 'suivi_colis'] });
    assert.deepEqual(c, ['signalement_menace', 'signalement_accuse_fusionne']);
  });
  it('menace seule : une urgence née d\'une autre raison est gardée, une exception née d\'une autre raison y reste, accusé déjà parti : jamais deux fois', () => {
    assert.equal(jouer(sortie({ signalement: 'menace', urgente: true }), entree([])).r.urgente, true);
    const exc = jouer(sortie({ signalement: 'menace', route: 'exception', routeAujourdhui: 'exception', codeMessage: null }), entree([]));
    assert.deepEqual([exc.r.route, exc.r.routeAujourdhui, exc.r.urgente], ['exception', 'exception', false]);
    const deja = jouer(sortie({ signalement: 'menace' }), entree(['T141']));
    assert.equal(deja.r.diagnostic.fusion, undefined);
    assert.deepEqual(deja.c, ['signalement_menace', 'signalement_accuse_deja_envoye']);
  });
  it('les trois autres signalements gardent urgence et route du jour exception (plainte, paiement contesté, montant)', () => {
    for (const signalement of ['plainte', 'paiement_conteste', 'montant']) {
      const { r } = jouer(sortie({ signalement }), entree([]));
      assert.deepEqual([r.routeAujourdhui, r.urgente], ['exception', true], signalement);
    }
  });
  it('fusion déjà posée (deux demandes) : gardée, comptée pleine', () => {
    const fusion = { codes: ['T11', 'T21'], intentions: ['suivi_colis', 'question_produit'] };
    const { r, c } = jouer(sortie({ signalement: 'montant', fusion }), entree([]));
    assert.deepEqual(r.diagnostic.fusion, fusion);
    assert.deepEqual(c, ['signalement_montant', 'signalement_accuse_fusion_pleine']);
  });
  it('l\'accusé choisi seul (recours) : aucune fusion ; exception sans code : urgent, compté sans réponse', () => {
    const seul = jouer(sortie({ signalement: 'paiement_conteste', codeMessage: 'T142' as never }), entree([]));
    assert.equal(seul.r.diagnostic.fusion, undefined);
    assert.deepEqual(seul.c, ['signalement_paiement_conteste', 'signalement_accuse_seul']);
    const exc = jouer(sortie({ signalement: 'plainte', route: 'exception', routeAujourdhui: 'exception', codeMessage: null }), entree([]));
    assert.deepEqual([exc.r.urgente, exc.r.routeAujourdhui, exc.r.diagnostic.fusion], [true, 'exception', undefined]);
    assert.deepEqual(exc.c, ['signalement_plainte', 'signalement_sans_reponse_exception']);
  });
});

// VOIEC-SECONDE-1124 : accusé seul d'une exception signalée, en ombre seulement (jobs/ombre-humain.ts ; parcours dans jobs/ombre-humain.test.ts).
describe('accuseSeulOmbre', () => {
  const exc = (signalement?: string, route = 'exception') => ({ route, routeAujourdhui: 'exception', codeMessage: null, urgente: true, actions: [],
    diagnostic: signalement === undefined ? {} : { signalement } }) as unknown as Sortie;
  const entree = (p: { envoyes?: string[]; dossier?: boolean; authentifie?: boolean; replyTo?: boolean } = {}): Entree => ({
    historiqueEnvois: (p.envoyes ?? []).map((modele) => ({ modele })),
    fil: { modeleDejaEnvoye: null, dossier: p.dossier ? { id: 1 } : null, dossierDejaTicket: false, numeroDossier: null },
    expediteur: { authentifie: p.authentifie ?? true, replyToDifferent: p.replyTo ?? false },
  }) as unknown as Entree;
  it('rend l\'accusé du signalement : T140 plainte, T141 menace, T142 paiement contesté, T143 montant', () => {
    assert.deepEqual(['plainte', 'menace', 'paiement_conteste', 'montant'].map((s) => accuseSeulOmbre(exc(s), entree(), null)), ['T140', 'T141', 'T142', 'T143']);
  });
  it('jamais : sans signalement, hors exception, exclusion dure, dossier Futurlog ouvert, non authentifié, Reply-To différent, accusé déjà parti', () => {
    assert.equal(accuseSeulOmbre(exc(), entree(), null), null);
    assert.equal(accuseSeulOmbre(exc('plainte', 'modele_brow_x'), entree(), null), null);
    for (const dure of ['sante', 'consigne_ia', 'texte_masque', 'pieces_rattachees', 'automate', 'rebond', 'notre_adresse', 'non_authentifie']) {
      assert.equal(accuseSeulOmbre(exc('plainte'), entree(), dure), null, dure);
    }
    assert.equal(accuseSeulOmbre(exc('plainte'), entree({ dossier: true }), null), null);
    assert.equal(accuseSeulOmbre(exc('plainte'), entree({ authentifie: false }), null), null);
    assert.equal(accuseSeulOmbre(exc('plainte'), entree({ replyTo: true }), null), null);
    assert.equal(accuseSeulOmbre(exc('menace'), entree({ envoyes: ['T141'] }), null), null);
    assert.equal(accuseSeulOmbre(exc('plainte'), null, null), null);
  });
});
