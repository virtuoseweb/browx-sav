// Réglages dans chaque écran (Simon, 2026-12-15) : l'association écran → réglages (inventaire.ts REGLAGES_PAR_ECRAN, seule source) et le panneau rendu par
// les MÊMES rangées que /reglages (RangeeDe). Rendu réel par react-dom/server, aucun accès base. Les droits sont ceux de la page Réglages : l'équipe ne voit
// que ce que equipeVoitRangee lui montre, et n'a de geste que celui du magasin ; Simon voit tout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ACTIONS_CARTES, CLE_ACTION, carteAction } from './actions-reglages.ts';
import { I, formulaires, lectures, rangee, rendre } from './reglages-vue-fixture.ts';
import { CLES_REGLABLES } from '../../store/reglages.ts';

const DOSSIER = new URL('../app/(app)/reglages/', import.meta.url);
const { RangeeDe } = await import(new URL('rangees.tsx', DOSSIER).href) as { RangeeDe: ComponentType<{ e: unknown; c: unknown }> };
const { ECRANS_REGLAGES, REGLAGES_PAR_ECRAN, CHEMIN_ECRAN, INVENTAIRE, entreesDeEcran, entreesVisibles, equipeVoitRangee, estEcranReglage } = I;

const POSE: Record<string, string> = { envoi_actif: 'oui', envoi_manuel_actif: 'oui', geste_annulation: 'auto', geste_remboursement: 'confirme', redaction_envoi: 'ombre', relance_cliente: 'auto' };
const action = async () => {};

async function panneau(ecran: (typeof ECRANS_REGLAGES)[number], role: 'equipe' | 'admin', jeu: Record<string, string>): Promise<string> {
  const l = await lectures(jeu);
  const cartes = new Map(ACTIONS_CARTES.map((a) => [CLE_ACTION[a], carteAction(a, l.r, l.faits!)]));
  const c = { r: l.r, q: {}, role, action, phrases: action, etat: l.etat, cartes, usage: l.usage, depenseMois: l.depenseMois };
  const entrees = entreesVisibles(ecran, role, cartes);
  return renderToStaticMarkup(createElement('ul', null, ...entrees.map((e) => createElement(RangeeDe, { key: e.ancre, e, c }))));
}

describe('association écran → réglages (inventaire.ts)', () => {
  it('les huit écrans sont décrits ; chaque réglage existe dans l\'inventaire, est réglable, de premier niveau, sans doublon dans l\'écran', () => {
    assert.deepEqual([...ECRANS_REGLAGES].sort(), ['a_confirmer', 'aujourdhui', 'campagnes', 'chiffres', 'connaissance', 'demandes', 'parcours', 'reponses_types', 'stocks']);
    assert.deepEqual(Object.keys(REGLAGES_PAR_ECRAN).sort(), [...ECRANS_REGLAGES].sort());
    assert.deepEqual(Object.keys(CHEMIN_ECRAN).sort(), [...ECRANS_REGLAGES].sort());
    for (const ecran of ECRANS_REGLAGES) {
      const cles = REGLAGES_PAR_ECRAN[ecran];
      assert.equal(new Set(cles).size, cles.length, `doublon dans ${ecran}`);
      for (const k of cles) {
        const e = INVENTAIRE.find((x) => x.cle === k);
        assert.ok(e !== undefined, `${ecran} : ${k} absent de l'inventaire`);
        assert.equal(e.parent, undefined, `${ecran} : ${k} est une sous-rangée (elle suit sa parente)`);
        assert.ok(CLES_REGLABLES.includes(k) || e.hors === true, `${ecran} : ${k} non réglable`);
        assert.notEqual(e.section, 'tete', `${ecran} : ${k} (la pause reste dans la tête de /reglages)`);
      }
      assert.equal(entreesDeEcran(ecran).length, cles.length);
    }
  });

  it('seuls Stocks et Mes chiffres n\'ont aucun réglage (aucun bouton) ; l\'écran du bouton est revalidé', () => {
    assert.deepEqual(ECRANS_REGLAGES.filter((e) => REGLAGES_PAR_ECRAN[e].length === 0).sort(), ['chiffres', 'stocks']);
    assert.ok(estEcranReglage('demandes') && !estEcranReglage('reglages') && !estEcranReglage('../x') && !estEcranReglage(undefined));
  });

  it('chaque écran avec réglages porte le panneau dans sa page, une fois, avec son écran ; le composant ne lance aucun passage et lie l\'action à l\'écran', () => {
    const pages: Record<string, string> = {
      aujourdhui: '../app/(app)/page.tsx', demandes: '../app/(app)/dossiers/(liste)/page.tsx', a_confirmer: '../app/(app)/remboursements/page.tsx',
      connaissance: '../app/(app)/connaissance/page.tsx', reponses_types: '../app/(app)/modeles/(liste)/page.tsx', campagnes: '../app/(app)/campagnes/page.tsx',
      parcours: '../app/(app)/parcours/page.tsx',
    };
    for (const ecran of ECRANS_REGLAGES.filter((e) => REGLAGES_PAR_ECRAN[e].length > 0)) {
      const src = readFileSync(new URL(pages[ecran]!, import.meta.url), 'utf8');
      assert.equal(src.split(`<ReglagesEcran ecran="${ecran}"`).length - 1, 1, ecran);
    }
    const composant = readFileSync(new URL('../components/reglages-ecran.tsx', import.meta.url), 'utf8');
    assert.match(composant, /changerDepuis\.bind\(null, ecran\)/);
    assert.doesNotMatch(composant, /lancerPassage|changerReglage|declencheur/);
  });
});

