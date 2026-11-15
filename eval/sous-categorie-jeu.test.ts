// Forme du jeu d'évaluation du classifieur de sous-catégorie (eval/sous-categorie-jeu.ts) : 30 messages au moins, chaque code couvert, chaque cas
// limite couvert, codes de la liste fermée, identifiants uniques, aucune donnée personnelle détectée. Aucun appel au modèle ici.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { correspondances, DETECTES } from '../core/leak-check.ts';
import { SOUS_CATEGORIES_IA } from '../core/sous-categorie-codes.ts';
import { SYSTEME_SOUS_CATEGORIE } from '../core/sous-categorie.ts';
import { CAS_LIMITES, JEU_SOUS_CATEGORIE } from './sous-categorie-jeu.ts';
import { evaluer } from './sous-categorie-run.ts';

describe('jeu d\'évaluation des sous-catégories (forme)', () => {
  it('30 messages au moins, identifiants uniques, textes et objets non vides', () => {
    assert.ok(JEU_SOUS_CATEGORIE.length >= 30, String(JEU_SOUS_CATEGORIE.length));
    assert.equal(new Set(JEU_SOUS_CATEGORIE.map((c) => c.id)).size, JEU_SOUS_CATEGORIE.length);
    for (const c of JEU_SOUS_CATEGORIE) assert.ok(c.texte.trim().split(/\s+/).length >= 5 && c.objet.trim() !== '', c.id);
  });

  it('chaque code de la liste fermée est attendu au moins une fois, et aucun code hors liste', () => {
    const attendus = new Set<string>(JEU_SOUS_CATEGORIE.map((c) => c.attendu));
    for (const code of SOUS_CATEGORIES_IA) assert.ok(attendus.has(code), code);
    for (const a of attendus) assert.ok((SOUS_CATEGORIES_IA as readonly string[]).includes(a), a);
  });

  it('chaque cas limite est couvert ; la question de P6 (boutique physique, retrait) attend « question avant achat »', () => {
    const limites = new Set(JEU_SOUS_CATEGORIE.map((c) => c.limite).filter(Boolean));
    for (const l of CAS_LIMITES) assert.ok(limites.has(l), l);
    assert.equal(JEU_SOUS_CATEGORIE.find((c) => c.id === 'avant-01')!.attendu, 'question_avant_achat');
    assert.ok(JEU_SOUS_CATEGORIE.filter((c) => c.attendu === 'question_avant_achat').length >= 5);
  });

  it('aucune donnée personnelle détectée (e-mail, téléphone, IBAN, code postal, adresse, suivi, n° de commande)', () => {
    for (const c of JEU_SOUS_CATEGORIE) {
      const trouve = correspondances(`${c.objet}\n${c.texte}`);
      for (const d of DETECTES) assert.deepEqual(trouve[d], [], `${c.id} ${d}`);
    }
  });

  it('les consignes du classifieur définissent question_avant_achat et nomment le cas limite de la boutique physique', () => {
    assert.match(SYSTEME_SOUS_CATEGORIE, /- question_avant_achat : renseignement avant de commander/);
    assert.match(SYSTEME_SOUS_CATEGORIE, /boutique physique en France.*: question_avant_achat/);
    assert.match(SYSTEME_SOUS_CATEGORIE, /- question_produit : conseil d'utilisation d'un produit que la personne a déjà reçu/);
  });

  it('aucun cas ne reprend les consignes : aucune suite de cinq mots d\'un cas n\'est dans SYSTEME_SOUS_CATEGORIE (jeu non contaminé)', () => {
    const mots = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’']/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const consigne = ` ${mots(SYSTEME_SOUS_CATEGORIE).join(' ')} `;
    for (const c of JEU_SOUS_CATEGORIE) {
      const m = mots(c.texte);
      for (let i = 0; i + 5 <= m.length; i++) {
        const suite = m.slice(i, i + 5).join(' ');
        assert.ok(!consigne.includes(` ${suite} `), `${c.id} : « ${suite} » figure dans la consigne`);
      }
    }
  });

  it('le lanceur compte les justes et les écarts (client simulé : « Conseil d\'utilisation » pour tout renseignement avant achat)', async () => {
    const client = { messages: { create: async (p: any) => {
      const contenu = String(p.messages[0].content);
      const cas = JEU_SOUS_CATEGORIE.find((c) => contenu.includes(c.texte))!;
      const code = cas.attendu === 'question_avant_achat' ? 'question_produit' : cas.attendu;
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ sous_categorie: code }) }], usage: { input_tokens: 10, output_tokens: 2 } };
    } } } as never;
    const b = await evaluer(client);
    const avant = JEU_SOUS_CATEGORIE.filter((c) => c.attendu === 'question_avant_achat').length;
    assert.equal(b.total, JEU_SOUS_CATEGORIE.length);
    assert.equal(b.justes, b.total - avant);
    assert.ok(b.ecarts.every((e) => e.attendu === 'question_avant_achat' && e.obtenu === 'question_produit'));
    assert.equal(b.usage.inputTokens, 10 * b.total);
  });
});
