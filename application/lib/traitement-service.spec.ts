// Ce que le service a fait ou aurait fait (lot « Demandes justes ») : phrases pures, conditionnel tant que rien n'est parti, comparaison avec l'équipe,
// et journal d'une demande « Ce que le service a fait » (lib/demandes.ts actionsDuService).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ElementChronologie } from '../../store/vue-client.ts';
import type { TraitementLu } from './demandes-base.ts';
import { actionsDuService, quand, traitementDemande } from './demandes.ts';
import { phraseAurait, traitementEnMots } from './traitement-service.ts';
import { estSurPourEquipe } from './mots-equipe.ts';
import { DEMANDE, MODELE_EQUIPE, TRAITEMENT } from './vocabulaire-equipe.ts';
import { estCodeRedaction } from '../../core/redaction.ts';

const MAINTENANT = new Date('2026-11-15T14:00:00Z');
const le = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 14, h, m));
const vide: TraitementLu = { decision: null, ombre: null, envoi: null, ticket: null, reponseEquipe: null };
const ombre = (routeAujourdhui: string, codeMessage: string | null = null) => ({ dossier: 1, decision: 9, route: routeAujourdhui, routeAujourdhui, codeMessage, motif: 'suivi_reconnu', calculeLe: le(10) });

describe('phrases du service : conditionnel tant que rien n\'est parti', () => {
  it('une réponse type nommée, une réclamation, une relance, sinon « répondu seul »', () => {
    assert.equal(phraseAurait('modele_brow_x', 'T3'), `Le service aurait envoyé la réponse type « ${MODELE_EQUIPE.T3} ».`);
    assert.equal(phraseAurait('flux_1_C', null, ['F1']), 'Le service aurait ouvert une réclamation Futurlog (colis immobile).');
    assert.equal(phraseAurait('flux_3', null, ['F4']), 'Le service aurait relancé Futurlog (erreur de préparation).');
    assert.equal(phraseAurait('flux_2', null), TRAITEMENT.auraitRepondu);
    assert.equal(phraseAurait('exception', null), null);
    assert.equal(phraseAurait('aucune_action', 'T1'), null);
  });
  it('« a envoyé » seulement avec une ligne d\'envoi partie ; planifiée ou en cours : « va envoyer »', () => {
    const dire = (d: Date) => quand(d, MAINTENANT);
    assert.equal(traitementEnMots({ ...vide, envoi: { statut: 'envoye', codeMessage: 'T1', le: le(9, 5) } }, dire).service, `Le service a envoyé la réponse type « ${MODELE_EQUIPE.T1} » hier à 10 h 05.`);
    assert.equal(traitementEnMots({ ...vide, envoi: { statut: 'planifie', codeMessage: 'T1', le: le(9, 5) } }, dire).service, `Le service va envoyer la réponse type « ${MODELE_EQUIPE.T1} ».`);
    assert.match(traitementEnMots({ ...vide, ticket: { statut: 'cree', codeAction: 'F1', le: le(9) } }, dire).service!, /^Le service a ouvert une réclamation Futurlog \(colis immobile\) hier/);
    assert.match(traitementEnMots({ ...vide, ticket: { statut: 'prevu', codeAction: 'F1', le: le(9) } }, dire).service!, /^Le service va ouvrir/);
  });
  it('ombre : aurait envoyé ou aurait laissé à l\'équipe avec sa raison, comparé à ce que l\'équipe a fait', () => {
    const dire = (d: Date) => quand(d, MAINTENANT);
    const t = traitementDemande({ ...vide, ombre: { ...ombre('modele_brow_x', 'T3'), motif: 'suivi_reconnu' }, reponseEquipe: { source: 'gmail', le: le(7, 16) } }, MAINTENANT);
    assert.equal(t.service, `Le service aurait envoyé la réponse type « ${MODELE_EQUIPE.T3} ».`);
    assert.equal(t.equipe, 'Vous avez répondu dans Gmail hier à 8 h 16.');
    assert.equal(traitementEnMots({ ...vide, ombre: ombre('exception') }, dire, 'photos à regarder').service, 'Le service l’aurait laissée à l’équipe : photos à regarder.');
    assert.equal(traitementEnMots({ ...vide, ombre: ombre('exception') }, dire).service, 'Le service l’aurait laissée à l’équipe.');
    assert.equal(traitementEnMots({ ...vide, reponseEquipe: { source: 'application', le: null } }, dire).equipe, 'Vous avez répondu depuis l’application.');
  });
  it('la décision réelle (route vers une réponse type) passe avant l\'ombre ; rien de lu : aucune phrase', () => {
    const dire = (d: Date) => quand(d, MAINTENANT);
    const t = traitementEnMots({ ...vide, decision: { id: 1, route: 'modele_brow_x', codeMessage: 'T10', actions: [], le: le(8) }, ombre: ombre('exception') }, dire);
    assert.equal(t.service, `Le service aurait envoyé la réponse type « ${MODELE_EQUIPE.T10} ».`);
    assert.deepEqual(traitementEnMots(vide, dire), { service: null, equipe: null });
  });
  it('aucune phrase ne porte un mot interdit pour l\'équipe (code T3, « route », « ombre », « ticket »…)', () => {
    const dire = (d: Date) => quand(d, MAINTENANT);
    for (const t of [
      { ...vide, ombre: ombre('modele_brow_x', 'T3'), reponseEquipe: { source: 'gmail' as const, le: le(7) } },
      { ...vide, ombre: ombre('exception'), reponseEquipe: { source: 'application' as const, le: null } },
      { ...vide, ticket: { statut: 'cree', codeAction: 'F2', le: le(9) } }, { ...vide, envoi: { statut: 'envoye', codeMessage: 'T12', le: le(9) } },
      { ...vide, decision: { id: 1, route: 'flux_1_C', codeMessage: null, actions: ['F1'] as never, le: le(8) } },
    ] as TraitementLu[]) {
      const m = traitementEnMots(t, dire, 'photos à regarder');
      for (const x of [m.service, m.equipe]) if (x !== null) assert.ok(estSurPourEquipe(x), x);
    }
  });
});

