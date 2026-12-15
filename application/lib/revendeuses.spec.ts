// Page Revendeuses : clé de Luhn, clé de TVA française, extraction dans un texte et statut. Valeurs synthétiques ou numéros publics d'entreprise.
// Mutants attendus : clé 12 changée, ×3 changé en ×2, parité de Luhn inversée, étiquette exigée retirée (téléphone pris pour un SIREN), cohérence avec le SIREN cité retirée,
// seuils 14 et 90 jours échangés, null remplacé par « qualifiée ».
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agregerCommandes, cleTvaFr, extraireIdentifiants, luhnValide, sirenValide, siretValide, statutRevendeuse, tvaFrCoherente } from './revendeuses.ts';

const SIREN = '443061841'; // numéro public d'une entreprise ; clé de TVA 64
const SIRET = '44306184100005';

describe('clé de Luhn', () => {
  it('accepte un SIREN et un SIRET valides, refuse un chiffre changé', () => {
    assert.equal(sirenValide(SIREN), true);
    assert.equal(sirenValide('123456782'), true);
    assert.equal(sirenValide('443061842'), false);
    assert.equal(siretValide(SIRET), true);
    assert.equal(siretValide('44306184100006'), false);
  });
  it('refuse une longueur ou un caractère faux', () => {
    assert.equal(sirenValide('44306184'), false);
    assert.equal(sirenValide('4430618411'), false);
    assert.equal(luhnValide('12a45'), false);
    assert.equal(luhnValide(''), false);
  });
});

describe('clé de TVA française', () => {
  it('calcule (12 + 3 × (SIREN mod 97)) mod 97 sur deux chiffres', () => {
    assert.equal(cleTvaFr(SIREN), '64');
    assert.equal(cleTvaFr('732829320'), '44');
    assert.equal(cleTvaFr('000000000'), '12');
  });
  it('rend la clé sur deux chiffres (0 en tête)', () => {
    // 12 + 3 × (s mod 97) = 97 pour s mod 97 = 85/3 : pas entier ; on cherche une clé < 10.
    const s = Array.from({ length: 400 }, (_, i) => String(i).padStart(9, '0')).find((x) => Number(cleTvaFr(x)) < 10);
    assert.ok(s !== undefined);
    assert.match(cleTvaFr(s), /^0\d$/);
  });
  it('cohérente seulement si la clé est la bonne', () => {
    assert.equal(tvaFrCoherente('64', SIREN), true);
    assert.equal(tvaFrCoherente('65', SIREN), false);
    assert.equal(tvaFrCoherente('6', SIREN), false);
  });
  it('refuse un SIREN qui n’a pas 9 chiffres', () => {
    assert.throws(() => cleTvaFr('1234'));
  });
});

describe('extraction dans les messages', () => {
  it('SIREN étiqueté valide, avec ou sans espaces', () => {
    assert.deepEqual(extraireIdentifiants([`Mon SIREN : 443 061 841, merci`]), { siren: 'valide', tva: 'absente' });
    assert.equal(extraireIdentifiants([`siren ${SIREN}`]).siren, 'valide');
  });
  it('SIRET : le SIREN est ses 9 premiers chiffres', () => {
    assert.equal(extraireIdentifiants([`SIRET : 443 061 841 00005`]).siren, 'valide');
    assert.equal(extraireIdentifiants([`SIRET : ${SIRET}`]).siren, 'valide');
  });
  it('SIREN étiqueté à clé fausse ou de longueur fausse : invalide', () => {
    assert.equal(extraireIdentifiants([`SIREN : 443 061 842`]).siren, 'invalide');
    assert.equal(extraireIdentifiants([`siren 1234567`]).siren, 'invalide');
  });
  it('numéro valide écrit en groupes sans étiquette : valide ; invalide sans étiquette : absent', () => {
    assert.equal(extraireIdentifiants([`société 443 061 841 à Lyon`]).siren, 'valide');
    assert.equal(extraireIdentifiants([`société 443 061 842 à Lyon`]).siren, 'absent');
  });
  it('un téléphone ou un n° de commande n’est pas un SIREN', () => {
    assert.deepEqual(extraireIdentifiants([`Appelez le 06 12 34 56 78, commande #15400`]), { siren: 'absent', tva: 'absente' });
    assert.equal(extraireIdentifiants([`0612345678 et 123456782999`]).siren, 'absent');
  });
  it('espaces insécables acceptés', () => {
    assert.equal(extraireIdentifiants([`SIREN : 443 061 841`]).siren, 'valide');
  });
  it('TVA cohérente, avec espaces et sans', () => {
    assert.deepEqual(extraireIdentifiants([`TVA : FR64 443 061 841`]), { siren: 'absent', tva: 'coherente' });
    assert.equal(extraireIdentifiants([`n° TVA FR64443061841`]).tva, 'coherente');
    assert.equal(extraireIdentifiants([`fr 64 443.061.841`]).tva, 'coherente');
  });
  it('TVA incohérente : clé fausse, ou SIREN cité différent', () => {
    assert.equal(extraireIdentifiants([`TVA FR65443061841`]).tva, 'incoherente');
    assert.equal(extraireIdentifiants([`SIREN 123456782 TVA FR64443061841`]).tva, 'incoherente');
    assert.deepEqual(extraireIdentifiants([`SIREN 443061841 TVA FR64443061841`]), { siren: 'valide', tva: 'coherente' });
  });
  it('les chiffres de la TVA ne comptent pas comme un SIREN cité', () => {
    assert.equal(extraireIdentifiants([`TVA FR64 443 061 841`]).siren, 'absent');
  });
  it('plusieurs textes : un valide suffit', () => {
    assert.equal(extraireIdentifiants([`bonjour`, `siren 443061841`]).siren, 'valide');
    assert.deepEqual(extraireIdentifiants([]), { siren: 'absent', tva: 'absente' });
  });
});

