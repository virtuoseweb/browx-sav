// Lot IA-2 : lecture d'un e-mail de suivi de ticket Futurlog (core/futurlog-mail.ts) et gardes du rattachement (jobs/entree.ts,
// lireMailFuturlog). E-mails synthétiques (example.test) ; le rattachement en base est éprouvé par store/enquetes.test.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CLE_SEPARATEUR, CLES_MAIL_FUTURLOG, MARQUEUR_ZENDESK, SANS_REGLAGE, STATUTS_CONSTAT, STATUTS_FORMULE, STATUTS_MAIL_FUTURLOG, TICKETS_TEXTE_CLIENTE, cleFormules, formulesDeValeur, lireCorpsFuturlog, replier,
  separateurDeValeur, statutRetenu, type ReglagesMailFuturlog,
} from './futurlog-mail.ts';
import { DOMAINE_FUTURLOG, lireMailFuturlog } from '../jobs/entree.ts';
import { exclusionDuMessage } from '../eval/extract.ts';

const corps = (n = '106613') => `${MARQUEUR_ZENDESK}\n\nVotre demande (${n}) a été mise à jour.\nRéférence : n° #${n}\n`;
const AUTH = { 'authentication-results': `mx.google.com; dkim=pass header.i=@${DOMAINE_FUTURLOG}; spf=pass smtp.mailfrom=${DOMAINE_FUTURLOG}; dmarc=pass (p=NONE) header.from=${DOMAINE_FUTURLOG}` };
const message = (o: { de?: string; entetes?: Record<string, string>; texte?: string; objet?: string } = {}) => ({
  id: 'm1', labelIds: ['INBOX'], date: Date.parse('2026-11-13T09:00:00Z'), entetes: o.entetes ?? AUTH, de: { nom: 'Futurlog', adresse: o.de ?? `support@${DOMAINE_FUTURLOG}` },
  repondreA: null, a: [], objet: o.objet ?? '[Futurlog] Sujet : commande #15400', texte: o.texte ?? corps(), piecesJointes: false,
});

