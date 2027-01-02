'use client';
// Sélecteur de réponses types (« Répondre » et « Échanges avec Futurlog ») : un bouton ouvre la liste entière, rangée par rubrique, avec une
// recherche dans le titre et le texte. Un clic sur une ligne montre le texte entier à côté (Brow.X, 2026-12-19 : « on ne peut pas voir et choisir
// un message type avant de l'insérer ») ; seul « Insérer ce texte » le pose dans le champ (geste du parent). Rien n'est envoyé.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { chercherReponses, extrait, morceaux } from '../lib/chercher-reponse.ts';
import { insecables } from '../lib/typographie.ts';

// Mots trouvés par la recherche, surlignés.
const Surligne = ({ texte, q }: { texte: string; q: string }) => <>{morceaux(texte, q).map((m, i) => (m.trouve ? <mark key={i} className="lm-trouve">{m.t}</mark> : m.t))}</>;

export interface ElementListe { cle: string; rubrique: string; titre: string; apercu: string; texte: string; aCompleter?: boolean; alerte?: string }

export function ListeModeles({ libelle, chercher, aucune, aCompleter, elements, onChoisir, remplace = 'Remplace le texte du champ.' }: {
  libelle: string; chercher: string; aucune: string; aCompleter: string; elements: readonly ElementListe[]; onChoisir: (cle: string) => void; remplace?: string;
}) {
  const id = useId();
  const [ouvert, setOuvert] = useState(false);
  const [q, setQ] = useState('');
  const [vu, setVu] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);
  const boite = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ouvert) champ.current?.focus(); }, [ouvert]);
  // Fermée par Échap ou par un clic hors de la liste.
  useEffect(() => {
    if (!ouvert) return;
    const clic = (e: MouseEvent) => { if (boite.current !== null && !boite.current.contains(e.target as Node)) setOuvert(false); };
    document.addEventListener('mousedown', clic);
    return () => document.removeEventListener('mousedown', clic);
  }, [ouvert]);
  const vus = useMemo(() => chercherReponses(elements, q), [elements, q]);
  // Sans recherche, l'ordre des rubriques du catalogue ; pendant une recherche, la rubrique de la meilleure réponse d'abord.
  const ordre = [...new Set((q.trim() === '' ? elements : vus).map((e) => e.rubrique))];
  const rubriques = ordre.filter((r) => vus.some((e) => e.rubrique === r));
  const choisir = (cle: string) => { onChoisir(cle); setOuvert(false); setQ(''); setVu(null); };
  // Une recherche montre tout de suite le texte du premier résultat (Brow.X, 2026-12-28 : « on perd du temps ») ; sans recherche, rien avant un choix.
  const montre = vus.find((e) => e.cle === vu) ?? (q.trim() === '' ? null : vus.find((e) => e.rubrique === rubriques[0])) ?? null;
  // Clavier (lot UI 10) : depuis la recherche, ↓ et ↑ montrent la réponse suivante ou précédente dans l'ordre affiché ; Entrée montre la première,
  // puis insère celle qui est montrée. Rien ne s'insère sans qu'on ait vu son texte.
  const affiches = rubriques.flatMap((r) => vus.filter((e) => e.rubrique === r));
  const montrer = (cle: string) => {
    setVu(cle);
    boite.current?.querySelector(`[data-choix-modele="${CSS.escape(cle)}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  const clavier = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // La liste est dans le formulaire « Répondre » : Entrée ici n'envoie jamais la réponse, même sans résultat.
    if (e.key === 'Enter') e.preventDefault();
    if (affiches.length === 0) return;
    const i = affiches.findIndex((x) => x.cle === montre?.cle);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const j = i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : affiches.length - 1)) % affiches.length;
      montrer(affiches[j]!.cle);
    } else if (e.key === 'Enter') {
      if (montre !== null) choisir(montre.cle);
      else montrer(affiches[0]!.cle);
    }
  };
  return (
    <div className="lm" ref={boite} data-liste-modeles onKeyDown={(e) => { if (e.key === 'Escape') setOuvert(false); }}>
      <button type="button" className="bouton bouton-secondaire lm-bouton" aria-expanded={ouvert} aria-controls={`${id}-liste`} onClick={() => setOuvert((o) => !o)} data-ouvrir-liste>
        {libelle} <span className="caption secondaire">({elements.length})</span>
      </button>
      {ouvert && (
        <div className="lm-panneau carte" id={`${id}-liste`}>
          <input ref={champ} type="search" className="champ" placeholder={chercher} aria-label={chercher} value={q} onChange={(e) => { setQ(e.target.value); setVu(null); }} onKeyDown={clavier} data-chercher-modele />
          <div className="lm-corps">
            <div className="lm-defile">
              {vus.length === 0 && <p className="secondaire marge-nulle">{aucune}</p>}
              {rubriques.map((r) => (
                <div key={r} className="lm-rubrique">
                  <p className="carte-libelle marge-nulle lm-rubrique-titre">{r}</p>
                  <ul className="lm-liste">
                    {vus.filter((e) => e.rubrique === r).map((e) => (
                      <li key={e.cle}>
                        <button type="button" className="lm-choix" aria-pressed={e.cle === montre?.cle} onClick={() => setVu(e.cle)} onDoubleClick={() => choisir(e.cle)} data-choix-modele={e.cle}>
                          <span className="lm-titre"><span><Surligne texte={e.titre} q={q} /></span>{e.aCompleter && <span className="marqueur etat-attention lm-marque">{aCompleter}</span>}{e.alerte !== undefined && <span className="marqueur etat-echec lm-marque" data-alerte-modele>{e.alerte}</span>}</span>
                          <span className="caption secondaire lm-apercu"><Surligne texte={(q.trim() === '' ? null : extrait(e.texte, q)) ?? e.apercu} q={q} /></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="lm-vue" aria-live="polite" data-apercu-modele={montre?.cle ?? ''}>
              {montre === null ? <p className="secondaire marge-nulle">Cliquez sur une réponse pour lire son texte en entier avant de l’insérer.</p> : (
                <>
                  <p className="fort marge-nulle">{montre.titre}</p>
                  {montre.alerte !== undefined && <p className="marge-nulle"><span className="marqueur etat-echec">{montre.alerte}</span></p>}
                  <div className="lm-texte"><Surligne texte={insecables(montre.texte)} q={q} /></div>
                  <div className="rangee lm-actions">
                    <button type="button" className="bouton bouton-principal" onClick={() => choisir(montre.cle)} data-inserer-modele>Insérer ce texte</button>
                    <span className="caption secondaire">{remplace}</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Début du texte, sur une ligne : la salutation sautée, 140 caractères au plus.
export function apercu(t: string): string {
  const lignes = t.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !/^(bonjour|hello|hola|bonsoir)\b/i.test(l));
  const s = lignes.join(' ');
  return s.length > 140 ? `${s.slice(0, 139).trimEnd()}…` : s;
}
