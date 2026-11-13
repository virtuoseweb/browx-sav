// Lecture de l'enquête d'une demande sur une vraie base (lot D1) : interrupteur, dernière version, et dernière décision lue dans l'ordre exact du
// passage (dossiersAEnqueter, store/enquetes.ts), décision de l'exécuteur comprise ; puis la garde « dernière décision seulement » de bout en bout ;
// enfin « traitée » : demande close (clos_le, ou sans message depuis JOURS_CLOTURE_DOSSIER) ou dernière décision marquée « C'est réglé » après elle.
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { dossiersAEnqueter } from '../../store/enquetes.ts';
import * as s from '../../store/schema.ts';
import { enqueteDeLaDemande } from './enquete-equipe.ts';
import { lireEnqueteDemande } from './enquete-lue.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-13T14:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);
const EMPREINTE = 'a'.repeat(64);

let base: Base;
let passage = 0;
let n = 0;

describe('lecture de l\'enquête d\'une demande (lot D1, base réelle)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, enquetes, enquetes_appels, enquetes_examens, exceptions_traitees restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', debut: h(50), fin: h(50), comptes: {} }).returning();
    passage = p!.id;
  });
  after(async () => { await base?.fermer(); });

  const dossier = async () => {
    n += 1;
    const filId = `fil-d1-${n}`;
    await base.db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
    const [d] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', commande: `#1540${n}`, ouvertLe: h(48), majLe: h(1) }).returning();
    await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
    return { id: d!.id, filId };
  };
  const decision = async (d: { id: number; filId: string }, message: string, le: Date, route: 'exception' | 'aucune_action' = 'exception') => {
    const [x] = await base.db.insert(s.decisions).values({
      passageId: passage, filId: d.filId, messageGmail: message, versionRouteur: 'v-test', route, routeAujourdhui: route, codeMessage: null, actions: [],
      motif: 'state_code_inconnu', regle: '§test', urgente: false, intentionA: 'suivi_colis', dossierId: d.id, decideLe: le,
    }).returning();
    return x!.id;
  };
  const enquete = async (dossierId: number, decisionId: number, version: number, etat = 'expedie_en_cours') => {
    await base.db.insert(s.enquetes).values({
      dossierId, decisionId, version, faits: ['futurlog_colis:55', 'ticket_futurlog:aucun'], etat, prochaineAction: 'attendre_transporteur',
      modeleConseille: 'T1', confiance: 95, empreinte: EMPREINTE, modeleIa: 'claude-sonnet-5-5', luLe: h(1),
    });
  };
  const lire = (id: number) => lireEnqueteDemande(base.db, id, MAINTENANT);
  const interrupteur = async (valeur: string | null) => {
    await base.sql`delete from parametres where cle = 'enquete_active'`;
    if (valeur !== null) await base.sql`insert into parametres (cle, valeur) values ('enquete_active', ${valeur})`;
  };

  it('interrupteur absent, « non » ou « oui » : seul « oui » ouvre', async () => {
    const d = await dossier();
    const x = await decision(d, 'm-a', h(3));
    await enquete(d.id, x, 1);
    await interrupteur(null);
    assert.equal((await lire(d.id)).active, false);
    assert.equal(enqueteDeLaDemande(await lire(d.id), false), null);
    await interrupteur('non');
    assert.equal(enqueteDeLaDemande(await lire(d.id), false), null);
    await interrupteur('oui');
    const l = await lire(d.id);
    assert.equal(l.active, true);
    assert.equal(l.derniereDecisionId, x);
    assert.equal(enqueteDeLaDemande(l, false)?.etat, 'Colis en chemin');
  });

  it('dernière version lue ; aucune enquête : rien', async () => {
    await interrupteur('oui');
    const d = await dossier();
    const x = await decision(d, 'm-b', h(3));
    assert.equal((await lire(d.id)).enquete, null);
    assert.equal(enqueteDeLaDemande(await lire(d.id), false), null);
    await enquete(d.id, x, 1, 'en_preparation');
    await enquete(d.id, x, 2, 'livre');
    const l = await lire(d.id);
    assert.equal(l.enquete?.version, 2);
    assert.equal(enqueteDeLaDemande(l, false)?.etat, 'Colis livré');
  });

  it('un nouveau message après l\'enquête la rend périmée ; une décision de l\'exécuteur aussi', async () => {
    await interrupteur('oui');
    const d = await dossier();
    const x = await decision(d, 'm-c', h(5));
    await enquete(d.id, x, 1);
    assert.ok(enqueteDeLaDemande(await lire(d.id), false) !== null);
    const y = await decision(d, 'm-c2', h(2));
    assert.equal((await lire(d.id)).derniereDecisionId, y);
    assert.equal(enqueteDeLaDemande(await lire(d.id), false), null, 'nouveau message : périmée');
    await enquete(d.id, y, 2);
    assert.ok(enqueteDeLaDemande(await lire(d.id), false) !== null, 'enquête de la nouvelle décision : montrée');
    const z = await decision(d, 'manuel:42', h(1));
    assert.equal((await lire(d.id)).derniereDecisionId, z);
    assert.equal(enqueteDeLaDemande(await lire(d.id), false), null, 'décision de l\'exécuteur : périmée');
  });

  it('même heure de décision : la plus grande id, comme le passage ; concordance avec dossiersAEnqueter', async () => {
    await interrupteur('oui');
    const d = await dossier();
    const premier = await decision(d, 'm-d1', h(2));
    const second = await decision(d, 'm-d2', h(2));
    assert.ok(second > premier);
    const l = await lire(d.id);
    assert.equal(l.derniereDecisionId, second);
    const passageVoit = (await dossiersAEnqueter(base.db, 100)).find((x) => x.dossierId === d.id);
    assert.equal(passageVoit?.decisionId, l.derniereDecisionId, 'la page et le passage parlent de la même décision');
  });

  it('demande close ou dernière décision marquée « C\'est réglé » : traitée, ni action ni réponse type ; l\'état reste', async () => {
    await interrupteur('oui');
    const d = await dossier();
    const x = await decision(d, 'm-e', h(3));
    await enquete(d.id, x, 1);
    assert.equal((await lire(d.id)).traitee, false);
    assert.equal(enqueteDeLaDemande(await lire(d.id), false)?.action, 'À faire : attendre le transporteur.');
    // Marque posée AVANT la décision (ancienne exception) : ne compte pas, comme marquesDesDecisions.
    await base.db.insert(s.exceptionsTraitees).values({ decisionId: x, traiteePar: 'equipe@exemple.test', traiteeLe: h(4) });
    assert.equal((await lire(d.id)).traitee, false, 'marque antérieure à la décision');
    await base.sql`update exceptions_traitees set traitee_le = ${h(1).toISOString()} where decision_id = ${x}`;
    const reglee = enqueteDeLaDemande(await lire(d.id), false)!;
    assert.equal(reglee.etat, 'Colis en chemin');
    assert.equal(reglee.action, null);
    assert.equal(reglee.modele, null);
    // « Pas réglé » retire la marque : l'action revient.
    await base.sql`delete from exceptions_traitees where decision_id = ${x}`;
    assert.ok(enqueteDeLaDemande(await lire(d.id), false)?.action !== null);
    // Close : clos_le posé, ou sans message depuis 30 jours.
    await base.sql`update dossiers set clos_le = ${h(1).toISOString()} where id = ${d.id}`;
    const close = enqueteDeLaDemande(await lire(d.id), false)!;
    assert.equal(close.action, null);
    assert.equal(close.modele, null);
    await base.sql`update dossiers set clos_le = null, maj_le = ${h(24 * 31).toISOString()} where id = ${d.id}`;
    assert.equal((await lire(d.id)).traitee, true, 'sans message depuis 31 jours');
    await base.sql`update dossiers set maj_le = ${h(24 * 29).toISOString()} where id = ${d.id}`;
    assert.equal((await lire(d.id)).traitee, false, '29 jours : encore ouverte');
  });
});
