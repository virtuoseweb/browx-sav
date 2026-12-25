// LIVREE-APRES-1225 : un message écrit avant la livraison ne reçoit ni attestation de non-réception ni « votre commande n'est toujours pas arrivée ». Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ecritAvantLivraison } from './livraison.ts';
import { RECUE_DEPUIS, corpsRedaction, paragrapheSuivi, reponseTardive, sansEtatDuColis } from './redaction.ts';
import type { Entree } from './route/types.ts';

const LIVREE = '2026-12-17T10:05:00Z';
const ecrit = (texte: string, recuLe = '2026-12-15T07:07:00Z', ...avant: [string, string][]) =>
  ({ messages: [...avant, [texte, recuLe]].map(([t, r]) => ({ texte: t, recuLe: r })) }) as unknown as Entree;
const colis = (livreeConnueLe: string | null | undefined = LIVREE, etat = 90) => ({ etat, ...(livreeConnueLe === undefined ? {} : { livreeConnueLe }) });

describe('ecritAvantLivraison', () => {
  it('« je n\'ai pas reçu ma commande » le 15, colis livré le 17', () => {
    assert.equal(ecritAvantLivraison(ecrit('Je n’ai pas reçu ma commande'), colis()), true);
    assert.equal(ecritAvantLivraison(ecrit('Je n’ai pas été livrée, suivi en pièce jointe.'), colis()), true);
    assert.equal(ecritAvantLivraison(ecrit('Délai annoncé de 24 h, mon colis n’est toujours pas livré.'), colis()), true);
    assert.equal(ecritAvantLivraison(ecrit('Quand serai-je livrée ? Notre commande date du 7.'), colis()), true);
  });
  it('le dernier message compte : elle a récrit après la livraison', () => {
    assert.equal(ecritAvantLivraison(ecrit('Je n’ai rien reçu.', '2026-12-18T08:00:00Z', ['Où est mon colis ?', '2026-12-10T08:00:00Z']), colis()), false);
  });
  it('elle dit que le suivi annonce la livraison (Futurlog en retard) : son message porte sur un colis livré', () => {
    for (const t of ['Le suivi indique que mon colis a été livré mais je n’ai rien reçu.', 'Colis noté livré, rien dans la boîte.', 'Il est marqué comme distribué hier.', 'Tracking says delivered but I have nothing.'])
      assert.equal(ecritAvantLivraison(ecrit(t), colis()), false, t);
  });
  it('date inconnue, colis pas livré ou message illisible : comme avant', () => {
    assert.equal(ecritAvantLivraison(ecrit('Je n’ai rien reçu.'), colis(null)), false);
    assert.equal(ecritAvantLivraison(ecrit('Je n’ai rien reçu.'), { etat: 90 }), false);
    assert.equal(ecritAvantLivraison(ecrit('Je n’ai rien reçu.'), colis(LIVREE, 60)), false);
    assert.equal(ecritAvantLivraison(ecrit('Je n’ai rien reçu.', 'illisible'), colis()), false);
  });
});

describe('texte envoyé', () => {
  const SALUT = 'Bonjour {prenom},';
  const LIEN = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=XY123456789FR';
  const suiviLivre = paragrapheSuivi([90, 90], LIEN)!;
  const g = `${SALUT}\n\nNous comprenons votre impatience, car votre commande n'est toujours pas arrivée. Nous étudions votre demande de remboursement des frais de livraison.`;
  it('colis indiqué livré : « toujours pas arrivée » est retiré, l\'autre demande reste', () => {
    const corps = corpsRedaction(g, 'Camille', null, [], suiviLivre)!;
    assert.doesNotMatch(corps, /pas arrivée/);
    assert.match(corps, /Nous étudions votre demande de remboursement des frais de livraison\.\n\nVotre colis est indiqué comme livré/);
  });
  it('colis en route, ou article manquant : rien n\'est retiré', () => {
    assert.match(corpsRedaction(g, 'Camille', null, [], paragrapheSuivi([60, 60], LIEN)!)!, /pas arrivée/);
    const manque = `${SALUT}\n\nNous sommes désolés que vous n'ayez pas reçu le peigne à cils.`;
    assert.equal(sansEtatDuColis(manque, true), manque);
  });
  it('réponse tardive sans commande retrouvée : « si vous avez reçu votre commande depuis », pour une question de livraison seulement', () => {
    const JOUR = 86_400_000;
    assert.equal(reponseTardive({ intention: 'modification' }, null, 9 * JOUR), 'commande');
    assert.equal(reponseTardive({ intention: 'modification' }, '#15400', 9 * JOUR), true, 'commande connue : son état est lu');
    assert.equal(reponseTardive({ intention: 'autre_sav' }, null, 9 * JOUR), true, 'question sur un produit');
    assert.equal(reponseTardive({ intention: 'suivi_colis' }, null, JOUR), false);
    const texte = `${SALUT}\n\nMerci de nous transmettre le numéro de votre commande.`;
    const corps = corpsRedaction(texte, null, null, [], null, null, 'commande')!;
    assert.ok(corps.includes(`numéro de votre commande.\n\n${RECUE_DEPUIS}\n\n`), corps);
    assert.match(corps, /notre réponse tardive/);
    assert.doesNotMatch(corpsRedaction(texte, null, null, [], null, null, true)!, /reçu votre commande depuis/);
  });
});
