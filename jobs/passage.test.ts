import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ErreurGmail } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import type { EtatFil, SortieClassifieur } from '../core/route/types.ts';
import { fusionnerObservation } from '../store/db.ts';
import type { DecisionEntree } from '../store/db.ts';
import type { PaireObservation } from './entree.ts';
import {
  ErreurArret, PLAFOND_FILS, VARIABLES, choisirFils, creneauParis, estArret, executerPassage, lireConfig, resumeMarkdown, versionDuRouteur,
} from './passage.ts';
import type { Sources, Stockage } from './passage.ts';

describe('creneauParis : deux crons UTC par créneau, un seul retenu', () => {
  it('heure d\'été puis heure d\'hiver (25 octobre 2026)', () => {
    // Vendredi 23 octobre, UTC+2 : 9 h 07 et 14 h 07 UTC passent.
    assert.equal(creneauParis(new Date('2026-10-23T09:07:00Z')), '11h');
    assert.equal(creneauParis(new Date('2026-10-23T10:07:00Z')), null);
    assert.equal(creneauParis(new Date('2026-10-23T14:07:00Z')), '16h');
    assert.equal(creneauParis(new Date('2026-10-23T15:07:00Z')), null);
    // Lundi 26 octobre, UTC+1 : 10 h 07 et 15 h 07 UTC passent.
    assert.equal(creneauParis(new Date('2026-10-26T09:07:00Z')), null);
    assert.equal(creneauParis(new Date('2026-10-26T10:07:00Z')), '11h');
    assert.equal(creneauParis(new Date('2026-10-26T14:07:00Z')), null);
    assert.equal(creneauParis(new Date('2026-10-26T15:07:00Z')), '16h');
  });

  it('heure d\'hiver puis heure d\'été (29 mars 2026)', () => {
    assert.equal(creneauParis(new Date('2026-03-27T10:07:00Z')), '11h');
    assert.equal(creneauParis(new Date('2026-03-27T09:07:00Z')), null);
    assert.equal(creneauParis(new Date('2026-03-30T09:07:00Z')), '11h');
    assert.equal(creneauParis(new Date('2026-03-30T10:07:00Z')), null);
    assert.equal(creneauParis(new Date('2026-03-30T14:07:00Z')), '16h');
  });

  it('du lundi au vendredi, jours fériés compris (R15 b)', () => {
    assert.equal(creneauParis(new Date('2026-11-14T10:07:00Z')), null); // samedi
    assert.equal(creneauParis(new Date('2026-11-15T15:07:00Z')), null); // dimanche
    assert.equal(creneauParis(new Date('2026-11-11T10:07:00Z')), '11h'); // mercredi 11 novembre, férié
  });
});

describe('lireConfig', () => {
  it('liste les variables manquantes, vides ou au modèle, sans aucune valeur', () => {
    const env: Record<string, string> = Object.fromEntries(VARIABLES.map((k) => [k, `valeur-secrete-${k}`]));
    assert.equal(lireConfig(env).SAV_MAILBOX, 'valeur-secrete-SAV_MAILBOX');
    env.DATABASE_URL = '';
    env.FUTURLOG_API_KEY = 'REMPLACER_cle_api';
    delete env.ANTHROPIC_API_KEY;
    assert.throws(() => lireConfig(env), (e: Error) => {
      assert.equal(e.message, 'variables manquantes : DATABASE_URL, FUTURLOG_API_KEY, ANTHROPIC_API_KEY');
      assert.doesNotMatch(e.message, /valeur-secrete/);
      return true;
    });
  });

  it('les noms couvrent ceux du workflow', () => {
    const yml = readFileSync(new URL('../.github/workflows/passage.yml', import.meta.url), 'utf8');
    for (const v of VARIABLES) assert.match(yml, new RegExp(`${v}: \\$\\{\\{ secrets\\.${v} \\}\\}`), v);
  });
});

describe('choisirFils : plafond par passage', () => {
  it('au-delà du plafond, les plus anciens d\'abord', () => {
    assert.equal(PLAFOND_FILS, 60);
    assert.deepEqual(choisirFils(['r5', 'r4', 'r3', 'r2', 'r1'], 2), { retenus: ['r2', 'r1'], plafondAtteint: true });
    assert.deepEqual(choisirFils(['r2', 'r1'], 2), { retenus: ['r2', 'r1'], plafondAtteint: false });
  });
});

