// Écran « Litiges Futurlog » (LITIGES-FUTURLOG-1222) par le RENDU RÉEL (react-dom/server) sur une base locale jetable (SAV_TEST_DATABASE_URL, migrée),
// remplie en SQL puis par le vrai magasin ; le bloc d'une demande rendu de même. Seuls la base de l'application (lib/base.ts), `server-only` et les
// actions serveur (aucune session ici) sont remplacés. Données fictives ; sans base, les tests de page sautent.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { changerEtatLitige, creerLitige, litigesDeLaDemande } from '../../store/litiges.ts';
import { reglerDemandes } from '../../store/traitement.ts';
import type { LitigeLu } from '../../store/litiges.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { LITIGES, CAUSES, ETATS, BOUTONS_ETAT } from './vocabulaire-litiges.ts';
import { menuDe } from './role.ts';
import { perimetreEcran } from './perimetre.ts';
import { phraseJournal } from './journal-reglages.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-des-litiges-0123456789abcdef';
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
(globalThis as unknown as Record<string, unknown>).__litiges = { base: () => { if (reelle === null) throw new Error('base lue'); return reelle; } };
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (/^next\/[a-z-]+$/.test(specifier)) return suite(`${specifier}.js`, context);
    if (specifier.endsWith('/lib/base.ts')) return { url: `data:text/javascript,${encodeURIComponent('export const base = (...a) => globalThis.__litiges.base(...a);')}`, shortCircuit: true };
    if (specifier === './commandes-litiges.ts') return { url: `data:text/javascript,${encodeURIComponent('export const ajouterAuxLitiges = async () => {}; export const ecarterProposition = async () => {}; export const changerEtat = async () => {}; export const corrigerLitige = async () => {}; export const noterDepuisTicket = async () => {};')}`, shortCircuit: true };
    if (specifier === './commandes-litige.ts') return { url: `data:text/javascript,${encodeURIComponent('export const noterLitige = async () => {};')}`, shortCircuit: true };
    return suite(specifier, context);
  },
  load(url, context, suite) {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return suite(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

type Page = { default: (p: { searchParams: Promise<Record<string, string>> }) => Promise<unknown> };
const page = (await import(new URL('../app/(app)/litiges/page.tsx', import.meta.url).href)) as Page;
type Bloc = { LitigeDemande: (p: { dossierId: number; commandes: readonly string[]; litiges: readonly LitigeLu[] | null; retour: string | null }) => unknown };
const bloc = (await import(new URL('../app/(app)/dossiers/[id]/litige.tsx', import.meta.url).href)) as Bloc;
const rendre = async (q: Record<string, string> = {}): Promise<string> => renderToStaticMarkup((await page.default({ searchParams: Promise.resolve(q) })) as never);
const rendreBloc = (p: Parameters<Bloc['LitigeDemande']>[0]): string => renderToStaticMarkup(createElement(bloc.LitigeDemande as never, p));
const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' '); // \s : l'espace insécable des montants aussi
const section = (html: string, cle: string): string => new RegExp(`data-litiges="${cle}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';

describe('menu, périmètre, mots et journal', () => {
  it('« Litiges » juste après « Non expédiées », en bêta', () => {
    const e = menuDe('equipe')[0]!.entrees.map((x) => x.href);
    assert.equal(e[e.indexOf('/commandes-non-expediees') + 1], '/litiges');
    assert.equal(menuDe('equipe')[0]!.entrees.find((x) => x.href === '/litiges')!.libelle, 'Litiges');
    assert.equal(perimetreEcran('/litiges'), 'beta');
  });
  it('aucun mot interdit pour l’équipe (« ticket » excepté : le mot de la page d’une demande), aucun tiret cadratin', () => {
    const tous = [LITIGES.intro, LITIGES.aideAVerifier, LITIGES.texteAide, LITIGES.noterAide, LITIGES.indisponible, LITIGES.sansMontant(2), LITIGES.ticket, LITIGES.aFuturlog, LITIGES.voirLitige, LITIGES.aucunLitige, ...Object.values(LITIGES.colonnes), LITIGES.ordre, LITIGES.videClientes, ...Object.values(LITIGES.onglets), ...Object.values(LITIGES.filtres), ...Object.values(LITIGES.etatTicket), ...Object.values(LITIGES.cliente),
      ...Object.values(CAUSES), ...Object.values(ETATS), ...Object.values(BOUTONS_ETAT), ...Object.values(LITIGES.notes).map((n) => n.texte), LITIGES.texte.debut, LITIGES.texte.fin];
    for (const t of tous) {
      assert.deepEqual(trouverMotsInterdits(t).filter((m) => m.regle !== 'ticket'), [], t);
      assert.doesNotMatch(t, /—/, t);
    }
  });
  it('journal des réglages : une phrase sans code', () => {
    assert.equal(phraseJournal({ cle: 'litige_futurlog', avant: null, apres: 'a_reclamer', motif: 'litige 3' }).changement, 'noté : À réclamer');
    assert.equal(phraseJournal({ cle: 'litige_futurlog', avant: 'reclame', apres: 'accepte', motif: 'litige 3' }).changement, 'Réclamé → Accepté par Futurlog');
  });
});

describe('écran « Litiges Futurlog » rendu pour de vrai', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let dossierId = 0;
  before(async () => {
    base = ouvrir(URL_BASE!);
    reelle = base;
    await base.sql`truncate litiges_futurlog, fiches_remboursement, gestes, tickets_portail, tickets, decisions, dossiers_fils, dossiers, fils, passages, journal_reglages restart identity cascade`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15400', 'AUTO', now()) returning id`;
    dossierId = d!.id as number;
  });
  after(async () => { await base?.fermer(); });

  it('rien : trois totaux à zéro, sections vides dites, aucun texte à copier', async () => {
    const html = await rendre();
    for (const [cle, v] of [['a_reclamer', '0,00 €'], ['reclame', '0,00 €'], ['regle', '0,00 €']]) assert.match(html, new RegExp(`data-total="${cle}"><p class="carte-libelle">[^<]*</p><p class="valeur marge-nulle">${v!.replace(' ', '\u00a0')}</p>`), cle);
    assert.match(texte(html), /Rien à vérifier\./);
    assert.match(texte(html), /Rien à réclamer\./);
    assert.equal(section(html, 'texte'), '');
    assert.doesNotMatch(html, /<form/);
    assert.match(texte(html), /Aucun ticket ici\./);
  });

  it('proposition : cause choisie d’après la réclamation, montant prérempli, lien vers la demande', async () => {
    await base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, dossier_id) values ('400001', 'en_cours', 'open', '#15400', now(), now(), 0, now(), ${dossierId})`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, etat, montant_propose_centimes, validee_par, validee_le, faite_par, faite_le)
      values (${dossierId}, '#15400', 'perte_choix', false, 'faite', 1250, 'a@exemple.test', now(), 'a@exemple.test', now())`;
    const html = await rendre();
    const p = section(html, 'a_verifier');
    assert.match(p, /data-proposition="#15400"/);
    assert.match(p, /<option value="autre" selected="">Autre problème<\/option>/);
    assert.match(p, /name="montant"[^>]*value="12,50"/);
    assert.match(p, new RegExp(`href="/dossiers/${dossierId}"`));
    assert.match(texte(p), /Remboursée : 12,50 € · Ticket 400001/);
    assert.match(p, /data-ecarter-litige="#15400"[^>]*>Pas un litige</);
    assert.match(texte(p), /Ajouter aux litiges/);
  });

  it('litiges par état : seuls les boutons utiles, totaux, texte à copier des seules commandes à réclamer', async () => {
    const note = async (commande: string, montant: number | null) => (await creerLitige(base.db, { commande, cause: 'colis_perdu', montantCentimes: montant, ticketFuturlog: commande === '#15400' ? '400001' : null, dossierId, auteur: 'a@exemple.test' })).id;
    await note('#15400', 1250);
    await note('#15401', null);
    const reclame = await note('#15402', 2000);
    const regle = await note('#15403', 3000);
    const va = (id: number, attendu: 'a_reclamer' | 'reclame', vers: 'reclame' | 'regle', m?: number) => changerEtatLitige(base.db, { id, attendu, vers, auteur: 'a@exemple.test', le: new Date('2026-12-22T10:00:00Z'), montantRegleCentimes: m });
    await va(reclame, 'a_reclamer', 'reclame');
    await va(regle, 'a_reclamer', 'reclame');
    await va(regle, 'reclame', 'regle', 2500);
    const html = await rendre({ litige: 'ajoute' });
    assert.match(texte(html), /Litige noté\./);
    assert.match(html, /data-total="a_reclamer"><p class="carte-libelle">À réclamer<\/p><p class="valeur marge-nulle">12,50\u00a0€<\/p>/);
    assert.match(html, /data-total="reclame">.*?20,00\u00a0€/);
    assert.match(html, /data-total="regle">.*?25,00\u00a0€/);
    assert.match(texte(html), /1 litige sans montant/);
    assert.doesNotMatch(section(html, 'a_verifier'), /data-proposition/, 'déjà noté : plus proposé');
    const boutons = (s: string) => [...s.matchAll(/data-etat-litige="([a-z_]+)"/g)].map((m) => m[1]);
    assert.deepEqual(boutons(section(html, 'a_reclamer')), ['reclame', 'sans_suite', 'reclame', 'sans_suite']);
    assert.deepEqual(boutons(section(html, 'reclames')), ['accepte', 'refuse', 'regle', 'sans_suite']);
    assert.equal(section(html, 'clos'), '', 'les litiges clos sont dans « Réglés »');
    const regles = await rendre({ vue: 'regles' });
    assert.deepEqual(boutons(section(regles, 'clos')), []);
    assert.match(texte(section(regles, 'clos')), /#15403 · Colis perdu · Réglé 30,00 € · Reçu : 25,00 € · Clos le 22\/12\/2026/);
    const copie = /<div[^>]*data-texte-futurlog[^>]*>([\s\S]*?)<\/div>/.exec(html)![1]!;
    assert.match(copie, /L’équipe Brow\.X$/, 'la signature est dans le bloc');
    assert.match(copie, /- Commande #15400 : colis perdu, 12,50\u00a0€ \(ticket 400001\)\n- Commande #15401 : colis perdu, montant à préciser\n/);
    assert.doesNotMatch(copie, /#15402|#15403/);
    assert.match(html, /name="attendu" value="reclame"/);
    assert.match(await rendre({ litige: '"><img x>' }), /data-note-litige="&quot;&gt;&lt;img x&gt;">Rien n’a été noté\./, 'code inconnu : échappé, message fixe');
  });

  it('bloc d’une demande : état et lien, bouton « Noter un litige Futurlog » avec les commandes de la demande ; sans table (null) : rien', async () => {
    const litiges = await litigesDeLaDemande(base.db, dossierId, ['#15400']);
    const html = rendreBloc({ dossierId, commandes: ['#15400', '#15999'], litiges, retour: null });
    assert.match(texte(html), /Litige Futurlog #15400 : Colis perdu, à réclamer\./);
    assert.match(html, /href="\/litiges"/);
    assert.match(texte(html), /Noter un litige Futurlog/);
    assert.match(html, /<option value="#15999">/);
    assert.equal(rendreBloc({ dossierId, commandes: ['#15400'], litiges: null, retour: null }), '');
    assert.equal(rendreBloc({ dossierId, commandes: [], litiges: [], retour: null }), '');
  });

  it('table absente : l’écran le dit, sans lever', async () => {
    await base.sql`alter table litiges_futurlog rename to litiges_futurlog_cachee`;
    try {
      assert.match(texte(await rendre()), /pas encore disponibles/);
    } finally {
      await base.sql`alter table litiges_futurlog_cachee rename to litiges_futurlog`;
    }
  });
});

// LITIGES-SUIVI-1223 : les trois vues par le rendu réel, sur base jetable. « C'est réglé » passe par le vrai geste (store/traitement.ts).
describe('suivi des litiges : trois vues sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const ids: Record<string, number> = {};
  const jours = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  let p = 0;
  let n = 0;
  const dossier = async (nom: string, commande: string | null, o: { exception?: boolean; intention?: string; client?: string } = {}) => {
    n += 1;
    const fil = `suivi-${n}`;
    await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, ouvert_le, maj_le, demandeur_hache) values (${commande}, 'AUTO', ${jours(9)}, ${jours(1)}, ${o.client ?? null}) returning id`;
    ids[nom] = d!.id as number;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${ids[nom]!}, ${fil})`;
    const route = o.exception ? 'exception' : 'aucune_action';
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, intention_a, dossier_id, decide_le)
      values (${p}, ${fil}, ${`m-${n}`}, 'v-test', ${route}, ${route}, '{}', 'formulaire_non_conforme', '§test', false, ${o.intention ?? null}, ${ids[nom]!}, ${jours(3)})`;
  };
  const ticket = (numero: string, statut: string, commande: string | null, o: { dernier?: number; auteur?: 'futurlog' | 'marchand'; dossier?: number; cree?: number; maj?: number } = {}) => base.sql`
    insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, dernier_message_le, dernier_auteur, dernier_message_empreinte, releve_le, dossier_id)
    values (${numero}, ${statut}, 'open', ${commande}, ${jours(o.cree ?? 5)}, ${jours(o.maj ?? 1)}, 1, ${o.dernier === undefined ? null : jours(o.dernier)}, ${o.dernier === undefined ? null : (o.auteur ?? 'futurlog')},
      ${o.dernier === undefined ? null : 'a'.repeat(64)}, now(), ${o.dossier ?? null})`;
  const ligne = (html: string, numero: string): string => new RegExp(`data-ticket="${numero}"[\\s\\S]*?(?=data-ticket="|</tbody>)`).exec(html)?.[0] ?? '';
  const numeros = (html: string): string[] => [...html.matchAll(/data-ticket="(\d+)"/g)].map((m) => m[1]!);
  const demandes = (html: string): number[] => [...html.matchAll(/data-demande="(\d+)"/g)].map((m) => Number(m[1]));
  const onglet = (html: string, vue: string): string => texte(new RegExp(`data-vue="${vue}"[^>]*>([\\s\\S]*?)</a>`).exec(html)?.[1] ?? '').replace(/ /g, ' ').trim();

  before(async () => {
    process.env.SHOPIFY_STORE_HANDLE = 'boutique-test';
    base = ouvrir(URL_BASE!);
    reelle = base;
    await base.sql`truncate litiges_futurlog, lectures_gardees, fiches_remboursement, gestes, tickets_portail, tickets, exceptions_traitees, decisions, dossiers_fils, dossiers, fils, passages, journal_reglages restart identity cascade`;
    const [x] = await base.sql`insert into passages (statut, mode, debut, fin, comptes) values ('reussi', 'brouillon', ${jours(10)}, ${jours(10)}, '{}') returning id`;
    p = x!.id as number;
    await dossier('regler', '#20001', { exception: true, client: 'e'.repeat(64) });
    await base.sql`insert into lectures_gardees (cle, valeur, lu_le) values (${`noms:cliente:${'e'.repeat(64)}`}, ${'{"id":null,"nom":"Camille Martin"}'}::text::jsonb, now())`;
    await dossier('nonRecu', '#20002', { intention: 'livre_non_recu', exception: true });
    await dossier('facture', '#20003', { intention: 'facture', exception: true });
    await dossier('ancienne', '#20004');
    await base.sql`update dossiers set clos_le = ${jours(2)} where id = ${ids.ancienne!}`;
    await dossier('nouvelle', '#20004', { exception: true });
    await ticket('500001', 'en_cours', '#20001', { dernier: 2, auteur: 'marchand' });
    await creerLitige(base.db, { commande: '#20001', cause: 'colis_perdu', montantCentimes: 1500, ticketFuturlog: '500001', dossierId: ids.regler!, auteur: 'a@exemple.test' });
    await base.sql`update litiges_futurlog set etat = 'reclame', reclame_le = now() where commande = '#20001'`;
    await ticket('112195', 'attente_nous', '#18289', { dernier: 1 });
    await ticket('113742', 'attente_nous', '#18289', { dernier: 4 });
    await creerLitige(base.db, { commande: '#18289', cause: 'colis_abime', montantCentimes: 700, ticketFuturlog: null, dossierId: null, auteur: 'a@exemple.test' });
    await ticket('500002', 'attente_futurlog', null);
    await ticket('500003', 'autre', '#20004', { dernier: 8 });
  });
  after(async () => { await base?.fermer(); });

  it('Avec Futurlog : compteurs, filtres, tri, liens directs, étiquettes, montant montré une seule fois', async () => {
    const html = await rendre();
    assert.equal(onglet(html, 'futurlog'), 'Avec Futurlog (5)');
    assert.deepEqual([...html.matchAll(/data-filtre="[A-Za-z]+"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => texte(m[1]!)),
      ['En attente de notre réponse (2)', 'En cours chez Futurlog (2)', 'Tous (5)']);
    assert.deepEqual(numeros(html), ['113742', '112195', '500003', '500001', '500002'], 'à nous d’abord, puis le plus ancien message (sans message : mise à jour)');
    assert.deepEqual(numeros(await rendre({ filtre: 'attente' })), ['113742', '112195']);
    assert.deepEqual(numeros(await rendre({ filtre: 'chezFuturlog' })), ['500001', '500002']);
    assert.match(ligne(html, '112195'), /href="https:\/\/my\.futurlog\.com\/Support\/112195" target="_blank" rel="noopener noreferrer"/);
    assert.match(ligne(html, '112195'), /href="\/api\/commande-shopify\?numero=%2318289" target="_blank"/);
    assert.match(texte(ligne(html, '112195')), /En attente de notre réponse N° 112195 ↗ .*#18289 ↗ Futurlog, le .*Ouvert depuis 5 jours Pas de demande liée/);
    assert.match(texte(ligne(html, '500001')), /En cours À Futurlog de répondre N° 500001 .* Nous, le .* Cliente : à répondre/);
    assert.match(texte(ligne(html, '500002')), /En cours À Futurlog de répondre N° 500002 .*Commande non lue Aucun message lu .*Pas de demande liée/);
    assert.doesNotMatch(ligne(html, '500002'), /data-noter-ticket/);
    assert.match(ligne(html, '500003'), new RegExp(`href="/dossiers/${ids.nouvelle}"`), 'deux demandes sur la commande : celle qui est ouverte');
    assert.match(texte(ligne(html, '500003')), /Autre état N° 500003 .*Cliente : à répondre/);
    assert.match(ligne(html, '500003'), /data-noter-ticket="500003"/);
    assert.match(texte(ligne(html, '113742')), /Colis abîmé · À réclamer · 7,00 €/, 'litige sans ticket : la première ligne de la commande');
    assert.doesNotMatch(texte(ligne(html, '112195')), /7,00/);
    assert.match(texte(ligne(html, '500001')), /Colis perdu · Réclamé · 15,00 €/);
    const id = /data-litige-ticket="(\d+)"/.exec(ligne(html, '500001'))![1]!;
    assert.match(ligne(html, '500001'), new RegExp(`href="/litiges#litige-${id}"`));
    assert.match(html, new RegExp(`<li id="litige-${id}"`), 'le lien mène à la carte du litige');
    assert.doesNotMatch(html.slice(html.indexOf('data-tickets'), html.indexOf('</table>')), /data-etat-litige/, 'aucun geste d’argent dans le tableau');
    assert.equal(html.split('data-etat-litige="reclame"').length - 1, html.split('data-etat="a_reclamer"').length - 1, '« Je l’ai réclamé » une seule fois par litige');
  });

  it('Avec les clientes : ticket, litige noté ou sujet de litige ; une demande close ou sans litige n’y est pas', async () => {
    const html = await rendre({ vue: 'clientes' });
    assert.deepEqual(demandes(html).sort((a, b) => a - b), [ids.regler, ids.nonRecu, ids.nouvelle].map(Number).sort((a, b) => a - b));
    assert.equal(onglet(html, 'clientes'), 'Avec les clientes (3)');
    assert.match(texte(html), /Camille Martin/);
    assert.match(texte(html), /Livré non reçu/);
  });

  it('« C’est réglé » côté cliente ne ferme ni le ticket Futurlog ni le litige noté : ils restent dans « Avec Futurlog »', async () => {
    const etat = async () => [await base.sql`select * from tickets_portail order by ticket_futurlog`, await base.sql`select * from litiges_futurlog order by id`];
    const avant = await etat();
    assert.equal(await reglerDemandes(base.db, { auteur: 'a@exemple.test', dossierIds: [ids.regler!] }), 1);
    assert.deepEqual(await etat(), avant);
    const html = await rendre();
    assert.match(texte(ligne(html, '500001')), /En cours À Futurlog de répondre .*Cliente : réglé/);
    assert.match(section(html, 'reclames'), /#20001[\s\S]*data-etat-litige="regle"/);
    assert.equal(demandes(await rendre({ vue: 'clientes' })).includes(ids.regler!), false);
    // Futurlog attend notre réponse : la cliente, elle, reste réglée.
    await base.sql`update tickets_portail set statut = 'attente_nous', dernier_auteur = 'futurlog' where ticket_futurlog = '500001'`;
    assert.match(texte(ligne(await rendre(), '500001')), /En attente de notre réponse .*Cliente : réglé/);
    // Demande ouverte où rien n'est à répondre à la cliente : la question de Futurlog ne la met pas « à répondre ».
    await dossier('calme', '#20005');
    await ticket('500004', 'attente_nous', '#20005', { dernier: 1 });
    assert.match(texte(ligne(await rendre(), '500004')), /En attente de notre réponse .*Cliente : rien à répondre/);
    // Demande ouverte dont la seule suite est chez Futurlog : présente dans « Avec les clientes » ; réglée, elle en sort et son ticket reste.
    await dossier('chez', '#20006');
    await ticket('500005', 'en_cours', '#20006', { dernier: 1, auteur: 'marchand' });
    const vues = demandes(await rendre({ vue: 'clientes' }));
    assert.ok(vues.includes(ids.calme!) && vues.includes(ids.chez!), 'ticket seul : en cours ou à nous');
    assert.match(texte(ligne(await rendre(), '500005')), /En cours À Futurlog de répondre .*Cliente : attend Futurlog/);
    assert.equal(await reglerDemandes(base.db, { auteur: 'a@exemple.test', dossierIds: [ids.calme!, ids.chez!] }), 2);
    const apres = demandes(await rendre({ vue: 'clientes' }));
    assert.equal(apres.includes(ids.calme!) || apres.includes(ids.chez!), false);
    assert.match(texte(ligne(await rendre(), '500005')), /En cours À Futurlog de répondre .*Cliente : réglé/);
  });

  it('Réglés : 60 jours, 50 par page, litiges clos avec le montant reçu', async () => {
    for (let i = 0; i < 52; i += 1) await ticket(String(600000 + i), 'resolu', null, { maj: 1 + i / 100 });
    await ticket('699999', 'resolu', null, { maj: 61 });
    await base.sql`update litiges_futurlog set etat = 'regle', montant_regle_centimes = 1200, clos_le = now() where commande = '#20001'`;
    const un = await rendre({ vue: 'regles' });
    assert.equal(onglet(un, 'regles'), 'Réglés (53)');
    assert.equal(numeros(un).length, 50);
    assert.match(texte(section(un, 'clos')), /#20001 · Colis perdu · Réglé 15,00 € · Reçu : 12,00 €/);
    assert.match(un, /href="\/litiges\?vue=regles&amp;page=2"/);
    const deux = await rendre({ vue: 'regles', page: '2' });
    assert.deepEqual(numeros(deux), ['600050', '600051']);
    assert.doesNotMatch(un + deux, /699999/);
    assert.equal(numeros(await rendre()).includes('600000'), false);
  });

  it('table des litiges absente : les tickets restent, la partie argent le dit, aucune vue ne lève', async () => {
    await base.sql`alter table litiges_futurlog rename to litiges_futurlog_cachee`;
    try {
      const html = await rendre();
      assert.ok(numeros(html).includes('112195'));
      assert.match(texte(html), /pas encore disponibles/);
      assert.ok(demandes(await rendre({ vue: 'clientes' })).includes(ids.nonRecu!));
      assert.match(texte(await rendre({ vue: 'regles' })), /pas encore disponibles/);
    } finally {
      await base.sql`alter table litiges_futurlog_cachee rename to litiges_futurlog`;
    }
  });
});
