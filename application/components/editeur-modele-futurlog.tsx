'use client';
// Éditeur d'une réponse type Futurlog de l'équipe (/modeles/futurlog) : le texte à gauche, à droite le ticket tel qu'il sera posé pour une commande
// d'exemple. Le formulaire part par une transition, non par `action` : un refus garde le texte saisi.
import { startTransition, useActionState, useState } from 'react';
import type { FormEvent } from 'react';
import { ChampsDynamiques } from './champs-dynamiques.tsx';
import { enregistrerModeleFuturlog } from '../app/(app)/modeles/commandes-modeles-futurlog.ts';
import { CHAMPS_FUTURLOG, EXEMPLE_FUTURLOG, remplirFuturlog } from '../lib/modeles-futurlog.ts';

export interface ModeleFuturlogEdite { id: number | null; titre: string; reponse: boolean; sujet: string; texte: string }

export function EditeurModeleFuturlog({ initial, demande }: { initial: ModeleFuturlogEdite; demande: string | null }) {
  const [m, setM] = useState(initial);
  const [etat, enregistrer, enCours] = useActionState(enregistrerModeleFuturlog, { refus: null, version: 0 });
  const [refusLu, setRefusLu] = useState(0); // un refus disparaît dès que le texte change
  const changer = (p: Partial<ModeleFuturlogEdite>) => { setRefusLu(etat.version); setM((x) => ({ ...x, ...p })); };
  const soumettre = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    startTransition(() => enregistrer(f));
  };
  const valeurs = { ...EXEMPLE_FUTURLOG, numero_ticket: m.reponse ? EXEMPLE_FUTURLOG.numero_ticket : null };
  const champs = CHAMPS_FUTURLOG.filter((c) => m.reponse || c.reponse !== true);
  return (
    <div className="mf-editeur" data-editeur-modele-futurlog={m.id ?? 'nouveau'}>
      <form className="carte formulaire" onSubmit={soumettre}>
        {m.id !== null && <input type="hidden" name="id" value={m.id} />}
        {demande !== null && <input type="hidden" name="demande" value={demande} />}
        <label className="champ-etiquete">
          <span className="dm-etiquette">Nom de la réponse type</span>
          <input className="champ" name="titre" value={m.titre} maxLength={80} required autoComplete="off" onChange={(e) => changer({ titre: e.target.value })} />
        </label>
        <label className="champ-etiquete">
          <span className="dm-etiquette">Sert à</span>
          <select className="champ" name="usage" value={m.reponse ? 'reponse' : 'nouveau'} onChange={(e) => changer({ reponse: e.target.value === 'reponse' })}>
            <option value="nouveau">Ouvrir un ticket</option>
            <option value="reponse">Répondre dans un ticket</option>
          </select>
        </label>
        {!m.reponse && (
          <label className="champ-etiquete">
            <span className="dm-etiquette">Titre du ticket</span>
            <input className="champ" name="sujet" value={m.sujet} maxLength={200} required autoComplete="off" onChange={(e) => changer({ sujet: e.target.value })} />
          </label>
        )}
        <label className="champ-etiquete">
          <span className="dm-etiquette">Message</span>
          <textarea className="champ zone mf-texte" name="texte" value={m.texte} rows={12} maxLength={5000} required onChange={(e) => changer({ texte: e.target.value })} />
        </label>
        <ChampsDynamiques cible=".mf-texte" mode="marqueur" titre="Remplis tout seuls" champs={champs.filter((c) => c.seul)} />
        <ChampsDynamiques cible=".mf-texte" mode="marqueur" titre="À compléter dans le ticket" champs={champs.filter((c) => !c.seul)} />
        {etat.refus !== null && etat.version > refusLu && !enCours && <p className="message-etat etat-attention" role="alert" data-refus>{etat.refus}</p>}
        <button type="submit" className="bouton bouton-principal" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
      </form>
      <section className="carte mf-apercu" aria-labelledby="mf-apercu" data-apercu-futurlog>
        <h2 id="mf-apercu" className="display-sm">Aperçu</h2>
        <p className="caption secondaire marge-nulle">Avec une commande d’exemple.</p>
        {!m.reponse && m.sujet.trim() !== '' && <p className="fort marge-nulle">{remplirFuturlog(m.sujet, valeurs)}</p>}
        <p className="rt-equipe-texte">{m.texte.trim() === '' ? 'Le message s’affichera ici.' : remplirFuturlog(m.texte, valeurs)}</p>
      </section>
    </div>
  );
}
