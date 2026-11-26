#!/usr/bin/env bash
# Démonstration client en une commande (docs/demo-client.md §3.1) : ./start-demo.sh
#   PORT_DEMO=3210 (défaut)   port de `next start` ; 3190 à 3192 refusés (réservés)
#   DEMO_SANS_NAVIGATEUR=1    n'ouvre pas le navigateur
# Vérifie Node, la PRÉSENCE de application/.env.local (jamais lu, jamais affiché), les dépendances (npm ci au besoin), construit si le build manque ou
# date d'avant le dernier commit, puis lance `next start` avec DEMO_PERIMETRE=oui (étiquettes de périmètre, lib/perimetre.ts) et AUTH_TRUST_HOST=true.
# Ne lance aucun passage, rejeu ni tâche de fond : aucun crédit d'IA n'est dépensé au démarrage. Ctrl+C arrête le serveur.
# Codes de sortie : 0 arrêt normal, 1 prérequis manquant, 2 usage (port), 3 échec de la construction ou du démarrage.
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$RACINE/application"
PORT="${PORT_DEMO:-3210}"

echec() { printf '%s\n' "$2" >&2; exit "$1"; }

# Port : un entier valide, hors des ports réservés aux autres services du poste.
case "$PORT" in
  ''|*[!0-9]*) echec 2 "PORT_DEMO doit être un nombre (reçu : « $PORT »)." ;;
esac
if [ "$PORT" -lt 1024 ] || [ "$PORT" -gt 65535 ] || { [ "$PORT" -ge 3190 ] && [ "$PORT" -le 3192 ]; }; then
  echec 2 "Port $PORT refusé : choisir un port de 1024 à 65535, hors 3190 à 3192."
fi

# Node : la version attendue par application/package.json (24 ou plus).
command -v node >/dev/null 2>&1 || echec 1 "Node est introuvable : installer Node 24 ou plus, puis relancer."
MAJEUR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$MAJEUR" -ge 24 ] || echec 1 "Node $MAJEUR détecté : il faut Node 24 ou plus."

# Réglages de l'application : présence seulement, le contenu n'est ni lu ni affiché.
[ -f "$APP/.env.local" ] || echec 1 "application/.env.local est absent : le créer d'après application/.env.example (les valeurs viennent de Simon), puis relancer."

# Dépendances.
if [ ! -x "$APP/node_modules/.bin/next" ]; then
  echo "Installation des dépendances (npm ci dans application/)…"
  (cd "$APP" && npm ci) || echec 3 "npm ci a échoué."
fi

export DEMO_PERIMETRE=oui
export AUTH_TRUST_HOST=true

# Construction : build absent, ou plus ancien que le dernier commit (l'horloge du dépôt, pas celle des fichiers de travail).
# GNU d'abord : sous Linux, `stat -f` décrit le système de fichiers et écrit sur la sortie avant d'échouer.
mtime() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1"; }
CONSTRUIRE=non
if [ ! -f "$APP/.next/BUILD_ID" ]; then
  CONSTRUIRE=oui
elif DERNIER="$(git -C "$RACINE" log -1 --format=%ct 2>/dev/null)" && [ -n "$DERNIER" ]; then
  [ "$(mtime "$APP/.next/BUILD_ID")" -ge "$DERNIER" ] || CONSTRUIRE=oui
fi
if [ "$CONSTRUIRE" = oui ]; then
  echo "Construction de l'application (next build)…"
  (cd "$APP" && ./node_modules/.bin/next build) || echec 3 "next build a échoué."
fi

# Port libre : rien n'est arrêté à la place de la personne qui lance le script.
if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
  echec 3 "Le port $PORT est déjà utilisé : fermer l'autre serveur, ou lancer PORT_DEMO=<autre port> ./start-demo.sh."
fi

# Démarrage, arrêt propre sur Ctrl+C ou kill : le processus lancé par ce script est le seul arrêté (par son numéro).
PID=""
arreter() {
  trap - INT TERM EXIT
  if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
    kill -TERM "$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
  echo "Démonstration arrêtée."
}
trap 'arreter; exit 0' INT TERM
trap arreter EXIT

(cd "$APP" && exec ./node_modules/.bin/next start -p "$PORT") &
PID=$!

# Navigateur : ouvert quand le serveur répond (60 s au plus) ; un serveur tombé entre-temps est une erreur.
URL="http://localhost:$PORT"
for _ in $(seq 1 120); do
  kill -0 "$PID" 2>/dev/null || { wait "$PID" 2>/dev/null || true; PID=""; echec 3 "Le serveur s'est arrêté au démarrage."; }
  if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
    echo "Démonstration prête : $URL (Ctrl+C pour arrêter)."
    if [ "${DEMO_SANS_NAVIGATEUR:-}" != 1 ] && command -v open >/dev/null 2>&1; then open "$URL" || true; fi
    break
  fi
  sleep 0.5
done

CODE=0
wait "$PID" || CODE=$?
PID=""
exit "$CODE"
