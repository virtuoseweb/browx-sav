// PRO-PARTENARIAT-1202 (2026-12-02, décision 33 de Simon : « Produit défectueux, décision demandée : le service demande d'abord la vidéo ou la preuve
// (texte de l'équipe) ; la suite (preuve reçue, remboursement exigé) va à l'équipe »). T31 est un code nouveau du registre : il ne sort que par le moteur
// (core/route/graphe.test.ts, core/catalogue-modeles.test.ts). Le routeur rend toujours l'exception `defaut_decision_demandee` ; sous la levée
// `defaut_decision` (fermée par défaut, réglage `moteur_levees`, ou rejeu du recours en ombre), la reprise porte la levée et le moteur n'admet que T31.
// Chemin réel : router() puis admissibles() du moteur. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { admissibles } from './moteur.ts';
import { entreeReprise, NUMERO } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import { router } from './route.ts';
import type { Entree, Sortie } from './route.ts';
import { LEVEES_MOTEUR } from './route/types.ts';

const n = { numero: NUMERO };
const LIVREE = { etat: 90, etatsColis: [90], expedieeIlYaJours: 6, livreeIlYaJours: 3, immobileJO: null, changementEtatDate: false };
const DEFAUT = `Bonjour, pour ma commande ${NUMERO}, l'appareil de rehaussement ne fonctionne pas, il ne chauffe plus. Je souhaite un échange ou un remboursement. Merci`;
const ouverte = (e: Entree): void => { e.contexte.leveesMoteur = ['defaut_decision']; };
const base = (o: OptionsReprise = {}): OptionsReprise => ({ intention: 'produit_defectueux', a: n, b: n, commande: LIVREE, ...o });
const decider = (texte: string, o: OptionsReprise = {}): Sortie => router(entreeReprise(texte, base(o)));
const codes = (texte: string, o: OptionsReprise = {}): string[] => {
  const entree = entreeReprise(texte, base(o));
  return admissibles(entree, router(entree).diagnostic.reprise, new Set(), true).map((f) => f.code);
};

describe('PRO-PARTENARIAT-1202, décision 33 : produit qui ne fonctionne pas, décision demandée : T31 (vidéo) par le moteur, sous la levée', () => {
  it('la levée existe dans la liste fermée du réglage', () => {
    assert.ok((LEVEES_MOTEUR as readonly string[]).includes('defaut_decision'));
  });
  it('levée fermée (défaut) : l\'exception d\'avant, sans reprise', () => {
    const s = decider(DEFAUT);
    assert.equal(s.route, 'exception');
    assert.equal(s.motif, 'defaut_decision_demandee');
    assert.equal(s.diagnostic.reprise, undefined);
    assert.deepEqual(codes(DEFAUT), []);
  });
  it('levée ouverte : même exception (route du jour comprise), la reprise porte la levée, et T31 seul est admissible', () => {
    const s = decider(DEFAUT, { entree: ouverte });
    assert.equal(s.route, 'exception');
    assert.equal(s.routeAujourdhui, 'exception');
    assert.equal(s.motif, 'defaut_decision_demandee');
    assert.equal(s.diagnostic.reprise?.levee, 'defaut_decision');
    assert.deepEqual(codes(DEFAUT, { entree: ouverte }), ['T31']);
  });
  it('rejeu du recours (ombre) : la levée s\'ouvre sans réglage', () => {
    const s = decider(DEFAUT, { entree: (e) => { e.leveesRecours = true; } });
    assert.equal(s.diagnostic.reprise?.levee, 'defaut_decision');
  });
  it('moteur coupé : aucune levée, même réglage ouvert', () => {
    assert.equal(decider(DEFAUT, { moteur: false, entree: ouverte }).diagnostic.reprise, undefined);
  });
  it('les cas qui gardent l\'exception sans levée : dommage visible, catégorie Retour, non livrée, déjà traitée, identité, autre levée', () => {
    const sans = (s: Sortie, nom: string): void => { assert.equal(s.route, 'exception', nom); assert.equal(s.diagnostic.reprise, undefined, nom); };
    sans(decider(`Bonjour, pour ma commande ${NUMERO}, le flacon est arrivé cassé, je souhaite un remboursement. Merci`, { entree: ouverte }), 'dommage visible');
    sans(decider(`Bonjour, pour ma commande ${NUMERO}, la pince est cassée, elle ne fonctionne plus, je souhaite un remboursement. Merci`, { entree: ouverte }), 'cassée et ne fonctionne plus');
    sans(decider(DEFAUT, { entree: (e) => { ouverte(e); e.canal = 'formulaire'; e.categorie = 'Retour / Remboursement'; } }), 'catégorie Retour');
    sans(decider(DEFAUT, { commande: { ...LIVREE, etat: 70, etatsColis: [70] }, entree: ouverte }), 'non livrée');
    sans(decider(DEFAUT, { commande: { ...LIVREE, remboursement: true }, entree: ouverte }), 'déjà remboursée');
    sans(decider(DEFAUT, { commande: { ...LIVREE, emailIdentique: false }, entree: ouverte }), 'identité');
    sans(decider(DEFAUT, { entree: (e) => { e.contexte.leveesMoteur = ['veto_famille']; } }), 'autre levée');
  });
  it('un mot de santé garde le veto santé', () => {
    const s = decider(`${DEFAUT} J'ai eu une brûlure en l'utilisant.`, { entree: ouverte });
    assert.equal(s.route, 'exception');
    assert.notEqual(s.motif, 'defaut_decision_demandee');
    assert.equal(s.diagnostic.reprise, undefined);
  });
  it('rang 2 (après T31) : vidéo reçue ou remboursement exigé, suite coupée ou ouverte : l\'équipe, jamais un modèle ni une reprise', () => {
    const apresT31 = (suite: boolean, pieces: number, objet: string) => (e: Entree): void => {
      ouverte(e);
      e.fil = { ...e.fil, etat: 'AUTO', messagesSortants: 1, modeleDejaEnvoye: 'T31' as Entree['fil']['modeleDejaEnvoye'] };
      e.objet = objet;
      e.piecesJointes = pieces;
      if (suite) {
        e.contexte.suite = { envoi: 'ombre', toursMax: 6, leveeMoteur: true, leveeRedaction: true, fusion: true };
        e.lectureSuite = { type: pieces > 0 ? 'reponse_attendue' : 'relance', source: 'ia' };
      }
    };
    // Sans « Re: » (client qui efface le préfixe), la suite ouverte rejoue la branche du défaut : seule la garde du premier message ferme la levée.
    const EXIGE = `Bonjour, pour ma commande ${NUMERO}, l'appareil ne fonctionne toujours pas, je veux être remboursée maintenant. Merci`;
    for (const suite of [false, true]) for (const objet of ['Re: Question', 'Question']) {
      for (const [texte, pieces] of [['Bonjour, voici la vidéo du problème. Merci', 1], [EXIGE, 0]] as const) {
        const s = decider(texte, { entree: apresT31(suite, pieces, objet) });
        assert.equal(s.route, 'exception', `${suite} ${texte} -> ${s.motif}`);
        assert.equal(s.codeMessage, null, `${suite} ${texte}`);
        assert.equal(s.diagnostic.reprise?.levee === 'defaut_decision', false, `${suite} ${texte}`);
      }
    }
  });
});
