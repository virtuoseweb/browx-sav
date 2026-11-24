// Module Marketing (lot M1) : règles pures (texte, rendu, pied, jeton, exclusions, quota) et lecteurs de réglages. Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PHRASE_PIED, RAISONS_EXCLUSION, corpsAvecPied, exclusionDe, idDuJeton, jetonDesinscription, joursPourQuota, lienDesinscription, lienUnClic, prenomSur,
  rendreTexte, urlPubliqueValide, validerTexteCampagne,
} from './marketing.ts';
import type { FaitsDestinataire } from './marketing.ts';
import {
  CLE_MARKETING_ENVOI, QUOTA_MARKETING_MAX, marketingActifValide, marketingDeValeurs, marketingFrequenceDeValeur, marketingQuotaDeValeur,
} from './marketing-reglages.ts';
import { CLE_MARKETING_ENVOI as CLE_POSITIONS, ecritureProtegee } from './gestes-positions.ts';

process.env.SAV_CLE_HACHAGE ??= 'cle-de-hachage-du-test-marketing-0123456789';

describe('texte d\'une campagne', () => {
  const t = { intitule: 'Printemps', sujet: 'Nouveautés pour vous {prenom}', contenu: 'Bonjour {prenom},\r\nVoici nos nouveautés.' };
  it('accepte {prenom} seule variable ; normalise les fins de ligne', () => {
    const r = validerTexteCampagne(t);
    assert.ok(r.ok);
    assert.equal(r.texte.contenu, 'Bonjour {prenom},\nVoici nos nouveautés.');
  });
  it('refuse, un motif par cas : vide, trop long, sujet sur deux lignes, variable inconnue, marqueur à personnaliser', () => {
    const refus = (x: Partial<typeof t>) => { const r = validerTexteCampagne({ ...t, ...x }); return r.ok ? 'ok' : r.refus; };
    assert.equal(refus({ intitule: '  ' }), 'intitule_vide');
    assert.equal(refus({ intitule: 'x'.repeat(81) }), 'intitule_long');
    assert.equal(refus({ sujet: '' }), 'sujet_vide');
    assert.equal(refus({ sujet: 'x'.repeat(151) }), 'sujet_long');
    assert.equal(refus({ sujet: 'Ligne\nBcc: x@y.test' }), 'sujet_sur_une_ligne');
    assert.equal(refus({ contenu: '' }), 'contenu_vide');
    assert.equal(refus({ contenu: 'x'.repeat(5001) }), 'contenu_long');
    assert.equal(refus({ contenu: 'Bonjour {nom}' }), 'variable_inconnue');
    assert.equal(refus({ sujet: 'Offre {code}' }), 'variable_inconnue');
    assert.equal(refus({ contenu: 'Bonjour {prenom' }), 'variable_inconnue');
    assert.equal(refus({ contenu: 'Votre code : [à personnaliser : code promo]' }), 'a_personnaliser');
  });
});

describe('rendu', () => {
  it('prénom sûr seulement ; sinon la variable est retirée avec son espace, jamais « Bonjour , »', () => {
    assert.equal(rendreTexte('Bonjour {prenom},', 'Marie-Anne'), 'Bonjour Marie-Anne,');
    assert.equal(rendreTexte('Bonjour {prenom},', null), 'Bonjour,');
    assert.equal(rendreTexte('Bonjour {prenom},', '   '), 'Bonjour,', 'prénom blanc : inconnu');
    assert.equal(rendreTexte('Nos nouveautés pour vous {prenom}', null), 'Nos nouveautés pour vous', 'objet : la variable part avec son espace');
    assert.equal(rendreTexte('Bonjour {prenom},', '<script>'), 'Bonjour,');
    assert.equal(rendreTexte('Bonjour {prenom},', 'x'.repeat(41)), 'Bonjour,');
    assert.equal(prenomSur("  Zoé   d'Arc "), "Zoé d'Arc");
    assert.equal(prenomSur('Jean\nBcc'), 'Jean Bcc', 'saut de ligne replié : jamais dans le texte');
    assert.equal(prenomSur('Jean2'), null);
    assert.equal(prenomSur('-Jean'), null);
  });
  it('pied ajouté par le code : phrase, lien du jeton ; un clic = chemin à part', () => {
    const lien = lienDesinscription('https://sav.exemple.test/', '5.abc');
    assert.equal(lien, 'https://sav.exemple.test/desinscription/5.abc');
    assert.equal(lienUnClic('https://sav.exemple.test', '5.abc'), 'https://sav.exemple.test/desinscription/5.abc/confirmer');
    assert.equal(corpsAvecPied('Texte', lien), `Texte\n\n--\n${PHRASE_PIED}\n${lien}\n`);
  });
  it('URL publique : https sans requête, fragment ni identifiants ; sinon null', () => {
    assert.equal(urlPubliqueValide('https://sav.exemple.test/'), 'https://sav.exemple.test');
    for (const v of [undefined, '', 'REMPLACER_PAR_URL', 'http://sav.exemple.test', 'https://sav.exemple.test/?a=1', 'https://sav.exemple.test/#x', 'https://u:p@sav.exemple.test', 'pas une url']) {
      assert.equal(urlPubliqueValide(v), null, String(v));
    }
  });
});

