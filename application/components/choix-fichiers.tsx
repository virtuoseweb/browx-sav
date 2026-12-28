'use client';
// Choisir des fichiers de l'ordinateur (DOCUMENTS-EQUIPE-1228) : nom et taille de chacun, « Enlever », refus dit tout de suite (lib/fichiers-choisis.ts). Le champ
// `nom` du formulaire porte exactement les fichiers montrés. Sert à « Répondre » (plusieurs) et à la liste de l'équipe (un seul, qui remplace le précédent).
import { useEffect, useId, useRef, useState } from 'react';
import { FICHIERS_ACCEPTES } from '../../core/fichiers-joints.ts';
import { trierFichiers } from '../lib/fichiers-choisis.ts';
import type { CodeRefusChoix, Place } from '../lib/fichiers-choisis.ts';
import { tailleLisible } from '../lib/taille-lisible.ts';
import { DOCUMENTS, REFUS_FICHIER } from '../lib/vocabulaire-factures.ts';

export function ChoixFichiers({ nom, plusieurs = false, place, change }: { nom: string; plusieurs?: boolean; place: Place; change?: (fichiers: readonly File[]) => void }) {
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  const pris = useRef<File[]>([]);
  const [fichiers, setFichiers] = useState<readonly File[]>([]);
  const [refus, setRefus] = useState<{ nom: string; code: CodeRefusChoix } | null>(null);
  const [lecture, setLecture] = useState(false);
  const avertir = useRef(change);
  useEffect(() => { avertir.current = change; });

  const poser = (l: File[]) => {
    pris.current = l;
    const t = new DataTransfer();
    for (const f of l) t.items.add(f);
    if (champ.current !== null) champ.current.files = t.files;
    setFichiers(l);
    avertir.current?.(l);
  };
  // Après un envoi, React vide le formulaire : la liste montrée se vide avec lui, jamais un fichier affiché qui ne partirait pas.
  useEffect(() => {
    const formulaire = champ.current?.form;
    const vider = () => { pris.current = []; setFichiers([]); setRefus(null); avertir.current?.([]); };
    formulaire?.addEventListener('reset', vider);
    return () => formulaire?.removeEventListener('reset', vider);
  }, []);

  const choisir = async () => {
    const choisis = [...(champ.current?.files ?? [])];
    poser(pris.current); // rien de non vérifié dans le formulaire, même un instant ; « Annuler » dans la fenêtre du système garde la liste
    if (choisis.length === 0) return;
    setLecture(true);
    champ.current?.setCustomValidity(DOCUMENTS.lecture); // « Envoyer » attend la fin de la vérification : jamais une réponse partie sans le fichier
    const r = await trierFichiers(plusieurs ? pris.current : [], choisis, place);
    champ.current?.setCustomValidity('');
    setLecture(false);
    setRefus(r.refus);
    if (plusieurs || r.gardes.length > 0) poser(r.gardes);
  };

  return (
    <div className="dm-fichiers" data-choix-fichiers={nom}>
      <label className="bouton bouton-secondaire dm-fichier-choisir">
        {fichiers.length > 0 && plusieurs ? DOCUMENTS.choisirAutre : DOCUMENTS.choisir}
        <input ref={champ} className="masque" type="file" name={nom} multiple={plusieurs} accept={FICHIERS_ACCEPTES} aria-describedby={`${id}-aide`} onChange={() => void choisir()} />
      </label>
      <p id={`${id}-aide`} className="caption secondaire marge-nulle">{DOCUMENTS.fichiersAide}</p>
      {fichiers.length > 0 && (
        <ul className="dm-documents-liste" aria-label={DOCUMENTS.fichiersChoisis}>
          {fichiers.map((f) => (
            <li key={`${f.name}-${f.size}`} className="form-ligne" data-fichier-choisi="">
              <span className="dm-fichier-nom"><span data-texte-cliente="">{f.name}</span> <span className="caption secondaire">{tailleLisible(f.size)}</span></span>
              <button type="button" className="bouton bouton-secondaire" onClick={() => { setRefus(null); poser(pris.current.filter((g) => g !== f)); }}>{DOCUMENTS.enlever}<span className="masque" data-texte-cliente=""> {f.name}</span></button>
            </li>
          ))}
        </ul>
      )}
      <div role="status">{lecture && <p className="caption secondaire marge-nulle">{DOCUMENTS.lecture}</p>}</div>
      {refus !== null && <p className="message-erreur" role="alert" data-refus-fichier={refus.code}><span className="fort" data-texte-cliente="">{refus.nom}</span>{' : '}{REFUS_FICHIER[refus.code]}</p>}
    </div>
  );
}
