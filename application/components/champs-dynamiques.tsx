'use client';
// Champs dynamiques disponibles pendant l'écriture (demande de Simon, 2026-12-15) : une rangée de boutons sous une zone de texte, chacun pose le champ
// à l'endroit du curseur. Deux usages :
// - `marqueur` (réponse type, campagne) : le bouton pose « {prenom} », rempli plus tard pour chaque cliente par le code ;
// - `valeur` (réponse à UNE cliente) : le bouton pose la valeur connue de la demande (son prénom, son n° de commande) ; une valeur inconnue est dite,
//   le bouton reste coupé (jamais un « {prenom} » qui bloquerait l'envoi).
// La zone est trouvée par un sélecteur : le composant se place aussi dans une page serveur, à côté d'un champ non contrôlé. L'événement `input` est
// émis après la pose, pour que les contrôles de la zone (variables restantes, aperçu) relisent le texte.

export interface ChampDynamique { nom: string; libelle: string; valeur?: string | null }

export function poserAuCurseur(z: HTMLTextAreaElement, texte: string): void {
  const debut = z.selectionStart ?? z.value.length;
  const fin = z.selectionEnd ?? debut;
  z.focus();
  // setRangeText garde l'annulation du navigateur hors de React ; le curseur va après le texte posé.
  z.setRangeText(texte, debut, fin, 'end');
  z.dispatchEvent(new Event('input', { bubbles: true }));
}

export function ChampsDynamiques({ cible, champs, mode, titre = 'Champs disponibles' }: {
  cible: string; champs: readonly ChampDynamique[]; mode: 'marqueur' | 'valeur'; titre?: string;
}) {
  if (champs.length === 0) return null;
  const poser = (c: ChampDynamique) => {
    const z = document.querySelector<HTMLTextAreaElement>(cible);
    if (z === null) return;
    const texte = mode === 'marqueur' ? `{${c.nom}}` : (c.valeur ?? '').trim();
    if (texte === '') return;
    poserAuCurseur(z, texte);
  };
  return (
    <div className="rt-ajouts champs-dynamiques" role="group" aria-label={titre} data-champs-dynamiques={mode}>
      <span className="caption secondaire" aria-hidden="true">{titre}</span>
      {champs.map((c) => {
        const inconnue = mode === 'valeur' && (c.valeur ?? '').trim() === '';
        return (
          <button key={c.nom} type="button" className="rt-ajout" disabled={inconnue}
            // mousedown sans défaut : la zone garde sa sélection, le champ se pose à l'endroit du curseur.
            onMouseDown={(e) => e.preventDefault()} onClick={() => poser(c)} data-champ={c.nom}
            title={inconnue ? `${c.libelle} : inconnu pour cette demande` : mode === 'valeur' ? `${c.libelle} : ${c.valeur}` : `Pose {${c.nom}}, rempli pour chaque cliente`}>
            {c.libelle}
          </button>
        );
      })}
    </div>
  );
}