describe('jeton de désinscription', () => {
  it('signé, vérifié ; falsifié, tronqué, autre identifiant ou autre clé : refusé', () => {
    const j = jetonDesinscription(42);
    assert.match(j, /^42\.[0-9a-f]{32}$/);
    assert.equal(idDuJeton(j), 42);
    const sig = j.split('.')[1]!;
    for (const faux of [`43.${sig}`, `42.${sig.slice(0, -1)}${sig.endsWith('0') ? '1' : '0'}`, `42.${sig.slice(0, 31)}`, `042.${sig}`, `42.${sig.toUpperCase()}`, '', 'abc', `${j}/x`]) {
      assert.equal(idDuJeton(faux), null, faux);
    }
    const cle = process.env.SAV_CLE_HACHAGE;
    process.env.SAV_CLE_HACHAGE = 'autre-cle-de-hachage-du-test-0123456789abcdef';
    try {
      assert.equal(idDuJeton(j), null);
    } finally {
      process.env.SAV_CLE_HACHAGE = cle;
    }
    assert.throws(() => jetonDesinscription(0));
  });
});

describe('exclusions', () => {
  const joignable: FaitsDestinataire = { trouvee: true, adresseValide: true, adresseBoite: false, abonnee: true, opposee: false, dossierOuvert: false, recemment: false };
  it('une raison par fait, dans l\'ordre fixe ; aucune = joignable', () => {
    assert.equal(exclusionDe(joignable), null);
    const cas: [Partial<FaitsDestinataire>, string][] = [
      [{ trouvee: false }, 'introuvable'], [{ adresseValide: false }, 'adresse_invalide'], [{ adresseBoite: true }, 'adresse_boite'], [{ abonnee: false }, 'non_abonnee'],
      [{ opposee: true }, 'opposition'], [{ dossierOuvert: true }, 'dossier_ouvert'], [{ recemment: true }, 'frequence'],
    ];
    for (const [f, r] of cas) assert.equal(exclusionDe({ ...joignable, ...f }), r);
    assert.deepEqual(cas.map((c) => c[1]), [...RAISONS_EXCLUSION]);
    assert.equal(exclusionDe({ ...joignable, opposee: true, recemment: true }), 'opposition');
  });
  it('jours au quota : 600 à 30 par jour = 20 jours', () => {
    assert.deepEqual([joursPourQuota(600, 30), joursPourQuota(31, 30), joursPourQuota(0, 30), joursPourQuota(5, 0)], [20, 2, 0, 0]);
  });
});

describe('réglages du module', () => {
  it('défauts sûrs : coupé, ombre, quota 30 au plus, fréquence 14 jours ; valeur illisible = position sûre', () => {
    const m = marketingDeValeurs(() => null);
    assert.deepEqual([m.actif, m.envoi, m.quota, m.frequenceJours], [false, 'ombre', 30, 14]);
    assert.equal(QUOTA_MARKETING_MAX, 30);
    for (const v of ['31', '0', '030', '1e1', ' 5']) assert.throws(() => marketingQuotaDeValeur(v), v);
    assert.equal(marketingQuotaDeValeur('12'), 12);
    for (const v of ['6', '91', '14.5']) assert.throws(() => marketingFrequenceDeValeur(v), v);
    assert.equal(marketingFrequenceDeValeur('30'), 30);
    assert.equal(marketingActifValide(null), 'non');
    assert.throws(() => marketingActifValide('peut-etre'));
    const abime = marketingDeValeurs((c) => ({ marketing_actif: 'oui', marketing_envoi: 'n_importe', marketing_quota_jour: '99', marketing_frequence_jours: 'x' })[c] ?? null);
    assert.deepEqual([abime.envoi, abime.quota, abime.frequenceJours], ['ombre', 0, 90]);
  });
  it('ouvrir l\'envoi réel est une écriture protégée (panneau, administration) ; la copie de la clé reste égale', () => {
    assert.equal(CLE_POSITIONS, CLE_MARKETING_ENVOI);
    assert.equal(ecritureProtegee(CLE_MARKETING_ENVOI, 'envoi'), true);
    assert.equal(ecritureProtegee(CLE_MARKETING_ENVOI, 'ombre'), false);
  });
});
