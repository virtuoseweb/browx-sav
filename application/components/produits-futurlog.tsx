'use client';
// Produits de la commande dans l'écriture à Futurlog : une case et une quantité par ligne ; le texte se remplit côté parent. Les champs n'ont pas
// de `name` : ils ne partent pas avec le formulaire. Entrée n'envoie rien.
import { use, useEffect } from 'react';
import { nomProduit } from '../lib/modeles-futurlog.ts';
import type { ProduitLu, ProduitsLus } from '../lib/produits-futurlog.ts';

export function CasesProduits({ lus, choix, onChoix }: { lus: ProduitsLus; choix: Readonly<Record<number, number>>; onChoix: (c: Record<number, number>) => void }) {
  if (lus.etat !== 'ok') return <p className="caption secondaire marge-nulle" data-produits-futurlog="indisponible">Produits non lus dans Shopify : écrivez la référence (SKU) à la main.</p>;
  if (lus.produits.length === 0) return null;
  const poser = (i: number, n: number | null) => {
    const c = { ...choix };
    if (n === null) delete c[i]; else c[i] = n;
    onChoix(c);
  };
  return (
    <fieldset className="dm-produits" data-produits-futurlog="ok">
      <legend className="dm-etiquette">Produits concernés (SKU)</legend>
      {lus.produits.map((p, i) => (
        <div key={i} className="dm-produit">
          <label className="champ-case">
            <input type="checkbox" checked={choix[i] !== undefined} onChange={(e) => poser(i, e.target.checked ? 1 : null)} data-produit={p.sku ?? ''} />
            <span>
              {nomProduit(p)}
              <span className="caption secondaire"> · {p.sku === null || p.sku === '' ? 'sans référence' : `SKU ${p.sku}`} · commandé × {p.quantite}</span>
              {p.repere && <span className="marqueur etat-attention dm-repere">Repéré dans le message</span>}
            </span>
          </label>
          {choix[i] !== undefined && (
            <select className="champ dm-quantite" value={choix[i]} aria-label={`Quantité concernée : ${nomProduit(p)}`} onChange={(e) => poser(i, Number(e.target.value))}>
              {Array.from({ length: p.quantite }, (_, n) => <option key={n + 1} value={n + 1}>{n + 1}</option>)}
            </select>
          )}
        </div>
      ))}
    </fieldset>
  );
}

export const choixRepere = (produits: readonly ProduitLu[]): Record<number, number> => Object.fromEntries(produits.flatMap((p, i) => (p.repere ? [[i, 1]] : [])));

export function ProduitsDeLaCommande({ promesse, choix, onLus, onChoix }: {
  promesse: Promise<ProduitsLus>; choix: Readonly<Record<number, number>>; onLus: (l: ProduitsLus) => void; onChoix: (c: Record<number, number>) => void;
}) {
  const lus = use(promesse);
  useEffect(() => { onLus(lus); }, [promesse]);
  return <CasesProduits lus={lus} choix={choix} onChoix={onChoix} />;
}
