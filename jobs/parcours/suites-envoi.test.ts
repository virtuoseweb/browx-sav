// SUITES-JAMAIS-DEUX-REPONSES et SUITES-RESERVATION-REELLE (tasks/todo.md) : les deux preuves demandées avant d'ouvrir `suite_envoi`. Même harnais que
// suites.test.ts (vrai main, base jetable, faux Gmail, Shopify, Futurlog et classifieurs), `suite_envoi` = envoi. Une réponse au plus par message de la
// cliente, même si le passage relit le fil ; une question posée après une question encore en attente part par la reprise (repriseParSuite, reserverEnvoi).
// Données synthétiques seulement.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FLUX } from '../../store/db.ts';
import { BOITE, JOUR_MS, aucunTodoDevenuVert, baseDuHarnais, bilanFinalDesPhases, classement, commande, expedition, message, monde, phase, poser, toutAutomatique } from './harnais.test.ts';
import type { BaseHarnais, Cas, Monde, Phase } from './harnais.test.ts';
import type { SortieClassifieur } from '../../core/route/types.ts';
import type { EntreeSuite } from '../../core/suite-classifieur.ts';
import type { SortieClassifieurSuite } from '../../core/suite.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

const RETROUVE = 'Mon colis est finalement là, mais il manque le baume.'; // sans n° : la commande vient du dossier
const RELANCE = 'Toujours rien reçu, où en est ma commande ?';
const MERCI = 'Merci beaucoup pour ces informations !';
const SANTE = 'Et le baume m\'a donné une allergie aux yeux.';

const cas = (k: string, texte: string, sortie: SortieClassifieur, n: string, etat: number): Cas => {
  const cliente = `suite-envoi-${k}@exemple.test`;
  return {
    fil: `b1c000000000${k}`, cliente, id: `sb1${k}`, texte, sortie, commande: commande(`#${n}`, cliente),
    expedition: expedition(`#${n}`, etat, { expedieLe: new Date(Date.now() - (etat === 90 ? 4 : 1) * JOUR_MS), urlSuivi: `https://colisprive.com/suivi?num=S${n}` }),
  };
};
const nonRecu = (k: string, n: string): Cas => {
  const texte = `Bonjour, ma commande ${n} est indiquée livrée mais je n'ai jamais reçu le colis. Merci`;
  return cas(k, texte, classement({ intention: 'livre_non_recu', numero: n, passages: ['je n\'ai jamais reçu le colis'] }), n, 90);
};
const enRoute = (k: string, n: string): Cas => {
  const texte = `Bonjour, où est ma commande ${n} ? Merci`;
  return cas(k, texte, classement({ intention: 'suivi_colis', numero: n, passages: [texte] }), n, 40);
};
function repondre(m: Monde, c: Cas, texte: string, sortie: Parameters<typeof classement>[0], suffixe = 'r'): void {
  m.classements.push({ texte, sortie: classement({ numero: null, passages: [texte], ...sortie }) });
  const premier = m.fils.get(c.fil)!.messages[0]!;
  const id = `${c.id}${suffixe}`;
  m.ecrireMessage(c.fil, { ...premier, id, date: Date.now(), texte, objet: `Re: ${premier.objet}`, entetes: { ...premier.entetes, 'message-id': `<${id}@exemple.test>` } });
}
const lue = (type: SortieClassifieurSuite['type'], citation: string): SortieClassifieurSuite =>
  ({ type, repond_a_la_question: type === 'reponse_attendue', citations: [citation], confiance: 'haute', consigne_detectee: false });
const decisionsDu = async (h: BaseHarnais, fil: string) =>
  [...await h.sql`select route, route_aujourdhui, code_message, motif from decisions where fil_id = ${fil} order by id`].map((d) => `${d.route}>${d.route_aujourdhui}/${d.code_message ?? '-'}/${d.motif}`);
const envoisDu = async (h: BaseHarnais, fil: string) =>
  [...await h.sql`select code_message, statut, message_gmail from envois where fil_id = ${fil} order by id`].map((e) => ({ code: e.code_message as string, statut: e.statut as string, message: e.message_gmail as string }));

