// Fiche de feu vert du remboursement : règles pures (core/remboursement.ts). Données synthétiques seulement (n° fictifs).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { conclureRemboursement, constatRelecture, euros, FORMULES, incoherenceDe, MANQUES, montantPropose, montantsPourFiche, motifRefus, REGLES_REMBOURSEMENT, STATUTS_PAYES } from './remboursement.ts';
import type { EntreeRemboursement, FaitsRemboursement, LectureMontants } from './remboursement.ts';
import { ETATS_FICHE, ETATS_TENANT_LA_COMMANDE, REFUS_PLAFOND_DURABLES, REGLES_EXECUTABLES, apresAnnulation, cheminRemboursement, ficheDansLePerimetre, montantShopify, plafondRemboursement, remboursementPermis, versionApiPermise } from './remboursement.ts';

const commande = (p: Partial<NonNullable<FaitsRemboursement['commande']>> = {}): NonNullable<FaitsRemboursement['commande']> => ({
  annulee: false, remboursement: false, articleRembourse: false, etat: 40, colise: false, fulfillment: 'UNFULFILLED', ...p,
});
const faits = (p: Partial<FaitsRemboursement> = {}): FaitsRemboursement => ({
  texte: 'Bonjour, je voudrais être remboursée de ma commande.', numero: '#15432', voie1: true, commande: commande(), ...p,
});

describe('montant proposé (registre, e-mail 19)', () => {
  const tout = { totalPaye: 5000, portInitial: 590, produits: 4410, fraisRetourPays: 700, prixLigne: 1990, differencePrix: 450, ligneExpedition: 990, dejaRembourse: 0 };
  it('chaque règle applique sa formule du registre', () => {
    assert.deepEqual(montantPropose('annulation_avant_expedition', tout), { centimes: 5000, manques: [] });
    assert.deepEqual(montantPropose('perte_choix', tout), { centimes: 5000, manques: [] });
    assert.deepEqual(montantPropose('point_relais_trop_tard', tout), { centimes: 5000, manques: [] });
    assert.deepEqual(montantPropose('non_retire_revenu', tout), { centimes: 4410, manques: [] }, 'total moins le port initial');
    assert.deepEqual(montantPropose('retractation_refus', tout), { centimes: 3710, manques: [] }, 'produits moins frais de retour du pays');
    assert.deepEqual(montantPropose('erreur_produit_gardee', tout), { centimes: 450, manques: [] });
    assert.deepEqual(montantPropose('produit_endommage', tout), { centimes: 1990, manques: [] });
    assert.deepEqual(montantPropose('express_retard', tout), { centimes: 990, manques: [] });
    assert.deepEqual(montantPropose('sans_regle', tout), { centimes: null, manques: [] }, 'sans règle : la personne fixe le montant');
  });
  it('un montant non lu donne null et nomme chaque manque, déjà remboursé compris', () => {
    assert.deepEqual(montantPropose('non_retire_revenu', { totalPaye: 5000 }), { centimes: null, manques: ['port_initial', 'deja_rembourse'] });
    assert.deepEqual(montantPropose('annulation_avant_expedition', {}), { centimes: null, manques: ['total_paye', 'deja_rembourse'] });
    assert.deepEqual(montantPropose('annulation_avant_expedition', { totalPaye: 5000 }), { centimes: 5000, manques: ['deja_rembourse'] });
  });
  it('négatif ou au-delà du reste à rembourser : null', () => {
    assert.deepEqual(montantPropose('retractation_refus', { produits: 500, fraisRetourPays: 700, dejaRembourse: 0 }), { centimes: null, manques: ['total_paye', 'montant_negatif'] });
    assert.deepEqual(montantPropose('produit_endommage', { prixLigne: 5001, totalPaye: 5000, dejaRembourse: 0 }), { centimes: null, manques: ['depasse_le_reste'] });
  });
  it('déjà remboursé en partie : jamais un montant ferme, le manque le dit (revue argent P5)', () => {
    assert.deepEqual(montantPropose('non_retire_revenu', { totalPaye: 5000, portInitial: 590, dejaRembourse: 300 }), { centimes: null, manques: ['deja_rembourse_partiel'] });
    assert.deepEqual(montantPropose('produit_endommage', { prixLigne: 1990, totalPaye: 5000, dejaRembourse: 1 }), { centimes: null, manques: ['deja_rembourse_partiel'] });
  });
  it('règle qui ne lit pas le total : plafond non vérifié, le total payé est un manque (revue argent P4)', () => {
    assert.deepEqual(montantPropose('produit_endommage', { prixLigne: 9000, dejaRembourse: 0 }), { centimes: 9000, manques: ['total_paye'] });
    assert.deepEqual(montantPropose('express_retard', { ligneExpedition: 990, dejaRembourse: 0, totalPaye: 5000 }), { centimes: 990, manques: [] });
    assert.deepEqual(montantPropose('sans_regle', { dejaRembourse: 0 }), { centimes: null, manques: [] });
    assert.deepEqual(montantPropose('produit_endommage', { totalPaye: 5000, prixLigne: 5000, dejaRembourse: 0 }), { centimes: 5000, manques: [] }, 'borne incluse');
  });
  it('liste fermée : une formule par règle, rien d’autre', () => {
    assert.deepEqual(Object.keys(FORMULES).sort(), [...REGLES_REMBOURSEMENT].sort());
  });
});