describe('panneau Réglages d\'un écran : mêmes rangées, mêmes droits que /reglages', () => {
  for (const ecran of ECRANS_REGLAGES.filter((e) => REGLAGES_PAR_ECRAN[e].length > 0)) {
    for (const role of ['equipe', 'admin'] as const) {
      it(`${ecran}, ${role} : chaque rangée est identique, octet pour octet, à celle de la page Réglages ; l'équipe ne voit que ce qui lui est ouvert`, async () => {
        const [html, page, l] = [await panneau(ecran, role, POSE), await rendre(role, POSE), await lectures(POSE)];
        const cartes = new Map(ACTIONS_CARTES.map((a) => [CLE_ACTION[a], carteAction(a, l.r, l.faits!)]));
        let vues = 0;
        for (const e of entreesDeEcran(ecran)) {
          const attendue = role === 'admin' || equipeVoitRangee(e, cartes);
          assert.equal(html.split(`data-r="${e.ancre}"`).length - 1, attendue ? 1 : 0, `${role} ${e.cle}`);
          if (!attendue) continue;
          vues++;
          assert.equal(rangee(html, e.ancre), rangee(page, e.ancre), `${role} ${e.cle} : la rangée diffère de /reglages`);
        }
        assert.ok(role === 'admin' ? vues === REGLAGES_PAR_ECRAN[ecran].length : vues <= REGLAGES_PAR_ECRAN[ecran].length);
        // Aucune clé de réglage dans le HTML de l'équipe (les infobulles de clé sont pour Simon).
        if (role === 'equipe') for (const k of REGLAGES_PAR_ECRAN[ecran]) assert.ok(!html.includes(k), k);
      });
    }
  }

  it('droits : Simon a les contrôles de /reglages, l\'équipe une valeur lue et, au plus, le geste d\'arrêt du magasin ; l\'écran sans droit rend rien', async () => {
    // « Envois du service » (aujourd'hui) : Simon ouvre ou coupe, l'équipe lit seulement (aucun formulaire posant cette ancre).
    const [admin, equipe] = [await panneau('aujourdhui', 'admin', POSE), await panneau('aujourdhui', 'equipe', POSE)];
    assert.ok(formulaires(admin).some((f) => f.includes('value="envois-du-service"')), 'Simon peut changer les envois du service');
    assert.ok(!formulaires(equipe).some((f) => f.includes('value="envois-du-service"')), 'l\'équipe ne change pas les envois du service');
    assert.match(equipe, /data-r="envois-du-service"/, 'mais elle en voit la valeur');
    // Une action : l'équipe n'a que « couper » (arrêt) ; jamais la valeur automatique.
    const actions = await panneau('a_confirmer', 'equipe', POSE);
    for (const f of formulaires(actions)) {
      assert.doesNotMatch(f, /name="valeur" value="auto"/);
      assert.doesNotMatch(f, /name="valeur" value="confirme"/);
    }
    // Réservé à l'administration : Réponses types, envoi des réponses rédigées, absent chez l'équipe.
    assert.equal((await panneau('reponses_types', 'equipe', POSE)).includes('data-r="redaction-envoi"'), false);
    assert.equal((await panneau('reponses_types', 'admin', POSE)).includes('data-r="redaction-envoi"'), true);
    // Campagnes : réglages de relance Futurlog réservés à l'administration (équipe : aucune rangée).
    assert.equal(entreesDeEcran('campagnes').filter((e) => equipeVoitRangee(e, new Map())).length, 0);
  });
});

describe('« Apprendre de l\'historique » : administration seulement, ombre seulement', () => {
  it('l\'action refuse tout rôle autre qu\'administration avant d\'appeler GitHub, journalise puis appelle une seule fois, mode littéral ombre_historique', () => {
    const src = readFileSync(new URL('../app/(app)/reglages/commandes-historique.ts', import.meta.url), 'utf8');
    const o = ["role !== 'admin'", 'jetonDeclencheur(process.env)', "f.get('confirme') !== 'oui'", "mode: 'ombre_historique'", "lancerPassage(jeton, 'ombre_historique')", 'noterIssueLancement(db, id, issue)'].map((x) => src.indexOf(x));
    assert.ok(o.every((i) => i > 0), String(o));
    assert.deepEqual([...o].sort((a, b) => a - b), o);
    assert.equal(src.split('lancerPassage(jeton').length - 1, 1);
  });

  it('le bouton n\'est rendu que dans le panneau de Réponses types et pour l\'administration', () => {
    const src = readFileSync(new URL('../components/reglages-ecran.tsx', import.meta.url), 'utf8');
    assert.match(src, /const historique = ecran === 'reponses_types' && role === 'admin';/);
    assert.equal(src.split('<ApprendreHistorique').length - 1, 1);
    assert.match(src, /\{historique && <ApprendreHistorique q=\{q\} \/>\}/);
  });
});

describe('Parcours réglable (PARCOURS-MODIFIABLE-1215)', () => {
  it('le panneau de Parcours porte qui répond et le mode de chaque sujet, rien d’autre', () => {
    const cles = REGLAGES_PAR_ECRAN.parcours;
    assert.ok(cles.includes('etiquette_sante') && cles.some((k) => k.startsWith('mode_')), cles.join());
    assert.deepEqual(cles.filter((k) => !k.startsWith('etiquette_') && !k.startsWith('mode_')), []);
  });
});
