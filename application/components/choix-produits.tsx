'use client';
// Choix d'un ou de plusieurs produits par recherche (demande de Simon, 2026-12-15) : un champ de recherche filtre le catalogue (titre, sans accents ni
// casse), un clic coche ou décoche ; les produits choisis restent visibles au-dessus, chacun retirable. Le formulaire reçoit un champ caché `name`
// par produit choisi (le serveur relit chaque identifiant contre le catalogue, jamais le titre envoyé). Aucun choix : aucun champ, « Aucun produit précis ».
import { useId, useMemo, useState } from 'react';

const plier = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr-FR');
const MONTRES_MAX = 40;

export function ChoixProduits({ produits, name = 'produit', initiaux = [], plusieurs = true, libelle, aucun, aide }: {
  produits: readonly { produitId: number; titre: string }[]; name?: string; initiaux?: readonly number[]; plusieurs?: boolean;
  libelle: string; aucun: string; aide?: string;
}) {
  const id = useId();
  const [choisis, setChoisis] = useState<number[]>(() => initiaux.filter((x) => produits.some((p) => p.produitId === x)));
  const [recherche, setRecherche] = useState('');
  const titres = useMemo(() => new Map(produits.map((p) => [p.produitId, p.titre])), [produits]);
  const trouves = useMemo(() => {
    const mots = plier(recherche).split(/\s+/).filter(Boolean);
    return mots.length === 0 ? produits : produits.filter((p) => { const t = plier(p.titre); return mots.every((m) => t.includes(m)); });
  }, [produits, recherche]);
  const basculer = (pid: number) => setChoisis((c) => (c.includes(pid) ? c.filter((x) => x !== pid) : plusieurs ? [...c, pid] : [pid]));

  return (
    <div className="champ-etiquete choix-produits" data-choix-produits={plusieurs ? 'plusieurs' : 'un'}>
      <label className="fort" htmlFor={`${id}-recherche`}>{libelle}</label>
      {choisis.map((pid) => <input key={pid} type="hidden" name={name} value={pid} />)}
      <div className="choix-produits-choisis" aria-live="polite">
        {choisis.length === 0
          ? <span className="secondaire">{aucun}</span>
          : choisis.map((pid) => (
            <button key={pid} type="button" className="rt-ajout choix-produits-puce" onClick={() => basculer(pid)} aria-label={`Retirer ${titres.get(pid)}`} data-produit-choisi={pid}>
              {titres.get(pid)} <span aria-hidden="true">×</span>
            </button>
          ))}
      </div>
      <input id={`${id}-recherche`} className="champ" type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)}
        placeholder={`Rechercher parmi ${produits.length} produits`} autoComplete="off" aria-controls={`${id}-liste`} aria-describedby={aide ? `${id}-aide` : undefined} data-recherche-produit />
      <ul id={`${id}-liste`} className="choix-produits-liste" role="listbox" aria-multiselectable={plusieurs} aria-label={libelle}>
        {trouves.slice(0, MONTRES_MAX).map((p) => {
          const coche = choisis.includes(p.produitId);
          return (
            <li key={p.produitId} role="option" aria-selected={coche}>
              <label className="case">
                <input type={plusieurs ? 'checkbox' : 'radio'} checked={coche} onChange={() => basculer(p.produitId)} />
                <span>{p.titre}</span>
              </label>
            </li>
          );
        })}
        {trouves.length === 0 && <li className="secondaire">Aucun produit ne correspond.</li>}
        {trouves.length > MONTRES_MAX && <li className="caption secondaire">{trouves.length - MONTRES_MAX} autres : précisez la recherche.</li>}
      </ul>
      {aide && <span id={`${id}-aide`} className="caption secondaire">{aide}</span>}
    </div>
  );
}
