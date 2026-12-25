'use client';
// Choisir une réponse type dans un champ « Votre réponse » déjà rendu (REPONSES-GESTES-1225) : le texte choisi remplace celui du champ. Le champ reste ChampReponse
// (texte gardé si l'envoi est refusé) ; aucun appel, rien ne part d'ici.
import type { ReponseType } from '../lib/reponses-gestes.ts';

export function ChoixReponseType({ champ, modeles, defaut, libre, etiquette, vide }: { champ: string; modeles: readonly ReponseType[]; defaut: string | null; libre: string; etiquette: string; vide: string }) {
  if (modeles.length === 0) return null;
  return (
    <label className="champ-etiquete">
      <span className="dm-etiquette">{etiquette}</span>
      <select className="champ" defaultValue={defaut ?? ''} data-choix-reponse={champ} onChange={(e) => {
        const zone = document.getElementById(champ) as HTMLTextAreaElement | null;
        if (zone !== null) zone.value = modeles.find((m) => m.code === e.target.value)?.texte ?? libre;
      }}>
        <option value="">{vide}</option>
        {modeles.map((m) => <option key={m.code} value={m.code}>{m.nom}</option>)}
      </select>
    </label>
  );
}
