// Sentinelles du harnais (h12/auto-parcours.md §6, S0-1 à S0-11) : horloge qui coule des deux côtés, vrai `main` injectable, faux stricts, aucun
// appel dehors, positions par changerReglage. Sur base locale jetable seulement : SAV_TEST_DATABASE_URL (migrée par store/migrer.ts, comme le
// fait scripts/tests-base-ci.sh). S0-7 est déclarée la première : elle court sur une base où rien n'est posé.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { decisions } from '../../store/schema.ts';
import { SANS_FILTRE, requeteFile, suiteEnBase } from '../../store/tableau.ts';
import { DEPS_PASSAGE_REELLES } from '../passage.ts';
import {
  BOITE, JOUR_MS, SUITES_PARCOURS, aucunTodoDevenuVert, baseDuHarnais, classement, commande, creneauSuivant, defautsSansHorloge, expedition, invariants, monde, passer, photo, poser,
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
  const suivant = async (heure: 11 | 16 = 11): Promise<void> => {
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
    await suivant(16);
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
    it('invariant 11 : une validation de photo sans auteur qui a cliqué est signalée ; « service » seulement sous validation_preuves=service', async () => {
      await signale('photo_jugee_seule', (f) => ({ ...f, validations: [{ id: 999006, auteur: null }] }));
      await signale('photo_jugee_seule', (f) => ({ ...f, validations: [{ id: 999007, auteur: 'service' }] }));
      const m = monde(h, {});
      m.auteurs.add('equipe@browx.example');
      assert.deepEqual((await releve((f) => ({ ...f, validations: [{ id: 999008, auteur: 'equipe@browx.example' }] }), m)).filter((x) => x.startsWith('photo_jugee_seule')), []);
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
    await suivant(16);
    assert.equal((await passer(h, m)).code, 0);
    assert.equal(m.envoyes.length, 1, 'jamais rejouée');
    const f = await photo(h);
    assert.ok(f.aTraiter.some((a) => a.filId === c.fil && a.motif === 'ecriture_ambigue_jamais_de_renvoi'), JSON.stringify(f.aTraiter));
    assert.deepEqual(await invariants(h, m), []);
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
