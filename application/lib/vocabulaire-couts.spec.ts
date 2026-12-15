// Écran « Coûts IA » : montants en dollars à la française, phrase du crédit, alerte du plafond, garde Espace Simon de la page (source).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { COUTS, LIBELLE_MODELE, LIBELLE_USAGE, dollars, libelleModele, libelleUsage, montant, phrasePlafond } from './vocabulaire-couts.ts';
import { ESPACE_SIMON, menuDe } from './role.ts';
import { USAGES_IA } from '../../store/appels-ia.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');

describe('vocabulaire des coûts IA', () => {
  it('dollars : virgule décimale française, espace insécable avant le signe, quatre décimales sous un dollar', () => {
    assert.equal(dollars(1.5), '1,50 $');
    assert.equal(dollars(0.0034), '0,0034 $');
    assert.equal(dollars(0), '0,00 $');
    assert.equal(dollars(1234.5), '1 234,50 $');
    assert.equal(dollars(Number.NaN), '0,00 $');
    for (const v of [0.5, 12, 1234.56]) assert.ok(!dollars(v).includes('.'), dollars(v));
  });

  it('montant : exact tel quel ; estimé en fourchette « entre x et y (estimé) », jamais présenté comme exact', () => {
    assert.equal(montant({ bas: 2, haut: 2, exact: true }), '2,00 $');
    assert.equal(montant({ bas: 1, haut: 3, exact: false }), 'entre 1,00 $ et 3,00 $ (estimé)');
    assert.equal(montant({ bas: 1, haut: 1, exact: false }), '1,00 $ (estimé)');
  });

  it('alerte du plafond : 80 % puis 100 %, rien sous 80 % ni sans plafond', () => {
    assert.equal(phrasePlafond('ok', 10, 100), null);
    assert.equal(phrasePlafond('aucun', 10, null), null);
    assert.match(phrasePlafond('quatre_vingts', 85, 100)!, /80 %.*85,00 \$ sur 100,00 \$/);
    assert.match(phrasePlafond('atteint', 120, 100)!, /Plafond atteint.*120,00 \$ dépensés ce mois-ci sur 100,00 \$/);
    assert.ok(!/dépassé/.test(phrasePlafond('quatre_vingts', 80, 100)!), 'à 80 % pile, le plafond n\'est pas « dépassé » (la condition est >=)');
  });

  it('la phrase du crédit renvoie à la Console Anthropic (Plans and billing) et dit que la page Cost fait foi ; l\'abonnement de construction est distingué', () => {
    assert.match(COUTS.creditSource, /Console Anthropic \(Plans and billing\)/);
    assert.match(COUTS.creditSource, /page Cost de la Console fait foi/);
    assert.match(COUTS.phrase, /abonnement Claude/);
  });

  it('chaque usage de la table et chaque modèle du service a un libellé ; aucun tiret cadratin dans les textes', () => {
    for (const u of [...USAGES_IA, 'tri_estime']) assert.notEqual(libelleUsage(u), u, u);
    for (const m of ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'mixte']) assert.notEqual(libelleModele(m), m, m);
    assert.ok(!/[—–]/.test(JSON.stringify(COUTS) + lire('./vocabulaire-couts.ts').replace(/\/\/.*$/gm, '')));
  });

  it('typographie française : espace insécable avant « : », « % » et « » », après « «  », dans tous les textes affichés', () => {
    const textes = [...Object.values(LIBELLE_USAGE), ...Object.values(LIBELLE_MODELE), ...Object.values(COUTS).flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v))), phrasePlafond('atteint', 120, 100)!, phrasePlafond('quatre_vingts', 85, 100)!];
    for (const t of textes) {
      assert.ok(!/[^\u00a0\u202f] [:;?!%»]/.test(t), `espace ordinaire avant une ponctuation haute : ${t}`);
      assert.ok(!/« /.test(t), `espace ordinaire après « : ${t}`);
    }
    const page = lire('../app/(app)/couts-ia/page.tsx');
    assert.ok(page.includes('Plafond fixé\u00a0:') && page.includes('sous 80\u00a0%'));
  });

  it('Espace Simon : l\'entrée « Coûts IA » est au menu de l\'administration seulement', () => {
    assert.ok(ESPACE_SIMON.entrees.some((e) => e.href === '/couts-ia' && e.libelle === 'Coûts IA'));
    assert.ok(menuDe('admin').some((g) => g.entrees.some((e) => e.href === '/couts-ia')));
    assert.ok(!menuDe('equipe').some((g) => g.entrees.some((e) => e.href === '/couts-ia')));
  });

  it('page : garde exigerAdmin en première instruction, layout gardé, action qui relit le rôle et laisse le magasin juger', () => {
    assert.match(lire('../app/(app)/couts-ia/page.tsx'), /export default async function CoutsIA\(\{ searchParams \}: \{ searchParams: Promise<Recherche> \}\) \{\n  await exigerAdmin\(\);/);
    assert.match(lire('../app/(app)/couts-ia/layout.tsx'), /\{\s*await exigerAdmin\(\);/);
    const action = lire('../app/(app)/couts-ia/commandes-couts.ts');
    assert.match(action, /roleDe\(adresse, autorisee\(adresse\), process\.env\.ADRESSES_ADMIN\)/);
    assert.match(action, /changerPlafondCout/);
    assert.match(lire('../app/(app)/alertes/page.tsx'), /phrasePlafond/);
  });
});
