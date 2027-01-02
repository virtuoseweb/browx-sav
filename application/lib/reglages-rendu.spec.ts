// Page Réglages (conception `h12/reglages-h13.md` §8.1) : la vue pure (app/(app)/reglages/vue.tsx) rendue par react-dom/server sur trois jeux de
// lectures fixes (tout absent, tout posé, tout illisible), en rôle équipe et administration. Chaque clé de l'inventaire est rendue une fois (par
// `data-r`, jamais la clé) ; aucune clé orpheline dans le code ; aucune clé ni mot interdit dans le HTML de l'équipe ; chaque phrase d'effet est celle
// du code (carteAction, phraseEtat) ; la tête compte ce qui porte le trait d'encre ; les panneaux protégés exigent leur case ; l'équipe ne monte rien.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ACTIONS_CARTES, CLE_ACTION, carteAction } from './actions-reglages.ts';
import type { CodeCarte } from './actions-reglages.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { I, champ, decoder, formulaires, lectures, rangee, rendre, rendreCorps, rendreLectures, typo } from './reglages-vue-fixture.ts';
import { CLES_MARCHE, CLES_REGLABLES, sensDuChangement } from '../../store/reglages.ts';
import { extraire } from '../../scripts/verifier-mots-equipe.ts';

const { CLES_HORS_LISTE, CLES_JOURNAL, HORS_PAGE, INVENTAIRE, cleDeAncre, familleEffet, protege } = I;
// Constantes `CLE_…` qui ne nomment pas une clé de `parametres` (groupe de relance, verrous, étiquettes de cache), et l'interrupteur de la route d'ombre :
// l'application ne le nomme jamais (jobs/ombre-isolement.test.ts), il n'a donc pas de rangée.
const NON_CLES = ['reachat_produit', 'browx-sav:ventes', 'connaissance:fiches', 'connaissance:boite', 'ventes:actualise', 'ventes:catalogue', 'ventes:maj', 'futurlog:retours', 'futurlog:stocks', 'shopify:variantes', 'collecte:fils', 'catalogue:fiches:variantes', 'shopify:nonexpedie:liste', 'futurlog:alertes:mails', 'futurlog:erreurs:liste', 'portail_futurlog_liste_le'];
const ISOLEES = ['ombre_humain_' + 'active'];

const POSE: Record<string, string> = {
  envoi_actif: 'oui', envoi_manuel_actif: 'oui', mode_cron: 'envoi', mode_flux_1: 'envoi', mode_question_produit: 'envoi', alertes_actives: 'oui',
  alertes_destinataires: 'equipe@example.test', agent_actif: 'oui', proposition_active: 'oui', enquete_active: 'oui',
  geste_annulation: 'auto', geste_adresse: 'auto', geste_renvoi: 'auto', geste_remboursement: 'auto', geste_reponse_base: 'auto',
  gestes_max_par_jour: '3', renvois_max_par_jour: '2', renvois_valeur_max_jour_centimes: '5000', renvois_max_par_demandeur_90_jours: '1',
  remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '10000', reponse_base_auto_max_jour: '5',
  preuve_ordercancel_sans_remboursement: 'oui', preuve_ordercreate_jeton: 'oui', preuve_refundcreate: 'oui', renvoi_apres_perte: 'oui',
  plafond_cout_mensuel_usd: '50',
  echeances_actives: 'oui', relance_cliente: 'auto', reponse_reclamation_en_cours: 'auto', cloture_sur_remerciement: 'auto', fin_attente_sans_reponse: 'clore',
  formules_futurlog_recue: 'Accuse de reception fictif', formules_futurlog_resolue: 'Demande fictive close\nDemande fictive traitee', futurlog_separateur_historique: 'Fin de commentaire fictif',
  formules_futurlog_erreur_reconnue: 'Erreur fictive reconnue', formules_futurlog_adresse_modifiee: 'Adresse fictive modifiee', constat_lu_futurlog: 'oui',
};
const ILLISIBLE: Record<string, string> = Object.fromEntries([...CLES_REGLABLES, ...CLES_HORS_LISTE].map((k) => [k, 'zzz']));
const JEUX = { absent: {}, pose: POSE, illisible: ILLISIBLE } as const;
const compter = (html: string, motif: string): number => html.split(motif).length - 1;
// Cartes des actions, comme la vue les construit (vue.tsx) : la visibilité de l'équipe se juge sur elles (equipeVoitRangee, la règle de la vue).
const cartesDe = async (jeu: Record<string, string>) => {
  const l = await lectures(jeu);
  return new Map(ACTIONS_CARTES.map((a) => [CLE_ACTION[a], carteAction(a, l.r, l.faits!)]));
};

