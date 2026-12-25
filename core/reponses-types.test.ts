// REPONSES-TYPES-1223 (2026-12-23) : T190 à T194, réponses types sans chemin automatique ; lues par la voie C comme modèles proches.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CODES_NOUVEAUX, MODELES_CATALOGUE } from './catalogue-modeles.ts';
import { RELANCE_DE } from './conversation.ts';
import { indexerModeles, MODELES_ACTION_FAITE, modelesProches } from './modeles-proches.ts';
import { CODES_MODELE, estCodeNouveau, estCodeTicket, fichierDuModele, lireMd } from './modeles.ts';
import { CATALOGUE, FICHES_NON_ADMISSIBLES } from './route/catalogue.ts';
import { GRAPHE } from './route/graphe.ts';
import { MESSAGES_ATTENTE, MODELES } from './route/types.ts';

const NEUFS = ['T190', 'T191', 'T192', 'T193', 'T194'];

describe('REPONSES-TYPES-1223 : aucun chemin automatique', () => {
  it('ni message du routeur, ni fiche du moteur, ni nœud du graphe, ni relance, ni réponse d’attente du service', () => {
    const graphe = JSON.stringify(GRAPHE);
    const relances = [...Object.keys(RELANCE_DE), ...Object.values(RELANCE_DE)];
    const nonAdmissibles = new Set(FICHES_NON_ADMISSIBLES.map((f) => f.code));
    for (const c of [...NEUFS, ...MODELES_ACTION_FAITE]) {
      assert.ok((CODES_NOUVEAUX as readonly string[]).includes(c) && estCodeNouveau(c), c);
      assert.ok(!Object.hasOwn(MODELES, c), c);
      assert.ok(!CATALOGUE.some((f) => f.code === c), c);
      assert.ok(nonAdmissibles.has(c), c);
      assert.ok(!graphe.includes(`"${c}"`), c);
      assert.ok(!relances.includes(c), c);
      assert.ok(!MESSAGES_ATTENTE.includes(c), c);
      assert.equal(MODELES_CATALOGUE.find((m) => m.code === c)!.feuVertEquipe, true, c);
    }
  });
  it('lues comme modèles proches : chaque réponse ressort sur un message de son sujet', () => {
    const index = indexerModeles(CODES_MODELE.filter((c) => !estCodeTicket(c)).map((c) => ({ code: c, md: lireMd(fichierDuModele(c)) })));
    const messages: Record<string, string> = {
      T190: 'Mon produit est arrivé abîmé, je vous ai envoyé une photo, faut-il l’étiquette, le numéro de lot et le carton ?',
      T191: 'J’ai renvoyé deux colis de retour, un seul est arrivé à votre entrepôt, et mon remboursement après contrôle des produits ?',
      T192: 'Le point relais ne retrouve pas mon colis alors que le suivi l’indique disponible.',
      T193: 'La page de retour ne retrouve pas ma commande, je ne peux pas faire la démarche en ligne.',
      T194: 'Je choisis le remboursement, quel montant pour les produits concernés ?',
    };
    for (const c of NEUFS) assert.ok(modelesProches(index, messages[c]!).some((p) => p.code === c), c);
  });
  it('REPONSES-GESTES-1225 : une réponse qui dit une action faite n’est jamais remise à l’IA', () => {
    const index = indexerModeles(CODES_MODELE.filter((c) => !estCodeTicket(c)).map((c) => ({ code: c, md: lireMd(fichierDuModele(c)) })));
    assert.ok(!index.modeles.some((m) => MODELES_ACTION_FAITE.includes(m.code)));
    assert.equal(MODELES_ACTION_FAITE.length, 4);
  });
});