describe('versionDuRouteur', () => {
  it('stable et courte', () => {
    assert.match(versionDuRouteur(), /^routeur-[0-9a-f]{12}$/);
    assert.equal(versionDuRouteur(), versionDuRouteur());
  });
});

// --- Passage complet sur des faux (aucun réseau, aucune base) ---

const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const TEXTE_CLIENT = 'Bonjour, où en est ma commande 15400 ? Je ne la vois pas arriver. Merci';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');

let n = 0;
const msg = (p: Partial<MessageGmail> & { de?: string; date?: string }): MessageGmail => ({
  id: p.id ?? `m${++n}`, labelIds: [], date: Date.parse(p.date ?? '2026-11-10T07:00:00Z'), entetes: p.entetes ?? {},
  de: { nom: 'Cliente Test', adresse: p.de ?? CLIENTE }, repondreA: null, a: [], objet: p.objet ?? 'Ma commande',
  texte: p.texte ?? TEXTE_CLIENT, piecesJointes: false,
});

const suivi: SortieClassifieur = {
  intention: 'suivi_colis', sousType: null, numero: '15400', langue: 'fr', mixed: false, precisionRequise: null,
  instructionDetectee: false, signaux: [], articlesCites: [], passages: ['où en est ma commande 15400'], raisonSociale: null,
};
const usage = { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 0, cacheReadTokens: 50 };
const ok = (sortie: SortieClassifieur): ResultatClassifieur => ({ ok: true, modele: 'faux', sortie, usage });

const commande: CommandeShopify = {
  numero: '#15400', email: CLIENTE, creeeLe: '2026-11-02T10:00:00Z', annuleeLe: null, statutExpedition: 'FULFILLED',
  remboursement: false, articleRembourse: false, statutsRetours: [], codePostal: '75001', raisonSociale: null, prenom: 'Prénom',
  lignes: ['Produit fictif'],
};
const expedition: ExpeditionFuturlog = {
  numero: '#15400', etat: 'Expédiée', codeEtat: 40, lignesCommande: null,
  colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 40, lignes: null }],
};

interface Faux {
  sources: Sources;
  stockage: Stockage;
  appels: { classif: number; noms: string[]; requetes: string[]; lus: string[] };
  enregistres: { d: DecisionEntree; etat: EtatFil }[];
  journal: string[];
}

function faux(fils: Record<string, FilGmail>, options: { decide?: Record<string, string>; classifier?: () => ResultatClassifieur; lireFil?: (id: string) => Promise<FilGmail> } = {}): Faux {
  const appels = { classif: 0, noms: [] as string[], requetes: [] as string[], lus: [] as string[] };
  const enregistres: Faux['enregistres'] = [];
  const classifier = async (): Promise<ResultatClassifieur> => {
    appels.classif++;
    return options.classifier ? options.classifier() : ok(suivi);
  };
  return {
    appels,
    enregistres,
    journal: [],
    sources: {
      listerFils: async (q) => {
        appels.requetes.push(q);
        return Object.keys(fils);
      },
      lireFil: options.lireFil ?? (async (id) => {
        appels.lus.push(id);
        return fils[id]!;
      }),
      lireExpeditions: async () => [expedition],
      commandeParNom: async (nom) => {
        appels.noms.push(nom);
        return nom === '#15400' ? commande : null;
      },
      commandesDuClient: async () => [commande],
      classifierA: classifier,
      classifierB: classifier,
    },
    stockage: {
      dernierMessageDecide: async (filId) => options.decide?.[filId] ?? null,
      autreCasSurCommande: async () => false,
      observer: async (vues, instant) => new Map<string, PaireObservation>(vues.map((v) => [v.commande, { ancienne: null, nouvelle: fusionnerObservation(null, v, instant) }])),
      enregistrer: async (d, etat) => {
        enregistres.push({ d, etat });
      },
    },
  };
}

const parametres = (f: Faux, p: Partial<Parameters<typeof executerPassage>[2]> = {}) => ({
  boite: BOITE, maintenant: MAINTENANT, curseur: '2026-11-09T15:00:00.000Z', passageId: 7, passage: '11h' as const,
  versionRouteur: 'routeur-test', journal: (l: string) => f.journal.push(l), ...p,
});

