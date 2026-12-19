// REPONSES-EXEMPLE-IA-1219 : lecture des réponses de l'équipe pour la réponse préparée (store/reponses-pretes.ts reponsesEquipePourExemples), réglage
// `reponses_exemples_ia` (absent = ouvert). Doublure de la base (aucune base jetable ici) : la lecture réelle en base reste à prouver sur base de test.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const { reponsesEquipePourExemples } = await import('./reponses-pretes.ts');

const LIGNES = [
  { id: 1, titre: 'Colis livré', texte: 'Bonjour {prenom}, texte.', creePar: 'membre@exemple.test', creeLe: new Date(), modifieLe: new Date() },
  { id: 2, titre: 'Facture', texte: 'Autre texte.', creePar: 'membre@exemple.test', creeLe: new Date(), modifieLe: new Date() },
];
function fausseBase(reglage: string | null) {
  const lectures = { table: 0 };
  const db = {
    select: (colonnes?: unknown) => ({
      from: () => ({
        where: async () => (reglage === null ? [] : [{ valeur: reglage }]),
        orderBy: async () => { lectures.table++; return colonnes === undefined ? LIGNES : []; },
      }),
    }),
  };
  return { db: db as never, lectures };
}

describe('reponsesEquipePourExemples', () => {
  it('réglage absent ou `oui` : les réponses (id, titre, texte seulement : ni auteur ni date)', async () => {
    for (const r of [null, 'oui']) {
      const { db, lectures } = fausseBase(r);
      assert.deepEqual(await reponsesEquipePourExemples(db), [
        { id: 1, titre: 'Colis livré', texte: 'Bonjour {prenom}, texte.' }, { id: 2, titre: 'Facture', texte: 'Autre texte.' },
      ]);
      assert.equal(lectures.table, 1);
    }
  });
  it('toute autre valeur coupe : null, et la table n\'est pas lue', async () => {
    for (const r of ['non', 'Oui', '', 'peut-etre']) {
      const { db, lectures } = fausseBase(r);
      assert.equal(await reponsesEquipePourExemples(db), null, r);
      assert.equal(lectures.table, 0, r);
    }
  });
});
