// REPONSES-GESTES-1225 et REMBOURSER-ET-PREVENIR-1225 : la réponse type de chaque geste conseillé, le mot qui tient la place du montant, et la version d'API relue.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { fichierDuModele, lireMd } from '../../core/modeles.ts';
import { suiteReponse } from '../../core/remboursement.ts';

registerHooks({ resolve: (specifier, context, suite) => (specifier === 'server-only' ? { url: 'data:text/javascript,export {}', shortCircuit: true } : suite(specifier, context)) });
const { REPONSE_DU_GESTE, commandeAFacturer, gesteADire, reponsesProposees, texteDuModele } = await import('./reponses-gestes.ts');
const { MONTANT_A_VENIR } = await import('./reponse-remboursement.ts');
const { VARIABLE_RESTANTE } = await import('./envoi-manuel.ts');

describe('réponse type d’un geste', () => {
  it('chaque geste a un texte du dépôt, rempli : aucune variable ne reste, avec ou sans n° de commande', () => {
    const modeles = new Map(Object.values(REPONSE_DU_GESTE).map((c) => [c, lireMd(fichierDuModele(c as never))]));
    for (const commande of ['#15432', null]) {
      const l = reponsesProposees(modeles, commande);
      assert.equal(l.length, modeles.size);
      for (const x of l) {
        assert.doesNotMatch(x.texte, VARIABLE_RESTANTE, x.code);
        assert.match(x.texte, /^Bonjour,/, x.code);
        assert.notEqual(x.nom, x.code, 'un nom, jamais un code');
        assert.doesNotMatch(x.texte, / n°(?! #)/, x.code);
      }
    }
    assert.match(texteDuModele(modeles.get('T197')!, '#15432')!, /commande n° #15432\./);
  });
  it('le conseil du passage d’abord, sinon le sujet ; un remboursement ou un sujet sans geste : aucun texte posé', () => {
    assert.equal(gesteADire({ gestes: ['remboursement', 'renvoi'], sujet: 'suivi_retour' }), 'renvoi');
    assert.equal(gesteADire({ gestes: [], sujet: 'facture' }), 'facture');
    assert.equal(gesteADire({ gestes: ['remboursement'], sujet: 'facture' }), null);
    assert.equal(gesteADire({ gestes: [], sujet: 'autre_sav' }), null);
    // FACTURE-PREPAREE-1228 (#19988) : une lecture disait « facture », l'autre « modification ».
    assert.equal(gesteADire({ gestes: [], sujet: 'modification', etiquettes: ['modification', 'facture'] }), 'facture');
    assert.equal(gesteADire({ gestes: ['annulation'], sujet: 'facture', etiquettes: ['facture'] }), 'annulation');
  });
});

describe('e-mail d’un remboursement', () => {
  it('le mot du montant est le même dans le composant du navigateur et sur le serveur', () => {
    const src = readFileSync(new URL('../components/reponse-remboursement.tsx', import.meta.url), 'utf8');
    assert.ok(src.includes(`const A_VENIR = '${MONTANT_A_VENIR}';`));
  });
  it('part seulement une fois remboursé et relu au montant annoncé', () => {
    const f = (etat: string, difference: number | null = null, montant: number | null = 1250) => suiteReponse({ etat, montant, difference });
    assert.equal(f('faite', 1250), 'envoyer');
    for (const e of ['a_faire_shopify', 'rembourse_en_cours', 'ambigu']) assert.equal(f(e), 'attendre', e);
    for (const e of ['a_valider', 'refusee', 'sans_objet', 'inconnu']) assert.equal(f(e), 'remboursement_abandonne', e);
    assert.equal(f('faite'), 'remboursement_non_relu');
    assert.equal(f('faite', 1200), 'remboursement_different');
    assert.equal(f('faite', 1250, null), 'remboursement_different');
  });
  it('FACTURE-PREPAREE-1228 : facture cochée d\'avance seulement pour la commande de la cliente', () => {
    const d = { attend: true, etiquettes: ['modification', 'facture'], numeros: ['#15400'], retrouvee: null, fiches: [{ numero: '#15400', duClient: true }] };
    assert.equal(commandeAFacturer(d), '#15400');
    assert.equal(commandeAFacturer({ ...d, fiches: [{ numero: '#15400', duClient: false }] }), null, 'commande d\'une autre personne');
    assert.equal(commandeAFacturer({ ...d, fiches: null }), null, 'Shopify illisible');
    for (const autre of [{ attend: false }, { etiquettes: ['modification'] }, { numeros: [] }, { numeros: ['#15400', '#15401'] }, { retrouvee: 'adresse' }]) assert.equal(commandeAFacturer({ ...d, ...autre }), null, JSON.stringify(autre));
  });
});
