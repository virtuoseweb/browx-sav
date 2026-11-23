// Flux manquants (Simon, 2026-11-22) : une ligne planifiée d'une fiche nouvelle choisie par le moteur (décision de variante moteur, même code) est
// portée par l'exécuteur des envois (depotReel.dus), jamais par celui des gestes (depotGestesReel.reponsesDues) : sinon elle resterait planifiée sans
// envoi, ou partirait deux fois. Témoin : la même ligne sans provenance moteur (réponse d'un geste) reste aux gestes. Base jetable locale.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { VARIANTE_MOTEUR } from '../core/route/types.ts';
import { depotGestesReel, depotReel } from './actions.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const H = 'a'.repeat(64);
const HORLOGE = new Date('2026-11-23T09:00:00Z');

describe('fiche nouvelle choisie par le moteur : portée par l’exécuteur des envois', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate envois, decisions, dossiers_fils, dossiers, fils, passages restart identity cascade`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    passageId = p!.id as number;
  });
  async function ligne(fil: string, code: string, variante: string | null): Promise<void> {
    await base.sql`insert into fils (id, etat, dernier_message) values (${fil}, 'AUTO', ${`m-${fil}`})`;
    const [d] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, demandeur_hache, code_message, variante, decide_le)
      values (${passageId}, ${fil}, ${`m-${fil}`}, 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'formation_commande_introuvable', 'r', false, ${H}, ${code}, ${variante}, now()) returning id`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, au_plus_tot, demandeur_hache)
      values (${passageId}, ${d!.id}, ${fil}, ${`m-${fil}`}, ${code}, 'x.fr.md', ${`<${fil}@exemple.test>`}, 'planifie', ${HORLOGE.toISOString()}::timestamptz, ${H})`;
  }

  it('T36 du moteur : vue de dus(), absente de reponsesDues ; la même sans provenance moteur : l’inverse', async () => {
    await ligne('f0000000000000a1', 'T36', VARIANTE_MOTEUR);
    await ligne('f0000000000000a2', 'T36', null);
    const apres = new Date(HORLOGE.getTime() + 60_000);
    const dus = await depotReel(base.db, passageId, 'v').dus(apres);
    assert.deepEqual(dus.map((l) => [l.codeMessage, l.filId]), [['T36', 'f0000000000000a1']]);
    const reponses = await depotGestesReel(base.db, passageId, 'v').reponsesDues(apres);
    assert.deepEqual(reponses.map((r) => [r.ligne.codeMessage, r.ligne.filId]), [['T36', 'f0000000000000a2']]);
  });

  // Moteur partout (2026-11-23) : le disjoncteur du vrai dépôt repasse `moteur_envoi` en ombre (une clé non protégée en ce sens), relue telle quelle.
  it('disjoncterMoteur (vrai dépôt) : moteur_envoi passe de envoi à ombre ; lu fermé par la vraie porte (mutant : mauvaise clé)', async () => {
    await base.sql`delete from parametres where cle in ('moteur_envoi', 'moteur_actif')`;
    await base.sql`insert into parametres (cle, valeur) values ('moteur_actif', 'oui'), ('moteur_envoi', 'envoi')`;
    const depot = depotReel(base.db, passageId, 'v');
    assert.equal((await depot.portesMoteur!()).moteurEnvoi, true);
    await depot.disjoncterMoteur!();
    const [l] = await base.sql`select valeur from parametres where cle = 'moteur_envoi'`;
    assert.equal(l!.valeur, 'ombre');
    assert.equal((await depot.portesMoteur!()).moteurEnvoi, false);
    await base.sql`delete from parametres where cle in ('moteur_envoi', 'moteur_actif')`;
  });
});
