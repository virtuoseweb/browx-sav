// GESTES-CONSEILLES-AFFICHES-1219 : chaque geste conseillé gardé avec la réponse préparée a ses mots sur l'écran d'une demande (un code sans libellé serait
// caché sans bruit), et aucun libellé ne promet que le service agit.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GESTES_CONSEILLES } from '../../core/reponse-prete.ts';
import { GESTES_CONSEILLES_BASE } from '../../store/schema-fils.ts';
import { DEMANDE } from './vocabulaire-equipe.ts';

describe('gestes conseillés affichés avec la réponse préparée', () => {
  it('un libellé par code, pour la liste du calcul comme pour celle de la base', () => {
    assert.deepEqual([...GESTES_CONSEILLES_BASE], [...GESTES_CONSEILLES]);
    assert.deepEqual(Object.keys(DEMANDE.gesteConseille).sort(), [...GESTES_CONSEILLES].sort());
    for (const g of GESTES_CONSEILLES) assert.ok((DEMANDE.gesteConseille[g] ?? '').length >= 5, g);
  });
  it('les mots rappellent un geste à faire, jamais un geste fait', () => {
    const textes = [DEMANDE.gestesConseilles, ...Object.values(DEMANDE.gesteConseille)].join(' ');
    assert.doesNotMatch(textes, /\b(fait|faite|envoyé|envoyée|ouvert|ouverte|remboursé|remboursée|annulé|annulée)\b/i);
  });
});
