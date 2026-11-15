// Évaluation du classifieur de sous-catégorie sur le jeu synthétique (eval/sous-categorie-jeu.ts), contre le vrai modèle.
// `node --env-file=.env eval/sous-categorie-run.ts` : ANTHROPIC_API_KEY requise ; DATABASE_URL présente : l'usage est écrit dans appels_ia
// (usage `evaluation`, une ligne). Affiche l'exactitude, les écarts (identifiant synthétique, attendu, obtenu) et les jetons ; aucun texte.
// Lancé par l'orchestrateur seulement, jamais par les tests.
import type { UsageClassifieur } from '../core/classifieurs.ts';
import type { ClientEnquete } from '../core/enquete.ts';
import { MODELE_SOUS_CATEGORIE, classerSousCategorie } from '../core/sous-categorie.ts';
import { JEU_SOUS_CATEGORIE } from './sous-categorie-jeu.ts';

export interface BilanEvaluation {
  total: number;
  justes: number;
  ecarts: { id: string; attendu: string; obtenu: string }[];
  usage: UsageClassifieur;
}

export async function evaluer(client: ClientEnquete): Promise<BilanEvaluation> {
  const usage: UsageClassifieur = { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
  const bilan: BilanEvaluation = { total: 0, justes: 0, ecarts: [], usage };
  for (const c of JEU_SOUS_CATEGORIE) {
    const r = await classerSousCategorie(client, { objet: c.objet, texte: c.texte });
    bilan.total++;
    usage.inputTokens += r.usage.inputTokens;
    usage.outputTokens += r.usage.outputTokens;
    usage.cacheCreationTokens += r.usage.cacheCreationTokens;
    usage.cacheReadTokens += r.usage.cacheReadTokens;
    const obtenu = r.ok ? r.sousCategorie : `echec_${r.motif}`;
    if (obtenu === c.attendu) bilan.justes++;
    else bilan.ecarts.push({ id: c.id, attendu: c.attendu, obtenu });
  }
  return bilan;
}

async function main(): Promise<number> {
  const cle = process.env.ANTHROPIC_API_KEY ?? '';
  if (cle === '') {
    console.error('ANTHROPIC_API_KEY absente');
    return 2;
  }
  const client = (await import('./classify-run.ts')).createClient(cle) as unknown as ClientEnquete;
  const bilan = await evaluer(client);
  console.log(`justes ${bilan.justes} / ${bilan.total}`);
  for (const e of bilan.ecarts) console.log(`écart ${e.id} : attendu ${e.attendu}, obtenu ${e.obtenu}`);
  console.log(`jetons ${JSON.stringify(bilan.usage)}`);
  const url = process.env.DATABASE_URL ?? '';
  if (url !== '') {
    const { ouvrir } = await import('../store/db.ts');
    const { enregistrerAppel } = await import('../store/appels-ia.ts');
    const base = ouvrir(url);
    try {
      await enregistrerAppel(base.db, { usage: 'evaluation', modele: MODELE_SOUS_CATEGORIE, jetons: bilan.usage });
    } finally {
      await base.fermer();
    }
  }
  return 0;
}

if (import.meta.main) {
  main().then((code) => { process.exitCode = code; }, () => { console.error('échec'); process.exitCode = 1; });
}
