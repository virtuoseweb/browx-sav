// Actions des litiges Futurlog (LITIGES-FUTURLOG-1222) par un APPEL des vraies actions serveur : session et rôle, valeurs relues côté serveur,
// proposition recalculée, commande de la demande. Seuls auth.ts, next/navigation, next/cache et lib/base.ts sont remplacés. Sur base jetable locale.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { listerLitiges } from '../../store/litiges.ts';

const MYRIAM = 'myriam@exemple.test';
let courante = MYRIAM;
const lectures: string[] = [];
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
process.env.SAV_CLE_HACHAGE = 'cle-de-test-des-litiges-0123456789abcdef';
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
(globalThis as unknown as Record<string, unknown>).__droitsLitiges = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: (a: string) => a === MYRIAM,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => { lectures.push('base'); if (reelle === null) throw new Error('base lue'); return reelle; },
};
const doublure = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__droitsLitiges.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/commandes-litige')) {
      if (specifier === 'next/navigation') return { url: doublure(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: doublure(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: doublure(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: doublure(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

const liste = await import('../app/(app)/litiges/commandes-litiges.ts');
const demande = await import('../app/(app)/dossiers/[id]/commandes-litige.ts');
const form = (champs: Record<string, string>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
};
const issue = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'aucune'; } catch (e) { return e instanceof Redirection ? e.cible : `erreur ${(e as Error).message}`; }
};

describe('hors liste', () => {
  it('six actions : /connexion, base jamais lue', async () => {
    lectures.length = 0;
    for (const qui of ['quelquun@exemple.test', '']) {
      courante = qui;
      for (const a of [liste.ajouterAuxLitiges, liste.ecarterProposition, liste.changerEtat, liste.corrigerLitige, liste.noterDepuisTicket, demande.noterLitige]) {
        assert.equal(await issue(a(form({ id: '1', commande: '#15400', cause: 'autre', attendu: 'a_reclamer', vers: 'reclame', dossier: '1' }))), '/connexion');
      }
    }
    courante = MYRIAM;
    assert.deepEqual(lectures, []);
  });
});

describe('actions sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let dossierId = 0;
  before(async () => {
    base = ouvrir(URL_BASE!);
    reelle = base;
    await base.sql`truncate litiges_futurlog, fiches_remboursement, gestes, tickets_portail, tickets, decisions, dossiers_fils, dossiers, fils, passages, journal_reglages restart identity cascade`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15400', 'AUTO', now()) returning id`;
    dossierId = d!.id as number;
    await base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, dossier_id) values ('400001', 'en_cours', 'open', '#15400', now(), now(), 0, now(), ${dossierId})`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, etat, montant_propose_centimes, validee_par, validee_le, faite_par, faite_le)
      values (${dossierId}, '#15400', 'perte_choix', false, 'faite', 1250, ${MYRIAM}, now(), ${MYRIAM}, now())`;
  });
  after(async () => { await base?.fermer(); });

  it('ajouter : la commande, la demande et le ticket viennent de la proposition relue ; une commande forgée, une cause ou un montant faux n’écrivent rien', async () => {
    const ajouter = (c: Record<string, string>) => issue(liste.ajouterAuxLitiges(form({ commande: '#15400', cause: 'colis_perdu', montant: '12,50', ...c })));
    assert.equal(await ajouter({ commande: '#99999' }), '/litiges?litige=plus_propose');
    assert.equal(await ajouter({ cause: 'retard' }), '/litiges?litige=cause_invalide');
    assert.equal(await ajouter({ montant: 'douze' }), '/litiges?litige=montant_invalide');
    assert.deepEqual(await listerLitiges(base.db), []);
    assert.equal(await ajouter({ dossier_id: '999', ticket: '1' }), '/litiges?litige=ajoute');
    const [l] = await listerLitiges(base.db);
    assert.deepEqual([l!.commande, l!.dossierId, l!.ticketFuturlog, l!.montantCentimes, l!.creePar], ['#15400', dossierId, '400001', 1250, MYRIAM]);
    assert.equal(await ajouter({}), '/litiges?litige=plus_propose', 'déjà noté');
  });

  it('« Pas un litige » : la commande quitte « À vérifier », gardée sans suite ; deux clics : le second ne change rien', async () => {
    await base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le) values ('400009', 'en_cours', 'open', '#15409', now(), now(), 0, now())`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, etat, montant_propose_centimes, validee_par, validee_le, faite_par, faite_le)
      values (${dossierId}, '#15409', 'perte_choix', false, 'faite', 500, ${MYRIAM}, now(), ${MYRIAM}, now())`;
    const ecarter = () => issue(liste.ecarterProposition(form({ commande: '#15409' })));
    assert.equal(await ecarter(), '/litiges?litige=ecarte');
    const l = (await listerLitiges(base.db)).find((x) => x.commande === '#15409')!;
    assert.deepEqual([l.etat, l.montantCentimes, l.ticketFuturlog, l.creePar], ['sans_suite', 500, '400009', MYRIAM]);
    assert.equal(await ecarter(), '/litiges?litige=plus_propose');
  });

  it('état et correction : montant reçu exigé pour « Réglé », état périmé refusé, ticket illisible refusé', async () => {
    const id = String((await listerLitiges(base.db))[0]!.id);
    const changer = (c: Record<string, string>) => issue(liste.changerEtat(form({ id, ...c })));
    assert.equal(await changer({ attendu: 'a_reclamer', vers: 'reclame' }), '/litiges?litige=change');
    assert.equal(await changer({ attendu: 'a_reclamer', vers: 'reclame' }), '/litiges?litige=deja');
    assert.equal(await changer({ attendu: 'reclame', vers: 'regle' }), '/litiges?litige=montant_requis');
    assert.equal(await changer({ attendu: 'reclame', vers: 'paye' }), '/litiges?litige=refusee');
    assert.equal(await issue(liste.corrigerLitige(form({ id, attendu: 'reclame', montant: '20', ticket: 'abc' }))), '/litiges?litige=ticket_invalide');
    assert.equal(await issue(liste.corrigerLitige(form({ id, attendu: 'reclame', montant: '20', ticket: '' }))), '/litiges?litige=change');
    assert.equal(await changer({ attendu: 'reclame', vers: 'regle', montant_regle: '0' }), '/litiges?litige=change');
    const [l] = await listerLitiges(base.db);
    assert.deepEqual([l!.etat, l!.montantCentimes, l!.montantRegleCentimes, l!.ticketFuturlog], ['regle', 2000, 0, null]);
  });

  it('depuis la ligne d’un ticket : commande et demande relues dans le relevé, jamais du formulaire ; ticket sans commande : rien', async () => {
    await base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le) values ('400020', 'en_cours', 'open', '#18289', now(), now(), 0, now()), ('400021', 'en_cours', 'open', null, now(), now(), 0, now())`;
    const noter = (c: Record<string, string>) => issue(liste.noterDepuisTicket(form({ numero: '400020', cause: 'colis_perdu', montant: '8', commande: '#99999', ...c })));
    assert.equal(await noter({ numero: '400021' }), '/litiges?litige=ticket_sans_commande');
    assert.equal(await noter({ numero: '1' }), '/litiges?litige=ticket_sans_commande');
    assert.equal(await noter({ cause: 'retard' }), '/litiges?litige=cause_invalide');
    assert.equal(await noter({}), '/litiges?litige=ajoute');
    assert.equal(await noter({}), '/litiges?litige=existe');
    const l = (await listerLitiges(base.db)).find((x) => x.commande === '#18289')!;
    assert.deepEqual([l.ticketFuturlog, l.montantCentimes, l.dossierId, l.creePar], ['400020', 800, null, MYRIAM]);
  });

  it('depuis une demande : commande citée par elle seulement ; montant facultatif ; table absente : dit, rien ne lève', async () => {
    const noter = (c: Record<string, string>) => issue(demande.noterLitige(form({ dossier: String(dossierId), commande: '#15400', cause: 'colis_abime', montant: '', ...c })));
    assert.equal(await noter({ commande: '#99999' }), `/dossiers/${dossierId}?litige=commande_inconnue`);
    assert.equal(await noter({}), `/dossiers/${dossierId}?litige=ajoute`);
    assert.equal(await noter({}), `/dossiers/${dossierId}?litige=existe`);
    const l = (await listerLitiges(base.db)).find((x) => x.cause === 'colis_abime')!;
    assert.deepEqual([l.montantCentimes, l.dossierId], [null, dossierId]);
    await base.sql`alter table litiges_futurlog rename to litiges_futurlog_cachee`;
    try {
      assert.equal(await noter({}), `/dossiers/${dossierId}?litige=indisponible`);
      assert.equal(await issue(liste.ajouterAuxLitiges(form({ commande: '#15400', cause: 'autre' }))), '/litiges?litige=indisponible');
    } finally {
      await base.sql`alter table litiges_futurlog_cachee rename to litiges_futurlog`;
    }
  });
});
