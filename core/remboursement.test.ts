// Fiche de feu vert du remboursement : règles pures (core/remboursement.ts). Données synthétiques seulement (n° fictifs).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { conclureRemboursement, euros, FORMULES, montantPropose, motifRefus, REGLES_REMBOURSEMENT } from './remboursement.ts';
import type { FaitsRemboursement } from './remboursement.ts';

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