describe('executerPassage', () => {
  const fils: Record<string, FilGmail> = {
    rebond: { id: 'rebond', messages: [msg({ de: 'mailer-daemon@googlemail.com', objet: 'Undeliverable: Ma commande' })] },
    auto: { id: 'auto', messages: [msg({ entetes: { 'auto-submitted': 'auto-replied' } })] },
    propre: { id: 'propre', messages: [msg({ de: BOITE })] },
    humain: { id: 'humain', messages: [msg({ id: 'h1' }), msg({ de: BOITE, date: '2026-11-10T08:00:00Z' })] },
    deja: { id: 'deja', messages: [msg({ id: 'd1' })] },
    client: { id: 'client', messages: [msg({ id: 'c1' })] },
  };

  it('exclusions, fil humain sans classifieur, décision enregistrée, journal sans donnée client', async () => {
    const f = faux(fils, { decide: { deja: 'd1' } });
    const bilan = await executerPassage(f.sources, f.stockage, parametres(f));
    assert.equal(bilan.reussi, true);
    assert.equal(bilan.curseur, MAINTENANT.toISOString());
    assert.equal(f.appels.classif, 2); // A et B pour le seul fil « client »
    assert.deepEqual(f.appels.requetes, [`in:inbox after:${Date.parse('2026-11-09T14:00:00Z') / 1000}`]); // recouvrement d'une heure
    assert.ok(f.appels.noms.every((x) => x === '#15400'));
    assert.deepEqual(f.enregistres.map((e) => [e.d.filId, e.d.sortie.motif, e.etat]), [
      ['humain', 'fil_humain', 'HUMAIN'],
      ['client', 'identite_non_confirmee', 'NOUVEAU'],
    ]);
    const client = f.enregistres[1]!.d;
    assert.equal(client.messageGmail, 'c1');
    assert.equal(client.passageId, 7);
    assert.equal(client.versionRouteur, 'routeur-test');
    assert.deepEqual(client.tokens, { entree: 300, sortie: 40 });
    assert.equal(f.enregistres[0]!.d.tokens, null);
    assert.deepEqual(
      { ...bilan.comptes },
      {
        commandes_futurlog: 1, fils_listes: 6, fils_retenus: 6, appels_classifieur: 2, ecarte_rebond: 1, ecarte_reponse_automatique: 1,
        ecarte_propre_adresse: 1, deja_decide: 1, decisions: 2, route_exception: 2, aujourdhui_exception: 2, tokens_entree: 300, tokens_sortie: 40,
      },
    );
    const journal = f.journal.join('\n');
    assert.doesNotMatch(journal, /@|commande 15400|Cliente|\bhumain\b|\bclient\b|\bdeja\b/);
    assert.match(journal, /fil [0-9a-f]{16} : exception \(identite_non_confirmee\)/);
  });

  it('premier passage : deux jours ouvrés en arrière', async () => {
    const f = faux({});
    await executerPassage(f.sources, f.stockage, parametres(f, { curseur: null }));
    assert.deepEqual(f.appels.requetes, [`in:inbox after:${Date.parse('2026-11-06T10:00:00Z') / 1000}`]); // mardi 10 → vendredi 6
  });

  it('plafond atteint : les plus anciens, curseur au dernier message lu', async () => {
    const ids: Record<string, FilGmail> = {};
    for (const [i, h] of [[3, '09'], [2, '08'], [1, '07']] as const) ids[`r${i}`] = { id: `r${i}`, messages: [msg({ date: `2026-11-10T${h}:00:00Z` })] };
    const f = faux(ids);
    const bilan = await executerPassage(f.sources, f.stockage, parametres(f, { plafond: 2 }));
    assert.deepEqual(f.appels.lus.sort(), ['r1', 'r2']);
    assert.equal(bilan.comptes.plafond_atteint, 1);
    assert.equal(bilan.curseur, '2026-11-10T08:00:00.000Z');
  });

  it('fil illisible : passage en échec, aucune décision pour lui', async () => {
    const f = faux(fils, { lireFil: async (id) => {
      if (id === 'client') throw new ErreurGmail(500, 'Gmail HTTP 500', 'backendError');
      return fils[id]!;
    } });
    const bilan = await executerPassage(f.sources, f.stockage, parametres(f));
    assert.equal(bilan.reussi, false);
    assert.equal(bilan.comptes.erreur_lecture, 1);
    assert.ok(f.journal.some((l) => /lecture en échec \(500:backendError\)/.test(l)));
  });

  it('panne passagère d\'un classifieur : décision reportée, passage en échec', async () => {
    const f = faux({ client: fils.client! }, {
      classifier: () => ({ ok: false, modele: 'faux', usage, erreur: { motif: 'api', detail: 'RateLimitError 429', transitoire: true, fatale: false } }),
    });
    const bilan = await executerPassage(f.sources, f.stockage, parametres(f));
    assert.equal(bilan.reussi, false);
    assert.equal(bilan.comptes.classification_reportee, 1);
    assert.equal(f.enregistres.length, 0);
  });

  it('sortie de classifieur invalide : exception classification_absente enregistrée', async () => {
    const f = faux({ client: fils.client! }, {
      classifier: () => ({ ok: false, modele: 'faux', usage, erreur: { motif: 'hors_schema', detail: 'sortie hors schéma', transitoire: false, fatale: false } }),
    });
    const bilan = await executerPassage(f.sources, f.stockage, parametres(f));
    assert.equal(bilan.reussi, true);
    assert.equal(f.enregistres[0]!.d.sortie.motif, 'classification_absente');
  });

  it('authentification refusée ou classifieur fatal : arrêt du passage', async () => {
    const auth = faux(fils, { lireFil: async () => { throw new ErreurGmail(401, 'Gmail HTTP 401', 'authError'); } });
    await assert.rejects(executerPassage(auth.sources, auth.stockage, parametres(auth)), (e) => estArret(e));
    assert.equal(auth.enregistres.length, 0);
    const fatal = faux({ client: fils.client! }, {
      classifier: () => ({ ok: false, modele: 'faux', usage, erreur: { motif: 'api', detail: 'AuthenticationError 401', transitoire: false, fatale: true } }),
    });
    await assert.rejects(executerPassage(fatal.sources, fatal.stockage, parametres(fatal)), ErreurArret);
  });
});

