// Lien de suivi de T11 et T12 (docs/routage.md §5.1, 2026-11-15) : fonction pure, données synthétiques seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HOTES_SUIVI, lienSuiviConforme } from './lien-suivi.ts';

const colis = (numeroSuivi: string | null, url: string | null) => ({ numeroSuivi, url });

describe('lienSuiviConforme', () => {
  it('chaque hôte de la liste fermée est accepté, le lien est rendu tel quel (http compris)', () => {
    for (const h of HOTES_SUIVI) {
      const lien = `https://${h}/suivi?num=SUIVI0001&x=1`;
      assert.deepEqual(lienSuiviConforme([colis('SUIVI0001', lien)]), { ok: true, lien });
    }
    const http = 'http://www.chronopost.fr/track/SUIVI0002';
    assert.deepEqual(lienSuiviConforme([colis('SUIVI0002', http)]), { ok: true, lien: http });
  });

  it('liste fermée de 9 hôtes exactement (Colis Privé et Mondial Relay : les deux formes lues dans Shopify le 2026-12-23)', () => {
    assert.deepEqual([...HOTES_SUIVI].sort(), [
      'colisprive.com', 'gls-group.eu', 'www.chronopost.fr', 'www.colisprive.com', 'www.dhl.com', 'www.laposte.fr', 'www.mondialrelay.com', 'www.mondialrelay.fr', 'wwwapps.ups.com',
    ]);
  });

  it('absent : aucune donnée, aucun colis, lien vide ou nul, un colis sans lien parmi d\'autres', () => {
    for (const c of [undefined, [], [colis('S1', null)], [colis('S1', '  ')], [colis('S1', 'https://www.dhl.com/S1'), colis('S2', null)]]) {
      assert.deepEqual(lienSuiviConforme(c), { ok: false, refus: 'lien_suivi_absent' });
    }
  });

  it('hôte hors liste : sous-domaine, domaine voisin, hôte dans le chemin ou en identifiants, port, point final', () => {
    for (const lien of [
      'https://suivi.example/S1',
      'https://evil.www.dhl.com/S1',
      'https://www.dhl.com.evil.test/S1',
      'https://dhl.com/S1',
      'https://www.dhl.com@evil.test/S1',
      'https://user:pw@www.dhl.com/S1',
      'https://evil.test/www.dhl.com/S1',
      'https://www.dhl.com./S1',
      'ftp://www.dhl.com/S1',
      'javascript:S1',
      'pas une url S1',
    ]) {
      assert.deepEqual(lienSuiviConforme([colis('S1', lien)]), { ok: false, refus: 'lien_suivi_non_conforme' }, lien);
    }
  });

  it('le lien doit contenir le n° de suivi de chaque colis', () => {
    assert.deepEqual(lienSuiviConforme([colis('AUTRE', 'https://www.dhl.com/S1')]), { ok: false, refus: 'lien_suivi_non_conforme' });
    assert.deepEqual(lienSuiviConforme([colis(null, 'https://www.dhl.com/S1')]), { ok: false, refus: 'lien_suivi_non_conforme' });
    assert.deepEqual(lienSuiviConforme([colis('  ', 'https://www.dhl.com/S1')]), { ok: false, refus: 'lien_suivi_non_conforme' });
    // deux colis, même lien : accepté seulement si le lien porte les deux n°
    const lien = 'https://www.dhl.com/track?ids=S1,S2';
    assert.deepEqual(lienSuiviConforme([colis('S1', lien), colis('S2', lien)]), { ok: true, lien });
    assert.deepEqual(lienSuiviConforme([colis('S1', lien), colis('S3', lien)]), { ok: false, refus: 'lien_suivi_non_conforme' });
  });

  it('deux colis à liens différents, même avec un n° commun et des hôtes de la liste : non conforme', () => {
    assert.deepEqual(
      lienSuiviConforme([colis('S1', 'https://www.dhl.com/S1'), colis('S1', 'https://www.laposte.fr/S1')]),
      { ok: false, refus: 'lien_suivi_non_conforme' },
    );
  });

  it('deux colis à liens différents : non conforme', () => {
    assert.deepEqual(
      lienSuiviConforme([colis('S1', 'https://www.dhl.com/S1'), colis('S2', 'https://www.dhl.com/S2')]),
      { ok: false, refus: 'lien_suivi_non_conforme' },
    );
  });
});

describe('lienSuiviConforme : jamais un lien que le rendu refuserait (FORMATS.lien_suivi de core/modeles.ts)', () => {
  it('espace interne, schéma en majuscules, caractères réservés : non conforme', () => {
    for (const lien of [
      'https://www.dhl.com/track?a=S1 b',
      'HTTPS://www.dhl.com/S1',
      'Http://www.dhl.com/S1',
      'https://www.dhl.com/S1{x}',
      'https://www.dhl.com/S1[0]',
    ]) {
      assert.deepEqual(lienSuiviConforme([colis('S1', lien)]), { ok: false, refus: 'lien_suivi_non_conforme' }, lien);
    }
  });

  it('port explicite, même standard : non conforme (le lien mesuré n\'en a jamais)', () => {
    for (const lien of ['https://www.dhl.com:8443/S1', 'https://www.dhl.com:443/S1', 'http://www.dhl.com:80/S1']) {
      assert.deepEqual(lienSuiviConforme([colis('S1', lien)]), { ok: false, refus: 'lien_suivi_non_conforme' }, lien);
    }
  });

  it('le n° de suivi se cherche dans le chemin, la requête ou l\'ancre, jamais dans le nom d\'hôte', () => {
    assert.deepEqual(lienSuiviConforme([colis('dhl', 'https://www.dhl.com/autre')]), { ok: false, refus: 'lien_suivi_non_conforme' });
    assert.deepEqual(lienSuiviConforme([colis('dhl', 'https://www.dhl.com/suivi/dhl123')]), { ok: true, lien: 'https://www.dhl.com/suivi/dhl123' });
  });
});

