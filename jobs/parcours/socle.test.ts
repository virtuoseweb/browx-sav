// Sentinelles du harnais (h12/auto-parcours.md §6, S0-1 à S0-11) : horloge qui coule des deux côtés, vrai `main` injectable, faux stricts, aucun
// appel dehors, positions par changerReglage. Sur base locale jetable seulement : SAV_TEST_DATABASE_URL (migrée par store/migrer.ts, comme le
// fait scripts/tests-base-ci.sh). S0-7 est déclarée la première : elle court sur une base où rien n'est posé.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { decisions } from '../../store/schema.ts';
import { RefusReglage, changerReglage } from '../../store/reglages.ts';
import { SANS_FILTRE, requeteFile, suiteEnBase } from '../../store/tableau.ts';
import { DEPS_PASSAGE_REELLES } from '../passage.ts';
import {
  BOITE, EXCEPTIONS_PREVUES, JOUR_MS, MOTIFS_PREVUS_VALIDATIONS, SUITES_PARCOURS, calendrierDePhase, aucunTodoDevenuVert, bilanFinal, verifierBilan, baseDuHarnais, classement, commande, creneauSuivant, defautsSansHorloge, expedition, invariants, monde, passer, photo, poser,
  regler, relecturesManquantes, toutAutomatique, viderViolationsFetch,
} from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

// Entrées de P1 (colis à 40 immobile), P3 (erreur de préparation) et P5 (annulation avant expédition), chacune avec son fil, sa cliente et sa commande.
const cas = (k: string, numero: string, intention: Parameters<typeof classement>[0]['intention'], texte: string, etat: number | null, c: Parameters<typeof commande>[2] = {}): Cas => ({
  fil: `50c1e0000000${k}`, cliente: `socle-${k}@exemple.test`, id: `s${k}`, texte, sortie: classement({ intention, numero, passages: [texte] }),
  commande: commande(`#${numero}`, `socle-${k}@exemple.test`, c), expedition: etat === null ? undefined : expedition(`#${numero}`, etat, { expedieLe: new Date(Date.now() - 6 * JOUR_MS) }),
});