describe('inventaire des réglages : une place par clé, aucune orpheline', () => {
  it('INVENTAIRE = CLES_REGLABLES (hors marche des flux, réglée sur l’écran des flux) ∪ les clés lues hors liste ; ancres et clés uniques ; disjoint des clés hors page et du journal', () => {
    const cles = INVENTAIRE.map((e) => e.cle);
    // Simon, 2026-11-22 : un interrupteur marche/arrêt par flux, sur l'écran des flux (/canvas) ; Réglages n'en garde qu'une ligne qui y renvoie.
    assert.ok(CLES_MARCHE.length > 0 && CLES_MARCHE.every((k) => HORS_PAGE.includes(k) && CLES_REGLABLES.includes(k)), 'marche des flux : réglable, hors page');
    assert.deepEqual([...cles].sort(), [...new Set([...CLES_REGLABLES.filter((k) => !CLES_MARCHE.includes(k)), ...CLES_HORS_LISTE])].sort());
    assert.equal(cles.length, CLES_REGLABLES.length - CLES_MARCHE.length + 1, 'réglables hors marche des flux + 1 hors liste (le plafond de dépense)');
    // 78 d'avant + le portail MyFuturLog + la suite après des pièces lues conformes + la validation des textes exigée (Simon, 2026-11-22) + le plafond de dépense = 82.
    // Moteur partout (Simon, 2026-11-23) : + moteur_levees = 83. Voie C (Simon, 2026-11-23) : + redaction_ombre_active, redaction_envoi, redaction_max_jour, modeles_appris_actifs, modeles_appris_max = 88.
    // Lot suites (Simon, 2026-11-23) : + suite_active, suite_envoi, suite_tours_max, suite_levee_moteur, suite_levee_redaction, suite_fusion_active = 94.
    // Actions A (2026-11-23) : + constat_futurlog_actif (lecture des réponses de Futurlog, en essai) = 95.
    // Recours en dernier ressort (lot 1, 2026-11-23) : + recours_actif, recours_envoi, recours_max_jour, recours_motifs = 99.
    // Flux manquants (2026-11-23) : six flux nouveaux, chacun mode_<flux> et disjoncteur_<flux> (marche_<flux> sur l'écran des flux) = 111.
    // Argent, annulation et retour (2026-11-23) : flux remboursement_annulation, mode et disjoncteur = 113.
    // Module Marketing (lot M1, 2026-11-24) : + marketing_actif, marketing_envoi, marketing_quota_jour, marketing_frequence_jours = 117.
    // Atelier de contenu (lot M2, 2026-11-24) : + marketing_contenu_max_jour = 118. Ventes attribuées (lot M3, 2026-11-26) : + marketing_attribution_jours = 119.
    // Relances Futurlog (Brow.X, 2026-11-30) : + relance_futurlog_active, delai_relance_futurlog_jours, relance_futurlog_max = 122.
    // Numéro de TVA (FACTURE-1201, 2026-12-01) : + geste_tva, preuve_orderupdate_tva = 124.
    // Demande de retour du colis (F9-TICKET-RETOUR-1202, 2026-12-02) : + geste_retour = 125.
    // Traduction (TRADUCTION-1215, 2026-12-15) : + reponses_langue_cliente = 126.
    // Étiquettes par sujet (ETIQUETTES-1215, 2026-12-15) : + etiquette_<sujet>, 13 intentions et la santé = 140.
    // REPONSES-EXEMPLE-IA-1219 (2026-12-19) : + reponses_exemples_ia = 141.
    // Commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219) : + commandes_non_expediees_actives, commandes_non_expediees_jours = 143.
    // Factures (FACTURES-1219, 2026-12-19) : + factures_mode = 144.
    // Envoi de la voie C (REDACTION-ENVOI-1220, 2026-12-20) : + redaction_envoi_max_jour = 145.
    // Facture à l'expédition (FACTURE-AUTO-1221) : + factures_envoi_auto = 146, retiré avec l'écran « E-mails automatiques » (EMAILS-AUTO-1222) = 145.
    // E-mails de clientes tombés dans le spam (SPAM-REMONTE-1223) : + spam_remonte = 146.
    // LANGUE-CLIENTE-1230 : + envoi_langue_cliente = 147.
    assert.equal(cles.length, 147);
    assert.equal(new Set(INVENTAIRE.map((e) => e.ancre)).size, INVENTAIRE.length, 'ancres uniques');
    for (const k of [...HORS_PAGE, ...CLES_JOURNAL]) assert.ok(!cles.includes(k), k);
    for (const e of INVENTAIRE) {
      assert.equal(cleDeAncre(e.ancre), e.cle);
      assert.match(e.ancre, /^[a-z0-9-]+$/, e.ancre);
      if (e.parent !== undefined) assert.ok(INVENTAIRE.some((p) => p.ancre === e.parent), `parent de ${e.cle}`);
    }
  });

  it('garde de source : toute constante CLE_… du code est dans l’inventaire, hors page, au journal ou nommée comme non-clé', () => {
    const racine = new URL('../../', import.meta.url);
    const fichiers: string[] = [];
    const parcourir = (d: string) => {
      for (const n of readdirSync(new URL(d, racine))) {
        const f = `${d}${n}`;
        if (statSync(new URL(f, racine)).isDirectory()) { if (n !== 'node_modules') parcourir(`${f}/`); } else if (/\.tsx?$/.test(n) && !/\.(test|spec)\.tsx?$/.test(n)) fichiers.push(f);
      }
    };
    for (const d of ['store/', 'core/', 'jobs/', 'application/lib/']) parcourir(d);
    const connues = new Set([...INVENTAIRE.map((e) => e.cle), ...HORS_PAGE, ...CLES_JOURNAL, ...NON_CLES, ...ISOLEES]);
    const trouvees = fichiers.flatMap((f) => [...readFileSync(new URL(f, racine), 'utf8').matchAll(/export const CLE_[A-Z0-9_]+ = '([^']+)'/g)].map((m) => m[1]!));
    assert.ok(trouvees.length > 40, 'la garde voit les constantes');
    assert.deepEqual(trouvees.filter((k) => !connues.has(k)), []);
  });

  it('familles : une par effet ; « À confirmer » jamais en encre ; seul `auto` porte le trait', () => {
    const codes: CodeCarte[] = ['arret', 'coupe', 'ombre', 'clic_impossible', 'apres_clic', 'a_vous_dans_shopify', 'auto_envoi_coupe', 'auto_mode', 'auto_disjoncteur',
      'auto_sans_preuve', 'auto_version_api', 'auto_sans_plafond_ia', 'auto_sans_plafond', 'auto_plafond_atteint', 'auto', 'illisible', 'proposee'];
    for (const c of codes) {
      const f = familleEffet(c);
      assert.equal(f.filet, c === 'auto', c);
      if (f.mot.startsWith('À confirmer')) assert.notEqual(f.famille, 'etat-envoi', c);
    }
    assert.equal(familleEffet('illisible').famille, 'etat-echec');
  });
});

describe('rendu par rôle sur trois jeux de lectures', () => {
  for (const [nom, jeu] of Object.entries(JEUX)) {
    it(`${nom} : chaque clé rendue une fois chez Simon ; chez l’équipe, une fois si elle la voit, jamais sinon ; aucun data-r hors inventaire`, async () => {
      const [admin, equipe, cartes] = [await rendre('admin', jeu), await rendre('equipe', jeu), await cartesDe(jeu)];
      for (const e of INVENTAIRE) {
        assert.equal(compter(admin, `data-r="${e.ancre}"`), 1, `admin ${e.cle}`);
        assert.equal(compter(equipe, `data-r="${e.ancre}"`), I.equipeVoitRangee(e, cartes) ? 1 : 0, `équipe ${e.cle}`);
      }
      const ancres = new Set(INVENTAIRE.map((e) => e.ancre));
      for (const html of [admin, equipe]) for (const m of html.matchAll(/data-r="([^"]+)"/g)) assert.ok(ancres.has(m[1]!), m[1]);
    });

    it(`${nom} : le HTML de l’équipe ne contient aucune clé ni l’administration ; celui de Simon la replie dans un details`, async () => {
      const [admin, equipe] = [await rendre('admin', jeu), await rendre('equipe', jeu)];
      for (const e of INVENTAIRE) assert.ok(!equipe.includes(e.cle), e.cle);
      assert.doesNotMatch(equipe, /rg-admin|Administration/);
      assert.match(admin, /<details class="carte rg-admin"><summary class="rg-admin-titre display-sm">Administration/);
    });

    it(`${nom} : aucun mot interdit (texte, title, aria-label, placeholder, alt) ni « geste » dans la vue de l’équipe`, async () => {
      const equipe = await rendre('equipe', jeu);
      const textes = extraire(`<html><body>${equipe}</body></html>`).fragments.map((f) => f.texte);
      const trouves = textes.flatMap((t) => trouverMotsInterdits(t).map((m) => `${m.regle} « ${m.mot} » : ${t}`));
      assert.deepEqual(trouves, []);
      for (const t of textes) assert.doesNotMatch(t, /\bgestes?\b/i, t);
    });

    it(`${nom} : chaque phrase d’action est celle de carteAction (équipe : effetEquipe ; Simon : effet.phrase) ; chaque sujet, celle de phraseEtat`, async () => {
      const l = await lectures(jeu);
      const faits = l.faits!;
      const [admin, equipe] = [await rendre('admin', jeu), await rendre('equipe', jeu)];
      for (const a of ACTIONS_CARTES) {
        const c = carteAction(a, l.r, faits);
        const ancre = INVENTAIRE.find((e) => e.cle === CLE_ACTION[a])!.ancre;
        const phrase = (html: string) => decoder(new RegExp(`data-r="${ancre}"[\\s\\S]*?data-effet-reel="[^"]+">([^<]*)<`).exec(html)?.[1] ?? '');
        assert.equal(phrase(equipe), typo(c.effetEquipe), `équipe ${a}`);
        assert.equal(phrase(admin), typo(c.effet.phrase), `admin ${a}`);
      }
      for (const s of l.etat.sujets) assert.ok(decoder(equipe).includes(s.texte), s.flux);
    });

    it(`${nom} : la tête compte les rangées au trait d’encre ; chaque nom de sa liste mène à une rangée rendue`, async () => {
      const equipe = await rendre('equipe', jeu);
      const n = Number(/data-tete="(\d+)"/.exec(equipe)?.[1]);
      assert.equal(compter(equipe, 'class="rg-rangee rg-filet"'), n);
      for (const m of equipe.matchAll(/<li class="rg-ligne-filet"><a href="#r-([^"]+)"/g)) assert.match(equipe, new RegExp(`id="r-${m[1]}"`));
      if (nom === 'pose') assert.ok(n >= 2, 'tout posé : au moins un sujet et une action partent seuls');
      if (nom !== 'pose') assert.equal(n, 0);
    });

    it(`${nom} : un panneau protégé exige sa case visible, confirme caché et un seul envoi ; aucun autre formulaire n’a la case`, async () => {
      for (const html of [await rendre('admin', jeu), await rendre('equipe', jeu)]) {
        for (const f of formulaires(html)) {
          const a = champ(f, 'a');
          if (a === null) continue; // tournée (lancer)
          const cle = cleDeAncre(a)!;
          const valeur = champ(f, 'valeur') ?? '1';
          // Lot V4 : brouillons_ouverts, champ libre de Simon : on peut y ajouter un code (ouvrir), la case est exigée d'avance ; le bouton « Fermer » de l'équipe (valeur vide cachée) n'en porte pas.
          const libre = cle === 'brouillons_ouverts' && /<input id="champ-/.test(f);
          const attendu = libre || protege(cle, valeur);
          assert.equal(/name="panneau"/.test(f), attendu, `${cle}=${valeur}`);
          if (attendu) assert.match(f, /<input type="checkbox" required="" name="panneau" value="oui"\/>/);
          assert.match(f, /<input type="hidden" name="confirme" value="oui"\/>/);
          assert.equal(compter(f, 'type="submit"'), 1);
        }
      }
    });

    it(`${nom} : chaque arrêt permis à l’équipe par le magasin a son bouton (un formulaire a=<ancre>, valeur=<arrêt>) dans sa rangée`, async () => {
      const [l, cartes] = [await lectures(jeu), await cartesDe(jeu)];
      const equipe = await rendre('equipe', jeu);
      let n = 0;
      for (const e of INVENTAIRE.filter((x) => I.equipeVoitRangee(x, cartes) && x.equipeVers !== undefined)) {
        const vers = I.gesteEquipeVu(e, l.r[e.cle]?.brute ?? null, l.r[e.cle]?.effective ?? null, cartes);
        if (vers === null) continue;
        n++;
        assert.ok(formulaires(rangee(equipe, e.ancre)).some((f) => champ(f, 'a') === e.ancre && champ(f, 'valeur') === vers), `${e.cle} → ${vers}`);
      }
      // Sans action en Automatique, l'arrêt des actions n'a pas de bouton (rien à arrêter) : annulation et remboursement à confirmer, pièces jointes.
      if (nom === 'absent') assert.ok(n >= 3, `${n} arrêts : annulation et remboursement à confirmer, pièces jointes…`);
    });

    it(`${nom} : chaque formulaire de l’équipe est un arrêt pour le magasin (ou un des deux délais, permis dans les deux sens)`, async () => {
      const l = await lectures(jeu);
      for (const f of formulaires(await rendre('equipe', jeu))) {
        const cle = cleDeAncre(champ(f, 'a')!)!;
        if (cle === 'relance_delai_jours_ouvres' || cle === 'cloture_apres_relance_jours_ouvres') continue;
        assert.equal(sensDuChangement(cle, l.r[cle]?.brute ?? null, champ(f, 'valeur')!), 'arret', cle);
      }
    });
  }

  it('illisible : chaque rangée que le code ne lit pas le dit (les autres montrent la valeur que le code retient) ; l’équipe n’a que la pause', async () => {
    const [admin, equipe] = [await rendre('admin', ILLISIBLE), await rendre('equipe', ILLISIBLE)];
    const { r } = await lectures(ILLISIBLE);
    const nonLues = INVENTAIRE.filter((x) => x.genre !== 'pause' && x.genre !== 'sujet' && r[x.cle]?.effective === null);
    assert.ok(nonLues.length > 30, `${nonLues.length} clés illisibles`);
    for (const e of nonLues) {
      assert.match(rangee(admin, e.ancre), /etat-echec/, e.cle);
    }
    // La relance illisible est lue par le code comme son défaut (4 jours) : l'équipe garde son champ, permis dans les deux sens.
    assert.equal(r.relance_delai_jours_ouvres!.effective, '4');
    // Fin de l'attente (délai, lu 4 jours) et « Quand la cliente ne répond pas » (lu « se termine ») : un arrêt pour le magasin, permis à l'équipe.
    assert.deepEqual(formulaires(equipe).map((f) => champ(f, 'a')), ['pause', 'relance', 'fin-de-l-attente', 'sans-reponse']);
  });

  it('pause : la tête le dit, aucun trait d’encre, listes repliées, « Reprendre » pour Simon seul', async () => {
    const [admin, equipe] = [await rendre('admin', { ...POSE, interrupteur_arret: 'oui' }), await rendre('equipe', { ...POSE, interrupteur_arret: 'oui' })];
    assert.match(equipe, new RegExp(I.PHRASE_PAUSE.replace(/[()]/g, '.')));
    assert.equal(compter(equipe, 'rg-filet'), 0);
    assert.doesNotMatch(equipe, /rg-listes/);
    assert.match(equipe, /Seul Simon peut le relancer\./);
    assert.doesNotMatch(equipe, /Pour tout arrêter/, 'en pause, aucun renvoi vers « Mettre en pause », absent de la page');
    assert.match(admin, /Reprendre le service/);
  });

  it('lecture en échec : la tête le dit, « Mettre en pause » reste, aucune section', async () => {
    const html = rendreLectures({ ...(await lectures({})), r: null }, 'equipe');
    assert.ok(decoder(html).includes(typo(I.PHRASE_ILLISIBLE)));
    assert.match(html, /name="a" value="pause"/);
    assert.doesNotMatch(html, /rg-section/);
  });

  it('retours : par ancre, dans la section de la rangée ; refus en alerte avec son texte d’équipe', async () => {
    const fait = await rendre('equipe', {}, { fait: 'annulation' });
    assert.match(fait, /<section class="rg-section" id="seul"[\s\S]*?<p class="rg-message etat-envoi" role="status" tabindex="-1" data-retour="fait">[^<]+<\/p>/);
    const refus = await rendre('equipe', {}, { refus: 'reserve_admin', a: 'remboursements-par-jour' });
    assert.match(refus, /id="limites"[\s\S]*?role="alert"[^>]*>Seul Simon peut faire ce changement\.</);
    assert.equal(compter(refus, 'role="alert"'), 1);
  });
  it('constat 22 : une phrase Futurlog refusée nomme la règle (chiffre, longueur, doublon, 10 au plus) et ne promet plus une saisie perdue (elle revient par l’action, voir le test suivant)', async () => {
    const liste = decoder(rangee(await rendre('admin', {}, { refus: 'valeur_invalide', a: 'formules-futurlog-recue' }), 'formules-futurlog-recue'));
    assert.match(liste, /role="alert"[^>]*>Refusé, rien n’a changé\s:\schaque phrase fait de 6 à 120 caractères, sans chiffre, une seule fois\s;\s10 phrases au plus\.</);
    const sep = decoder(rangee(await rendre('admin', {}, { refus: 'valeur_invalide', a: 'separateur-futurlog' }), 'separateur-futurlog'));
    assert.match(sep, /role="alert"[^>]*>Refusé, rien n’a changé\s:\sune seule ligne de 6 à 120 caractères, sans chiffre\.</);
    // Ailleurs, le refus générique reste.
    assert.doesNotMatch(await rendre('admin', {}, { refus: 'valeur_invalide', a: 'remboursements-par-jour' }), /recopiez-la/);
    assert.doesNotMatch(liste + sep, /recopiez|pas gardée/);
  });
  it('SAISIE-PHRASES-PERDUE : le formulaire des phrases rend la saisie refusée telle que postée, la case cochée, le message en alerte et reste ouvert ; sans état, fermé et sans message', async () => {
    const ancre = 'formules-futurlog-recue';
    const saisie = 'Phrase fictive 2026 & <i>x</i>\nSeconde phrase fictive';
    const refuse = rendreCorps({ essai: 1, refus: 'valeur_invalide', texte: 'Refusé, rien n’a changé : test.', saisie, panneau: true }, ancre);
    assert.match(refuse, /<details class="rg-geste" data-champ="formules-futurlog-recue" open="">/);
    assert.match(refuse, /role="alert"[^>]*data-retour="valeur_invalide">Refusé, rien n’a changé\s:\stest\. Votre saisie est gardée dans le champ\.</);
    assert.match(refuse, />Phrase fictive 2026 &amp; &lt;i&gt;x&lt;\/i&gt;\nSeconde phrase fictive<\/textarea>/);
    assert.match(refuse, /<input(?=[^>]*name="panneau")(?=[^>]*checked="")[^>]*>/);
    const neuf = rendreCorps(null, ancre);
    assert.doesNotMatch(neuf, /open=""|role="alert"|checked=""/);
    assert.match(neuf, /<textarea[^>]*><\/textarea>/);
    // Le séparateur est une ligne simple : la valeur revient dans l'input.
    assert.match(rendreCorps({ essai: 1, refus: 'valeur_invalide', texte: 'Refusé.', saisie: 'Ligne 12', panneau: false }, 'separateur-futurlog'), /<input id="champ-separateur-futurlog"[^>]*value="Ligne 12"/);
    // Dans la page : les trois rangées montent le même formulaire (ancre postée, jamais la clé, case du panneau exigée).
    const page = await rendre('admin', {});
    for (const a of ['formules-futurlog-recue', 'formules-futurlog-resolue', 'separateur-futurlog']) assert.match(rangee(page, a), /<details class="rg-geste" data-champ="[^"]+">[\s\S]*name="a" value="[^"]+"/, a);
  });
});

// Revue de la page Réglages (constats du 2026-11-21) : chaque phrase vient du code, l'équipe ne lit que ce qui la concerne.
describe('revue de la page Réglages : rendu', () => {
  const MOTS_RETIRES = [/créneau/i, /Aucune limite/, /En essai/, /Toutes les fiches au montant ferme/, /Seul Simon change ces limites/];
  it('aucun mot retiré, pour chaque jeu et chaque rôle (créneau, « Aucune limite », « En essai », « montant ferme » en libellé)', async () => {
    for (const jeu of Object.values(JEUX)) for (const role of ['equipe', 'admin'] as const) {
      const html = decoder(await rendre(role, jeu));
      for (const m of MOTS_RETIRES) assert.doesNotMatch(html, m, `${role} ${m}`);
    }
  });

  it('retour d’un changement : dans la rangée visée, sous son état, jamais en tête de section ; la pause, en tête', async () => {
    const fait = await rendre('equipe', {}, { fait: 'annulation' });
    assert.match(rangee(fait, 'annulation'), /class="rg-message etat-envoi" role="status"/);
    assert.equal(compter(fait, 'rg-message'), 1);
    const refus = await rendre('equipe', {}, { refus: 'reserve_admin', a: 'remboursements-par-jour' });
    assert.match(rangee(refus, 'remboursements-par-jour'), /role="alert"[^>]*>Seul Simon peut faire ce changement\.</);
    assert.match(refus, /<details class="rg-replie" data-replie="limites" open="">/, 'les limites repliées s’ouvrent sur leur retour');
    const pause = await rendre('equipe', {}, { fait: 'pause' });
    assert.match(/<header[\s\S]*?<\/header>/.exec(pause)![0], /data-retour="fait"/);
  });

  it('équipe : « (par défaut) » seulement pour les deux délais qu’elle règle (relance et fin de l’attente) ; jamais le volume de texte ni la dépense de l’IA', async () => {
    const equipe = await rendre('equipe', {});
    const autour = [...equipe.matchAll(/\(par défaut\)/g)].map((m) => equipe.lastIndexOf('data-r="', m.index));
    assert.deepEqual([...new Set(autour.map((i) => /data-r="([^"]+)"/.exec(equipe.slice(i))![1]))], ['relance', 'fin-de-l-attente']);
    for (const a of ['volume-de-l-agent', 'depense-ia']) assert.doesNotMatch(equipe, new RegExp(`data-r="${a}"`), a);
  });

  it('équipe : limites repliées ; chaque limite qu’elle peut baisser a « Baisser », un champ borné à la valeur moins un, un arrêt pour le magasin', async () => {
    const [l, equipe] = [await lectures({ plafond_envois_passage: '10' }), await rendre('equipe', { plafond_envois_passage: '10' })];
    assert.match(equipe, /<details class="rg-replie" data-replie="limites">/);
    const baisses = ['reponses-base-par-tournee', 'reponses-base-par-jour', 'envois-par-tournee', 'questions-a-l-agent'];
    for (const a of baisses) {
      const r = rangee(equipe, a);
      assert.match(r, />Baisser</, a);
      const cle = I.cleDeAncre(a)!;
      const max = Number(/<input id="champ-[^"]+" class="champ" type="number"[^>]* max="(\d+)"/.exec(r)?.[1]);
      assert.equal(max, Number(l.r[cle]!.effective) - 1, a);
      assert.equal(sensDuChangement(cle, l.r[cle]!.brute, String(max)), 'arret', a);
    }
    for (const a of ['annulations-adresses-par-jour', 'montant-par-remboursement', 'reponses-base-seules-par-jour']) assert.doesNotMatch(rangee(equipe, a), /<form/, a);
    assert.match(equipe, /vous pouvez en baisser certaines/);
  });

  it('plafond absent : « Pas encore fixée » et la phrase de ce qui manque ; « Au-delà » seulement avec une valeur', async () => {
    const admin = await rendre('admin', {});
    const r = rangee(admin, 'montant-par-remboursement');
    assert.match(r, /Pas encore fixée/);
    assert.doesNotMatch(r, /Au-delà/);
    assert.match(rangee(await rendre('admin', POSE), 'montant-par-remboursement'), /Au-delà/);
    assert.match(rangee(admin, 'reponses-base-par-tournee'), /repart à chaque tournée/);
    assert.doesNotMatch(rangee(admin, 'reponses-base-par-tournee'), /minuit/);
    assert.doesNotMatch(rangee(admin, 'depense-ia'), /Au-delà|Une fois atteinte/);
  });

  it('panneau « À confirmer » de Simon : l’effet de carteAction (effetSiConfirme), jamais une phrase fixe', async () => {
    const l = await lectures({});
    const admin = await rendre('admin', {});
    for (const a of ACTIONS_CARTES) {
      const c = carteAction(a, l.r, l.faits!);
      if (c.position === 'confirme') continue;
      const ancre = INVENTAIRE.find((e) => e.cle === CLE_ACTION[a])!.ancre;
      const p = new RegExp(`id="confirmer-${ancre}-confirme"[\\s\\S]*?data-effet="true">([^<]*)<`).exec(admin)?.[1];
      assert.equal(decoder(p ?? ''), typo(c.effetSiConfirme ?? c.effet.phrase), a);
    }
  });

  it('périmètre : rendu pour l’équipe seulement quand le service rembourse lui-même ; libellés et panneau sans « montant ferme »', async () => {
    assert.doesNotMatch(await rendre('equipe', {}), /data-r="fiches-remboursees"/);
    const auto = { ...POSE, envoi_manuel_actif: 'oui' };
    const equipe = await rendre('equipe', auto);
    assert.match(rangee(equipe, 'fiches-remboursees'), /Le service rembourse seulement/);
    const admin = await rendre('admin', auto);
    assert.match(rangee(admin, 'fiches-remboursees'), />Aussi les autres fiches</);
    assert.match(admin, /Fiches remboursées par le service\u00a0: ce qui change/);
  });

  it('arrêt des actions : sans action en Automatique, ni bouton ni promesse ; avec, le bouton et la phrase tirée des cartes', async () => {
    const sans = rangee(await rendre('equipe', {}), 'arret-des-actions');
    assert.doesNotMatch(sans, /<form/);
    assert.match(decoder(sans), /n’est en Automatique\u00a0: rien à arrêter\./);
    const avec = rangee(await rendre('equipe', POSE), 'arret-des-actions');
    assert.match(avec, /Arrêter les actions automatiques/);
    assert.match(decoder(avec), /Des actions en Automatique partent seules/);
    // La réponse tirée de la base a la porte du sujet Question produit, pas l'arrêt des actions : seule en Automatique, rien à arrêter ici.
    const base = rangee(await rendre('equipe', { ...POSE, geste_annulation: 'confirme', geste_adresse: 'coupe', geste_renvoi: 'coupe', geste_remboursement: 'confirme' }), 'arret-des-actions');
    assert.doesNotMatch(base, /<form/);
    assert.doesNotMatch(decoder(base), /partent seules|retenues/);
    assert.match(decoder(base), /ne dépend pas de cet arrêt/);
    // Et sa rangée vit parmi les réponses aux clientes, pas sous le groupe des actions que l'arrêt retient.
    const page = await rendre('equipe', POSE);
    assert.match(page, /Réponses aux clientes<\/p>(?:(?!rg-groupe-titre)[\s\S])*data-r="reponse-base"/);
    // Même groupe dans la tête « Part sans votre clic » quand elle part seule.
    const { partSeul } = I;
    const p = partSeul([], [{ action: 'reponse_base', libelle: 'Réponse tirée de ce que le service sait', ancre: 'reponse-base', code: 'auto' }]);
    assert.equal(p[0]?.groupe, 'Réponses aux clientes');
  });

  it('lot L3 : relance, réponse sur une réclamation et « Merci » seul, à deux positions ; automatique sous le panneau renforcé ; la tête ne compte que ce qui écrit vraiment', async () => {
    const TROIS = [['relance_cliente', 'relance-de-la-cliente'], ['reponse_reclamation_en_cours', 'reponse-sur-la-reclamation'], ['cloture_sur_remerciement', 'merci-seul']] as const;
    // Rangées parmi les réponses aux clientes, coupées par défaut, sans « (par défaut) » chez l'équipe ; chez Simon, le panneau d'« auto » exige sa case.
    const [absent, admin] = [await rendre('equipe', {}), await rendre('admin', {})];
    for (const [cle, ancre] of TROIS) {
      assert.match(absent, new RegExp(`Réponses aux clientes</p>(?:(?!rg-groupe-titre)[\\s\\S])*data-r="${ancre}"`), ancre);
      assert.doesNotMatch(rangee(absent, ancre), /<form|par défaut/, `${cle} coupée : rien à couper pour l'équipe`);
      const fAuto = formulaires(rangee(admin, ancre)).find((f) => champ(f, 'valeur') === 'auto')!;
      assert.match(fAuto, /<input type="checkbox" required="" name="panneau" value="oui"\/>/, cle);
      assert.ok(protege(cle, 'auto') && !protege(cle, 'coupe'), cle);
      assert.equal(sensDuChangement(cle, null, 'auto'), 'depart');
      assert.equal(sensDuChangement(cle, 'auto', 'coupe'), 'arret');
    }
    // Tout posé : l'équipe a son bouton « Couper » sur chacune des trois, jamais celui d'« auto ».
    const equipe = await rendre('equipe', POSE);
    for (const [, ancre] of TROIS) assert.deepEqual(formulaires(rangee(equipe, ancre)).map((f) => champ(f, 'valeur')), ['coupe'], ancre);
    // La tête compte la relance et la réponse sur une réclamation quand leurs portes sont ouvertes, jamais le « Merci » seul (il n'écrit à personne).
    // Conditions de la tête lues sans la liste « sans effet » (`[]`) ; avec elle (défaut), rien ne compte tant que le moteur ne lit pas ces réglages.
    const lus = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { effective: v }]));
    const part = (r: Record<string, string>) => I.reponsesSeules(lus(r), [], true, true).map((x) => x.ancre);
    const OUVERT = { mode_cron: 'envoi', envoi_actif: 'oui', echeances_actives: 'oui', relance_cliente: 'auto', reponse_reclamation_en_cours: 'auto', cloture_sur_remerciement: 'auto' };
    assert.deepEqual(part(OUVERT), ['relance-de-la-cliente', 'reponse-sur-la-reclamation']);
    assert.deepEqual(part({ ...OUVERT, echeances_actives: 'non' }), ['reponse-sur-la-reclamation'], 'la relance exige les échéances');
    assert.deepEqual(part({ ...OUVERT, envoi_actif: 'non' }), []);
    assert.deepEqual(part({ ...OUVERT, mode_cron: 'ombre' }), []);
    assert.deepEqual(part({ ...OUVERT, interrupteur_arret: 'oui' }), [], 'service en pause : rien ne part');
    assert.deepEqual(part({ ...OUVERT, relance_cliente: 'coupe', reponse_reclamation_en_cours: 'coupe' }), []);
    // Revue de l'intégration (constat 17) : sans texte de relance validé, porteRelance refuse l'envoi (relance_non_validee) ; la tête ne la compte pas.
    assert.deepEqual(I.reponsesSeules(lus(OUVERT), [], false, true).map((x) => x.ancre), ['reponse-sur-la-reclamation'], 'relance sans texte validé : non comptée');
    assert.deepEqual(I.reponsesSeules(lus(OUVERT), [], false, true).map((x) => x.ancre), ['reponse-sur-la-reclamation']);
    // Même règle pour la réponse sur une réclamation : sans le texte de T66 validé, porteT66 refuse l'envoi (reponse_reclamation_non_validee) ; un texte de relance validé n'y change rien.
    assert.deepEqual(I.reponsesSeules(lus(OUVERT), []).map((x) => x.ancre), [], 'rien de validé : ni la relance ni la réponse sur une réclamation');
    assert.deepEqual(I.reponsesSeules(lus(OUVERT), [], true, false).map((x) => x.ancre), ['relance-de-la-cliente'], 'relance validée, T66 non validée : la réponse sur une réclamation n\'est pas comptée');
    // Lot L5 : la relance et le « Merci » seul sont lus par le moteur. Lot V4 : la réponse sur une réclamation n'est plus retenue par une règle « texte à valider »
    // (MESSAGES_OMBRE_SEULE retiré, H13) : elle est lue (jobs/passage.ts, porteT66), part seule sous sa position et compte dans la tête, comme la relance.
    // Aucun réglage « non lu » (REGLAGES_SANS_EFFET vide) : aucune rangée ne dit « Sans effet pour l’instant ».
    // Voie C : `redaction_ombre_active` absent = ouverte en ombre (arbitrage 4 de Simon) ; la rangée de Simon le dit, jamais « coupé » ; posée à `non`, l'inverse.
    const rangeeC = (html: string) => { const i = html.indexOf('data-r="redaction-en-essai"'); return decoder(html.slice(i, html.indexOf('data-r="', i + 10))); };
    const [absente, coupee] = [rangeeC(await rendre('admin', {})), rangeeC(await rendre('admin', { redaction_ombre_active: 'non' }))];
    assert.match(absente, /rg-seg-courant" aria-current="true">Ouvert</);
    assert.match(absente, /Ouvert<\/span><span class="caption secondaire">\(par défaut\)/);
    assert.match(coupee, /rg-seg-courant" aria-current="true">Coupé</);
    // Voie C : `redaction_envoi` envoie depuis le 2026-12-20 (jobs/passage.ts) ; la tête compte ces réponses parmi ce qui part sans clic.
    assert.deepEqual(I.REGLAGES_SANS_EFFET, ['recours_envoi']);
    assert.deepEqual(I.reponsesSeules(lus({ mode_cron: 'envoi', envoi_actif: 'oui', redaction_envoi: 'envoi' })).map((x) => x.quoi), ['les réponses écrites par l’IA']);
    assert.deepEqual(I.reponsesSeules(lus({ mode_cron: 'envoi', envoi_actif: 'oui', redaction_envoi: 'ombre' })), []);
    assert.deepEqual(I.reponsesSeules(lus(OUVERT), undefined, true, true).map((x) => x.ancre), ['relance-de-la-cliente', 'reponse-sur-la-reclamation']);
    const tete = /<header[\s\S]*?<\/header>/.exec(equipe)![0];
    assert.match(tete, /relance-de-la-cliente/);
    assert.match(tete, /reponse-sur-la-reclamation/);
    // Même page sans texte de relance validé : la tête ne la compte plus, la rangée perd son trait « part seule » ; la réponse sur une réclamation reste comptée.
    const sansTexte = rendreLectures({ ...(await lectures(POSE)), relanceValidee: false }, 'equipe');
    const sansT66 = rendreLectures({ ...(await lectures(POSE)), reclamationValidee: false }, 'equipe');
    assert.doesNotMatch(/<header[\s\S]*?<\/header>/.exec(sansT66)![0], /reponse-sur-la-reclamation/, 'texte de T66 non validé : la tête ne la compte pas');
    assert.match(/<header[\s\S]*?<\/header>/.exec(sansT66)![0], /relance-de-la-cliente/);
    assert.ok(!sansT66.includes('class="rg-rangee rg-filet" id="r-reponse-sur-la-reclamation"'), 'ni trait d’encre sans le texte');
    assert.doesNotMatch(/<header[\s\S]*?<\/header>/.exec(sansTexte)![0], /relance-de-la-cliente/);
    assert.match(/<header[\s\S]*?<\/header>/.exec(sansTexte)![0], /reponse-sur-la-reclamation/);
    for (const [, ancre] of TROIS) {
      const fAuto = formulaires(rangee(admin, ancre)).find((f) => champ(f, 'valeur') === 'auto')!;
      assert.doesNotMatch(decoder(rangee(equipe, ancre)), /Sans effet pour l’instant|Une fois ouverte/, ancre);
      assert.doesNotMatch(decoder(fAuto), /Sans effet pour l’instant|Une fois ouverte/, ancre);
    }
    assert.ok(equipe.includes('class="rg-rangee rg-filet" id="r-reponse-sur-la-reclamation" data-r="reponse-sur-la-reclamation"'), 'trait d’encre : part réellement seule');
    assert.match(decoder(rangee(equipe, 'relance-de-la-cliente')), /son texte validé/);
    // Constat 15 : le délai renvoie au réglage qui envoie la relance, jamais « aucune relance n'est envoyée » (faux depuis la vague 2).
    const delai = decoder(rangee(await rendre('equipe', {}), 'relance'));
    assert.match(delai, /La relance elle-même est le réglage «\sRelance unique de la cliente\s», coupée tant que Simon ne l’ouvre pas\./);
    assert.doesNotMatch(delai, /aucune relance n’est envoyée/);
    // Fin de l'attente : l'équipe rend la demande à l'équipe (arrêt), Simon seul la laisse se terminer seule.
    assert.deepEqual(formulaires(rangee(await rendre('equipe', {}), 'sans-reponse')).map((f) => champ(f, 'valeur')), ['equipe']);
    assert.deepEqual(formulaires(rangee(await rendre('equipe', { fin_attente_sans_reponse: 'equipe' }), 'sans-reponse')), []);
    assert.equal(sensDuChangement('fin_attente_sans_reponse', null, 'clore'), 'depart');
  });

  it('lot A2 : réponses de Futurlog, chez Simon seul ; vide par défaut (chaque réponse va à l’équipe) ; posées, le nombre de phrases ; formulaire à panneau', async () => {
    const ANCRES = ['formules-futurlog-recue', 'formules-futurlog-resolue', 'separateur-futurlog'];
    const [equipe, absent, pose] = [await rendre('equipe', POSE), await rendre('admin', {}), await rendre('admin', POSE)];
    for (const a of ANCRES) {
      assert.ok(!equipe.includes(`data-r="${a}"`), `${a} : l'équipe ne voit pas la rangée`);
      assert.match(decoder(rangee(absent, a)), /Vide/, a);
      const [f] = formulaires(rangee(absent, a));
      assert.match(f!, /<input type="checkbox" required="" name="panneau" value="oui"\/>/, a);
      assert.ok(protege(cleDeAncre(a)!, '') && protege(cleDeAncre(a)!, 'x'), a);
    }
    assert.match(decoder(rangee(absent, 'formules-futurlog-resolue')), /chaque réponse de Futurlog va à l’équipe/);
    assert.match(decoder(rangee(pose, 'formules-futurlog-resolue')), /2 phrases/);
    assert.match(decoder(rangee(pose, 'formules-futurlog-recue')), /1 phrase/);
    assert.match(decoder(rangee(pose, 'separateur-futurlog')), /Posé/);
    assert.match(decoder(rangee(await rendre('admin', ILLISIBLE), 'formules-futurlog-resolue')), /illisible|lire/i);
  });

  it('lot B : colis livré pendant une réclamation, parmi les réponses ; « La demande vous revient » par défaut ; levée seule chez Simon sous panneau ; l’équipe la rend', async () => {
    const a = 'colis-livre-reclamation';
    const [equipe, admin, leve] = [await rendre('equipe', {}), await rendre('admin', {}), await rendre('equipe', { suivi_reclamation_livre: 'lever' })];
    assert.match(equipe, new RegExp(`Réponses aux clientes</p>(?:(?!rg-groupe-titre)[\\s\\S])*data-r="${a}"`));
    assert.match(decoder(rangee(equipe, a)), /La demande vous revient/);
    assert.match(decoder(rangee(equipe, a)), /cliquer «\sRéclamation réglée\s»/);
    assert.deepEqual(formulaires(rangee(equipe, a)), [], 'déjà à l’équipe : rien à poser');
    const fLever = formulaires(rangee(admin, a)).find((f) => champ(f, 'valeur') === 'lever')!;
    assert.match(fLever, /<input type="checkbox" required="" name="panneau" value="oui"\/>/);
    assert.match(decoder(fLever), /Aucun e-mail ne part, rien n’est écrit chez Futurlog/);
    assert.ok(protege('suivi_reclamation_livre', 'lever') && !protege('suivi_reclamation_livre', 'equipe'));
    assert.equal(sensDuChangement('suivi_reclamation_livre', null, 'lever'), 'depart');
    assert.equal(sensDuChangement('suivi_reclamation_livre', 'lever', 'equipe'), 'arret');
    assert.match(decoder(rangee(leve, a)), /La réclamation se lève seule/);
    assert.deepEqual(formulaires(rangee(leve, a)).map((f) => champ(f, 'valeur')), ['equipe']);
    assert.doesNotMatch(decoder(rangee(leve, a)), /Sans effet pour l’instant/, 'lu par le passage');
  });

  it('tête : légende du trait seulement s’il y a un trait ; aucune phrase « vos réponses » en tête, elle vit dans « Vos envois »', async () => {
    const [vide, pose] = [await rendre('equipe', {}), await rendre('equipe', POSE)];
    assert.doesNotMatch(vide, /rg-legende/);
    assert.match(pose, /rg-legende/);
    const tete = (h: string) => /<header[\s\S]*?<\/header>/.exec(h)![0];
    for (const h of [vide, pose]) assert.doesNotMatch(decoder(tete(h)), /Vos réponses/);
    const l = await lectures(POSE);
    assert.equal(decoder(/data-vos-reponses="true">([^<]*)</.exec(rangee(pose, 'vos-envois'))?.[1] ?? ''), typo(l.etat.vosReponses!));
  });

  it('sujets : une phrase sous chaque sujet, celle de phraseSujet pour son état ; actions : « J’observe » et la raison d’un automatique retenu', async () => {
    const { phraseSujet } = await import('./etat-service.ts');
    for (const jeu of [{}, POSE]) {
      const [l, equipe] = [await lectures(jeu), await rendre('equipe', jeu)];
      for (const s of l.etat.sujets) {
        const ancre = INVENTAIRE.find((e) => e.cle === `mode_${s.flux}`)!.ancre;
        assert.ok(decoder(rangee(equipe, ancre)).includes(typo(phraseSujet(s.flux, s.etat))), s.flux);
      }
    }
    assert.equal(I.familleEffet('ombre').mot, 'J’observe');
    assert.match(I.familleEffet('auto_sans_plafond').mot, /^Automatique, retenu : /);
    assert.match(I.familleEffet('clic_impossible').mot, /^À confirmer, bloqué : /);
    // Réponse tirée de la base : retenue par la porte du sujet Question produit (mode effectif, pause), jamais par « actions arrêtées ».
    for (const [jeu, raison, sujet] of [
      [{ ...POSE, mode_question_produit: 'brouillon' }, 'Question produit ne répond pas seule', /Je prépare|J’observe/],
      [{ ...POSE, mode_cron: 'ombre' }, 'Question produit ne répond pas seule', /J’observe/],
      [{ ...POSE, disjoncteur_question_produit: 'ouvert', disjoncteur_gestes: 'ouvert' }, 'Question produit en pause', /pause/i],
    ] as const) {
      const html = await rendre('equipe', jeu);
      assert.match(decoder(rangee(html, 'reponse-base')), new RegExp(`Automatique, retenu[ \u00a0]: ${raison}`), raison);
      assert.match(decoder(rangee(html, INVENTAIRE.find((e) => e.cle === 'mode_question_produit')!.ancre)), sujet, `sujet visible : ${raison}`);
    }
    assert.match(rangee(await rendre('equipe', { renvoi_apres_perte: 'non' }), 'renvoi-apres-perte'), />Coupé</);
  });

  it('R10b : le manque prouvé par les lignes est une carte d’administration, coupée par défaut, qui nomme la question 19 dans ses deux états', async () => {
    const ancre = INVENTAIRE.find((e) => e.cle === 'manque_prouve_par_lignes')!.ancre;
    const coupee = decoder(rangee(await rendre('admin', {}), ancre));
    const ouverte = decoder(rangee(await rendre('admin', { manque_prouve_par_lignes: 'oui' }), ancre));
    assert.match(coupee, />Coupé</);
    assert.match(ouverte, />Ouvert</);
    for (const html of [coupee, ouverte]) assert.match(html, /question 19/);
    assert.ok(!decoder(await rendre('equipe', {})).includes(ancre), 'l’équipe ne voit pas cette carte');
  });

  it('V2 : le renvoi sur manque prouvé est une carte d’administration, coupée par défaut, qui dit ce qui part seul et ce qui le retient, dans ses deux états', async () => {
    const ancre = INVENTAIRE.find((e) => e.cle === 'renvoi_sur_manque_lignes')!.ancre;
    const coupee = decoder(rangee(await rendre('admin', {}), ancre));
    const ouverte = decoder(rangee(await rendre('admin', { renvoi_sur_manque_lignes: 'oui' }), ancre));
    assert.match(coupee, />Coupé</);
    assert.match(ouverte, />Ouvert</);
    for (const html of [coupee, ouverte]) assert.match(html, /sans photo/);
    assert.match(ouverte, /plafonds/);
    assert.ok(!decoder(await rendre('equipe', {})).includes(ancre), 'l’équipe ne voit pas cette carte');
  });

  it('V4 : le choix de l’IA et les brouillons de la marque, deux cartes ; Simon ouvre sous panneau, l’équipe seulement coupe ; la tête compte ce qui part seul', async () => {
    const [ia, br] = ['moteur_envoi', 'brouillons_ouverts'].map((k) => INVENTAIRE.find((e) => e.cle === k)!.ancre) as [string, string];
    const OUVERT = { mode_cron: 'envoi', envoi_actif: 'oui', mode_flux_1: 'envoi', mode_question_produit: 'envoi', moteur_actif: 'oui', moteur_envoi: 'envoi', brouillons_ouverts: 'T19,T20' };
    // Défauts : choix de l'IA en ombre ; brouillons de la marque tous ouverts (Simon, 2026-11-22 : clé absente = T19 à T22 ouverts). L'équipe voit les deux
    // cartes : rien à couper pour le choix de l'IA ; les brouillons ouverts par défaut, elle peut les couper.
    const [adminAbsent, equipeAbsent, adminOuvert, equipeOuvert] = [await rendre('admin', {}), await rendre('equipe', {}), await rendre('admin', OUVERT), await rendre('equipe', OUVERT)];
    assert.match(decoder(rangee(adminAbsent, ia)), /J’observe/);
    assert.match(decoder(rangee(adminAbsent, br)), /T19, T20, T21, T22 ouverts/);
    assert.match(decoder(rangee(adminOuvert, ia)), /Il répond seul/);
    assert.match(decoder(rangee(adminOuvert, br)), /T19, T20 ouverts/);
    assert.ok(!formulaires(rangee(equipeAbsent, ia)).some((f) => champ(f, 'valeur') === 'ombre'), 'ombre déjà posée : rien à couper');
    assert.ok(formulaires(rangee(equipeAbsent, br)).some((f) => champ(f, 'a') === br && champ(f, 'valeur') === ''), 'ouverts par défaut : l’équipe peut les couper');
    assert.match(decoder(rangee(await rendre('admin', { brouillons_ouverts: '' }), br)), /Tous fermés/);
    // Ouvert : l'équipe n'a que l'arrêt (valeur « ombre » ; liste vide), jamais un champ libre.
    assert.ok(formulaires(rangee(equipeOuvert, ia)).some((f) => champ(f, 'a') === ia && champ(f, 'valeur') === 'ombre'));
    assert.ok(formulaires(rangee(equipeOuvert, br)).some((f) => champ(f, 'a') === br && champ(f, 'valeur') === ''));
    assert.doesNotMatch(rangee(equipeOuvert, br), /name="panneau"|<input id="champ-/);
    // Simon : passer à « il répond seul » exige le panneau ; saisir des codes aussi (la case est dans la même carte).
    const [fEnvoi] = formulaires(rangee(adminAbsent, ia)).filter((f) => champ(f, 'valeur') === 'envoi');
    assert.match(fEnvoi!, /<input type="checkbox" required="" name="panneau" value="oui"\/>/);
    const [fCodes] = formulaires(rangee(adminAbsent, br));
    assert.match(fCodes!, /<input type="checkbox" required="" name="panneau" value="oui"\/>/);
    assert.match(decoder(fCodes!), /T19, T20, T21 ou T22/);
    // Une seule carte nomme l'effet : la tête compte les deux quand le service est ouvert, aucune quand le moteur est coupé ou les envois du service ne le sont pas.
    const lus = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { effective: v }]));
    const part = (r: Record<string, string>) => I.reponsesSeules(lus(r), undefined, true, true).map((x) => x.ancre);
    assert.deepEqual(part(OUVERT).filter((a) => [ia, br].includes(a)), [ia, br]);
    assert.deepEqual(part({ ...OUVERT, moteur_actif: 'non' }).filter((a) => a === ia), []);
    assert.deepEqual(part({ ...OUVERT, envoi_actif: 'non' }).filter((a) => [ia, br].includes(a)), []);
    assert.deepEqual(part({ ...OUVERT, brouillons_ouverts: '' }).filter((a) => a === br), []);
    // Revue de la vague 3 : brouillons ouverts mais flux en ombre (défaut du mode de chaque flux) : rien ne part seul, la tête ne compte pas la rangée ; T19 et T20 sont du flux 1.
    const SOLO = { ...OUVERT, brouillons_ouverts: 'T19' };
    assert.deepEqual(part({ ...SOLO, mode_flux_1: 'ombre' }).filter((a) => a === br), [], 'T19 est du flux 1, en ombre : ne part pas');
    assert.deepEqual(part({ ...SOLO, mode_flux_1: 'brouillon' }).filter((a) => a === br), [], 'flux 1 en brouillon : un brouillon Gmail, pas un envoi');
    assert.deepEqual(part({ ...SOLO, mode_flux_1: undefined as never }).filter((a) => a === br), [], 'mode du flux absent : ombre');
    assert.deepEqual(part({ ...SOLO, brouillons_ouverts: 'T21', mode_flux_1: 'ombre' }).filter((a) => a === br), [br], 'T21 est du flux question_produit, ouvert');
    assert.doesNotMatch(decoder(rangee(await rendre('equipe', { ...SOLO, mode_flux_1: 'ombre' }), br)), /etat-envoi/, 'pas de trait d’encre : rien ne part sans votre clic');
    // L'équipe lit le nom des réponses types ouvertes, jamais un code ; Simon lit les codes qu'il a saisis.
    const nomsEquipe = decoder(rangee(equipeOuvert, br));
    assert.match(nomsEquipe, /Colis en acheminement\s?:\s?délai de livraison, Frais de douane hors Union européenne ouverts/);
    assert.doesNotMatch(nomsEquipe, /\bT19\b|\bT20\b/);
    assert.equal(trouverMotsInterdits(nomsEquipe).length, 0, JSON.stringify(trouverMotsInterdits(nomsEquipe)));
  });

  // Revue de la vague 3 : un réglage ouvert dont une dépendance est fermée le dit (« Sans effet ») au lieu d'affirmer un effet qui n'a pas lieu.
  it('V4 : « Sans effet » quand la mesure du choix de l’IA est coupée (moteur) ou quand le renvoi sur manque prouvé n’a pas ses conditions ; rien à dire quand tout est ouvert ou le réglage fermé', async () => {
    const [ia, rm] = ['moteur_envoi', 'renvoi_sur_manque_lignes'].map((k) => INVENTAIRE.find((e) => e.cle === k)!.ancre) as [string, string];
    const texte = async (jeu: Record<string, string>, ancre: string) => decoder(rangee(await rendre('admin', jeu), ancre));
    const SANS_MOTEUR = /Sans effet\s?:\s?l’IA ne choisit aucune réponse tant que Simon/;
    assert.match(await texte({ moteur_envoi: 'envoi' }, ia), SANS_MOTEUR);
    assert.match(await texte({ moteur_envoi: 'envoi', moteur_actif: 'non' }, ia), SANS_MOTEUR);
    assert.doesNotMatch(await texte({ moteur_envoi: 'envoi', moteur_actif: 'oui' }, ia), SANS_MOTEUR);
    // Par défaut (ombre, moteur coupé) : la rangée dit « Sans effet » et n'affirme plus que « l'IA choisit » et que son choix est mesuré.
    const defaut = await texte({}, ia);
    assert.match(defaut, SANS_MOTEUR);
    assert.doesNotMatch(defaut, /L’IA choisit parmi vos réponses types/);
    assert.match(await texte({ moteur_actif: 'oui' }, ia), /L’IA choisit parmi vos réponses types, mais le service ne l’envoie jamais/, 'moteur ouvert : la phrase de l’ombre');
    const OUVERT = { renvoi_sur_manque_lignes: 'oui', geste_renvoi: 'confirme', manque_prouve_par_lignes: 'oui', renvois_max_par_jour: '2', renvois_valeur_max_jour_centimes: '5000', renvois_max_par_demandeur_90_jours: '1' };
    assert.doesNotMatch(await texte(OUVERT, rm), /data-sans-effet/);
    assert.match(await texte({ ...OUVERT, geste_renvoi: 'coupe' }, rm), /Sans effet\s?:\s?«\s?Renvoi d’un produit\s?» est coupé/);
    assert.match(await texte({ ...OUVERT, manque_prouve_par_lignes: 'non' }, rm), /Sans effet\s?:\s?l’article manquant n’est pas prouvé/);
    for (const k of ['renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours']) {
      assert.match(await texte({ ...OUVERT, [k]: 'aucun' }, rm), /Sans effet\s?:\s?les trois plafonds du renvoi ne sont pas tous posés/, k);
    }
    assert.doesNotMatch(await texte({ ...OUVERT, renvoi_sur_manque_lignes: 'non', geste_renvoi: 'coupe' }, rm), /data-sans-effet/, 'réglage fermé : rien à dire');
  });

  it('lecture en échec : un cadre d’état vide et « Réessayer » en bouton secondaire', async () => {
    const html = rendreLectures({ ...(await lectures({})), r: null }, 'equipe');
    assert.match(html, /<div class="etat-vide"><p>[^<]+<\/p><a class="bouton bouton-secondaire" href="\/reglages">Réessayer<\/a><\/div>/);
  });

  // L5-NAVIGATEUR-EQUIPE : mesuré à 375 px puis à 1 280 px dans un navigateur, `.rg-champ .champ { height: 40px }` écrasait `rows={4}` : le champ des phrases
  // de Futurlog (une par ligne, 10 au plus) et celui des adresses de l'équipe ne montraient qu'une ligne et demie. Une règle plus précise rend la hauteur au champ.
  it('un champ de plusieurs lignes d’une rangée garde sa hauteur de saisie (règle plus précise que la hauteur d’un champ d’une ligne)', () => {
    const css = readFileSync(new URL('../app/(app)/reglages/reglages.css', import.meta.url), 'utf8');
    const regle = css.match(/\.rg-champ textarea\.champ\s*\{([^}]*)\}/);
    assert.ok(regle !== null, 'règle `.rg-champ textarea.champ` absente de reglages.css');
    assert.match(regle[1]!, /height:\s*auto/);
    assert.match(regle[1]!, /min-height:\s*120px/);
    for (const f of ['rangees.tsx', 'formulaire-phrases.tsx']) {
      const source = readFileSync(new URL(`../app/(app)/reglages/${f}`, import.meta.url), 'utf8');
      for (const m of source.matchAll(/<textarea[^>]*className="([^"]*)"/g)) assert.match(m[1]!, /(^| )champ( |$)/, `${f} : un textarea hors de la classe champ`);
    }
  });
});

// Simon, 2026-11-23 : relevé du portail MyFuturLog actif par défaut ; seul « non » coupe, une valeur illisible coupe aussi (store/reglages.ts valeurEffective).
describe('portail MyFuturLog : état rendu sur la page', () => {
  it('absent : « Ouvert (par défaut) », le geste propose de couper ; « non » et illisible : « Coupé », le geste propose d’ouvrir', async () => {
    const texte = async (v: Record<string, string>) => decoder(rangee(await rendre('admin', v), 'portail-myfuturlog')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const absent = await texte({});
    assert.match(absent, /Ouvert \(par défaut\)/);
    assert.match(absent, /Oui, couper/);
    for (const v of ['non', 'zzz']) {
      const t = await texte({ portail_futurlog_actif: v });
      assert.doesNotMatch(t, /Ouvert \(par défaut\)/, v);
      assert.match(t, /Oui, ouvrir/, v);
    }
  });
});
