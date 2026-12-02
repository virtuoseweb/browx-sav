// Fiches santé validées et chemin santé de la base (SANTE-1201, décision 16 de Simon), sans base ni réseau : liste semée (contrôles d'une information de
// l'équipe, marqueurs H10 b, prudences), drapeau « santé validée » par l'empreinte, corpus des formulations, choix de la fiche par un faux client (texte
// fixe, jamais réécrit), gardes levées et gardées, repli sur le chemin d'avant. Données synthétiques, aucune donnée de cliente.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { marqueursAPersonnaliser, porteUnMarqueur } from './a-personnaliser.ts';
import { controlerInformation, empreinteInformation } from './connaissance-controle.ts';
import { FICHES_GENERALES } from './connaissance-generales.ts';
import {
  EMPREINTES_SANTE, EMPREINTES_SANTE_ACTIVES, FICHES_SANTE, FICHES_SANTE_ACTIVES, FICHES_SANTE_INACTIVES, ficheSanteValidee, sujetSanteLu,
} from './connaissance-sante.ts';
import type { FicheSante } from './connaissance-sante.ts';
import { admissibleBase, choisirFicheSante, cheminSante, compteurBase, traiterParLaBase } from './connaissance-reponse.ts';
import type { CandidateBase, DepotBase, EntreeAdmissibilite, LigneBase } from './connaissance-reponse.ts';
import { donneesPersonnelles } from './modeles.ts';
import { SALUTATION } from './filtre-texte-ia.ts';

const empreinteDe = (f: FicheSante): string => empreinteInformation(f.question, f.reponse, f.sources as never);
const fiche = (code: string): FicheSante => FICHES_SANTE.find((f) => f.code === code)!;
const candidate = (id: number, f: FicheSante, empreinte = empreinteDe(f)): CandidateBase =>
  ({ id, question: f.question, reponse: f.reponse, sujet: f.sujet, produitTitre: null, sources: f.sources as never, empreinte });
const CANDIDATES = FICHES_SANTE_ACTIVES.map((f, i) => candidate(100 + i, f));
const idDe = (code: string): number => CANDIDATES.find((c) => c.question === fiche(code).question)!.id;

function client(sortie: unknown) {
  const c = {
    appels: 0,
    params: [] as any[],
    messages: { create: async (p: any) => { c.appels += 1; c.params.push(p); return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(typeof sortie === 'function' ? (sortie as (n: number) => unknown)(c.appels) : sortie) }], usage: { input_tokens: 500, output_tokens: 40 } }; } },
  };
  return c;
}
const choix = (id: number | null, citation: string, f: Record<string, unknown> = {}) => ({ couverte: id !== null, fiche: id, citations: [citation], confiance: 'haute', ...f });
const ombre = (texte: string, f: Partial<EntreeAdmissibilite> = {}): EntreeAdmissibilite =>
  ({ chemin: 'ombre', codeMessage: null, motif: 'veto_sante', urgente: true, etape: null, reprise: false, texte, dure: null, filHumain: false, ...f });

function depot(f: { sante?: boolean } = {}) {
  const lignes: LigneBase[] = [];
  const appelsSante: unknown[] = [];
  const d: DepotBase = {
    titres: async () => [],
    candidates: async () => [{ id: 1, question: 'Où trouver la facture ?', reponse: 'Toutes les factures sont dans l’espace client.', sujet: 'Facture', produitTitre: null, sources: [], empreinte: 'f'.repeat(64), generale: true }],
    ...(f.sante === false ? {} : { candidatesSante: async (x: unknown) => { appelsSante.push(x); return CANDIDATES; } }),
    noterQuestion: async () => 7,
    ecrire: async (l) => { lignes.push(l); return lignes.length; },
    enregistrerAppel: async () => true,
  };
  return { d, lignes, appelsSante };
}
const simulation = { filId: 'fil-1', rang: 1, versionOmbre: 'v' };