describe('statut de la revendeuse', () => {
  const maintenant = new Date('2026-12-15T12:00:00Z');
  const il = (jours: number): Date => new Date(maintenant.getTime() - jours * 86_400_000);
  it('sans lien avec une cliente : inconnu, jamais « qualifiée »', () => {
    assert.equal(statutRevendeuse({ demandeLe: il(3), commandes: null, derniereCommandeLe: null, maintenant }), null);
  });
  it('qualifiée : pas de commande, demande de moins de 14 jours', () => {
    assert.equal(statutRevendeuse({ demandeLe: il(14), commandes: 0, derniereCommandeLe: null, maintenant }), 'qualifiee');
  });
  it('à relancer : pas de commande depuis plus de 14 jours', () => {
    assert.equal(statutRevendeuse({ demandeLe: il(15), commandes: 0, derniereCommandeLe: null, maintenant }), 'a_relancer');
  });
  it('cliente : une commande de moins de 90 jours, même sur une demande ancienne', () => {
    assert.equal(statutRevendeuse({ demandeLe: il(200), commandes: 2, derniereCommandeLe: il(90), maintenant }), 'cliente');
  });
  it('à relancer : dernière commande il y a plus de 90 jours', () => {
    assert.equal(statutRevendeuse({ demandeLe: il(200), commandes: 1, derniereCommandeLe: il(91), maintenant }), 'a_relancer');
  });
});

describe('commandes depuis la demande', () => {
  const d = (s: string): Date => new Date(s);
  it('compte, additionne et date la dernière ; ignore les commandes d’avant la demande', () => {
    const r = agregerCommandes([
      { creeLe: d('2026-10-01T10:00:00Z'), totalCentimes: 5000 },
      { creeLe: d('2026-11-05T10:00:00Z'), totalCentimes: 12000 },
      { creeLe: d('2026-12-01T10:00:00Z'), totalCentimes: 3050 },
    ], d('2026-11-01T00:00:00Z'));
    assert.deepEqual(r, { nombre: 2, totalCentimes: 15050, incomplet: false, derniereLe: d('2026-12-01T10:00:00Z') });
  });
  it('un total illisible rend la somme incomplète', () => {
    const r = agregerCommandes([{ creeLe: d('2026-11-05T10:00:00Z'), totalCentimes: null }, { creeLe: d('2026-11-06T10:00:00Z'), totalCentimes: 100 }], d('2026-11-01T00:00:00Z'));
    assert.equal(r.incomplet, true);
    assert.equal(r.totalCentimes, 100);
  });
  it('aucune commande : zéro et pas de date', () => {
    assert.deepEqual(agregerCommandes([], d('2026-11-01T00:00:00Z')), { nombre: 0, totalCentimes: 0, incomplet: false, derniereLe: null });
  });
});