describe('conclusion « un remboursement est dû »', () => {
  it('commande annulée avant tout colisage (états 1, 25, 6 sans colis) : annulation avant expédition', () => {
    for (const etat of [1, 25, 6]) {
      assert.deepEqual(conclureRemboursement(faits({ commande: commande({ annulee: true, etat }) })), { regle: 'annulation_avant_expedition', commande: '#15432' }, String(etat));
    }
  });
  it('annulée mais partiellement expédiée, déjà expédiée chez Futurlog ou colisée : jamais l’annulation (revue argent P2, P6)', () => {
    assert.deepEqual(conclureRemboursement(faits({ commande: commande({ annulee: true, etat: 1, fulfillment: 'PARTIALLY_FULFILLED' }) })), { regle: 'sans_regle', commande: '#15432' });
    for (const etat of [30, 40, 55, 60, 70, 90]) {
      assert.deepEqual(conclureRemboursement(faits({ commande: commande({ annulee: true, etat }) })), { regle: 'sans_regle', commande: '#15432' }, String(etat));
    }
    assert.deepEqual(conclureRemboursement(faits({ commande: commande({ annulee: true, etat: 25, colise: true }) })), { regle: 'sans_regle', commande: '#15432' });
  });
  it('annulée mais expédiée : pas l’annulation', () => {
    assert.deepEqual(conclureRemboursement(faits({ commande: commande({ annulee: true, fulfillment: 'FULFILLED' }) })), { regle: 'sans_regle', commande: '#15432' });
  });
  it('état 70 « Disponible au point de retrait » : jamais « non retiré, revenu » (aucune preuve du retour ni du choix lue ; revue argent P1)', () => {
    assert.deepEqual(conclureRemboursement(faits({ texte: 'Le point relais est trop loin, je veux être remboursée.', commande: commande({ etat: 70 }) })), { regle: 'sans_regle', commande: '#15432' });
    for (const etat of [1, 25, 30, 40, 55, 60, 70, 90]) {
      assert.notEqual(conclureRemboursement(faits({ commande: commande({ etat }) }))?.regle, 'non_retire_revenu', String(etat));
    }
  });
  it('question de suivi d’un remboursement : aucune fiche (règle « Où en est mon remboursement », T44 et T45)', () => {
    for (const texte of [
      'Où en est mon remboursement ? J’ai renvoyé le colis la semaine dernière.', 'Bonjour, quand serai-je remboursée ?', 'Quand vais-je être remboursé ?',
      'Je n’ai toujours pas été remboursée.', 'Avez-vous bien effectué le remboursement ?', 'Pouvez-vous me dire où en est le remboursement\u202f?',
      'J’attends toujours mon remboursement.', 'Je n’ai pas encore reçu mon remboursement.',
    ]) assert.equal(conclureRemboursement(faits({ texte })), null, texte);
  });
  it('refus explicite d’un remboursement : aucune fiche', () => {
    for (const texte of [
      'Je ne veux pas être remboursée, je veux mon colis.', 'Surtout pas de remboursement, renvoyez-moi le produit.', 'Je ne souhaite pas de remboursement.',
      'Pas besoin de me rembourser, envoyez le bon produit.', 'Je ne demande pas à être remboursée.',
    ]) assert.equal(conclureRemboursement(faits({ texte })), null, texte);
  });
  it('témoins : une vraie demande donne toujours une fiche', () => {
    for (const texte of [
      'Bonjour, je voudrais être remboursée de ma commande.', 'Je veux être remboursée, je ne veux pas attendre plus.', 'Remboursez-moi s’il vous plaît.',
      'Pouvez-vous me rembourser ?', 'Je souhaite un remboursement.', 'Où en est mon colis ? S’il est perdu, je veux être remboursée.',
      'Merci de procéder au remboursement.', 'Pouvez-vous effectuer le remboursement ?', 'Faites le remboursement s’il vous plaît.', 'Merci de valider mon remboursement.',
    ]) assert.deepEqual(conclureRemboursement(faits({ texte })), { regle: 'sans_regle', commande: '#15432' }, texte);
  });
  it('demande seule : fiche sans règle', () => {
    assert.deepEqual(conclureRemboursement(faits()), { regle: 'sans_regle', commande: '#15432' });
  });
  it('aucune demande de remboursement lue : rien', () => {
    assert.equal(conclureRemboursement(faits({ texte: 'Bonjour, où est mon colis ?' })), null);
  });
  it('demande étrangère lue par le lexique', () => {
    assert.deepEqual(conclureRemboursement(faits({ texte: 'Quiero la devolución del dinero.' })), { regle: 'sans_regle', commande: '#15432' });
  });
  it('sans commande, sans n° ou hors voie 1 : rien (toute promesse d’argent exige la voie 1)', () => {
    assert.equal(conclureRemboursement(faits({ commande: null })), null);
    assert.equal(conclureRemboursement(faits({ numero: null })), null);
    assert.equal(conclureRemboursement(faits({ voie1: false })), null);
  });
  it('déjà remboursée, en tout ou en partie : rien (une seconde demande va à l’équipe)', () => {
    assert.equal(conclureRemboursement(faits({ commande: commande({ remboursement: true }) })), null);
    assert.equal(conclureRemboursement(faits({ commande: commande({ articleRembourse: true }) })), null);
  });
});