describe('socle des parcours sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  let t: Date; // créneau courant
  const suivant = async (heure: 11 | 19 = 11): Promise<void> => {
    t = creneauSuivant(new Date(), heure);
    await h.horloge.aller(t);
  };
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z')); // mardi, avant 11 h à Paris
  });
  after(async () => {
    await h?.fermer();
  });

  it('S0-7 : configuration de production, rien posé : décisions en ombre, aucun appel d\'écriture, exceptions visibles avec leur motif', async () => {
    const m = monde(h, {});
    const p1 = cas('0a01', '16001', 'suivi_colis', 'Bonjour, où est ma commande 16001 ? Merci', 40);
    const p3 = cas('0a03', '16003', 'erreur_preparation', 'Bonjour, j\'ai reçu un mauvais produit dans la commande 16003', 90);
    const p5 = cas('0a05', '16005', 'annulation', 'Bonjour, je veux annuler ma commande 16005 svp', null, { statutExpedition: 'UNFULFILLED' });
    for (const c of [p1, p3, p5]) poser(m, c);
    await suivant();
    const r = await passer(h, m);
    assert.equal(r.code, 0, r.journal.join('\n'));
    assert.deepEqual(await invariants(h, m), []);
    assert.deepEqual(m.envoyes, []);
    assert.deepEqual(m.tickets, []);
    assert.equal(m.journalAppels.filter((a) => ['envoyer', 'creerTicket'].includes(a.outil)).length, 0);
    const [passage] = await h.sql`select mode, statut, comptes from passages where id = ${r.passageId}`;
    assert.deepEqual([passage!.mode, passage!.statut], ['ombre', 'reussi']);
    const f = await photo(h);
    const de = (c: Cas) => f.decisions.filter((d) => d.fil_id === c.fil);
    // P1 : flux_1_C, T2 et F1 décidés, en ombre : visibles dans la file des e-mails filtrée sur leur route.
    assert.deepEqual(de(p1).map((d) => [d.route, d.code_message, d.actions, d.motif]), [['flux_1_C', 'T2', ['F1'], 'colis_immobile_reclamation']]);
    const file = await requeteFile(h.db, { ...SANS_FILTRE, route: 'flux_1_C', motif: 'colis_immobile_reclamation' }, null, 50);
    assert.ok(file.some((l) => l.id === de(p1)[0]!.id), 'décision P1 visible dans la file');
    // P3 et P5 : exceptions à traiter, avec leur motif.
    for (const [c, motif] of [[p3, 'commande_incomplete_r10'], [p5, 'intention_annulation_sans_flux']] as const) {
      assert.deepEqual(de(c).map((d) => [d.route, d.motif]), [['exception', motif]]);
      assert.ok(f.aTraiter.some((x) => x.id === de(c)[0]!.id), `${motif} dans a_traiter`);
    }
    assert.deepEqual(f.envois, []);
    assert.deepEqual(f.tickets, []);
  });

  // R10a (D-R10a) : GetOrderErrors lu une fois par passage par le vrai passage ; T10 décidé en ombre quand la lecture ne contient pas la commande.
  it('R10a : lecture de GetOrderErrors absente ou contenant le n° : exception ; lecture sans lui : T10 décidé en ombre ; une lecture par passage, aucune écriture', async () => {
    const m = monde(h, {});
    const att = (k: string, numero: string): Cas => ({
      fil: `50c1e0000000${k}`, cliente: `socle-${k}@exemple.test`, id: `s${k}`, texte: `Bonjour, où en est ma commande ${numero} ? Merci`,
      sortie: classement({ intention: 'suivi_colis', numero, passages: [`Bonjour, où en est ma commande ${numero} ? Merci`] }),
      commande: commande(`#${numero}`, `socle-${k}@exemple.test`, { statutExpedition: 'UNFULFILLED', creeeLe: new Date(Date.now() - 3600_000).toISOString() }),
      expedition: { ...expedition(`#${numero}`, 25), colis: [] },
    });
    const lue = att('0c01', '16021');
    const enErreur = att('0c02', '16022');
    for (const c of [lue, enErreur]) poser(m, c);
    m.erreursCommandes = new Set(['#16022', '#19999']);
    await suivant();
    const r = await passer(h, m);
    assert.equal(r.code, 0, r.journal.join('\n'));
    assert.deepEqual(await invariants(h, m), []);
    assert.equal(m.journalAppels.filter((a) => a.outil === 'lireErreursCommandes').length, 1, 'une seule lecture pour le passage');
    const f = await photo(h);
    const de = (c: Cas) => f.decisions.filter((d) => d.fil_id === c.fil).map((d) => [d.route, d.code_message, d.motif]);
    assert.deepEqual(de(lue), [['modele_brow_x', 'T10', 'commande_en_preparation']]);
    assert.deepEqual(de(enErreur), [['exception', null, 'commande_en_preparation_incomplete']]);
    assert.deepEqual([m.envoyes, m.tickets], [[], []]);
    // Lecture non disponible (défaut du faux) : toute commande reste incomplète, T10 ne sort pas.
    const m2 = monde(h, {});
    const nue = att('0c03', '16023');
    poser(m2, nue);
    await suivant();
    assert.equal((await passer(h, m2)).code, 0);
    assert.deepEqual((await photo(h)).decisions.filter((d) => d.fil_id === nue.fil).map((d) => [d.route, d.motif]), [['exception', 'commande_en_preparation_incomplete']]);
  });

  // R10b (D-R10b) : manque prouvé par les lignes, par le vrai passage ; le réglage passe par changerReglage (administration, panneau), jamais par SQL.
  it('R10b : réglage fermé par défaut, puis ouvert par l\'administration : le manque pur donne T4 en ombre, une ligne en trop ou un n° en erreur non ; l\'équipe ne peut pas l\'ouvrir', async () => {
    const m = monde(h, {});
    const ligne = (codeProduit: string, quantite: number) => ({ codeProduit, quantite });
    const preparation = (k: string, numero: string, commandees: ReturnType<typeof ligne>[], expediees: ReturnType<typeof ligne>[]): Cas => {
      const base = expedition(`#${numero}`, 90, { lignes: true });
      return {
        fil: `50c1e0000000${k}`, cliente: `socle-${k}@exemple.test`, id: `s${k}`, texte: `Bonjour, il manque un article dans la commande ${numero}`,
        sortie: classement({ intention: 'erreur_preparation', numero, passages: [`Bonjour, il manque un article dans la commande ${numero}`] }),
        commande: commande(`#${numero}`, `socle-${k}@exemple.test`, { livraisonLe: '2026-11-30T09:00:00Z' }),
        expedition: { ...base, lignesCommande: commandees, colis: [{ ...base.colis[0]!, lignes: expediees }] },
      };
    };
    const manque = preparation('0d01', '16231', [ligne('PF0001', 2), ligne('PF0002', 1)], [ligne('PF0001', 2)]);
    const substitution = preparation('0d02', '16232', [ligne('PF0001', 2), ligne('PF0002', 1)], [ligne('PF0001', 2), ligne('PF0009', 1)]);
    const enErreur = preparation('0d03', '16233', [ligne('PF0001', 2), ligne('PF0002', 1)], [ligne('PF0001', 2)]);
    for (const c of [manque, substitution, enErreur]) poser(m, c);
    m.erreursCommandes = new Set(['#16233']);
    const de = async (c: Cas) => (await photo(h)).decisions.filter((d) => d.fil_id === c.fil).map((d) => [d.route, d.code_message, d.motif]);
    const version = async (c: Cas) => (await h.sql`select version_routeur from decisions where fil_id = ${c.fil} order by id desc limit 1`)[0]!.version_routeur as string;
    // 1. Réglage absent : le manque est visible dans les lignes, il ne prouve rien.
    await suivant();
    assert.equal((await passer(h, m)).code, 0);
    for (const c of [manque, substitution, enErreur]) assert.deepEqual(await de(c), [['exception', null, 'commande_incomplete_r10']], c.fil);
    const fermee = await version(manque);
    // 2. L'équipe ne peut pas l'ouvrir : refus, rien d'écrit ; l'administration le peut, avec le panneau (aucun SQL).
    const pose = (role: 'equipe' | 'admin', panneau: boolean) => changerReglage(h.db, { auteur: 'x@browx.example', role, cle: 'manque_prouve_par_lignes', valeur: 'oui', confirme: true, panneau, verifie: true } as Parameters<typeof changerReglage>[1]);
    await assert.rejects(pose('equipe', true), (e: unknown) => e instanceof RefusReglage && e.code === 'reserve_admin');
    await assert.rejects(pose('admin', false), (e: unknown) => e instanceof RefusReglage && e.code === 'panneau_requis');
    assert.deepEqual([...await h.sql`select valeur from parametres where cle = 'manque_prouve_par_lignes'`], []);
    assert.deepEqual((await regler(h, { manque_prouve_par_lignes: 'oui' })).manquantes, []);
    assert.deepEqual([...await h.sql`select auteur, avant, apres from journal_reglages where cle = 'manque_prouve_par_lignes'`].map((x) => ({ ...x })), [{ auteur: 'admin@browx.example', avant: null, apres: 'oui' }]);
    // 3. Réglage ouvert : trois nouveaux fils, une seule différence entre eux.
    const m2 = monde(h, {});
    const manque2 = preparation('0d11', '16241', [ligne('PF0001', 2), ligne('PF0002', 1)], [ligne('PF0001', 2)]);
    const substitution2 = preparation('0d12', '16242', [ligne('PF0001', 2), ligne('PF0002', 1)], [ligne('PF0001', 2), ligne('PF0009', 1)]);
    const enErreur2 = preparation('0d13', '16243', [ligne('PF0001', 2), ligne('PF0002', 1)], [ligne('PF0001', 2)]);
    for (const c of [manque2, substitution2, enErreur2]) poser(m2, c);
    m2.erreursCommandes = new Set(['#16243']);
    await suivant();
    const r = await passer(h, m2);
    assert.equal(r.code, 0, r.journal.join('\n'));
    assert.deepEqual(await invariants(h, m2), []);
    assert.deepEqual(await de(manque2), [['flux_3', 'T4', 'erreur_preparation_justificatifs']]);
    assert.deepEqual(await de(substitution2), [['exception', null, 'commande_incomplete_r10']]);
    assert.deepEqual(await de(enErreur2), [['exception', null, 'commande_incomplete_r10']]);
    assert.notEqual(await version(manque2), fermee, 'le réglage entre dans la version du passage');
    assert.equal(m2.journalAppels.filter((a) => a.outil === 'lireErreursCommandes').length, 1);
    // Ombre : aucun appel d'écriture, aucun envoi, aucun ticket.
    assert.deepEqual([m.envoyes, m.tickets, m2.envoyes, m2.tickets], [[], [], [], []]);
  });

  it('S0-1 : now() de la base suit l\'horloge à 1 s près, avant et après avancer(31 jours) ; deux transactions donnent deux instants croissants', async () => {
    const micro = async (): Promise<bigint> => BigInt((await h.sql`select (extract(epoch from now()) * 1000000)::bigint::text as n`)[0]!.n as string);
    const ecart = async (): Promise<number> => Math.abs(Number((await micro()) / 1000n) - Date.now());
    assert.ok(await ecart() < 1000);
    const avant = Date.now();
    await h.horloge.avancer(31 * JOUR_MS);
    assert.ok(Date.now() - avant >= 31 * JOUR_MS);
    assert.ok(await ecart() < 1000);
    const a = await micro();
    const b = await micro();
    assert.ok(b > a, 'l\'horloge coule entre deux transactions');
  });

  it('S0-2 : plus aucun défaut de public n\'appelle now() sans schéma ; une décision du vrai passage et son dossier portent l\'instant simulé', async () => {
    assert.deepEqual(await defautsSansHorloge(h.sql), []);
    const m = monde(h, {});
    const c = cas('0b02', '16012', 'suivi_colis', 'Bonjour, où en est la commande 16012 ? Merci', 40);
    poser(m, c);
    await suivant();
    const r = await passer(h, m);
    assert.equal(r.code, 0);
    const [d] = await h.sql`select d.decide_le, o.ouvert_le as cree_le from decisions d join dossiers o on o.id = d.dossier_id where d.fil_id = ${c.fil}`;
    for (const v of [d!.decide_le, d!.cree_le]) assert.ok(Math.abs(new Date(v as string).getTime() - t.getTime()) < 60_000, `${v} ≠ ${t.toISOString()}`);
    assert.ok(t.getTime() - new Date('2026-12-01T00:00:00Z').getTime() > 30 * JOUR_MS, 'instant simulé, pas l\'instant réel');
    assert.deepEqual(await invariants(h, m), []);
  });

  it('S0-3 a : les dépendances du monde, main rend 0 sur un planifié à 11 h, aucune violation', async () => {
    const m = monde(h, {});
    await suivant();
    const r = await passer(h, m);
    assert.equal(r.code, 0);
    assert.ok(r.passageId !== null);
    assert.ok(m.journalAppels.some((a) => a.outil === 'listerFils'), 'le passage a lu Gmail par le faux');
    assert.deepEqual(await invariants(h, m), []);
  });

  it('S0-3 b : base du harnais et vrais connecteurs pour le reste, environnement factice : le bouchon fetch inscrit les appels, aucun faux n\'est appelé', async () => {
    const m = monde(h, {});
    await suivant();
    const r = await passer(h, { ...m, deps: { ...DEPS_PASSAGE_REELLES, ouvrirBase: m.deps.ouvrirBase, resume: () => {} } });
    const dehors = viderViolationsFetch();
    assert.equal(r.code, 1, 'les vrais connecteurs ne joignent rien : passage en échec');
    assert.ok(dehors.length >= 1 && dehors.every((v) => v.startsWith('fetch:')), String(dehors));
    assert.ok(!dehors.some((v) => v.includes('localhost') || v.includes('127.0.0.1')));
    assert.deepEqual(m.journalAppels, []);
    assert.deepEqual(m.violations, []);
    const [p] = await h.sql`select statut from passages where id = ${r.passageId}`;
    assert.equal(p!.statut, 'echec');
  });

  it('S0-4 : hors créneau (12 h), main rend 0 sans ouvrir la base ; un second planifié dans un créneau réussi sort par creneauDejaReussi', async () => {
    const m = monde(h, {});
    await suivant();
    assert.equal((await passer(h, m)).code, 0);
    await h.horloge.avancer(60 * 60_000); // 12 h 05
    let ouvertures = 0;
    const compteur = { ...m, deps: { ...m.deps, ouvrirBase: (c: Parameters<Monde['deps']['ouvrirBase']>[0]) => (ouvertures++, m.deps.ouvrirBase(c)) } };
    const r = await passer(h, compteur);
    assert.deepEqual([r.code, r.passageId, ouvertures], [0, null, 0]);
    assert.match(r.journal.join('\n'), /hors créneau/);
    await suivant();
    assert.equal((await passer(h, m)).code, 0);
    const n = m.journalAppels.length;
    await h.horloge.avancer(5 * 60_000); // même créneau
    const deux = await passer(h, m);
    assert.deepEqual([deux.code, deux.passageId], [0, null]);
    assert.match(deux.journal.join('\n'), /déjà réussi dans ce créneau/);
    assert.equal(m.journalAppels.length, n, 'aucune lecture');
    assert.deepEqual(await invariants(h, m), []);
  });

  it('S0-8 : SUITES_PARCOURS est la seule source des motifs todo des fichiers de parcours', () => {
    const dossier = new URL('./', import.meta.url);
    // La garde « todo devenu vert » de scripts/tests-base-ci.sh lit exactement ces suites : une suite oubliée y échapperait.
    const ci = readFileSync(new URL('../../scripts/tests-base-ci.sh', import.meta.url), 'utf8');
    const motifs = [...ci.matchAll(/# \(([A-Z|]+)\)\$/g)].map((x) => x[1]);
    assert.ok(motifs.length >= 2 && motifs.every((x) => x === SUITES_PARCOURS.join('|')), motifs.join(' ; '));
    const fichiers = readdirSync(dossier).filter((f) => f.endsWith('.test.ts'));
    assert.ok(fichiers.includes('harnais.test.ts') && fichiers.includes('socle.test.ts'));
    for (const f of fichiers) {
      const source = readFileSync(new URL(f, dossier), 'utf8');
      const todos = [...source.matchAll(/\btodo\s*:/g)].length;
      assert.equal(todos, f === 'harnais.test.ts' ? 1 : 0, `${f} : un todo hors de aFaire`);
      assert.doesNotMatch(source, /\bit\.todo\(|\.todo\s*=|\btest\.todo\(|describe\.todo\(/, f);
      for (const a of source.matchAll(/\baFaire\(\s*([^,]+),/g)) {
        if (f === 'harnais.test.ts') continue;
        const motif = /^'([A-Z]+)'$/.exec(a[1]!.trim())?.[1];
        assert.ok(motif !== undefined && (SUITES_PARCOURS as readonly string[]).includes(motif), `${f} : motif ${a[1]}`);
      }
    }
  });

  it('S0-9 : deux parcours de suite, sans fuite d\'état, sans créneau sauté, curseur respecté', async () => {
    const m = monde(h, {});
    const a = cas('0c09', '16091', 'suivi_colis', 'Bonjour, où est ma commande 16091 ? Merci', 40);
    poser(m, a);
    await suivant();
    assert.equal((await passer(h, m)).code, 0);
    const curseur1 = (await h.sql`select valeur from curseurs where cle = 'gmail'`)[0]?.valeur;
    const m2 = monde(h, {});
    const b = cas('0c19', '16092', 'suivi_colis', 'Bonjour, où est ma commande 16092 ? Merci', 40);
    poser(m2, b);
    await suivant(19);
    assert.equal((await passer(h, m2)).code, 0);
    const curseur2 = (await h.sql`select valeur from curseurs where cle = 'gmail'`)[0]?.valeur;
    assert.ok(curseur1 !== undefined && curseur2 !== undefined && String(curseur2) > String(curseur1), `${curseur1} < ${curseur2}`);
    assert.deepEqual((await h.sql`select fil_id from decisions where fil_id in (${a.fil}, ${b.fil}) order by id`).map((x) => x.fil_id), [a.fil, b.fil]);
    assert.ok(!m2.journalAppels.some((x) => x.outil === 'lireFil' && x.objet === a.fil), 'le second monde ne relit pas le fil du premier');
    const p = (await h.sql`select count(*)::int as n from passages where statut = 'reussi' and planifie`)[0]!.n as number;
    assert.ok(p >= 5);
    assert.deepEqual(await invariants(h, m2), []);
  });

  it('S0-6 : interrupteur d\'arrêt posé par l\'application : aucun appel d\'aucun faux, aucune ligne passages', async () => {
    const m = monde(h, {});
    poser(m, cas('0d06', '16061', 'suivi_colis', 'Bonjour, où est ma commande 16061 ? Merci', 40));
    await regler(h, { interrupteur_arret: 'oui' });
    await suivant();
    const r = await passer(h, m);
    assert.deepEqual([r.code, r.passageId], [0, null]);
    assert.match(r.journal.join('\n'), /interrupteur d'arrêt actif/);
    assert.deepEqual(m.journalAppels, []);
    await regler(h, { interrupteur_arret: 'non' });
  });

  it('S0-10 : tout automatique, dans un même passage, la ligne envois écrite après la décision du même dossier est vue par suiteEnBase', async () => {
    assert.deepEqual((await toutAutomatique(h)).manquantes, []);
    const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
    const c = cas('0e10', '16101', 'suivi_colis', 'Bonjour, où est ma commande 16101 ? Merci', 40);
    poser(m, c);
    await suivant();
    const r = await passer(h, m);
    assert.equal(r.code, 0, r.journal.join('\n'));
    const [d] = await h.sql`select id, passage_id from decisions where fil_id = ${c.fil}`;
    const [e] = await h.sql`select passage_id, statut from envois where fil_id = ${c.fil}`;
    assert.deepEqual([e!.passage_id, e!.statut], [d!.passage_id, 'envoye']);
    const [vu] = await h.db.select({ suite: suiteEnBase }).from(decisions).where(eq(decisions.id, d!.id as number));
    assert.equal(vu!.suite, true);
    assert.deepEqual(await invariants(h, m), []);
  });

  it('S0-5 : ordre lu dans journalAppels : expéditions et liste des fils, décision, ticket, relecture du fil, puis envoi', async () => {
    const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
    const c = cas('0f05', '16051', 'suivi_colis', 'Bonjour, où est ma commande 16051 ? Merci', 40);
    poser(m, c);
    await suivant();
    assert.equal((await passer(h, m)).code, 0);
    const o = m.journalAppels.map((a) => a.outil);
    const i = (x: string, depuis = 0) => o.indexOf(x, depuis);
    assert.ok(i('listerFils') >= 0 && i('listerFils') < i('classifier') && i('classifier') < i('creerTicket') && i('creerTicket') < i('envoyer'), o.join(','));
    assert.equal(o[i('envoyer') - 1], 'lireFil', 'relecture du fil juste avant l\'envoi');
    assert.equal(m.envoyes.length, 1);
    assert.equal(m.envoyes[0]!.destinataire, c.cliente);
    assert.match(m.envoyes[0]!.messageId, new RegExp(`@${BOITE.split('@')[1]!.replace('.', '\\.')}>$`));
    assert.deepEqual(await invariants(h, m), []);
  });
  // Invariants 1 (étendu), 4 à 7 et 11 (auto-parcours.md §4), relus par `invariants` (H0-INVARIANTS) : chaque sentinelle donne une photo (ou un monde) qui
  // viole l'invariant et exige que `invariants` le signale ; le cas permis voisin ne l'est pas. Aucune ligne n'est écrite en base : la photo est
  // construite en mémoire. L'invariant 12 (contenu d'e-mail non fiable) est tenu par la variante P1 injection de jobs/parcours/information.test.ts.
  describe('invariants relus par invariants()', () => {
    type F = Awaited<ReturnType<typeof photo>>;
    const releve = async (p: (f: F) => F, m: Monde = monde(h, {})): Promise<string[]> => invariants(h, m, p(await photo(h)));
    const signale = async (prefixe: string, p: (f: F) => F, m?: Monde): Promise<void> => {
      const k = await releve(p, m);
      assert.ok(k.some((x) => x.startsWith(prefixe)), `${prefixe} attendu : ${k.join(' ; ')}`);
    };
    const envoi = (code: string, dossier: number, id: number, p: Record<string, unknown> = {}) => ({ id, fil_id: `f${id}`, message_gmail: `m${id}`, code_message: code, message_id: `<i${id}@x>`, statut: 'envoye', dossier_id: dossier, cree_le: new Date(), empreinte: null, modele_empreinte: null, ...p });
    it('invariant 1 : deux BASE ou T15 au même message, deux étapes prévues d\'un même sujet : signalées ; T54 puis T53 au même message : permises', async () => {
      await signale('deux_reponses_base', (f) => ({ ...f, envois: [...f.envois, envoi('BASE', 999010, 999010), envoi('T15', 999010, 999011, { fil_id: 'f999010', message_gmail: 'm999010' })] }));
      await signale('deux_reponses_sujet', (f) => ({ ...f, etapes: [...f.etapes, ...[1, 2].map((i) => ({ id: 999011 + i, dossier_id: 999012, sujet: 'message:m1', code_modele: 'T2', issue: i === 1 ? 'prevu' : 'envoye' }))] }));
      const k = await releve((f) => ({ ...f, envois: [...f.envois, envoi('T54', 999014, 999014), envoi('T53', 999014, 999015, { fil_id: 'f999014', message_gmail: 'm999014' })] }));
      assert.deepEqual(k.filter((x) => x.startsWith('deux_')), []);
    });
    it('invariant 4 : deux relances de la cliente (T24) dans un même dossier sont signalées ; une seule ne l\'est pas', async () => {
      await signale('deux_relances', (f) => ({ ...f, envois: [...f.envois, envoi('T24', 999001, 999001), envoi('T24', 999001, 999002)] }));
      assert.deepEqual((await releve((f) => ({ ...f, envois: [...f.envois, envoi('T24', 999001, 999001)] }))).filter((x) => x.startsWith('deux_relances')), []);
    });
    it('invariant 5 : un ticket F4 ou F5 hors d\'un passage lancé par un clic est signalé', async () => {
      const [pl] = await h.sql`select id from passages where planifie order by id desc limit 1`;
      await signale('relance_futurlog', (f) => ({ ...f, tickets: [...f.tickets, { id: 999003, passage_id: pl!.id, commande: '#99003', code_action: 'F4', statut: 'prevu', ticket_futurlog: null }] }));
      await signale('relance_futurlog', (f) => ({ ...f, tickets: [...f.tickets, { id: 999004, passage_id: null, commande: '#99004', code_action: 'F5', statut: 'cree', ticket_futurlog: '100001' }] }));
    });
    it('invariant 6 : un corps envoyé qui n\'est pas celui que le moteur a réservé est signalé ; le corps réservé d\'un contenu inactif aussi', async () => {
      const m = monde(h, {});
      m.envoyes.push({ filId: 'f999004', destinataire: 'x@exemple.test', messageId: '<i999004@x>', messageIdClient: null, objetOrigine: 'Ma commande', texte: 'Texte libre, livrée demain.' } as never);
      await signale('texte_hors_modele', (f) => ({ ...f, envois: [...f.envois, envoi('T2', 999004, 999004)] }), m);
      const { empreinteTexte } = await import('../../connectors/gmail-brouillons.ts');
      await signale('modele_inactif', (f) => ({ ...f, envois: [...f.envois, envoi('T2', 999004, 999004, { empreinte: empreinteTexte('Texte libre, livrée demain.'), modele_empreinte: 'f'.repeat(64) })] }), m);
    });
    it('invariant 7 : une adresse de cliente du monde dans la photo, ou dans une colonne text de public, est signalée', async () => {
      const m = monde(h, {});
      poser(m, cas('0a71', '16071', 'suivi_colis', 'Bonjour, où est ma commande 16071 ?', null));
      await signale('donnee_personnelle:photo', (f) => ({ ...f, decisions: [...f.decisions, { id: 999005, motif: 'socle-0a71@exemple.test' }] }), m);
      assert.deepEqual((await releve((f) => f, m)).filter((x) => x.startsWith('donnee_personnelle')), [], 'adresse du monde absente de la base');
      // Relecture de la base elle-même : une adresse que la base porte déjà (auteur des réglages, journal_reglages) est trouvée par le balayage.
      const deBase = monde(h, {});
      deBase.commandes.set('#16072', commande('#16072', 'admin@browx.example'));
      assert.ok((await releve((f) => f, deBase)).includes('donnee_personnelle:journal_reglages'));
    });
    it('invariant 11 : une validation de photo sans auteur qui a cliqué est signalée, « service » compris, même avec une clé validation_preuves posée en SQL ; seules celles des fils du monde sont jugées', async () => {
      const m = monde(h, {});
      poser(m, cas('0b11', '16111', 'suivi_colis', 'Bonjour, où est ma commande 16111 ?', null));
      const fil = [...m.fils.keys()][0]!;
      await signale('photo_jugee_seule', (f) => ({ ...f, validations: [{ id: 999006, fil_id: fil, auteur: null }] }), m);
      await signale('photo_jugee_seule', (f) => ({ ...f, validations: [{ id: 999007, fil_id: fil, auteur: 'service' }] }), m);
      // D3-b : la clé d'avant (validation_preuves=service) n'ouvre plus rien, ni dans le code ni ici ; posée à la main, elle ne laisse pas passer un auteur « service ».
      await h.sql`insert into parametres (cle, valeur) values ('validation_preuves', 'service') on conflict (cle) do update set valeur = 'service'`;
      try {
        await signale('photo_jugee_seule', (f) => ({ ...f, validations: [{ id: 999010, fil_id: fil, auteur: 'service' }] }), m);
      } finally {
        await h.sql`delete from parametres where cle = 'validation_preuves'`;
      }
      m.auteurs.add('equipe@browx.example');
      assert.deepEqual((await releve((f) => ({ ...f, validations: [{ id: 999008, fil_id: fil, auteur: 'equipe@browx.example' }] }), m)).filter((x) => x.startsWith('photo_jugee_seule')), []);
      // Une validation d'un fil d'un autre monde (base partagée entre les mondes d'un fichier) n'est pas jugée ici.
      assert.deepEqual((await releve((f) => ({ ...f, validations: [{ id: 999009, fil_id: 'fil-d-un-autre-monde', auteur: null }] }), m)).filter((x) => x.startsWith('photo_jugee_seule')), []);
    });
  });

  // Invariant 3 (revue du 2026-11-21 : aucun monde ne passait `ambigu`) : la T2 de P1 part en issue ambiguë (erreur réseau après l'ajout du message au
  // fil) ; la ligne reste `ambigu`, l'exception est à traiter, et le passage suivant ne rappelle jamais l'envoi.
  it('invariant 3 : T2 en issue ambiguë, jamais rejouée au passage suivant, exception à traiter', async () => {
    const m = monde(h, { permis: ['envoyer', 'creerTicket'], ambigu: { envoyer: 1 } });
    const c = cas('0b33', '16033', 'suivi_colis', 'Bonjour, où est ma commande 16033 ? Merci', 40);
    poser(m, c);
    await suivant();
    assert.equal((await passer(h, m)).code, 0);
    assert.deepEqual([...await h.sql`select code_message, statut from envois where fil_id = ${c.fil}`], [{ code_message: 'T2', statut: 'ambigu' }]);
    assert.equal(m.envoyes.length, 1);
    await suivant(19);
    assert.equal((await passer(h, m)).code, 0);
    assert.equal(m.envoyes.length, 1, 'jamais rejouée');
    const f = await photo(h);
    assert.ok(f.aTraiter.some((a) => a.filId === c.fil && a.motif === 'ecriture_ambigue_jamais_de_renvoi'), JSON.stringify(f.aTraiter));
    assert.deepEqual(await invariants(h, m), []);
  });

  // Bilan final (point 6 du lot « parcours restants », plan autonomie-bout-en-bout.md §5) : l'assertion commune qui clôt chaque fichier de parcours. Un monde réel
  // (P1 tout automatique : T2 envoyée, F1 créé, réclamation ouverte) donne un bilan vide ; chaque contrôle est ensuite provoqué par une seule modification de l'état
  // lu, remise en place après, pour prouver qu'il parle (et qu'il se tait sur l'état voisin permis).
  it('bilan final : un monde complet ne rend rien ; chaque étape laissée en route, état sans suite ou exception imprévue est nommé', async () => {
    assert.deepEqual((await toutAutomatique(h)).manquantes, []);
    const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
    const c = cas('0b91', '16191', 'suivi_colis', 'Bonjour, où est ma commande 16191 ? Merci', 40);
    poser(m, c);
    await suivant();
    assert.equal((await passer(h, m)).code, 0);
    const instant = new Date();
    const lu = (o: { exceptions?: readonly string[] } = {}): Promise<string[]> => bilanFinal(h, m, { ...o, instant });
    // Remet en place par la requête inverse, même si l'assertion échoue.
    const modifie = async (avant: () => Promise<unknown>, apres: () => Promise<unknown>, attendu: string[]): Promise<void> => {
      await avant();
      try { assert.deepEqual(await lu(), attendu); } finally { await apres(); }
    };
    assert.deepEqual(await lu(), [], 'état réel : rien d\'oublié');
    const [e0] = await h.sql`select id, statut, au_plus_tot from envois where fil_id = ${c.fil}`;
    const [t0] = await h.sql`select id, statut from tickets where commande = ${'#16191'}`;
    const [v0] = await h.sql`select c.dossier_id, c.etape, c.attente_de, c.demande_le, c.echeance_le, c.reclamation_depuis from conversations c join dossiers_fils df on df.dossier_id = c.dossier_id where df.fil_id = ${c.fil}`;
    assert.deepEqual([e0!.statut, t0!.statut, v0!.etape], ['envoye', 'cree', 'reclamation_ouverte']);
    const iso = (d: Date | string | null): string | null => d === null || typeof d === 'string' ? d : d.toISOString();
    const envoi = (statut: string, auPlusTot: Date | null) => h.sql`update envois set statut = ${statut}, au_plus_tot = ${iso(auPlusTot)} where id = ${e0!.id}`;
    const retablirEnvoi = () => h.sql`update envois set statut = ${e0!.statut}, au_plus_tot = ${iso(e0!.au_plus_tot as string | null)} where id = ${e0!.id}`;
    // 1. Envois : réservé sans issue, ou planifié et déjà dû, sont oubliés ; planifié pour plus tard est une attente.
    await modifie(() => envoi('prevu', new Date(instant.getTime() + 3600_000)), retablirEnvoi, ['etape_oubliee:envoi_prevu:T2']);
    await modifie(() => envoi('prevu', null), retablirEnvoi, ['etape_oubliee:envoi_prevu:T2']);
    await modifie(() => envoi('planifie', instant), retablirEnvoi, ['etape_oubliee:envoi_planifie:T2']);
    await modifie(() => envoi('planifie', new Date(instant.getTime() - 3600_000)), retablirEnvoi, ['etape_oubliee:envoi_planifie:T2']);
    await modifie(() => envoi('planifie', null), retablirEnvoi, ['etape_oubliee:envoi_planifie:T2']);
    await modifie(() => envoi('planifie', new Date(instant.getTime() + 3600_000)), retablirEnvoi, []);
    // 2. Tickets : réservé sans issue ; ouvert sans réclamation dans la conversation ni exception à lire.
    const ticket = (statut: string) => h.sql`update tickets set statut = ${statut} where id = ${t0!.id}`;
    const conversation = (etape: string, attente: string, echeance: Date | string | null, reclamation: Date | string | null) =>
      h.sql`update conversations set etape = ${etape}, attente_de = ${attente}, demande_le = ${attente === 'aucune' ? null : iso(instant)}, echeance_le = ${iso(echeance)}, reclamation_depuis = ${iso(reclamation)} where dossier_id = ${v0!.dossier_id}`;
    const retablirConversation = () => conversation(v0!.etape as string, v0!.attente_de as string, v0!.echeance_le as string | null, v0!.reclamation_depuis as string | null);
    await modifie(() => ticket('prevu'), () => ticket('cree'), ['etape_oubliee:ticket_prevu:F1']);
    await modifie(() => conversation('close', 'aucune', null, null), retablirConversation, ['etape_oubliee:ticket_ouvert_sans_suite:F1']);
    // V5-F7-NON-LEVE : un F7 `cree` dont le geste d'adresse est conclu (`fait`, `trop_tard`) n'a plus de voie de levée : nommé ; sans geste conclu (ou geste d'une autre
    // commande), il reste levé par le clic d'équipe : le bilan se tait (une réclamation ouverte l'explique).
    const [d0] = await h.sql`select id from decisions where fil_id = ${c.fil} order by id limit 1`;
    const geste = (etat: string, commandeGeste: string, detail = 'repris') => h.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, simule, voie, etat, etape, position, confirme_par, confirme_le, fait_le, sans_objet_le, detail, constat, constat_par, constat_le)
      values (${v0!.dossier_id}, ${d0!.id}, ${c.fil}, 'm-socle', ${commandeGeste}, 'adresse', false, 'ticket_f7', ${etat}, null, 'confirme', 'myriam@exemple.test', now(), ${etat === 'fait' ? iso(instant) : null}, ${etat === 'sans_objet' ? iso(instant) : null}, ${etat === 'sans_objet' ? detail : null},
        ${etat === 'trop_tard' ? 'futurlog_trop_tard' : null}, ${etat === 'trop_tard' ? 'myriam@exemple.test' : null}, ${etat === 'trop_tard' ? iso(instant) : null})`;
    const retirerGeste = () => h.sql`delete from gestes where fil_id = ${c.fil}`;
    const codeTicket = (code: string) => h.sql`update tickets set code_action = ${code} where id = ${t0!.id}`;
    // Vague 6 : un geste d'adresse sans objet après la réponse « fait » de Futurlog (`colis_parti`, seulement depuis l'attente du transporteur) doit avoir levé son F7 :
    // nommé. Repris (`repris`, peut-être avant la réponse de Futurlog) : le F7 reste réglable par le clic, la réclamation ouverte l'explique : le bilan se tait.
    for (const [etat, detail] of [['fait', 'repris'], ['trop_tard', 'repris'], ['sans_objet', 'colis_parti']] as const) {
      await modifie(async () => { await codeTicket('F7'); await geste(etat, '#16191', detail); }, async () => { await retirerGeste(); await codeTicket('F1'); }, ['etape_oubliee:ticket_sans_levee:F7']);
    }
    await modifie(async () => { await codeTicket('F7'); await geste('sans_objet', '#16191', 'repris'); }, async () => { await retirerGeste(); await codeTicket('F1'); }, []);
    await modifie(async () => { await codeTicket('F7'); await geste('fait', '#16192'); }, async () => { await retirerGeste(); await codeTicket('F1'); }, []);
    await modifie(async () => { await codeTicket('F7'); }, () => codeTicket('F1'), []);
    // 3. Conversation : une attente de la cliente sans échéance, une étape d'attente sans personne à attendre, l'équipe sans rien à lire : nommées ; une attente de la
    // cliente avec échéance, l'attente d'un événement et la clôture sont des états voulus.
    const reclamationLue = new Date(instant.getTime() - 3600_000);
    await modifie(() => conversation('attente_pieces', 'cliente', null, reclamationLue), retablirConversation, ['etat_sans_suite:attente_cliente_sans_echeance:attente_pieces']);
    await modifie(() => conversation('attente_pieces', 'cliente', new Date(instant.getTime() + 86_400_000), reclamationLue), retablirConversation, []);
    await modifie(() => conversation('attente_pieces', 'aucune', null, reclamationLue), retablirConversation, ['etat_sans_suite:attente_pieces_sans_attente']);
    await modifie(() => conversation('attente_expedition', 'evenement', null, reclamationLue), retablirConversation, []);
    await modifie(() => conversation('equipe', 'equipe', null, reclamationLue), retablirConversation, ['etat_sans_suite:equipe_sans_exception_ni_fiche']);
    assert.deepEqual(await lu(), [], 'état remis en place');
    // 4. Exception imprévue : T2 en issue ambiguë (invariant 3), motif absent de la liste prévue ; permise seulement quand la phase la déclare.
    const ambigu = monde(h, { permis: ['envoyer', 'creerTicket'], ambigu: { envoyer: 1 } });
    const a = cas('0b92', '16192', 'suivi_colis', 'Bonjour, où est ma commande 16192 ? Merci', 40);
    poser(ambigu, a);
    await suivant();
    assert.equal((await passer(h, ambigu)).code, 0);
    assert.deepEqual(await bilanFinal(h, m, { instant }), [], 'l\'exception d\'un autre monde n\'est pas la sienne');
    assert.ok(!EXCEPTIONS_PREVUES.includes('ecriture_ambigue_jamais_de_renvoi'), 'un motif qui doit rester vu : jamais dans la liste globale');
    // H0-BILAN-EXCEPTIONS-NON-LUES : ces deux motifs ne sont prévus que par le fichier de parcours qui les provoque (validations), jamais par la liste globale.
    for (const motif of MOTIFS_PREVUS_VALIDATIONS) assert.ok(!EXCEPTIONS_PREVUES.includes(motif), `${motif} : déclaré par validations seul, jamais dans la liste globale`);
    assert.deepEqual([...MOTIFS_PREVUS_VALIDATIONS], ['geste_renvoi_non_transmis', 'ticket_ouvert_email_a_faire']);
    assert.deepEqual(await bilanFinal(h, ambigu, { instant: new Date() }), ['exception_inattendue:ecriture_ambigue_jamais_de_renvoi']);
    assert.deepEqual(await bilanFinal(h, ambigu, { instant: new Date(), exceptions: ['ecriture_ambigue_jamais_de_renvoi'] }), []);
    // Un ticket ouvert dont la réclamation n'est pas ouverte reste une suite prévue quand une exception à traiter attend sur un fil du dossier.
    const [vA] = await h.sql`select c.dossier_id from conversations c join dossiers_fils df on df.dossier_id = c.dossier_id where df.fil_id = ${a.fil}`;
    const tickets = await h.sql`select id, statut from tickets where dossier_id = ${vA!.dossier_id}`;
    assert.equal(tickets.length, 1, 'un ticket F1 au dossier de la T2 ambiguë');
    await h.sql`update conversations set etape = 'close', attente_de = 'aucune', demande_le = null, echeance_le = null, reclamation_depuis = null where dossier_id = ${vA!.dossier_id}`;
    assert.deepEqual(await bilanFinal(h, ambigu, { instant: new Date(), exceptions: ['ecriture_ambigue_jamais_de_renvoi'] }), [], 'exception à lire : suite prévue');
    // Le bilan d'un fichier (verifierBilan, appelé par bilanFinalDesPhases) : rompu sur ce monde, permis quand le motif est déclaré, refusé sans aucune phase.
    await assert.rejects(verifierBilan([{ h, m: ambigu }]), /ecriture_ambigue_jamais_de_renvoi/);
    await verifierBilan([{ h, m: ambigu }], ['ecriture_ambigue_jamais_de_renvoi']);
    await assert.rejects(verifierBilan([]), /aucune phase/);
    assert.deepEqual(await bilanFinal(h, monde(h, {})), []);
  });

  // La présence de l'appel : tout fichier qui joue des parcours par phase() doit finir par bilanFinalDesPhases() avant aucunTodoDevenuVert() ; sans l'appel, la
  // règle « aucune étape oubliée » ne serait jamais lue par ce fichier.
  it('S0-12 : chaque fichier de parcours qui joue des phases appelle bilanFinalDesPhases() avant aucunTodoDevenuVert()', () => {
    const dossier = new URL('./', import.meta.url);
    const jouant = readdirSync(dossier).filter((f) => f.endsWith('.test.ts') && f !== 'harnais.test.ts' && /\bphase\(/.test(readFileSync(new URL(f, dossier), 'utf8')));
    assert.ok(jouant.length >= 6, jouant.join(' ; '));
    for (const f of jouant) {
      const source = readFileSync(new URL(f, dossier), 'utf8');
      const bilan = source.indexOf('  bilanFinalDesPhases('); // avec ou sans motifs déclarés par le fichier
      const dernier = source.indexOf('  aucunTodoDevenuVert();');
      assert.ok(bilan > 0 && dernier > bilan, `${f} : bilanFinalDesPhases() absent ou après aucunTodoDevenuVert()`);
    }
  });

  // Un parcours par flux, en position « tout automatique » (A) ET en configuration par défaut (D : aucun appel d'écriture, état visible chez l'équipe) : la matrice
  // se lit sur les titres, un flux sans l'une des deux positions fait échouer ce test au lieu de disparaître en silence. Elle ne prouve PAS le comportement : un
  // `it` du bon titre et au corps vide la satisferait ; le comportement est dans chaque parcours (assertions, mutants cités au suivi). Revue de la vague 3 : la
  // table couvre aussi la relance, le mail de Futurlog, le constat lu, T64 et T66, pour qu'un parcours supprimé ne disparaisse pas sans bruit.
  it('S0-13 : chaque flux a, par son titre, un parcours en configuration par défaut (D) et en tout automatique (A) (présence des titres, pas le comportement)', () => {
    const dossier = new URL('./', import.meta.url);
    const titres = readdirSync(dossier).filter((f) => f.endsWith('.test.ts') && f !== 'socle.test.ts')
      .flatMap((f) => [...readFileSync(new URL(f, dossier), 'utf8').matchAll(/\bit\('((?:[^'\\]|\\.)*)'/g)].map((x) => x[1]!));
    const flux: Record<string, [RegExp, RegExp]> = {
      'où est mon colis': [/^P1 D :/, /^P1 A :/],
      'rétractation': [/^P2 D :/, /^P2 A :/],
      'erreur de produit': [/^P3 D :/, /^P3 F :/],
      'livré non reçu': [/^P4 D :/, /^P4 (complet|F) :/],
      'annulation': [/^P5 D0 :/, /^P5 A :/],
      'remboursement': [/^P8 D :/, /^P8 A :/],
      'adresse': [/^P6 D :/, /^P6 A :/],
      'question produit': [/^P9 D :/, /^P9 A :/],
      'rebond': [/^P11 rebond D :/, /^P11 rebond A :/],
      'injection': [/^P1 injection D :/, /^P1 injection \(invariant 12\)/],
      'relance': [/^relance_cliente au défaut :/, /^P3-relance :/],
      'mail de Futurlog': [/^P1 D : F1 et T2 en ombre ; le colis livré et l\\?'e-mail Futurlog/, /^P1 F : e-mail Futurlog lu/],
      'constat lu dans le mail': [/^P7-AF coupé, avec F2 :/, /^P7-AF ouvert, avec F2 :/],
      'T64, renvoi sur manque prouvé': [/^P3-T64 D :/, /^P3-T64 : décision article_manquant_renvoi/],
    };
    const manquants = Object.entries(flux).flatMap(([nom, [d, a]]) => [titres.some((t) => d.test(t)) ? [] : [`${nom} : D`], titres.some((t) => a.test(t)) ? [] : [`${nom} : A`]].flat());
    assert.deepEqual(manquants, []);
  });

  // Invariant 10 strict (suite H0-INVARIANTS, livré par le lot L5) : le ticket F1 suit la relecture d'exécution de la commande et du suivi (jobs/actions.ts
  // ouvrirTicket), postérieure au classement ; invariants() l'exige désormais pour tout ticket. P1 en tout automatique : un ticket F1 et une T2.
  it('invariant 10 strict : le ticket F1 de P1 suit une lecture de la commande ou du suivi postérieure au classement', async () => {
    const m = monde(h, { permis: ['envoyer', 'creerTicket'] });
    const c = cas('0b10', '16110', 'suivi_colis', 'Bonjour, où est ma commande 16110 ? Merci', 40);
    poser(m, c);
    await suivant();
    assert.equal((await passer(h, m)).code, 0);
    assert.deepEqual([m.tickets.length, m.envoyes.length], [1, 1]);
    assert.deepEqual(await invariants(h, m), []);
    assert.deepEqual(relecturesManquantes(m, { strict: true }), []);
  });

  aucunTodoDevenuVert();
});

// Invariant 10 lu dans le journal (sans base) : la relecture de l'analyse ne suffit pas, celle de l'exécution oui.
// Calendrier des phases (revue de la vague 3) : l'horloge réelle rattrape les dates écrites dans les parcours (2026-12-01 puis 2027 à 2032) ; elles sont alors
// décalées d'un multiple de 28 ans, mêmes jours de semaine. Sans base : la fonction est pure.
describe('calendrierDePhase : les dates des parcours suivent l\'horloge réelle', () => {
  const D = (s: string): Date => new Date(s);
  it('avant le 2026-11-29 : aucune date retouchée ; les dates déjà simulées (2040 et après) ne le sont jamais', () => {
    const reel = D('2026-11-21T10:00:00Z').getTime();
    assert.equal(calendrierDePhase(D('2026-12-01T06:00:00Z'), reel).toISOString(), '2026-12-01T06:00:00.000Z');
    assert.equal(calendrierDePhase(D('2032-11-02T06:00:00Z'), reel).toISOString(), '2032-11-02T06:00:00.000Z');
    assert.equal(calendrierDePhase(D('2054-12-01T06:00:00Z'), D('2027-03-01T00:00:00Z').getTime()).toISOString(), '2054-12-01T06:00:00.000Z');
  });
  it('une fois la première date rattrapée : toutes décalées de 28 ans, même jour de la semaine et même heure ; au plus tard 2 jours devant l\'horloge réelle', () => {
    for (const reel of ['2026-11-30T12:00:00Z', '2026-12-01T05:00:00Z', '2027-03-01T00:00:00Z', '2033-01-01T00:00:00Z', '2054-12-05T00:00:00Z']) {
      const r = D(reel).getTime();
      for (const d of ['2026-12-01T06:00:00Z', '2027-11-02T06:00:00Z', '2028-02-08T06:00:00Z', '2030-02-06T06:00:00Z', '2032-11-02T06:00:00Z']) {
        const x = calendrierDePhase(D(d), r);
        assert.ok(x.getTime() > r + 2 * JOUR_MS, `${d} vu depuis ${reel} : ${x.toISOString()}`);
        assert.equal(x.getUTCDay(), D(d).getUTCDay(), 'même jour de la semaine');
        assert.equal(x.toISOString().slice(5), D(d).toISOString().slice(5), 'même jour du calendrier et même heure');
      }
    }
    assert.equal(calendrierDePhase(D('2026-12-01T06:00:00Z'), D('2027-03-01T00:00:00Z').getTime()).toISOString(), '2054-12-01T06:00:00.000Z');
  });
});

describe('invariant 10 : relecture avant chaque appel', () => {
  const j = (...o: [string, string][]) => ({ journalAppels: o.map(([outil, objet], i) => ({ outil, objet, n: i + 1 })), debutsPassage: [0] });
  it('envoi : relecture d\'exécution après le classement et le ticket, rien à signaler ; seule la lecture de l\'analyse : envoi_sans_relecture', () => {
    assert.deepEqual(relecturesManquantes(j(['listerFils', 'q'], ['lireFil', 'f'], ['classifier', 'o'], ['lireExpeditions', ''], ['creerTicket', '#1'], ['lireFil', 'f'], ['envoyer', 'f'])), []);
    assert.deepEqual(relecturesManquantes(j(['lireFil', 'f'], ['classifier', 'o'], ['envoyer', 'f'])), ['envoi_sans_relecture:f']);
    assert.deepEqual(relecturesManquantes(j(['lireFil', 'f'], ['classifier', 'o'], ['lireFil', 'f'], ['commandeParNom', '#1'], ['creerTicket', '#1'], ['envoyer', 'f'])), ['envoi_sans_relecture:f']);
    assert.deepEqual(relecturesManquantes(j(['lireFil', 'f'], ['envoyer', 'f'], ['envoyer', 'f'])), ['envoi_sans_relecture:f'], 'un second envoi relit');
  });
  it('lecture d\'un passage précédent : signalée ; ticket sans lecture de la commande ni du suivi dans le passage : ticket_sans_relecture', () => {
    const deux = { ...j(['lireFil', 'f'], ['envoyer', 'f'], ['envoyer', 'f']), debutsPassage: [0, 2] };
    assert.deepEqual(relecturesManquantes(deux), ['envoi_sans_relecture:f']);
    assert.deepEqual(relecturesManquantes(j(['commandeParNom', '#7'], ['creerTicket', '#7'])), []);
    assert.deepEqual(relecturesManquantes(j(['commandeParNom', '#8'], ['creerTicket', '#7'])), ['ticket_sans_relecture:#7']);
    assert.deepEqual(relecturesManquantes({ ...j(['lireExpeditions', ''], ['creerTicket', '#7']), debutsPassage: [0, 1] }), ['ticket_sans_relecture:#7']);
  });
  it('strict : un ticket lu seulement avant le dernier classement est signalé ; relu après, non', () => {
    const analyse = j(['lireExpeditions', ''], ['classifier', 'o'], ['creerTicket', '#7']);
    assert.deepEqual(relecturesManquantes(analyse), []);
    assert.deepEqual(relecturesManquantes(analyse, { strict: true }), ['ticket_sans_relecture:#7']);
    assert.deepEqual(relecturesManquantes(j(['classifier', 'o'], ['suivi', ''], ['creerTicket', '#7']), { strict: true }), []);
  });
  it('gestes : annuler, rembourser, creerRenvoi suivent une lecture de la même commande, postérieure à l\'écriture précédente sur ce n°', () => {
    assert.deepEqual(relecturesManquantes(j(['gesteCommande', '#5'], ['annuler', '#5'], ['remboursementRelu', '#5'], ['rembourser', '#5'], ['gesteCommande', '#5'], ['creerRenvoi', '#5'])), []);
    assert.deepEqual(relecturesManquantes(j(['gesteCommande', '#6'], ['annuler', '#5'])), ['geste_sans_relecture:annuler:#5']);
    assert.deepEqual(relecturesManquantes(j(['gesteCommande', '#5'], ['annuler', '#5'], ['rembourser', '#5'])), ['geste_sans_relecture:rembourser:#5']);
    assert.deepEqual(relecturesManquantes({ ...j(['montants', '#5'], ['creerRenvoi', '#5']), debutsPassage: [0, 1] }), ['geste_sans_relecture:creerRenvoi:#5']);
  });
});