describe('journal « Ce que le service a fait » : vrai et au conditionnel', () => {
  const decision = (id: number, routeAujourdhui: string, motif: string, h: number, message = `m-${id}`): Extract<ElementChronologie, { genre: 'decision' }> =>
    ({ genre: 'decision', le: le(h), id, filId: 'f', messageGmail: message, intentionA: 'suivi_colis', intentionB: null, route: routeAujourdhui, routeAujourdhui, motif, regle: 'r', urgente: false, codeMessage: null, modele: null, langue: null });

  it('réponse tapée dans Gmail avant la lecture : « Rien : vous aviez déjà répondu dans Gmail à 8 h 16 », jamais « Laissée pour vous »', () => {
    const a = actionsDuService([decision(1, 'exception', 'fil_humain', 9)], [], { maintenant: MAINTENANT, reponseGmailLe: le(7, 16), derniereDecision: 1 });
    assert.equal(a[0]!.texte, 'Le service n’a rien fait : vous aviez déjà répondu dans Gmail hier à 8 h 16.');
    assert.doesNotMatch(a[0]!.texte, /la demande vous attend/);
  });
  it('motif `fil_humain` sans date de réponse connue : « Rien : vous aviez déjà répondu dans Gmail » sans heure, jamais « Laissée pour vous » (contre-exemple de la revue)', () => {
    for (const ctx of [{ maintenant: MAINTENANT }, { maintenant: MAINTENANT, reponseGmailLe: null, derniereDecision: 1 }, { maintenant: MAINTENANT, reponseGmailLe: le(11), derniereDecision: 1 }]) {
      const a = actionsDuService([decision(1, 'exception', 'fil_humain', 9)], [], ctx);
      assert.equal(a[0]!.texte, 'Le service n’a rien fait : vous aviez déjà répondu dans Gmail.');
    }
  });
  it('motif `fil_humain` d\'une décision plus ancienne que la dernière : « Rien » aussi (pas seulement la dernière décision)', () => {
    const a = actionsDuService([decision(1, 'exception', 'fil_humain', 9), decision(2, 'exception', 'photos_a_voir', 12)], [], { maintenant: MAINTENANT, derniereDecision: 2, reponseGmailLe: le(13) });
    assert.equal(a.find((x) => x.le.getTime() === le(9).getTime())!.texte, 'Le service n’a rien fait : vous aviez déjà répondu dans Gmail.');
  });
  it('exception d\'un autre motif : « Laissée pour vous » reste vrai, avec sa raison', () => {
    assert.match(actionsDuService([decision(1, 'exception', 'texte_a_lire_pieces', 9)], [], { maintenant: MAINTENANT })[0]!.texte, /^Le service n’a pas répondu seul, la demande vous attend\. Pourquoi : photos à regarder\.$/);
  });
  it('journal d\'une exception de réclamation ou de Futurlog : « Laissée pour vous : » une seule fois, Futurlog garde sa capitale', () => {
    const texte = (motif: string) => actionsDuService([decision(1, 'exception', motif, 9)], [], { maintenant: MAINTENANT })[0]!.texte;
    assert.equal(texte('mail_futurlog_a_lire'), 'Le service n’a pas répondu seul, la demande vous attend. Pourquoi : Futurlog a répondu, à lire dans Gmail.');
    assert.equal(texte('reclamation_mail_futurlog_recu'), 'Le service n’a pas répondu seul, la demande vous attend. Pourquoi : Futurlog a répondu à la réclamation, à regarder.');
    assert.equal(texte('reclamation_en_cours'), 'Le service n’a pas répondu seul, la demande vous attend. Pourquoi : réclamation en cours, point d’avancement.');
    assert.equal(texte('reclamation_deja_repondue'), 'Le service n’a pas répondu seul, la demande vous attend. Pourquoi : réclamation déjà répondue une fois, à vous de répondre.');
  });
  it('décision vers une réponse type sans envoi : conditionnel ; avec un envoi lié : la ligne de l\'envoi parle', () => {
    const d = { ...decision(2, 'modele_brow_x', 'suivi_reconnu', 9), codeMessage: 'T3' as const };
    assert.equal(actionsDuService([d], [], { maintenant: MAINTENANT })[0]!.texte, TRAITEMENT.luEtTrieAurait(`Le service aurait envoyé la réponse type « ${MODELE_EQUIPE.T3} ».`));
    const envoi = { genre: 'envoi', le: le(10), id: 5, decisionId: 2, filId: 'f', codeMessage: 'T3', modele: 'm', statut: 'envoye', detail: null } as never;
    const a = actionsDuService([d, envoi], [], { maintenant: MAINTENANT });
    assert.equal(a[0]!.texte, 'Le service a lu le message et l’a classé.', 'rien au conditionnel quand une ligne d\'envoi existe');
    assert.equal(a.length, 2);
  });
  it('réclamation prévue par la décision sans ligne de réclamation : « aurait ouvert »', () => {
    const d = decision(3, 'flux_1_C', 'colis_immobile_reclamation', 9);
    const a = actionsDuService([d], [], { maintenant: MAINTENANT, actionsDesDecisions: new Map([[3, ['F1']]]) });
    assert.match(a[0]!.texte, /aurait ouvert une réclamation Futurlog \(colis immobile\)/);
  });
  it('ombre : une ligne « avant votre réponse » à l\'heure de la décision recalculée', () => {
    const a = actionsDuService([decision(9, 'exception', 'fil_humain', 9)], [], {
      maintenant: MAINTENANT, ombre: { decision: 9, routeAujourdhui: 'modele_brow_x', codeMessage: 'T1', motif: 'suivi_reconnu' }, reponseGmailLe: le(11), derniereDecision: 9,
    });
    assert.equal(a.length, 2);
    assert.equal(a[1]!.texte, `Avant votre réponse : le service aurait envoyé la réponse type « ${MODELE_EQUIPE.T1} ».`);
    assert.equal(a[1]!.le.getTime(), le(9).getTime());
  });
  it('réponse de l\'équipe prévue depuis l\'application mais pas partie : jamais « Vous avez répondu »', () => {
    const dire = (d: Date) => quand(d, MAINTENANT);
    assert.equal(traitementEnMots({ ...vide, reponseEquipe: { source: 'application', le: le(9), partie: false } }, dire).equipe, TRAITEMENT.reponseVaPartir);
    assert.match(traitementEnMots({ ...vide, reponseEquipe: { source: 'application', le: le(9), partie: true } }, dire).equipe!, /^Vous avez répondu depuis l’application/);
  });
  it('aucune ligne du journal ne porte un mot interdit pour l\'équipe', () => {
    const d = { ...decision(2, 'modele_brow_x', 'suivi_reconnu', 9), codeMessage: 'T3' as const };
    const a = actionsDuService([d, decision(9, 'exception', 'fil_humain', 10)], [], { maintenant: MAINTENANT, ombre: { decision: 9, routeAujourdhui: 'exception', codeMessage: null, motif: 'suivi_reconnu' }, reponseGmailLe: le(7, 16), derniereDecision: 9 });
    for (const x of a) assert.ok(estSurPourEquipe(x.texte), x.texte);
  });
});

