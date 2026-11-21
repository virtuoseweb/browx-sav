// Vocabulaire des cartes « Le service aurait… » et de la page « Mise en service » (lib/vocabulaire-simulations.ts) : mots d'équipe propres (aucun mot
// interdit, aucun code de modèle), couverture de chaque liste fermée de la source, jamais de tiret cadratin.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GRAPHE } from '../../core/route/graphe.ts';
import { CODES_REFUS_AVIS } from '../../store/revue-simulations.ts';
import { ATTENDUS, ECARTS } from '../../store/schema-simulations.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import * as V from './vocabulaire-simulations.ts';

// Toutes les chaînes d'un export, avec leur chemin pour nommer l'échec ; une fonction est appelée avec des arguments d'exemple.
function chaines(valeur: unknown, chemin: string, sortie: Array<[string, string]> = []): Array<[string, string]> {
  if (typeof valeur === 'string') sortie.push([chemin, valeur]);
  else if (typeof valeur === 'function') {
    for (const arg of [[1], ['exemple'], [true], ['exemple', false], [3, true]]) {
      try {
        const r = (valeur as (...a: unknown[]) => unknown)(...arg);
        if (typeof r === 'string') sortie.push([`${chemin}()`, r]);
      } catch { /* mauvais arguments pour cette fonction */ }
    }
  } else if (valeur !== null && typeof valeur === 'object') for (const [k, v] of Object.entries(valeur)) chaines(v, `${chemin}.${k}`, sortie);
  return sortie;
}

describe('mots d\'équipe des cartes', () => {
  const EQUIPE = { CARTE: V.CARTE, TYPES_EQUIPE: V.TYPES_EQUIPE, TYPES_SANS_ATTENDU: V.TYPES_SANS_ATTENDU, ETAPES_EQUIPE: V.ETAPES_EQUIPE, REGLES_EQUIPE: V.REGLES_EQUIPE, ECARTS_EQUIPE: V.ECARTS_EQUIPE, AVIS_ISSUES: V.AVIS_ISSUES, REFUS_AVIS: V.REFUS_AVIS, REFUS_AVIS_INCONNU: V.REFUS_AVIS_INCONNU, VARIABLES_CARTE: V.VARIABLES_CARTE };
  it('aucun mot interdit (réclamation et non ticket, conversation et non fil, aucun code de modèle) ; le contrôle trouve ce qu\'il cherche', () => {
    const toutes = chaines(EQUIPE, 'V');
    assert.ok(toutes.length > 60, `${toutes.length} chaînes lues`);
    for (const [chemin, texte] of toutes) assert.deepEqual(trouverMotsInterdits(texte).map((m) => m.mot), [], `${chemin} : ${texte}`);
    assert.deepEqual(trouverMotsInterdits('Ticket Futurlog T6').map((m) => m.mot), ['Ticket', 'T6']);
  });
  it('jamais de tiret cadratin ni demi-cadratin dans un mot de l\'équipe ou de l\'administration', () => {
    for (const [chemin, texte] of [...chaines(EQUIPE, 'V'), ...chaines(V.MISE_EN_SERVICE, 'M')]) assert.doesNotMatch(texte, /[—–]/, chemin);
  });
});

describe('couverture des listes fermées', () => {
  it('chaque réponse ou réclamation attendue a son mot d\'équipe, et seulement elles', () => {
    assert.deepEqual(Object.keys(V.TYPES_EQUIPE), [...ATTENDUS]);
    assert.equal(V.libelleType('T6'), 'Livré non reçu : n° de commande');
    assert.equal(V.libelleType('inconnu'), null);
    assert.equal(V.libelleType('toString'), null, 'jamais une propriété héritée');
    // T66 (L2) : un mot d'équipe pour la carte, mais jamais une réponse attendue d'un avis (la contrainte avis_attendu ne l'admet pas).
    assert.equal(V.libelleType('T66'), null);
    assert.equal(V.libelleReponse('T66'), 'Réclamation en cours : point d’avancement');
    assert.equal(V.libelleReponse('T6'), V.libelleType('T6'));
    assert.equal(V.libelleReponse('toString'), null);
  });
  it('chaque étape de la chaîne de lecture a son mot', () => {
    const etapes = ['entree', ...GRAPHE.flatMap((e) => e.diag)];
    for (const e of etapes) assert.ok(Object.hasOwn(V.ETAPES_EQUIPE, e), e);
  });
  it('chaque règle R1 à R15 a sa phrase ; une règle composée donne une phrase par règle, sans doublon ; une section § de la spec donne la sienne', () => {
    for (let i = 1; i <= 15; i++) assert.ok(Object.hasOwn(V.REGLES_EQUIPE, `R${i}`), `R${i}`);
    assert.equal(V.reglesEquipe('R4, R11 e, R13 b').length, 3);
    assert.equal(V.reglesEquipe('R4, R4').length, 1);
    // Revue UX : les sections « § » (la plupart des règles réelles du routeur) ont leur phrase ; une section inconnue n'invente rien.
    assert.deepEqual(V.reglesEquipe('§3.1, C4'), [V.SECTIONS_EQUIPE['§3.1']]);
    assert.deepEqual(V.reglesEquipe('§99, §1.3'), []);
    for (const noeud of GRAPHE.flatMap((e) => e.noeuds)) for (const s of noeud.sorties) if (/§(2|3|4|5|6)\b/.test(s.regle)) assert.ok(V.reglesEquipe(s.regle).length > 0, s.regle);
    assert.equal(V.reglesEquipe('R99').length, 0, 'une règle inconnue n\'invente rien');
    for (const noeud of GRAPHE.flatMap((e) => e.noeuds)) for (const s of noeud.sorties) for (const m of s.regle.matchAll(/\bR(\d{1,2})\b/g)) {
      if (Number(m[1]) <= 15) assert.ok(Object.hasOwn(V.REGLES_EQUIPE, `R${m[1]}`), s.regle);
    }
  });
  it('chaque écart et chaque refus d\'avis a son mot', () => {
    assert.deepEqual(Object.keys(V.ECARTS_EQUIPE), [...ECARTS]);
    for (const c of CODES_REFUS_AVIS) assert.ok(Object.hasOwn(V.REFUS_AVIS, c), c);
  });
});
