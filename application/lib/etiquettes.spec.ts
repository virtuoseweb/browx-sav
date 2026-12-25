// ETIQUETTES-1225 : toutes les étiquettes d'une demande, le sujet d'abord ; les mots ambigus du lexique du routeur ne posent aucune étiquette. Textes fictifs.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';

registerHooks({ resolve: (s, c, suite) => (s === 'server-only' ? { url: 'data:text/javascript,export {}', shortCircuit: true } : suite(s, c)) });
const { etiquetteAffichee, etiquettesDesDemandes, motsDitsParElle, rangerEtiquettes } = await import('./etiquettes.ts');
const { garderFils } = await import('../../store/fils-gardes.ts');

describe('étiquettes : ce que la cliente dit aussi', () => {
  it('remboursement, santé, produit abîmé, annulation : dits en toutes lettres', () => {
    assert.deepEqual(motsDitsParElle('Le sérum me donne des irritations, je veux être remboursée.'), ['sante', 'remboursement']);
    assert.deepEqual(motsDitsParElle('Le flacon est arrivé cassé et le carton endommagé.'), ['produit_defectueux']);
    assert.deepEqual(motsDitsParElle('Je souhaite annuler ma commande.'), ['annulation']);
    assert.deepEqual(motsDitsParElle('Los productos están caducados y me producen irritaciones, quiero el reembolso.'), ['sante', 'remboursement', 'produit_defectueux']);
  });
  it('mots ambigus : aucune étiquette', () => {
    for (const t of ['J’ai ouvert mon colis ce matin, tout va bien.', 'Je suis médecin et je voudrais un tarif professionnel.', 'Camille reacted to your message.', 'Je ne veux pas perdre de l’argent avec ce transporteur.', 'Où est mon colis ?']) {
      assert.deepEqual(motsDitsParElle(t), [], t);
    }
  });
  it('rangées : le sujet d’abord, sans doublon ; « Autre » seulement seul', () => {
    assert.deepEqual(rangerEtiquettes('suivi_retour', ['sante', 'suivi_retour', 'remboursement', 'sante']), ['suivi_retour', 'sante', 'remboursement']);
    assert.deepEqual(rangerEtiquettes('sans_demande', ['remboursement']), ['remboursement']);
    assert.deepEqual(rangerEtiquettes('autre_sav', []), ['autre_sav']);
    assert.deepEqual(rangerEtiquettes(null, []), ['autre']);
    assert.deepEqual(['remboursement', 'sante', 'facture', 'autre'].map(etiquetteAffichee), ['Remboursement', 'Santé', 'Facture', 'Autre']);
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
describe('étiquettes lues en base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const BOITE = 'sav@boite.test';
  const message = (id: string, adresse: string, texte: string, labelIds: string[]) => ({ id, labelIds, date: 1, entetes: {}, de: { nom: 'X', adresse }, repondreA: null, a: [], objet: 'Colis', texte, piecesJointes: false });
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => { await base.sql`truncate decisions, fils_gardes, dossiers_fils, dossiers, fils, passages restart identity cascade`; });
  const demande = async (decisions: { motif: string; a: string | null; b: string | null; rejeu?: boolean }[], messages: ReturnType<typeof message>[]): Promise<number> => {
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    await base.sql`insert into fils (id, etat) values ('f1', 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, 'f1')`;
    for (const [i, x] of decisions.entries()) {
      await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, intention_a, intention_b, decide_le)
        values (${p!.id}, 'f1', ${`m${i}`}, ${x.rejeu ? 'v-rejeu' : 'v'}, 'exception', 'exception', '[]'::jsonb, ${x.motif}, 'R', false, ${d!.id}, ${x.a}, ${x.b}, now())`;
    }
    await garderFils(base.db, [{ id: 'f1', historyId: '1', messages }] as never);
    return d!.id as number;
  };

  it('#890 : retour, puis santé et remboursement dans un autre message ; ni nos réponses, ni la citation, ni un rejeu', async () => {
    const id = await demande([{ motif: 'x', a: 'suivi_retour', b: 'suivi_retour' }, { motif: 'x', a: 'facture', b: 'facture', rejeu: true }], [
      message('m0', 'cliente@exemple.test', 'Avez-vous reçu mon retour ?', ['INBOX']),
      message('m1', BOITE, 'Nous annulons la commande.', ['SENT']),
      message('m2', 'cliente@exemple.test', 'Le produit m’a donné des irritations, je veux être remboursée.\n\nLe lun. 21 déc. 2026 à 10:00, SAV <sav@boite.test> a écrit :\n> Nous pouvons annuler votre commande.', ['INBOX']),
    ]);
    assert.deepEqual([...(await etiquettesDesDemandes(base.db, [{ id, sujet: 'suivi_retour' }], BOITE))], [[id, ['suivi_retour', 'sante', 'remboursement']]]);
  });
  it('sujet lu à un autre moment de la demande ; pièce jointe non demandée : seulement si les deux lectures sont d’accord ; lecture en panne : jamais', async () => {
    const id = await demande([{ motif: 'x', a: 'suivi_colis', b: null }, { motif: 'piece_jointe_inattendue', a: 'produit_defectueux', b: 'produit_defectueux' }, { motif: 'piece_jointe_inattendue', a: 'annulation', b: 'facture' },
      { motif: 'classification_absente', a: null, b: 'point_relais' }], [message('m0', 'cliente@exemple.test', 'Bonjour', ['INBOX'])]);
    assert.deepEqual((await etiquettesDesDemandes(base.db, [{ id, sujet: 'suivi_colis' }], BOITE)).get(id), ['suivi_colis', 'produit_defectueux']);
  });
});
