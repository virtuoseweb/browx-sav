'use client';
// Ajouter un document à la liste de l'équipe (DOCUMENTS-EQUIPE-1228, /modeles/documents) : un fichier, un nom proposé d'après lui et modifiable.
import { useActionState, useState } from 'react';
import { ajouterDocument } from '../app/(app)/modeles/commandes-documents.ts';
import { titreDuFichier } from '../../core/fichiers-joints.ts';
import { PAGE_DOCUMENTS } from '../lib/vocabulaire-factures.ts';
import { ChoixFichiers } from './choix-fichiers.tsx';

const PLACE = { octets: Infinity, nombre: 1 };

export function AjouterDocument() {
  const [etat, envoyer, enCours] = useActionState(ajouterDocument, { refus: null });
  const [titre, setTitre] = useState('');
  return (
    <form action={envoyer} className="formulaire" data-ajouter-document="">
      <ChoixFichiers nom="fichier" place={PLACE} change={(l) => { if (l[0] !== undefined) setTitre(titreDuFichier(l[0].name)); }} />
      <label className="champ-etiquete">
        <span className="dm-etiquette">{PAGE_DOCUMENTS.nom}</span>
        <input className="champ" name="titre" maxLength={80} required autoComplete="off" value={titre} onChange={(e) => setTitre(e.target.value)} aria-describedby="document-nom-aide" />
      </label>
      <p id="document-nom-aide" className="caption secondaire marge-nulle">{PAGE_DOCUMENTS.nomAide}</p>
      <button type="submit" className="bouton bouton-principal" disabled={enCours}>{enCours ? PAGE_DOCUMENTS.enregistrement : PAGE_DOCUMENTS.enregistrer}</button>
      {etat.refus !== null && !enCours && <p className="message-erreur" role="alert">{etat.refus}</p>}
    </form>
  );
}
