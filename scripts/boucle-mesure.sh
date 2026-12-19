#!/usr/bin/env bash
# Un tour de la boucle de mesure (BOUCLE-MESURE-1219, Brow.X, 2026-12-19 : « lit ses résultats en prod, rejoue les mêmes scénarios après avoir corrigé »).
# Rejoue sur une base JETABLE (jamais la production : jobs/ombre-humain.ts refuse le rejeu complet sans la marque de base jetable) les conversations
# réelles de la boîte, les fait comparer aux vraies réponses de l'équipe par le juge, puis imprime le bilan en cinq cases et les étapes qui ont changé.
#   BRANCHE_URL=<base jetable> scripts/boucle-mesure.sh <etiquette> [<etiquette de référence>]
# Sans référence : les 50 conversations les plus récentes de 8 jours. Avec référence : les MÊMES conversations, celles que la référence n'a pas réussies.
# Lecture seule dehors (Gmail, Shopify, Futurlog), aucun envoi. Coût : environ 1 $ et 30 minutes par tour.
set -euo pipefail
et="${1:?etiquette requise}"; ref="${2:-}"
: "${BRANCHE_URL:?BRANCHE_URL requise (base jetable)}"
cd "$(dirname "$0")/.."
# Garde avant la purge des gestes simulés : jamais la base de .env (production).
prod="$(grep -E '^DATABASE_URL=' .env 2>/dev/null | head -1 | cut -d= -f2- | tr -d '"' || true)"
[ -z "$prod" ] || [ "$BRANCHE_URL" != "$prod" ] || { echo "refus : BRANCHE_URL est la base de production" >&2; exit 2; }
export DATABASE_URL="$BRANCHE_URL"
node -e "import('postgres').then(async ({default:p})=>{const c=p(process.env.DATABASE_URL,{max:1});const r=await c\`delete from gestes where simule returning id\`;console.log('gestes simulés purgés', r.length);await c.end()})"
node jobs/ombre-humain.ts --rejeu-complet --etiquette "$et" --max 50 --depuis-jours 8 ${ref:+--seulement-non-verts-de "$ref"}
sortie="${TMPDIR:-/tmp}/juge-$et.md"
node scripts/juge-concordance.ts --sortie "$sortie" --max 100 --ecrire --etiquette "$et"
node scripts/bilan-mesure.ts ${ref:+"$ref"} "$et"
