// Lot 3, tranche 2 (G1) : interrupteur du moteur coupé = sorties d'aujourd'hui, à l'identique, diagnostic compris.
// Référence : fixtures/routage/sorties-reference.json, produite par le routeur AVANT tout code de la tranche (scénarios de fixtures/routage/scenarios.json : 285 au 2026-12-03 (r287 à r292 : REPRISE-APRES-DEMANDE-1203, ajoutés sans régénération ; r262 à r286 : SUIVI-SANS-LIEN-1202, six sorties mises à jour : r089, r101, r104, r105, r223, r247 ; r245 à r254 : COLIS-BLOQUE-RUPTURE-1202 ; r241 à r244 : MODELES-MANQUANTS-1202 ; r232 à r240 : SUIVI-COLIS-1202),
// entrées construites par core/route.test.ts construireEntree, plus 7 entrées directes, une par intention sans flux du §3.1, plus 6 entrées
// « remboursement » de core/route-remboursement-suivi.test.ts). La référence est celle de l'ARBRE DE TRAVAIL, pas du commit 8e46d0d : elle comprend le veto
// remboursement de T1, T10, T11, T12 (lot voisin non commité), que les 185 premières entrées n'exercent pas. Le fichier garde l'entrée
// et la sortie : la comparaison ne dépend d'aucun décor recalculé. La comparaison aux champs attendus de scenarios.json est faite dans core/route.test.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { Entree, Sortie } from './route.ts';

interface Cas { id?: string; nom?: string; entree: Entree; sortie: Sortie }
const reference: { scenarios: Cas[]; directes: Cas[]; remboursement: Cas[] } = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8'));
// Décision de Simon du 2026-11-22 : r028 régénéré dans le fichier de référence (veto_t9 scindé, origine vocabulaire fermé : motif veto_t9_vocabulaire).
const tous = [...reference.scenarios.map((c) => ({ ...c, nom: c.id! })), ...reference.directes, ...reference.remboursement];
const json = (s: Sortie): unknown => JSON.parse(JSON.stringify(s));
const SANS_FLUX = /^intention_[a-z_]+_sans_flux$/;

describe('G1 : moteur coupé, sorties identiques à la référence d\'avant la tranche 2', () => {
  it('la référence couvre les 285 scénarios et les 7 intentions sans flux', () => {
    assert.equal(reference.scenarios.length, 303); // SUITE-AUTRE-OMBRE-1203 : r300 à r310 ajoutés sans régénération, aucune sortie d'avant modifiée ; PIECE-JOINTE-OMBRE-1203 : r293 à r299 ajoutés sans régénération, aucune sortie d'avant modifiée ; REPRISE-APRES-DEMANDE-1203 : r287 à r292 ajoutés, aucune sortie d'avant modifiée ; SUIVI-SANS-LIEN-1202 : r262 à r286 ajoutés ; r089, r101, r104, r105, r223 et r247 mis à jour (la sortie devient une réponse en ombre seule)
    assert.deepEqual(reference.directes.map((d) => d.sortie.motif).sort(), [
      'intention_annulation_sans_flux', 'intention_autre_sav_sans_flux', 'intention_facture_sans_flux', 'intention_hors_perimetre_sans_flux',
      'intention_modification_sans_flux', 'intention_point_relais_sans_flux', 'intention_suivi_retour_sans_flux',
    ]);
    // Au moins une sortie sans flux par scénario de chaque famille lue aujourd'hui (garde contre une référence vide de ces cas).
    assert.ok(reference.scenarios.filter((c) => SANS_FLUX.test(c.sortie.motif)).length >= 17);
    // Veto remboursement (lot voisin) : les six sorties d'avant le modèle, jamais T1, T10, T11, T12.
    assert.deepEqual(reference.remboursement.map((c) => c.sortie.motif), [
      'etat_sans_ligne', 'etat_sans_ligne', 'mouvement_recent_cas_b', 'etat_sans_ligne', 'trente_non_colise_sans_ligne', 'intention_point_relais_sans_flux',
    ]);
  });
  for (const [libelle, moteur] of [['absent', undefined], ['faux', false]] as const) {
    it(`interrupteur ${libelle} : chaque sortie égale la référence, sans clé « reprise »`, () => {
      for (const c of tous) {
        const e: Entree = moteur === undefined ? c.entree : { ...c.entree, moteurActif: moteur };
        const s = router(e);
        assert.deepStrictEqual(json(s), c.sortie, c.nom);
        assert.ok(!('reprise' in s.diagnostic), `${c.nom} : clé reprise posée moteur ${libelle}`);
      }
    });
  }
  it('interrupteur ouvert : toute sortie qui n\'était pas « sans flux » reste identique', () => {
    for (const c of tous) {
      if (SANS_FLUX.test(c.sortie.motif)) continue;
      assert.deepStrictEqual(json(router({ ...c.entree, moteurActif: true })), c.sortie, c.nom);
    }
  });
});