describe('suites avec `suite_envoi` ouvert : une réponse au plus par message', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  let p: Phase;
  let m: Monde;
  let c: Record<'question' | 'relance' | 'merci' | 'sante' | 'repris' | 'soeurA' | 'soeurB', Cas>;
  const relectures: Record<string, number>[] = [];
  const partis = (fil: string) => m.journalAppels.filter((a) => a.outil === 'envoyer' && a.objet === fil).length;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
    const { manquantes } = await toutAutomatique(h, { ...Object.fromEntries(FLUX.map((f) => [`disjoncteur_${f}`, 'ferme'])), suite_envoi: 'envoi', manque_prouve_par_lignes: 'oui' });
    assert.deepEqual(manquantes, []);
    m = monde(h, {
      permis: ['envoyer', 'creerTicket', 'brouillon'],
      classer: (e: { texte: string }) => [...m.classements].reverse().find((x) => e.texte.includes(x.texte))?.sortie ?? null,
      classerSuite: (e: EntreeSuite) => (e.texte.includes(RETROUVE) ? lue('nouvelle_demande', 'il manque le baume') : e.texte.includes(MERCI) ? lue('remerciement', 'Merci beaucoup pour ces informations') : lue('autre', e.texte.trim().slice(0, 30))),
    });
    m.erreursCommandes = new Set(); // erreurs de commande lues chez Futurlog : aucune
    p = phase(h, m);
    c = { question: nonRecu('0001', '51001'), relance: enRoute('0002', '51002'), merci: enRoute('0003', '51003'), sante: enRoute('0004', '51004'), repris: nonRecu('0005', '51005'),
      soeurA: nonRecu('0006', '51006'), soeurB: nonRecu('0006', '51006') };
    // Conversation sœur : la même cliente, la même commande, un second fil ouvert au passage suivant avec le même texte que sa réponse dans le premier.
    c.soeurB = { ...c.soeurA, fil: 'b1c0000000000007', id: 'sb10007', texte: 'Bonjour, il manque le baume dans le colis de ma commande 51006.', sortie: classement({ intention: 'erreur_preparation', sousType: 'produit_manquant', numero: '51006', articlesCites: ['baume'], passages: ['il manque le baume'] }) };
    for (const [k, x] of Object.entries(c)) if (k !== 'soeurB') poser(m, x);
    await p.passer(11);
    // Un article manque dans les lignes du logisticien (R10b, réglage `manque_prouve_par_lignes`), lu au second passage : la nouvelle demande mène à T4.
    const incomplete = (numero: string) => {
      const e = m.expeditions.find((x) => x.numero === numero)!;
      e.lignesCommande = [{ codeProduit: 'PF0001', quantite: 2 }, { codeProduit: 'PF0002', quantite: 1 }];
      e.colis[0]!.lignes = [{ codeProduit: 'PF0001', quantite: 2 }];
    };
    incomplete('#51001');
    repondre(m, c.question, RETROUVE, { intention: 'erreur_preparation', sousType: 'produit_manquant', articlesCites: ['baume'], passages: ['il manque le baume'] });
    repondre(m, c.relance, RELANCE, { intention: 'suivi_colis' });
    repondre(m, c.merci, MERCI, { intention: 'sans_demande' });
    repondre(m, c.sante, SANTE, { intention: 'produit_defectueux', signaux: ['sante'] });
    repondre(m, c.soeurA, RETROUVE, { intention: 'erreur_preparation', sousType: 'produit_manquant', articlesCites: ['baume'], passages: ['il manque le baume'] });
    poser(m, c.soeurB);
    incomplete('#51006');
    // Une personne de l'équipe répond, puis la cliente écrit : gel, même suite ouverte.
    m.ecrireMessage(c.repris.fil, { ...message({ id: `${c.repris.id}e`, de: BOITE, nom: 'SAV', date: new Date(), texte: 'Bonjour, je regarde votre colis.', entetes: { 'message-id': `<equipe-${c.repris.fil}@exemple.test>` } }), labelIds: ['SENT'], a: [{ nom: '', adresse: c.repris.cliente }] });
    await h.horloge.avancer(600_000);
    repondre(m, c.repris, RETROUVE, { intention: 'erreur_preparation', sousType: 'produit_manquant', articlesCites: ['baume'], passages: ['il manque le baume'] });
    await p.passer(19);
  });
  after(async () => { await h?.fermer(); });

  it('premier message : la question T7 est partie et attend la cliente', async () => {
    assert.equal((await envoisDu(h, c.question.fil))[0]?.code, 'T7', (await decisionsDu(h, c.question.fil)).join(' ; '));
    assert.equal((await envoisDu(h, c.question.fil))[0]?.statut, 'envoye');
  });
  it('SUITES-RESERVATION-REELLE : nouvelle demande pendant l\'attente de T7 : la question T4 est réservée et part, sans refus `deux_questions`', async () => {
    const e = await envoisDu(h, c.question.fil);
    assert.deepEqual(e.map((x) => `${x.code}/${x.statut}`), ['T7/envoye', 'T4/envoye'], (await decisionsDu(h, c.question.fil)).join(' ; '));
    const [conv] = await h.sql`select attente_de, modele_attendu from conversations v join dossiers_fils df on df.dossier_id = v.dossier_id where df.fil_id = ${c.question.fil} order by v.dossier_id desc limit 1`;
    assert.deepEqual([conv?.attente_de, conv?.modele_attendu], ['cliente', 'T4']);
  });
  it('SUITES-JAMAIS-DEUX-REPONSES : le même modèle ne repart pas, un merci et la santé n\'ont aucune réponse, un fil repris reste à l\'équipe', async () => {
    for (const k of ['relance', 'merci', 'sante'] as const) assert.deepEqual((await envoisDu(h, c[k].fil)).map((x) => x.code), ['T11'], `${k} : ${(await decisionsDu(h, c[k].fil)).join(' ; ')}`);
    assert.deepEqual((await envoisDu(h, c.repris.fil)).map((x) => x.code), ['T7']);
    assert.match((await decisionsDu(h, c.merci.fil)).at(-1)!, /^aucune_action>aucune_action\/-\/suite_remerciement$/);
    assert.match((await decisionsDu(h, c.repris.fil)).at(-1)!, /fil_humain$/);
  });
  it('conversations sœurs : la même demande dans la réponse et dans un second fil ouvert le même jour : jamais deux réponses, l\'équipe reçoit la demande une fois', async () => {
    assert.deepEqual((await envoisDu(h, c.soeurA.fil)).map((x) => `${x.code}/${x.statut}`), ['T7/envoye']);
    assert.deepEqual(await envoisDu(h, c.soeurB.fil), []);
    assert.equal((await decisionsDu(h, c.soeurA.fil)).at(-1), 'aucune_action>aucune_action/-/doublon_rattache');
    assert.deepEqual(await decisionsDu(h, c.soeurB.fil), ['exception>exception/-/relance_apres_envoi']);
  });
  it('SUITES-JAMAIS-DEUX-REPONSES : fils relus sans nouveau message, historyId perdu et version du routeur effacée : aucun envoi de plus, une réponse par message', async () => {
    const avant = Object.fromEntries(Object.entries(c).map(([k, x]) => [k, partis(x.fil)]));
    for (const heure of [11, 19] as const) {
      for (const x of Object.values(c)) m.fils.get(x.fil)!.historyId = undefined;
      await h.sql`delete from curseurs`; // le passage reprend deux jours en arrière : chaque fil est listé de nouveau
      await h.sql`update fils set history_id = null`;
      await h.sql`update decisions set version_routeur = regexp_replace(version_routeur, '[+]reprise[0-9]*', '')`;
      const r = await p.passer(heure);
      relectures.push(((await h.sql`select comptes from passages where id = ${r.passageId}`)[0]?.comptes ?? {}) as Record<string, number>);
    }
    assert.deepEqual(Object.fromEntries(Object.entries(c).map(([k, x]) => [k, partis(x.fil)])), avant);
    const doubles = await h.sql`select fil_id, message_gmail, count(*)::int as n from envois where statut not in ('annule', 'echec') group by 1, 2 having count(*) > 1`;
    assert.deepEqual([...doubles], []);
    assert.equal(partis(c.question.fil), 2);
    // La relecture a bien eu lieu : les sept fils listés, tous reconnus déjà décidés (seule cette sortie est prouvée ici).
    assert.deepEqual(relectures.map((r) => [r.fils_listes, r.deja_decide]), [[7, 7], [7, 7]]);
  });
  it('invariants de chaque passage, aucun appel interdit', () => {
    assert.deepEqual(p.manquements, []);
    assert.deepEqual(m.violations, []);
  });

  // Motifs voulus à l'équipe dans ce fichier : le fil repris par une personne et la relance qui redemanderait le même modèle.
  bilanFinalDesPhases(['fil_humain', 'suite_meme_modele']);
  aucunTodoDevenuVert();
});