// RESUME-REPONSE-IA-1222 : aucune règle ne répondait, puis l'IA (voie C) a répondu à la même décision : jamais « la demande vous attend ».
describe('journal : une exception à laquelle l\'IA a répondu (voie C)', () => {
  const decision = (motif: string, id = 1): Extract<ElementChronologie, { genre: 'decision' }> =>
    ({ genre: 'decision', le: le(9), id, filId: 'f', messageGmail: `m-${id}`, intentionA: 'suivi_colis', intentionB: null, route: 'exception', routeAujourdhui: 'exception', motif, regle: 'r', urgente: false, codeMessage: null, modele: null, langue: null });
  const envoi = (codeMessage: string, statut = 'envoye', decisionId = 1) =>
    ({ genre: 'envoi', le: le(10), id: 7, decisionId, filId: 'f', codeMessage, modele: 'redaction', statut, detail: null }) as unknown as ElementChronologie;
  const ligne = (c: ElementChronologie[], ctx: Partial<NonNullable<Parameters<typeof actionsDuService>[2]>> = {}) =>
    actionsDuService(c, [], { maintenant: MAINTENANT, ...ctx }).map((a) => a.texte);
  const dit = (textes: string[]) => textes.includes(DEMANDE.redigeeParIA);

  it('envoyé, prévu ou planifié, sous `REDACTION` comme sous `REDACTION:<id>` : « l\'IA a écrit la réponse »', () => {
    for (const code of ['REDACTION', 'REDACTION:12']) for (const statut of ['envoye', 'prevu', 'planifie']) {
      assert.ok(dit(ligne([decision('state_code_inconnu'), envoi(code, statut)])), `${code} ${statut}`);
    }
  });
  it('motif `fil_humain` aussi (la conversation reprise par l\'équipe), avec ou sans lecture antérieure ni heure de réponse Gmail', () => {
    const ctx = { reponseGmailLe: le(7, 16), derniereDecision: 1 };
    const seul = ligne([decision('fil_humain'), envoi('REDACTION:12')], ctx);
    assert.ok(dit(seul), seul.join('|'));
    assert.ok(!seul.some((t) => /déjà répondu/.test(t)), seul.join('|'));
    const relu = ligne([{ ...decision('formulaire_non_conforme', 3), le: le(8) }, decision('fil_humain'), envoi('REDACTION')], ctx);
    assert.ok(dit(relu), relu.join('|'));
  });
  it('envoi annulé, en échec ou d\'issue incertaine : rien n\'est dit parti, la demande attend l\'équipe', () => {
    for (const statut of ['annule', 'echec', 'ambigu']) {
      assert.ok(!dit(ligne([decision('state_code_inconnu'), envoi('REDACTION', statut)])), statut);
      assert.ok(!dit(ligne([decision('fil_humain'), envoi('REDACTION', statut)])), `fil_humain ${statut}`);
    }
  });
  it('un autre code, ou une rédaction d\'une autre décision : rien', () => {
    assert.ok(!dit(ligne([decision('state_code_inconnu'), envoi('T3')])));
    assert.ok(!dit(ligne([decision('state_code_inconnu'), envoi('REDACTION', 'envoye', 2)])));
  });
  it('la copie locale du code d\'envoi (lib/demandes.ts) reste celle de core/redaction.ts', () => {
    for (const code of ['REDACTION', 'REDACTION:12', 'REDACTION:', 'REDACTIONX', 'REDACTION_1', 'XREDACTION', 'redaction', 'T3']) {
      assert.equal(dit(ligne([decision('state_code_inconnu'), envoi(code)])), estCodeRedaction(code), code);
    }
  });
});