describe('lireCorpsFuturlog : marqueur Zendesk et un seul n° de ticket', () => {
  it('les deux formes relevées, « (106613) » et « n° #106613 », donnent le même n°', () => {
    assert.deepEqual(lireCorpsFuturlog(corps()), { type: 'lu', ticket: '106613', statut: 'autre', section: 'corps' });
    assert.deepEqual(lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\nn° #106613`), { type: 'lu', ticket: '106613', statut: 'autre', section: 'corps' });
    assert.deepEqual(lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\n(106613)`), { type: 'lu', ticket: '106613', statut: 'autre', section: 'corps' });
  });
  it('sans marqueur, sans n°, ou deux n° distincts : écarté', () => {
    assert.deepEqual(lireCorpsFuturlog('Votre demande (106613) a été mise à jour.'), { type: 'ecarte', raison: 'sans_marqueur' });
    assert.deepEqual(lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\nCommande #15400, merci.`), { type: 'ecarte', raison: 'sans_ticket' });
    assert.deepEqual(lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\n(106613) puis n° #106614`), { type: 'ecarte', raison: 'ticket_ambigu' });
  });
  it('statut : sans réglage (vide par défaut), tout e-mail lu est `autre`, même s\'il dit « résolue » (le rattachement n\'en dépend pas)', () => {
    assert.equal((lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\nVotre demande (106613) a été résolue.`) as any).statut, 'autre');
    assert.equal((lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\nVotre demande (106613) a été résolue.`, SANS_REGLAGE) as any).statut, 'autre');
    assert.equal((lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\nVotre demande (106613) a été résolue.`, { formules: { resolue: [] }, separateur: null }) as any).statut, 'autre');
  });
});

// Formules fictives : aucune phrase réelle de Futurlog n'est connue (relevé sur données réelles, docs de suivi). Elles sont posées ici, jamais lues du code.
const F_RESOLUE = 'dossier clos par nos equipes';
const F_RECUE = 'nous avons bien enregistre votre demande';
const SEP = 'Historique de la conversation';
const reglage = (o: Partial<ReglagesMailFuturlog> = {}): ReglagesMailFuturlog => ({ formules: { resolue: [F_RESOLUE], recue: [F_RECUE] }, separateur: null, ...o });
const mail = (...lignes: string[]) => `${MARQUEUR_ZENDESK}\n${lignes.join('\n')}\nRéférence : n° #106613\n`;
const lu = (corpsMail: string, r: ReglagesMailFuturlog) => {
  const l = lireCorpsFuturlog(corpsMail, r);
  assert.equal(l.type, 'lu');
  return l as Extract<typeof l, { type: 'lu' }>;
};

describe('replier : minuscules, accents retirés, espaces et apostrophes réduits', () => {
  it('replie', () => {
    assert.equal(replier('  Dossier\u00a0CLOS\u202fpar   Nos  Équipes  '), 'dossier clos par nos equipes');
    assert.equal(replier('l\u2019équipe'), "l'equipe");
  });
});

describe('lireCorpsFuturlog : formules réglées (statuts recue et resolue)', () => {
  it('une formule `resolue` donne resolue ; une formule `recue` donne recue ; le repli rend la casse, les accents et les espaces indifférents', () => {
    assert.deepEqual(lu(mail('Bonjour,', 'Dossier  CLOS par nos équipes.'), reglage()), { type: 'lu', ticket: '106613', statut: 'resolue', section: 'corps' });
    assert.equal(lu(mail('Nous avons bien enregistré votre demande.'), reglage()).statut, 'recue');
  });
  it('aucune formule trouvée : autre', () => {
    assert.equal(lu(mail('Un message sans rapport.'), reglage()).statut, 'autre');
  });
  it('formules de deux statuts dans le même texte : autre (sens sûr, jamais le premier trouvé)', () => {
    assert.equal(lu(mail(`${F_RECUE}.`, `${F_RESOLUE}.`), reglage()).statut, 'autre');
    assert.equal(lu(mail(`${F_RESOLUE}.`, `${F_RECUE}.`), reglage()).statut, 'autre');
  });
  it('plusieurs formules du même statut : ce statut', () => {
    const r = reglage({ formules: { resolue: ['autre formule resolue', F_RESOLUE] } });
    assert.equal(lu(mail(`${F_RESOLUE}.`, 'autre formule resolue.'), r).statut, 'resolue');
  });
  it('une formule ne se cherche pas dans le marqueur Zendesk lui-même', () => {
    const r = reglage({ formules: { resolue: ['au-dessus de cette ligne'] } });
    assert.equal(lu(mail('Rien.'), r).statut, 'autre');
  });
});

describe('lireCorpsFuturlog : séparateur de l\'historique (le dernier commentaire seul)', () => {
  const r = reglage({ separateur: SEP });
  it('formule au-dessus du séparateur : lue, section commentaire', () => {
    const l = lu(mail(`${F_RESOLUE}.`, SEP, 'Ancien texte.'), r);
    assert.deepEqual([l.statut, l.section], ['resolue', 'commentaire']);
  });
  it('formule sous le séparateur (texte cité) : autre', () => {
    const l = lu(mail('Merci de patienter.', SEP, `${F_RESOLUE}.`), r);
    assert.deepEqual([l.statut, l.section], ['autre', 'commentaire']);
  });
  it('séparateur posé mais absent du mail : autre, même avec une formule dans le corps', () => {
    const l = lu(mail(`${F_RESOLUE}.`), r);
    assert.equal(l.statut, 'autre');
  });
  it('seule la première occurrence du séparateur borne le commentaire', () => {
    assert.equal(lu(mail(`${F_RECUE}.`, SEP, SEP, `${F_RESOLUE}.`), r).statut, 'recue');
  });
  it('le séparateur se compare replié', () => {
    assert.equal(lu(mail(`${F_RESOLUE}.`, 'HISTORIQUE   de la  conversation'), r).statut, 'resolue');
  });
  it('le n° de ticket reste lu dans tout le corps, séparateur ou non', () => {
    assert.equal(lu(`${MARQUEUR_ZENDESK}\n${SEP}\nn° #106613`, r).ticket, '106613');
  });
});

describe('statutRetenu : un ticket dont le rendu recopie un texte de la cliente (F2, F7) ne s\'ouvre qu\'avec le séparateur', () => {
  it('liste fermée', () => {
    assert.deepEqual([...TICKETS_TEXTE_CLIENTE], ['F2', 'F7']);
  });
  it('F2 et F7, formule dans tout le corps, sans séparateur : autre ; F1, F3, F6 : le statut lu', () => {
    const l = lu(mail(`${F_RESOLUE}.`), reglage());
    assert.equal(l.section, 'corps');
    for (const code of ['F2', 'F7']) assert.equal(statutRetenu(l, code), 'autre', code);
    for (const code of ['F1', 'F3', 'F6']) assert.equal(statutRetenu(l, code), 'resolue', code);
  });
  it('sans séparateur, « reçue » n\'est jamais retenu (réponse de fond au-dessus de l\'accusé recopié) : autre pour tout code ; « résolue » inchangé', () => {
    const l = lu(mail('Le transporteur confirme la perte du colis.', `${F_RECUE}.`), reglage());
    assert.deepEqual([l.statut, l.section], ['recue', 'corps']);
    for (const code of ['F1', 'F2', 'F3', 'F6', 'F7']) assert.equal(statutRetenu(l, code), 'autre', code);
    const avecSep = lu(mail(`${F_RECUE}.`, SEP), reglage({ separateur: SEP }));
    assert.equal(statutRetenu(avecSep, 'F1'), 'recue', 'avec séparateur, l\'accusé au-dessus reste « reçue »');
  });
  it('F2 et F7 avec séparateur, formule au-dessus : le statut lu', () => {
    const l = lu(mail(`${F_RESOLUE}.`, SEP), reglage({ separateur: SEP }));
    for (const code of ['F2', 'F7', 'F1']) assert.equal(statutRetenu(l, code), 'resolue', code);
  });
  it('F2 avec séparateur, formule sous le séparateur : autre', () => {
    const l = lu(mail('Rien.', SEP, `${F_RESOLUE}.`), reglage({ separateur: SEP }));
    assert.equal(statutRetenu(l, 'F2'), 'autre');
    assert.equal(statutRetenu(l, 'F1'), 'autre');
  });
});

// Lot V3a (h12/auto-validations.md D-V3a) : deux statuts de constat lu, `erreur_reconnue` (ticket F2) et `adresse_modifiee` (ticket F7), cherchés AVANT le séparateur
// de l'historique seulement. Formules fictives : aucune phrase réelle de Futurlog n'est connue.
const F_ERREUR = 'nous reconnaissons une erreur de preparation';
const F_ADRESSE = 'adresse de livraison mise a jour chez nous';
const reglageConstat = (o: Partial<ReglagesMailFuturlog> = {}): ReglagesMailFuturlog => ({
  formules: { resolue: [F_RESOLUE], recue: [F_RECUE], erreur_reconnue: [F_ERREUR], adresse_modifiee: [F_ADRESSE] }, separateur: SEP, ...o,
});
describe('lireCorpsFuturlog : constats lus (V3a), formules cherchées avant le séparateur seulement', () => {
  it('listes fermées : deux statuts de constat, quatre statuts de formule dans l\'ordre, une clé de réglage par statut de constat', () => {
    assert.deepEqual([...STATUTS_CONSTAT], ['erreur_reconnue', 'adresse_modifiee']);
    assert.deepEqual([...STATUTS_MAIL_FUTURLOG], ['recue', 'mise_a_jour', 'resolue', 'autre', 'erreur_reconnue', 'adresse_modifiee']);
    assert.deepEqual(STATUTS_CONSTAT.map(cleFormules), ['formules_futurlog_erreur_reconnue', 'formules_futurlog_adresse_modifiee']);
    assert.deepEqual([...STATUTS_FORMULE], ['recue', 'resolue'], 'les statuts de constat ne sont jamais cherchés sans séparateur : liste à part');
    for (const c of STATUTS_CONSTAT.map(cleFormules)) assert.ok(CLES_MAIL_FUTURLOG.includes(c), c);
  });
  it('formule avant le séparateur : le statut de constat, section commentaire', () => {
    assert.deepEqual(lu(mail(`${F_ERREUR}.`, SEP, 'Ancien message.'), reglageConstat()), { type: 'lu', ticket: '106613', statut: 'erreur_reconnue', section: 'commentaire' });
    assert.deepEqual(lu(mail('Bonjour,', `${F_ADRESSE}.`, SEP), reglageConstat()), { type: 'lu', ticket: '106613', statut: 'adresse_modifiee', section: 'commentaire' });
  });
  it('même formule après le séparateur seulement (historique cité) : autre', () => {
    assert.equal(lu(mail('Rien de neuf.', SEP, `${F_ERREUR}.`), reglageConstat()).statut, 'autre');
    assert.equal(lu(mail('Rien de neuf.', SEP, `${F_ADRESSE}.`), reglageConstat()).statut, 'autre');
  });
  it('séparateur vide (réglage) : un statut de constat n\'est jamais lu, même avec la formule dans le corps', () => {
    for (const f of [F_ERREUR, F_ADRESSE]) {
      const l = lu(mail(`${f}.`), reglageConstat({ separateur: null }));
      assert.deepEqual([l.statut, l.section], ['autre', 'corps'], f);
    }
  });
  it('séparateur réglé mais absent du corps : autre', () => {
    assert.equal(lu(mail(`${F_ERREUR}.`), reglageConstat()).statut, 'autre');
  });
  it('deux statuts trouvés avant le séparateur, de constat ou non : autre', () => {
    assert.equal(lu(mail(`${F_ERREUR}.`, `${F_ADRESSE}.`, SEP), reglageConstat()).statut, 'autre');
    assert.equal(lu(mail(`${F_ERREUR}.`, `${F_RESOLUE}.`, SEP), reglageConstat()).statut, 'autre');
  });
  it('listes de constat vides : autre (sans réglage, aucun constat n\'est lu)', () => {
    assert.equal(lu(mail(`${F_ERREUR}.`, SEP), reglageConstat({ formules: { resolue: [F_RESOLUE] } })).statut, 'autre');
  });
});

describe('statutRetenu : un constat lu ne vaut que sur le ticket qui le porte (V3a)', () => {
  const l = (statut: 'erreur_reconnue' | 'adresse_modifiee') => ({ statut, section: 'commentaire' as const });
  it('erreur_reconnue : F2 seulement ; adresse_modifiee : F7 seulement ; tout autre code : autre', () => {
    assert.equal(statutRetenu(l('erreur_reconnue'), 'F2'), 'erreur_reconnue');
    assert.equal(statutRetenu(l('adresse_modifiee'), 'F7'), 'adresse_modifiee');
    for (const code of ['F1', 'F3', 'F4', 'F5', 'F6', 'F7']) assert.equal(statutRetenu(l('erreur_reconnue'), code), 'autre', `erreur_reconnue sur ${code}`);
    for (const code of ['F1', 'F2', 'F3', 'F4', 'F5', 'F6']) assert.equal(statutRetenu(l('adresse_modifiee'), code), 'autre', `adresse_modifiee sur ${code}`);
  });
  it('un constat lu dans tout le corps (section corps) n\'est jamais retenu', () => {
    assert.equal(statutRetenu({ statut: 'erreur_reconnue', section: 'corps' }, 'F2'), 'autre');
    assert.equal(statutRetenu({ statut: 'adresse_modifiee', section: 'corps' }, 'F7'), 'autre');
  });
});

describe('formulesDeValeur et separateurDeValeur : formes refusées', () => {
  it('formules : absent ou vide donne []; blancs ignorés; chaque ligne est gardée', () => {
    assert.deepEqual(formulesDeValeur(null), []);
    assert.deepEqual(formulesDeValeur(''), []);
    assert.deepEqual(formulesDeValeur(' \n\n'), []);
    assert.deepEqual(formulesDeValeur('  Dossier clos par nos équipes \n\nDemande réglée\n'), ['Dossier clos par nos équipes', 'Demande réglée']);
  });
  it('formules : plus de 10 lignes, une ligne trop courte ou trop longue après repli, un chiffre : refusé', () => {
    assert.equal(formulesDeValeur(Array.from({ length: 10 }, (_, i) => `formule ${'abcdefghij'[i]} ok`).join('\n')).length, 10);
    assert.throws(() => formulesDeValeur(Array.from({ length: 11 }, (_, i) => `formule ${'abcdefghijk'[i]} ok`).join('\n')));
    assert.throws(() => formulesDeValeur('court'));
    assert.throws(() => formulesDeValeur('   a  b  '));
    assert.equal(formulesDeValeur('x'.repeat(120)).length, 1);
    assert.throws(() => formulesDeValeur('x'.repeat(121)));
    assert.throws(() => formulesDeValeur('demande numero 12 reglee'));
    assert.throws(() => formulesDeValeur('demande reglée ٣'));
  });
  it('formules : le marqueur Zendesk, ou un morceau du marqueur, est refusé ; l\'erreur ne cite jamais le texte', () => {
    assert.throws(() => formulesDeValeur(MARQUEUR_ZENDESK));
    assert.throws(() => formulesDeValeur('Veuillez saisir votre réponse'));
    assert.throws(() => formulesDeValeur(`${F_RESOLUE}\nsecret-confidentiel 1`), (e: Error) => !e.message.includes('secret'));
  });
  it('formules : deux lignes qui se replient pareil ne comptent qu\'une fois', () => {
    assert.deepEqual(formulesDeValeur('Demande réglée\ndemande  REGLEE'), ['Demande réglée']);
  });
  it('séparateur : absent ou vide donne null ; une ligne de 6 à 120 caractères sans chiffre est gardée', () => {
    assert.equal(separateurDeValeur(null), null);
    assert.equal(separateurDeValeur('  '), null);
    assert.equal(separateurDeValeur(`  ${SEP} `), SEP);
  });
  it('séparateur : plusieurs lignes, trop court, trop long, chiffre, marqueur : refusé', () => {
    assert.throws(() => separateurDeValeur('une ligne\nune autre'));
    assert.throws(() => separateurDeValeur('court'));
    assert.throws(() => separateurDeValeur('x'.repeat(121)));
    assert.throws(() => separateurDeValeur('historique 2026'));
    assert.throws(() => separateurDeValeur(MARQUEUR_ZENDESK));
    assert.throws(() => separateurDeValeur('Veuillez saisir votre réponse'));
  });
});

describe('clés de réglage', () => {
  it('une clé par statut de formule ; une seule clé de séparateur', () => {
    assert.deepEqual([...STATUTS_FORMULE], ['recue', 'resolue']);
    assert.deepEqual(STATUTS_FORMULE.map(cleFormules), ['formules_futurlog_recue', 'formules_futurlog_resolue']);
    assert.equal(CLE_SEPARATEUR, 'futurlog_separateur_historique');
  });
  it('SANS_REGLAGE : aucune formule, aucun séparateur', () => {
    assert.deepEqual(SANS_REGLAGE, { formules: {}, separateur: null });
  });
});

describe('lireMailFuturlog : domaine strict, authentification, corps seul', () => {
  it('authentifié, domaine exact, n° dans le corps : lu', () => {
    assert.deepEqual(lireMailFuturlog(message() as any), { type: 'lu', ticket: '106613', statut: 'autre', section: 'corps', messageGmail: 'm1', recuLe: Date.parse('2026-11-13T09:00:00Z') });
  });
  it('hors du domaine Futurlog (y compris un domaine voisin) : null, ce n\'est pas un e-mail de suivi', () => {
    for (const de of ['client@example.test', 'support@autre.zendesk.com', 'x@futurlog.zendesk.com.example.test', 'x@evil-futurlog.zendesk.com']) {
      assert.equal(lireMailFuturlog(message({ de }) as any), null, de);
    }
  });
  it('usurpé : sans en-tête, DMARC en échec, ou en-tête qui ne vient pas de Google : écarté non_authentifie', () => {
    for (const entetes of [{} as Record<string, string>, { 'authentication-results': `mx.google.com; dmarc=fail header.from=${DOMAINE_FUTURLOG}` }, { 'authentication-results': `mx.autre.test; dmarc=pass header.from=${DOMAINE_FUTURLOG}` }]) {
      assert.deepEqual(lireMailFuturlog(message({ entetes }) as any), { type: 'ecarte', raison: 'non_authentifie' });
    }
  });
  it('jamais par l\'objet ni par le n° de commande : un objet qui porte le n° ne suffit pas', () => {
    assert.deepEqual(lireMailFuturlog(message({ objet: '[Futurlog] Ticket (106613)', texte: `${MARQUEUR_ZENDESK}\nCommande #15400` }) as any), { type: 'ecarte', raison: 'sans_ticket' });
  });
  it('l\'exclusion existante reste en place : un e-mail Futurlog n\'est jamais une demande client', () => {
    assert.equal(exclusionDuMessage(message() as any), 'futurlog');
  });
});
