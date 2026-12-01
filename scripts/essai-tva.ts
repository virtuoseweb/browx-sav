// FACTURE-1201 (décision n° 20 de Simon, 2026-12-01) : premier essai réel de l'ajout du n° de TVA (orderUpdate, attribut `vat_number`) sur UNE commande de la
// boutique de développement, à lancer par Simon seul. Ce script ne se lance jamais depuis un test ni un agent : il écrit dans Shopify.
//   node --env-file=.env scripts/essai-tva.ts --commande '#20073' --tva FR32123456789 --accord-simon
// Sans `--accord-simon`, il refuse AVANT tout import qui lit l'environnement (jamais de connexion, jamais de jeton). Il relit la commande avant et après,
// n'écrit que l'attribut `vat_number` (les autres attributs sont fusionnés, jamais effacés), et n'imprime que des codes et des booléens : ni le n° de TVA,
// ni l'adresse, ni le nom d'une cliente. Poser la preuve `preuve_orderupdate_tva` reste le geste de Simon sur l'écran Réglages, après avoir lu le résultat.
import { extraireTva, tvaCanonique } from '../core/tva.ts';

export interface ArgumentsEssaiTva { commande: string; tva: string }
export type RefusEssaiTva = 'accord_simon_manquant' | 'commande_invalide' | 'tva_invalide' | 'argument_inconnu' | 'argument_manquant';

// Pure : aucun accès à l'environnement, à la base ni au réseau.
export function lireArguments(argv: readonly string[]): { ok: true; arguments: ArgumentsEssaiTva } | { ok: false; refus: RefusEssaiTva } {
  let commande: string | null = null;
  let tva: string | null = null;
  let accord = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === '--accord-simon') accord = true;
    else if (a === '--commande' || a === '--tva') {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) return { ok: false, refus: 'argument_manquant' };
      if (a === '--commande') commande = v; else tva = v;
      i += 1;
    } else return { ok: false, refus: 'argument_inconnu' };
  }
  if (!accord) return { ok: false, refus: 'accord_simon_manquant' };
  if (commande === null || !/^#\d{4,7}$/.test(commande)) return { ok: false, refus: 'commande_invalide' };
  if (tva === null) return { ok: false, refus: 'argument_manquant' };
  const x = extraireTva(tva);
  if (!x.ok || tvaCanonique(tva) !== x.valeur) return { ok: false, refus: 'tva_invalide' };
  return { ok: true, arguments: { commande, tva: x.valeur } };
}

async function main(): Promise<number> {
  const lu = lireArguments(process.argv.slice(2));
  if (!lu.ok) {
    console.log(`refus=${lu.refus}`);
    return 2;
  }
  // Imports dynamiques : rien de ce qui suit ne se charge sans l'accord et des arguments valides.
  const { obtenirJeton } = await import('../connectors/shopify.ts');
  const { lireCommandeGeste, poserTva, tvaPresente } = await import('../connectors/shopify-ecriture.ts');
  const e = process.env;
  const manquantes = ['SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION'].filter((k) => (e[k] ?? '') === '');
  if (manquantes.length > 0) {
    console.log(`refus=environnement_incomplet manquantes=${manquantes.length}`);
    return 2;
  }
  const config = { handle: e.SHOPIFY_STORE_HANDLE!, clientId: e.SHOPIFY_CLIENT_ID!, clientSecret: e.SHOPIFY_CLIENT_SECRET!, version: e.SHOPIFY_API_VERSION! };
  const { commande, tva } = lu.arguments;
  try {
    const jeton = (await obtenirJeton(config)).jeton;
    const avant = await lireCommandeGeste(config, jeton, commande);
    if (avant === null) { console.log('avant=commande_introuvable'); return 3; }
    const presente = tvaPresente(avant.attributs);
    const identique = presente !== null && tvaCanonique(presente) === tva;
    console.log(`avant: annulee=${avant.annulee} tva_presente=${presente !== null} identique=${identique} attributs=${avant.attributs.length}`);
    if (avant.annulee) { console.log('refus=commande_annulee'); return 3; }
    if (presente !== null && !identique) { console.log('refus=tva_differente'); return 3; }
    if (!identique) {
      const issue = await poserTva(config, jeton, { orderId: avant.id, attributs: avant.attributs, valeur: tva });
      console.log(`ecriture=${issue.issue}${issue.issue === 'ok' ? '' : ` code=${issue.code}`}`);
    } else console.log('ecriture=aucune (deja_identique)');
    const apres = await lireCommandeGeste(config, jeton, commande);
    if (apres === null) { console.log('apres=commande_introuvable'); return 4; }
    const v = tvaPresente(apres.attributs);
    const bon = v !== null && tvaCanonique(v) === tva;
    const conserves = avant.attributs.every((a) => a.key === 'vat_number' || apres.attributs.some((b) => b.key === a.key && b.value === a.value));
    console.log(`apres: tva_presente=${v !== null} identique=${bon} autres_attributs_conserves=${conserves} attributs=${apres.attributs.length}`);
    return bon && conserves ? 0 : 4;
  } catch (err) {
    console.log(`echec=${err instanceof Error ? err.name : 'inconnu'}`);
    return 5;
  }
}

if (import.meta.main) process.exitCode = await main();
