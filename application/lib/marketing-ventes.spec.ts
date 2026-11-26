// Ventes attribuées et réponses d'une campagne, en mots (lot M3) : mode affiché, taux, chiffre, mention « J'observe », marques des pages de l'équipe.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MENTION_OMBRE, ligneVentes, marqueReponse, phraseReponses, regleAttribution } from './marketing-ventes.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

const fines = (s: string | null) => s?.replace(/[  ]/g, ' ') ?? null;

describe('ventes attribuées d\'une campagne', () => {
  it('envois réels : les ventes réelles seules, taux sur les envoyés, jamais additionnées à l\'ombre', () => {
    const l = ligneVentes({ reel: { commandes: 3, centimes: 12_350, sansMontant: 0, devise: 'EUR' }, ombre: { commandes: 9, centimes: 99_900, sansMontant: 0, devise: 'EUR' } }, { envoye: 40, simule: 5 });
    assert.equal(l?.mode, 'reel');
    assert.equal(l?.commandes, 3);
    assert.equal(l?.destinataires, 40);
    assert.equal(fines(l!.chiffre), '124 €');
    assert.equal(fines(l!.taux), '7,5 %');
  });
  it('simulations seules : le mode « J\'observe », taux sur les simulés', () => {
    const l = ligneVentes({ ombre: { commandes: 1, centimes: 4_000, sansMontant: 0, devise: 'EUR' } }, { simule: 8 });
    assert.equal(l?.mode, 'ombre');
    assert.equal(fines(l!.taux), '12,5 %');
    assert.match(MENTION_OMBRE, /aucun e-mail n’est parti/);
    assert.match(MENTION_OMBRE, /auraient été attribuées/);
  });
  it('rien d\'envoyé ni de simulé : aucune ligne ; envoyés sans vente : 0 et 0 %', () => {
    assert.equal(ligneVentes(undefined, { en_attente: 4 }), null);
    const l = ligneVentes(undefined, { envoye: 4 });
    assert.equal(l?.commandes, 0);
    assert.equal(fines(l!.chiffre), '0 €');
    assert.equal(fines(l!.taux), '0,0 %');
  });
  it('toutes les commandes sans montant lisible : le chiffre est absent, jamais 0', () => {
    assert.equal(ligneVentes({ reel: { commandes: 2, centimes: 0, sansMontant: 2, devise: null } }, { envoye: 10 })?.chiffre, null);
  });
  it('la règle dit la fenêtre réglée, le dernier envoi, les exclusions, le montant et « à confirmer »', () => {
    const r = regleAttribution(7);
    for (const m of [/dans les 7 jours/, /dernière reçue/, /annulée ou entièrement remboursée/, /moins les remboursements/, /à confirmer par Brow\.X/]) assert.match(r, m);
    assert.match(regleAttribution(1), /dans les 24 heures qui suivent/);
  });
});

describe('réponses et marques', () => {
  it('compte des réponses', () => {
    assert.equal(phraseReponses(undefined), 'Aucune réponse reçue dans la boîte du SAV.');
    assert.equal(phraseReponses({ clientes: 2, messages: 3, desinscriptions: 1 }), '2 clientes ont répondu (3 messages). 1 désinscrite par sa réponse.');
  });
  it('marque des pages de l\'équipe : l\'intitulé, la désinscription, aucun mot interdit (« campagne » compris)', () => {
    const m = marqueReponse({ intitule: 'Nouveautés de l’hiver', desinscription: true });
    assert.equal(m, 'Réponse à l’e-mail marketing « Nouveautés de l’hiver » : désinscrite des e-mails marketing à sa demande');
    assert.deepEqual(trouverMotsInterdits(m), []);
    assert.deepEqual(trouverMotsInterdits(marqueReponse({ intitule: 'Soldes', desinscription: false })), []);
  });
});