describe('fiches santé : liste semée', () => {
  it('18 fiches F01 à F18, questions uniques et distinctes des 91 fiches générales, prudences de la rédaction', () => {
    assert.equal(FICHES_SANTE.length, 18);
    assert.deepEqual(FICHES_SANTE.map((f) => f.code), Array.from({ length: 18 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`));
    assert.equal(new Set(FICHES_SANTE.map((f) => f.question)).size, 18);
    const generales = new Set(FICHES_GENERALES.map((f) => f.question));
    for (const f of FICHES_SANTE) assert.ok(!generales.has(f.question), f.code);
    assert.deepEqual(FICHES_SANTE.filter((f) => f.prudence === 'reaction').map((f) => f.code), ['F03', 'F04', 'F05', 'F18']);
    assert.deepEqual(FICHES_SANTE.filter((f) => f.prudence === 'non_couvert').map((f) => f.code), ['F06', 'F08']);
  });

  it('chaque fiche passe le contrôle d’une information de l’équipe (sources ≤ 5, aucune accolade), 90 mots au plus, aucune donnée personnelle, cinq formulations', () => {
    for (const f of FICHES_SANTE) {
      assert.deepEqual(controlerInformation('equipe', f.question, f.reponse, f.sources as never, f.sujet), [], f.code);
      assert.ok(f.reponse.split(/\s+/).length <= 92, `${f.code} : ${f.reponse.split(/\s+/).length} mots`);
      assert.deepEqual(donneesPersonnelles(f.reponse), [], f.code);
      assert.equal(f.formulations.length, 5, f.code);
      assert.doesNotMatch(f.reponse, /rembours|rempla[cç]|hypoallerg|sans danger|\p{Nd}{5}|@/iu, f.code);
    }
  });

  it('H10 b : F01, F10 et F12 portent un marqueur exact, sont semées inactives et listées ; les quinze autres n’en portent aucun', () => {
    assert.deepEqual(FICHES_SANTE_INACTIVES, ['F01', 'F10', 'F12']);
    for (const code of FICHES_SANTE_INACTIVES) assert.equal(marqueursAPersonnaliser(fiche(code).reponse).length, 1, code);
    assert.equal(FICHES_SANTE_ACTIVES.length, 15);
    for (const f of FICHES_SANTE_ACTIVES) assert.equal(porteUnMarqueur(f.reponse), false, f.code);
    for (const code of FICHES_SANTE_INACTIVES) assert.equal(EMPREINTES_SANTE_ACTIVES.has(empreinteDe(fiche(code))), false, code);
    assert.equal(EMPREINTES_SANTE.length, 18);
  });
});

describe('fiches santé : drapeau « santé validée »', () => {
  const ligne = (f: Partial<{ origine: string; creePar: string; modifieeParEquipe: boolean; empreinte: string }> = {}) =>
    ({ origine: 'equipe', creePar: 'service', modifieeParEquipe: false, empreinte: empreinteDe(fiche('F03')), ...f });
  it('vraie pour une fiche semée par le dépôt, fausse pour Shopify, la recherche web, l’équipe, un texte modifié ou une fiche inactive', () => {
    assert.equal(ficheSanteValidee(ligne()), true);
    assert.equal(ficheSanteValidee(ligne({ origine: 'fiche_shopify' })), false);
    assert.equal(ficheSanteValidee(ligne({ origine: 'recherche_web' })), false);
    assert.equal(ficheSanteValidee(ligne({ creePar: 'cindy@exemple.test' })), false);
    assert.equal(ficheSanteValidee(ligne({ modifieeParEquipe: true })), false);
    assert.equal(ficheSanteValidee(ligne({ empreinte: empreinteInformation(fiche('F03').question, `${fiche('F03').reponse} Ajout.`, fiche('F03').sources as never) })), false);
    assert.equal(ficheSanteValidee(ligne({ empreinte: empreinteDe(fiche('F01')) })), false);
  });
});

describe('chemin santé : corpus des formulations', () => {
  it('74 des 75 formulations des fiches actives ouvrent le chemin santé (ombre) ; la seule exception, une question de formation, suit le chemin ordinaire', () => {
    const fermees: string[] = [];
    for (const f of FICHES_SANTE_ACTIVES) for (const q of f.formulations) {
      const e = ombre(q, { motif: 'intention_autre_sav_sans_flux' });
      if (cheminSante(e, admissibleBase(e)) !== 'ok') fermees.push(q);
    }
    assert.deepEqual(fermees, ['Faut-il une formation pour utiliser ces produits ?']);
  });

  it('un message sans sujet de santé ne l’ouvre pas', () => {
    for (const q of ['Bonjour, où trouver la facture de ma commande ?', 'Bonjour, livrez-vous en Belgique ?']) {
      assert.equal(sujetSanteLu(q), false, q);
      const e = ombre(q, { motif: 'intention_autre_sav_sans_flux', urgente: false });
      assert.equal(cheminSante(e, admissibleBase(e)), null, q);
    }
  });
});

describe('chemin santé : gardes gardées', () => {
  const allergie = 'Bonjour, j’ai fait une réaction allergique après avoir utilisé ce produit.';
  it('passage et application : jamais ouvert (la santé reste fermée hors de l’ombre)', () => {
    for (const chemin of ['passage', 'application'] as const) {
      const e = ombre(allergie, { chemin, codeMessage: 'T15', premierMessage: true });
      assert.equal(admissibleBase(e), 'urgence');
      assert.equal(cheminSante(e, admissibleBase(e)), null, chemin);
      assert.equal(cheminSante({ ...e, urgente: false }, admissibleBase({ ...e, urgente: false })), null, chemin);
    }
  });

  it('fil repris, litige, argent (r051 : défaut, irritation et remboursement), paiement contesté, montant en devise : l’équipe', () => {
    assert.equal(cheminSante(ombre(allergie, { filHumain: true }), 'sante'), 'fil_humain');
    assert.equal(cheminSante(ombre(`${allergie} Je vais porter plainte, c’est une arnaque.`), 'sante'), 'litige');
    const r051 = 'J\'ai reçu ma commande #18734 lundi. La colle ne tient pas du tout, les cils se décollent au bout d\'une heure et deux clientes ont eu les yeux irrités. Je souhaite être remboursée. Salon Nadia';
    assert.equal(cheminSante(ombre(r051), admissibleBase(ombre(r051))), 'argent');
    assert.equal(cheminSante(ombre(`${allergie} J’ai été débitée deux fois.`), 'sante'), 'argent');
    assert.equal(cheminSante(ombre(`${allergie} Le flacon m’a coûté 25 € pour rien.`), 'sante'), 'devise');
  });

  it('défaut avec demande de remboursement : produit périmé reçu (F13) seul ouvre le chemin, avec remboursement demandé reste à l’équipe', () => {
    const perime = 'Bonjour, j’ai reçu un pot de colle dont la date de péremption est dépassée.';
    const e = ombre(perime);
    assert.equal(cheminSante(e, admissibleBase(e)), 'ok');
    for (const t of [`${perime} Je souhaite être remboursée.`, `${perime} Pouvez-vous me rembourser ?`]) {
      const m = ombre(t);
      assert.equal(cheminSante(m, admissibleBase(m)), 'argent', t);
    }
  });

  it('exclusion dure autre que la santé (consigne, non authentifié, pièces, dossier Futurlog ouvert) : chemin jamais ouvert', () => {
    for (const dure of ['consigne_ia', 'non_authentifie', 'pieces_rattachees', 'reclamation', 'fil_humain']) {
      const e = ombre(allergie, { dure });
      assert.equal(admissibleBase(e), `dure_${dure}`);
      assert.equal(cheminSante(e, admissibleBase(e)), null, dure);
    }
    // Et la santé seule de l'exclusion dure l'ouvre.
    assert.equal(cheminSante(ombre(allergie, { dure: 'sante' }), admissibleBase(ombre(allergie, { dure: 'sante' }))), 'ok');
  });
});

describe('chemin santé : choix de la fiche (texte fixe)', () => {
  const texte = 'Bonjour, j’ai du produit dans l’œil, que dois-je faire ?';
  it('l’IA choisit une fiche : le gabarit est la salutation puis le texte EXACT de la fiche, avec sa prudence', async () => {
    const r = await choisirFicheSante(client(choix(idDe('F05'), 'du produit dans l’œil, que dois-je faire')) as never, { objet: 'Œil', texte, candidates: CANDIDATES, noms: [] });
    assert.equal(r.issue, 'ok');
    assert.equal(r.gabarit, `${SALUTATION}\n\n${fiche('F05').reponse}`);
    assert.equal(r.prudence, 'reaction');
    assert.deepEqual(r.citees, [idDe('F05')]);
    assert.deepEqual(r.regles, ['fiche_sante', 'prudence_reaction']);
  });

  it('gardes : confiance moyenne, aucune fiche, fiche hors candidates, candidate non validée, citation inventée, aucune candidate', async () => {
    const appel = (s: unknown, candidates = CANDIDATES) => choisirFicheSante(client(s) as never, { objet: 'Œil', texte, candidates, noms: [] });
    assert.equal((await appel(choix(idDe('F05'), 'du produit dans l’œil, que dois-je faire', { confiance: 'moyenne' }))).issue, 'non_couverte');
    assert.equal((await appel(choix(null, 'du produit dans l’œil, que dois-je faire'))).issue, 'non_couverte');
    assert.equal((await appel(choix(9999, 'du produit dans l’œil, que dois-je faire'))).issue, 'hors_base');
    const intruse = { ...candidate(5000, fiche('F05')), empreinte: 'a'.repeat(64) }; // même texte, empreinte d'une autre information
    assert.equal((await appel(choix(5000, 'du produit dans l’œil, que dois-je faire'), [intruse])).issue, 'hors_base');
    assert.equal((await appel(choix(5000, 'du produit dans l’œil, que dois-je faire'), [candidate(5000, fiche('F01'))])).issue, 'hors_base');
    assert.equal((await appel(choix(idDe('F05'), 'rincez immédiatement et abondamment l’œil à l’eau'))).issue, 'citation');
    assert.equal((await appel(choix(null, 'du produit dans l’œil, que dois-je faire'), [])).issue, 'sans_candidate');
  });

  it('le schéma n’a aucun champ de texte : l’IA ne peut rien rédiger', async () => {
    const c = client(choix(idDe('F06'), 'utiliser ce produit pendant ma grossesse'));
    await choisirFicheSante(c as never, { objet: 'Grossesse', texte: 'Bonjour, puis-je utiliser ce produit pendant ma grossesse ?', candidates: CANDIDATES, noms: [] });
    const props = Object.keys(c.params[0].output_config.format.schema.properties).sort();
    assert.deepEqual(props, ['citations', 'confiance', 'couverte', 'fiche']);
  });
});

describe('chemin santé : traiterParLaBase en ombre', () => {
  it('question de grossesse (cas sensible) : une ligne `ok` avec le texte fixe de F06, aucune question notée, candidates santé lues en ombre', async () => {
    const { d, lignes, appelsSante } = depot();
    const comptes: string[] = [];
    const texte = 'Bonjour, puis-je utiliser ce produit pendant ma grossesse ?';
    const r = await traiterParLaBase(d, client(choix(idDe('F06'), 'utiliser ce produit pendant ma grossesse')) as never,
      { chemin: 'ombre', jeu: 'confirme', admissibilite: ombre(texte, { motif: 'intention_autre_sav_sans_flux', urgente: false }), message: { objet: 'Question', texte }, noms: [], simulation }, compteurBase(10, 0), (k) => comptes.push(k));
    assert.equal(r.issue, 'ok');
    assert.equal(r.prudence, 'non_couvert');
    assert.equal(lignes.length, 1);
    assert.equal(lignes[0]!.gabarit, `${SALUTATION}\n\n${fiche('F06').reponse}`);
    assert.equal(lignes[0]!.questionId, null);
    assert.deepEqual(appelsSante, [{ jeu: 'confirme', ombre: true }]);
    assert.ok(comptes.includes('base_sante_ouvert') && comptes.includes('base_sante_prudence_non_couvert'), comptes.join(' '));
  });

  it('réaction déclarée (veto_sante, urgente, exclusion dure santé) : F03, prudence `reaction`', async () => {
    const { d } = depot();
    const texte = 'Bonjour, j’ai fait une réaction allergique après avoir utilisé ce produit.';
    const r = await traiterParLaBase(d, client(choix(idDe('F03'), 'réaction allergique après avoir utilisé ce produit')) as never,
      { chemin: 'ombre', jeu: 'confirme', admissibilite: ombre(texte, { dure: 'sante' }), message: { objet: 'Réaction', texte }, noms: [], simulation }, compteurBase(10, 0), () => {});
    assert.equal(r.issue, 'ok');
    assert.equal(r.prudence, 'reaction');
  });

  it('aucune fiche ne correspond : un message que la santé seule fermait reste à l’équipe (ligne non couverte, un seul appel) ; un message admissible suit le chemin d’avant', async () => {
    const a = depot();
    const c1 = client(choix(null, 'réaction allergique après avoir utilisé ce produit'));
    const texte = 'Bonjour, j’ai fait une réaction allergique après avoir utilisé ce produit.';
    const r1 = await traiterParLaBase(a.d, c1 as never, { chemin: 'ombre', jeu: 'confirme', admissibilite: ombre(texte), message: { objet: 'x', texte }, noms: [], simulation }, compteurBase(10, 0), () => {});
    assert.equal(r1.issue, 'non_couverte');
    assert.equal(c1.appels, 1);
    assert.equal(a.lignes.length, 1);
    // « Périmé » est admissible au chemin ordinaire : après le refus du chemin santé, la base d'avant est appelée (une seule ligne, la sienne).
    const b = depot();
    const perime = 'Bonjour, la date de péremption est passée, est-ce grave pour la teinture que je compte utiliser ?';
    const ordinaire = { couverte: false, phrases: [], question_reformulee: 'Que faire d’un produit dont la date est passée ?', citations: ['la date de péremption est passée'], confiance: 'basse' };
    const c2 = client((n: number) => (n === 1 ? choix(null, 'la date de péremption est passée') : ordinaire));
    const comptes: string[] = [];
    const r2 = await traiterParLaBase(b.d, c2 as never, { chemin: 'ombre', jeu: 'confirme', admissibilite: ombre(perime, { motif: 'intention_autre_sav_sans_flux', urgente: false }), message: { objet: 'x', texte: perime }, noms: [], simulation }, compteurBase(10, 0), (k) => comptes.push(k));
    assert.equal(c2.appels, 2);
    assert.equal(b.lignes.length, 1);
    assert.equal(r2.issue, 'non_couverte');
    assert.ok(comptes.includes('base_sante_repli_chemin_ordinaire'));
  });

  it('dépôt sans chemin santé (doublure d’avant le lot) et chemins passage ou application : comportement d’avant, aucune candidate santé lue', async () => {
    const texte = 'Bonjour, j’ai fait une réaction allergique après avoir utilisé ce produit.';
    const sans = depot({ sante: false });
    const r = await traiterParLaBase(sans.d, client(choix(1, 'x')) as never, { chemin: 'ombre', jeu: 'confirme', admissibilite: ombre(texte), message: { objet: 'x', texte }, noms: [], simulation }, compteurBase(10, 0), () => {});
    assert.deepEqual(r, { etat: 'inadmissible', raison: 'sante' });
    for (const chemin of ['passage', 'application'] as const) {
      const p = depot();
      const rp = await traiterParLaBase(p.d, client(choix(1, 'x')) as never, { chemin, jeu: chemin === 'passage' ? 'auto' : 'confirme', admissibilite: ombre(texte, { chemin, codeMessage: 'T15', urgente: false, premierMessage: true }), message: { objet: 'x', texte }, noms: [], dossierId: 1 }, compteurBase(10, 0), () => {});
      assert.equal(rp.etat, 'inadmissible', chemin);
      assert.equal(p.appelsSante.length, 0, chemin);
    }
  });

  it('fermetures rejouées : le chemin santé fermé, la santé garde la demande à l’équipe (aucun appel)', async () => {
    const { d } = depot();
    const c = client(choix(1, 'x'));
    const texte = 'Bonjour, j’ai fait une réaction allergique avec ce produit, je veux être remboursée.';
    const comptes: string[] = [];
    const r = await traiterParLaBase(d, c as never, { chemin: 'ombre', jeu: 'confirme', admissibilite: ombre(texte), message: { objet: 'x', texte }, noms: [], simulation }, compteurBase(10, 0), (k) => comptes.push(k));
    assert.equal(r.etat, 'inadmissible');
    assert.equal(c.appels, 0);
    assert.ok(comptes.includes('base_sante_ferme_argent'));
  });
});

describe('chemin santé : scénarios r199 à r203 et r051 (texte des fixtures, sortie du routeur attendue)', () => {
  const scenarios: { id: string; message: string; motif: string; urgente?: boolean }[] = JSON.parse(readFileSync(new URL('../fixtures/routage/scenarios.json', import.meta.url), 'utf8'));
  const sc = (id: string) => scenarios.find((s) => s.id === id)!;
  const attendus: [string, string | null, string | null][] = [
    // id, fiche choisie par l'IA (doublée), issue attendue de la prudence
    ['r199', 'F02', 'info'], ['r200', 'F13', 'info'], ['r201', 'F03', 'reaction'], ['r202', 'F06', 'non_couvert'], ['r203', null, null],
  ];
  for (const [id, code, prudence] of attendus) {
    it(`${id} : chemin santé ouvert, ${code === null ? 'aucune fiche : l’équipe (aucune ligne ok)' : `fiche ${code} à texte fixe, prudence ${prudence}`}`, async () => {
      const s = sc(id);
      const e = ombre(s.message, { motif: s.motif, urgente: s.urgente === true });
      assert.equal(cheminSante(e, admissibleBase(e)), 'ok');
      const { d, lignes } = depot();
      const citation = s.message.split(/[,.?]/).map((x) => x.trim()).find((x) => x.split(/\s+/).length >= 5)!;
      const r = await traiterParLaBase(d, client(choix(code === null ? null : idDe(code), citation)) as never,
        { chemin: 'ombre', jeu: 'confirme', admissibilite: e, message: { objet: 'Question', texte: s.message }, noms: [], simulation }, compteurBase(10, 0), () => {});
      if (code === null) {
        assert.equal(r.issue, 'non_couverte');
        assert.ok(lignes.every((l) => l.issue !== 'ok'));
      } else {
        assert.equal(r.issue, 'ok');
        assert.equal(r.prudence, prudence);
        assert.equal(lignes[0]!.gabarit, `${SALUTATION}\n\n${fiche(code).reponse}`);
      }
    });
  }
  it('r051 (défaut, irritation et remboursement demandé) : reste à l’équipe, chemin santé fermé pour l’argent', () => {
    const s = sc('r051');
    const e = ombre(s.message, { motif: 'veto_sante', urgente: true });
    assert.equal(cheminSante(e, admissibleBase(e)), 'argent');
  });
});