describe('mode ombre par construction', () => {
  // Seules des fonctions de lecture des connecteurs sont importées ; obtenirJeton et accessToken échangent un jeton sans effet.
  const PERMIS = new Set([
    'ErreurGmail', 'accessToken', 'getThread', 'listThreadIds', 'FilGmail', 'MessageGmail', 'ErreurAuthFuturlog', 'indexerParNumero',
    'lireExpeditions', 'ExpeditionFuturlog', 'LigneFuturlog', 'ErreurAuthShopify', 'ErreurShopify', 'FENETRE_JOURS', 'commandeParNom',
    'commandesDuClient', 'obtenirJeton', 'CommandeShopify',
  ]);
  for (const fichier of ['passage.ts', 'entree.ts']) {
    it(`${fichier} n'importe des connecteurs que des lectures, et n'appelle aucune API lui-même`, () => {
      const source = readFileSync(new URL(`./${fichier}`, import.meta.url), 'utf8');
      const imports = [...source.matchAll(/import (?:type )?\{([^}]*)\} from '\.\.\/connectors\/[a-z]+\.ts'/g)];
      assert.ok(imports.length > 0);
      for (const m of imports) for (const nom of m[1]!.split(',').map((x) => x.trim()).filter(Boolean)) assert.ok(PERMIS.has(nom), nom);
      assert.doesNotMatch(source, /\bfetch\(|method:|messages\/send|CreateSupportRequest|mutation/i);
    });
  }
});

describe('resumeMarkdown', () => {
  it('routes et comptes, sans autre donnée', () => {
    const md = resumeMarkdown({ route_exception: 3, aujourdhui_exception: 4, route_modele_brow_x: 1, decisions: 4 }, 'réussi');
    assert.match(md, /\| exception \| 3 \| 4 \|/);
    assert.match(md, /\| modele_brow_x \| 1 \| 0 \|/);
    assert.match(md, /\| decisions \| 4 \|/);
  });
});