describe('motif de refus et affichage', () => {
  it('motif nettoyé, borné de 3 à 500 caractères', () => {
    assert.equal(motifRefus('  déjà   fait  '), 'déjà fait');
    assert.equal(motifRefus('ab'), null);
    assert.equal(motifRefus('   '), null);
    assert.equal(motifRefus('x'.repeat(500)), 'x'.repeat(500));
    assert.equal(motifRefus('x'.repeat(501)), null);
  });
  it('euros', () => {
    assert.equal(euros(4410), '44,10 €');
    assert.equal(euros(5), '0,05 €');
    assert.equal(euros(0), '0,00 €');
  });
});

describe('isolement', () => {
  it('ni le routeur ni le moteur n’importent la fiche (hors de la version du routeur)', () => {
    for (const f of ['core/route.ts', 'core/moteur.ts', ...readdirSync(new URL('./route/', import.meta.url)).filter((x) => x.endsWith('.ts')).map((x) => `core/route/${x}`)]) {
      assert.doesNotMatch(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /remboursement\.ts'/, f);
    }
  });
});

// Lot D, REMBOURSEMENT-MONTANTS-LUS : une lecture des montants (connectors/shopify.ts montantsDeCommande) ne donne un montant ferme que si tout est lu et
// tient ensemble. Commande fictive : lignes 30,00 + 15,00, remise de commande 5,00, sous-total 40,00, port 4,90, total 44,90, TVA comprise.
const LUE: LectureMontants = {
  devise: 'EUR', devisePaiement: 'EUR', devisesLues: ['EUR', 'EUR'], taxesIncluses: true, statutFinancier: 'PAID', totalPaye: 4490, sousTotal: 4000, remises: 700, taxes: 748,
  dejaRembourse: 0, port: 490, remboursements: [], lignes: [{ total: 3000 }, { total: 1500 }],
};
describe('montants lus dans Shopify (lot D)', () => {
  it('lecture cohérente : total payé, produits, port, déjà remboursé ; annulation avant expédition : montant ferme = total payé', () => {
    assert.equal(incoherenceDe(LUE), null);
    const m = montantsPourFiche(LUE, 0);
    assert.deepEqual(m, { totalPaye: 4490, produits: 4000, portInitial: 490, dejaRembourse: 0 });
    assert.deepEqual(montantPropose('annulation_avant_expedition', m), { centimes: 4490, manques: [] });
    assert.deepEqual(montantPropose('non_retire_revenu', m), { centimes: 4000, manques: [] });
    // TVA hors prix : elle entre dans la somme.
    assert.equal(incoherenceDe({ ...LUE, taxesIncluses: false, taxes: 500, totalPaye: 4990 }), null);
  });
  const incoherentes: [string, Partial<LectureMontants>][] = [
    ['devise de la commande', { devise: 'CHF' }], ['devise d\'un montant', { devisesLues: ['EUR', 'CHF'] }], ['total non lu', { totalPaye: null }],
    ['sous-total non lu', { sousTotal: null }], ['remises non lues', { remises: null }], ['déjà remboursé non lu', { dejaRembourse: null }], ['port non lu (tronqué)', { port: null }],
    ['taxes : inclusion non lue', { taxesIncluses: null }], ['taxes hors prix non lues', { taxesIncluses: false, taxes: null }],
    ['somme au centime', { totalPaye: 4491 }], ['somme avec taxes hors prix', { taxesIncluses: false, taxes: 100 }], ['lignes tronquées', { lignes: null }],
    ['ligne illisible', { lignes: [{ total: 3000 }, { total: null }] }], ['lignes sous le sous-total', { lignes: [{ total: 3000 }, { total: 900 }] }],
    ['remise de commande au-delà des remises lues', { remises: 400 }], ['déjà remboursé au-delà du total', { dejaRembourse: 5000, remboursements: null }],
    ['somme des remboursements', { dejaRembourse: 1000, remboursements: [{ montant: 900 }] }], ['remboursement illisible', { dejaRembourse: 1000, remboursements: [{ montant: null }] }],
    ['montant négatif', { port: -10, totalPaye: 3990 }],
  ];
  for (const [nom, p] of incoherentes) {
    it(`incohérente : ${nom} ; aucun montant ferme, manque nommé, déjà remboursé lu gardé`, () => {
      assert.equal(incoherenceDe({ ...LUE, ...p }), 'montants_incoherents');
      const m = montantsPourFiche({ ...LUE, ...p }, 0);
      assert.equal(m.incoherence, 'montants_incoherents');
      const r = montantPropose('annulation_avant_expedition', m);
      assert.equal(r.centimes, null);
      assert.ok(r.manques.includes('montants_incoherents'));
    });
  }
  it('commande non payée (autorisée, en attente, annulée avant encaissement, non lu) : commande_non_payee ; remboursée en partie ou en totalité : payée', () => {
    for (const s of ['AUTHORIZED', 'PENDING', 'VOIDED', 'EXPIRED', 'PARTIALLY_PAID', null]) {
      assert.equal(incoherenceDe({ ...LUE, statutFinancier: s }), 'commande_non_payee', String(s));
      assert.deepEqual(montantPropose('annulation_avant_expedition', montantsPourFiche({ ...LUE, statutFinancier: s }, 0)), { centimes: null, manques: ['commande_non_payee'] });
    }
    assert.deepEqual([...STATUTS_PAYES], ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED']);
    assert.equal(incoherenceDe({ ...LUE, statutFinancier: 'PARTIALLY_REFUNDED', dejaRembourse: 1000, remboursements: [{ montant: 400 }, { montant: 600 }] }), null);
  });
  it('payée dans une autre devise que l\'euro, ou devise de paiement non lue : devise_paiement, aucun montant ferme (shopMoney reste en euros)', () => {
    for (const d of ['CHF', 'GBP', null]) {
      assert.equal(incoherenceDe({ ...LUE, devisePaiement: d }), 'devise_paiement', String(d));
      assert.deepEqual(montantPropose('annulation_avant_expedition', montantsPourFiche({ ...LUE, devisePaiement: d }, 0)), { centimes: null, manques: ['devise_paiement'] });
    }
  });
  it('déjà remboursé en partie, lecture cohérente : aucun montant ferme (deja_rembourse_partiel), la somme lue est gardée', () => {
    const m = montantsPourFiche({ ...LUE, statutFinancier: 'PARTIALLY_REFUNDED', dejaRembourse: 1000, remboursements: [{ montant: 1000 }] }, 0);
    assert.equal(m.dejaRembourse, 1000);
    assert.deepEqual(montantPropose('annulation_avant_expedition', m), { centimes: null, manques: ['deja_rembourse_partiel'] });
  });
  it('lecture absente : seul le déjà remboursé du routeur, chaque montant est un manque ; « à fixer par vous »', () => {
    assert.deepEqual(montantsPourFiche(null, 0), { dejaRembourse: 0 });
    assert.deepEqual(montantPropose('annulation_avant_expedition', montantsPourFiche(null, 0)), { centimes: null, manques: ['total_paye'] });
  });
  it('les trois manques nouveaux sont dans la liste fermée, au plus 14 (CHECK de la migration 0049)', () => {
    assert.ok(MANQUES.includes('montants_incoherents') && MANQUES.includes('commande_non_payee') && MANQUES.includes('devise_paiement'));
    assert.ok(MANQUES.length <= 14);
    const sql = readFileSync(new URL('../store/migrations/0049_fiches_remboursement_relecture.sql', import.meta.url), 'utf8');
    const derniere = sql.split('\n').filter((l) => l.startsWith('ALTER TABLE') && l.includes('fiches_remboursement_manques') && l.includes('ADD')).at(-1)!;
    assert.deepEqual([...derniere.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).filter((x) => x !== 'array'), [...MANQUES]);
  });
});

describe('relecture du déjà remboursé (lot D, REMBOURSEMENT-RELECTURE)', () => {
  it('« Je valide » : inchangé, ou fiche périmée si la somme relue diffère ; « Je l\'ai fait » : différence relue, ou rien remboursé', () => {
    assert.deepEqual(constatRelecture('valider', 0, 0), { constat: 'inchange' });
    assert.deepEqual(constatRelecture('valider', 0, 1250), { constat: 'perimee', relu: 1250 });
    assert.deepEqual(constatRelecture('valider', 1250, 0), { constat: 'perimee', relu: 0 });
    assert.deepEqual(constatRelecture('faite', 1000, 5490), { constat: 'difference', centimes: 4490 });
    assert.deepEqual(constatRelecture('faite', 1000, 1000), { constat: 'rien_rembourse' });
    assert.deepEqual(constatRelecture('faite', 1000, 900), { constat: 'rien_rembourse' });
  });
  it('lecture impossible ou somme gardée inconnue : non relu (le geste passe, l\'écran le dit)', () => {
    for (const [g, r] of [[null, 0], [0, null], [-1, 0], [0, 1.5]] as const) {
      assert.deepEqual(constatRelecture('valider', g, r), { constat: 'non_relu' });
      assert.deepEqual(constatRelecture('faite', g, r), { constat: 'non_relu' });
    }
  });
});

describe('H13 : remboursement par le service (refundCreate), règles pures', () => {
  it('montant envoyé : chaîne décimale sans devise ; centimes nuls, négatifs ou non entiers : lève', () => {
    assert.equal(montantShopify(1250), '12.50');
    assert.equal(montantShopify(5), '0.05');
    assert.equal(montantShopify(100000), '1000.00');
    for (const c of [0, -1, 1.5, Number.NaN]) assert.throws(() => montantShopify(c), /centimes/, String(c));
  });
  it('version d\'API : 2026-01 et après ; antérieure ou illisible : aucun appel', () => {
    for (const v of ['2026-01', '2026-04', '2027-01']) assert.equal(versionApiPermise(v), true, v);
    for (const v of ['2025-10', '2026-13', '2026-1', 'unstable', '', null]) assert.equal(versionApiPermise(v), false, String(v));
  });
  it('après l\'annulation : paiement libéré (VOIDED) = aucune fiche ; payé = fiche ; le reste à l\'équipe', () => {
    assert.equal(apresAnnulation('VOIDED'), 'paiement_libere');
    assert.equal(apresAnnulation('PAID'), 'fiche');
    for (const s of ['AUTHORIZED', 'PARTIALLY_REFUNDED', 'PENDING', null]) assert.equal(apresAnnulation(s), 'equipe', String(s));
  });
  // Réécrit le 2026-11-23 (PD-REMBOURSEMENT-AUTO, H13) : le produit endommagé est exécutable (montant calculé par le code, core/remboursement-ligne.test.ts).
  it('états : en cours et ambigu tiennent la commande ; annulation avant expédition et produit endommagé sont exécutables', () => {
    assert.ok(ETATS_FICHE.includes('rembourse_en_cours') && ETATS_FICHE.includes('ambigu'));
    assert.deepEqual([...ETATS_TENANT_LA_COMMANDE], ['a_valider', 'a_faire_shopify', 'rembourse_en_cours', 'ambigu']);
    assert.deepEqual([...REGLES_EXECUTABLES], ['annulation_avant_expedition', 'produit_endommage']);
  });

  const OK: EntreeRemboursement = {
    position: 'auto', perimetre: 'annulations_du_service', preuve: true, versionApi: '2026-01', clicDonne: false,
    fiche: { regle: 'annulation_avant_expedition', etat: 'a_valider', montantProposeCentimes: 2990, manques: [], dejaRembourseCentimes: 0, gesteId: 7, gesteFait: true },
    relu: { annulee: true, statutFinancier: 'PAID', remboursable: true, devisePaiement: 'EUR', dejaRembourseCentimes: 0, suggereCentimes: 2990,
      transactions: [{ gateway: 'shopify_payments', parentId: 'gid://shopify/OrderTransaction/1', maxCentimes: 2990 }] },
    plafonds: { parRemboursementCentimes: 5000, parJourCentimes: 10000 }, sommeDuJourCentimes: 0,
  };
  const code = (p: { [K in keyof EntreeRemboursement]?: EntreeRemboursement[K] extends object ? Partial<EntreeRemboursement[K]> : EntreeRemboursement[K] }) => {
    const r = remboursementPermis({ ...OK, ...p, fiche: { ...OK.fiche, ...p.fiche }, relu: { ...OK.relu, ...p.relu }, plafonds: { ...OK.plafonds, ...p.plafonds } } as EntreeRemboursement);
    return r.permis ? 'permis' : r.code;
  };
  it('cas nominal automatique : permis, montant, passerelle et transaction parente rendus', () => {
    assert.deepEqual(remboursementPermis(OK), { permis: true, centimes: 2990, gateway: 'shopify_payments', parentId: 'gid://shopify/OrderTransaction/1' });
  });
  it('production actuelle (position par défaut à confirmer, aucune preuve, aucun plafond) : sans clic jamais permis ; premier clic vaut preuve (Simon, 2026-11-23)', () => {
    assert.equal(code({ position: 'confirme', preuve: false, clicDonne: false, plafonds: { parRemboursementCentimes: null, parJourCentimes: null } }), 'sans_preuve');
    assert.equal(code({ position: 'auto', preuve: false, plafonds: { parRemboursementCentimes: null, parJourCentimes: null } }), 'sans_preuve');
    assert.equal(code({ position: 'auto', preuve: false, clicDonne: true }), 'sans_preuve', 'automatique : la preuve reste exigée, même cliquée');
    // « Je valide » cliqué, preuve absente : le clic fait l'appel ; les autres gardes restent (version d'API, périmètre, relecture).
    assert.equal(code({ position: 'confirme', preuve: false, clicDonne: true, plafonds: { parRemboursementCentimes: null, parJourCentimes: null } }), 'permis');
    assert.equal(code({ position: 'confirme', preuve: false, clicDonne: true, versionApi: null }), 'version_api');
    assert.equal(code({ position: 'confirme', preuve: false, clicDonne: true, fiche: { gesteId: null } }), 'hors_annulation_du_service');
    assert.equal(code({ position: 'confirme', preuve: false, clicDonne: true, relu: { suggereCentimes: 1 } }), 'montant_change');
    assert.equal(code({ position: 'coupe' }), 'position_coupee');
  });
  it('réglages et fiche : chaque refus nommé', () => {
    assert.equal(code({ versionApi: '2025-10' }), 'version_api');
    assert.equal(code({ versionApi: null }), 'version_api');
    for (const etat of ['faite', 'refusee', 'sans_objet', 'rembourse_en_cours', 'ambigu'] as const) assert.equal(code({ fiche: { etat } }), 'etat_fiche', etat);
    assert.equal(code({ fiche: { regle: 'perte_choix' } }), 'regle_non_executable');
    assert.equal(code({ fiche: { montantProposeCentimes: null } }), 'montant_absent');
    assert.equal(code({ fiche: { montantProposeCentimes: 0 } }), 'montant_absent');
    assert.equal(code({ fiche: { manques: ['produits'] } }), 'montant_absent');
    assert.equal(code({ fiche: { gesteId: null } }), 'hors_annulation_du_service');
    assert.equal(code({ fiche: { gesteFait: false } }), 'hors_annulation_du_service');
    // Périmètre réglé (H13, `remboursement_perimetre`) : par défaut, le service ne rembourse que les annulations qu'il a faites, sur les deux chemins.
    assert.equal(code({ position: 'confirme', clicDonne: true, fiche: { gesteId: null } }), 'hors_annulation_du_service', 'à confirmer aussi : défaut étroit');
    assert.equal(code({ position: 'confirme', clicDonne: true, fiche: { gesteFait: false } }), 'permis', 'à confirmer, annulation liée pas encore relue faite : comme avant');
  });
  it('H13, périmètre réglé : valeur large = toute fiche dont la règle donne un montant, sur les deux chemins ; le reste ne bouge pas', () => {
    assert.equal(ficheDansLePerimetre('annulations_du_service', { gesteId: 7 }), true);
    assert.equal(ficheDansLePerimetre('annulations_du_service', { gesteId: null }), false);
    assert.equal(ficheDansLePerimetre('fiches_a_montant', { gesteId: null }), true);
    const large = { perimetre: 'fiches_a_montant' as const };
    assert.equal(code({ ...large, fiche: { gesteId: null, gesteFait: false } }), 'permis', 'automatique, fiche sans annulation du service');
    assert.equal(code({ ...large, position: 'confirme', clicDonne: true, fiche: { gesteId: null, gesteFait: false } }), 'permis');
    assert.equal(code({ ...large, position: 'confirme', fiche: { gesteId: null } }), 'clic_manquant');
    assert.equal(code({ ...large, fiche: { gesteFait: false } }), 'hors_annulation_du_service', 'automatique : une annulation liée en cours attend toujours');
    // Tous les autres invariants restent : règle exécutable, montant ferme, relecture, plafonds.
    assert.equal(code({ ...large, fiche: { gesteId: null, regle: 'perte_choix' } }), 'regle_non_executable');
    assert.equal(code({ ...large, fiche: { gesteId: null, montantProposeCentimes: null } }), 'montant_absent');
    assert.equal(code({ ...large, fiche: { gesteId: null }, relu: { annulee: false } }), 'non_annulee');
    assert.equal(code({ ...large, fiche: { gesteId: null }, relu: { suggereCentimes: 2989 } }), 'montant_change');
    assert.equal(code({ ...large, fiche: { gesteId: null }, plafonds: { parJourCentimes: null } }), 'plafond_vide');
    assert.equal(code({ ...large, fiche: { gesteId: null }, sommeDuJourCentimes: 7011 }), 'plafond_atteint');
  });
  it('faits relus juste avant l\'appel : chaque écart arrête', () => {
    assert.equal(code({ relu: { annulee: false } }), 'non_annulee');
    assert.equal(code({ relu: { statutFinancier: 'PARTIALLY_REFUNDED' } }), 'non_payee');
    assert.equal(code({ relu: { remboursable: false } }), 'non_remboursable');
    assert.equal(code({ relu: { devisePaiement: 'USD' } }), 'devise');
    assert.equal(code({ relu: { dejaRembourseCentimes: 100 } }), 'deja_rembourse');
    assert.equal(code({ fiche: { dejaRembourseCentimes: null } }), 'deja_rembourse');
    assert.equal(code({ relu: { suggereCentimes: 2989 } }), 'montant_change');
    assert.equal(code({ relu: { transactions: [] } }), 'plusieurs_paiements');
    const t = OK.relu.transactions[0]!;
    assert.equal(code({ relu: { transactions: [t, t] } }), 'plusieurs_paiements');
    assert.equal(code({ relu: { transactions: [{ ...t, gateway: null }] } }), 'plusieurs_paiements');
    assert.equal(code({ relu: { transactions: [{ ...t, maxCentimes: 2989 }] } }), 'plusieurs_paiements');
  });
  it('plafonds (automatique seulement) : vide = jamais l\'infini ; unité et jour, la somme du jour comptant le montant', () => {
    assert.equal(code({ plafonds: { parRemboursementCentimes: null } }), 'plafond_vide');
    assert.equal(code({ plafonds: { parJourCentimes: null } }), 'plafond_vide');
    // Vérification de H13 (constat 1) : un montant au-dessus du plafond par remboursement, ou du plafond du jour à lui seul, ne passera jamais seul
    // (durable) ; seule la somme du jour qui déborde est passagère (demain, elle repart de zéro).
    assert.equal(code({ plafonds: { parRemboursementCentimes: 2989 } }), 'plafond_depasse');
    assert.equal(code({ plafonds: { parJourCentimes: 2989 } }), 'plafond_depasse');
    assert.equal(code({ plafonds: { parRemboursementCentimes: 2990 } }), 'permis');
    assert.equal(code({ sommeDuJourCentimes: 7011 }), 'plafond_atteint');
    assert.deepEqual([...REFUS_PLAFOND_DURABLES].sort(), ['plafond_depasse', 'plafond_vide']);
    assert.equal(plafondRemboursement(2990, { parRemboursementCentimes: 5000, parJourCentimes: 2990 }, 0), null);
    assert.equal(plafondRemboursement(2990, { parRemboursementCentimes: 5000, parJourCentimes: 2990 }, 1), 'plafond_atteint');
    assert.equal(plafondRemboursement(2990, { parRemboursementCentimes: null, parJourCentimes: 2990 }, 0), 'plafond_vide');
    assert.equal(code({ sommeDuJourCentimes: 7010 }), 'permis');
    assert.equal(code({ position: 'confirme', clicDonne: true, plafonds: { parRemboursementCentimes: null, parJourCentimes: null } }), 'permis', 'à confirmer : la personne décide, pas de plafond');
  });
  it('« sans plafond » (décision du 2026-12-01, points 15 et 23) : valeur explicite, jamais le vide ; chaque côté se lit seul', () => {
    const SANS = { parRemboursementCentimes: 'sans_plafond', parJourCentimes: 'sans_plafond' } as const;
    // Permis : aucun côté ne limite, même un montant très au-dessus des plafonds de référence et une somme du jour déjà haute.
    assert.equal(code({ plafonds: SANS }), 'permis');
    assert.equal(code({ plafonds: SANS, sommeDuJourCentimes: 99_999_999 }), 'permis');
    assert.equal(plafondRemboursement(9_999_999, SANS, 5_000_000), null);
    // Vide reste coupé, même quand l'autre côté est sans plafond (sécurité inchangée) ; un nombre garde son comportement.
    assert.equal(code({ plafonds: { parRemboursementCentimes: 'sans_plafond', parJourCentimes: null } }), 'plafond_vide');
    assert.equal(code({ plafonds: { parRemboursementCentimes: null, parJourCentimes: 'sans_plafond' } }), 'plafond_vide');
    assert.equal(code({ plafonds: { parRemboursementCentimes: 'sans_plafond', parJourCentimes: 2989 } }), 'plafond_depasse');
    assert.equal(code({ plafonds: { parRemboursementCentimes: 2989, parJourCentimes: 'sans_plafond' } }), 'plafond_depasse');
    assert.equal(code({ plafonds: { parRemboursementCentimes: 'sans_plafond', parJourCentimes: 10000 }, sommeDuJourCentimes: 7011 }), 'plafond_atteint');
    assert.equal(code({ plafonds: { parRemboursementCentimes: 5000, parJourCentimes: 'sans_plafond' }, sommeDuJourCentimes: 7011 }), 'permis');
    // Le reste des gardes tient : sans plafond n'ouvre ni la position coupée, ni la preuve, ni la relecture du montant.
    assert.equal(code({ plafonds: SANS, position: 'coupe' }), 'position_coupee');
    assert.equal(code({ plafonds: SANS, preuve: false }), 'sans_preuve');
    assert.equal(code({ plafonds: SANS, relu: { suggereCentimes: 3000 } }), 'montant_change');
  });
});

describe('vérification de H13 (constat 2) : chemin du remboursement, partagé par l’exécuteur et la fiche', () => {
  const P = { arret: false, envoiManuelActif: true, envoiActif: true, modePassage: 'envoi' as const, disjoncteurOuvert: false };
  it('automatique : une fiche cliquée passe par « à confirmer » si cette porte est ouverte, sinon garde la porte automatique (le clic ne referme rien)', () => {
    assert.deepEqual(cheminRemboursement('auto', true, P), { ouverte: true, position: 'confirme' });
    assert.deepEqual(cheminRemboursement('auto', true, { ...P, envoiManuelActif: false }), { ouverte: true, position: 'auto' });
    assert.deepEqual(cheminRemboursement('auto', false, P), { ouverte: true, position: 'auto' });
    assert.deepEqual(cheminRemboursement('auto', true, { ...P, envoiManuelActif: false, modePassage: 'ombre' }), { ouverte: false, motif: 'mode_passage' });
  });
  it('confirmé, coupé, arrêt : comme avant', () => {
    assert.deepEqual(cheminRemboursement('confirme', true, P), { ouverte: true, position: 'confirme' });
    assert.deepEqual(cheminRemboursement('confirme', false, P), { ouverte: false, motif: 'texte_non_vu' });
    assert.deepEqual(cheminRemboursement('confirme', true, { ...P, envoiManuelActif: false }), { ouverte: false, motif: 'envoi_manuel_coupe' });
    assert.deepEqual(cheminRemboursement('coupe', true, P), { ouverte: false, motif: 'position_coupee' });
    assert.deepEqual(cheminRemboursement(null, true, P), { ouverte: false, motif: 'position_coupee' });
    assert.deepEqual(cheminRemboursement('auto', true, { ...P, arret: true }), { ouverte: false, motif: 'arret' });
  });
});
