'use client';
// « Échanges avec Futurlog » : choisir une réponse type pour Futurlog (tickets F1 à F9) pose son objet et son texte dans le formulaire, remplis
// pour la commande choisie ; ce qui manque reste « [à compléter : …] » et bloque l'envoi. Rien n'est envoyé d'ici.
import { useRef, useState } from 'react';
import { ListeModeles, apercu } from './liste-modeles.tsx';
import { PREFIXE_MODELE_EQUIPE, remplirFuturlog } from '../lib/modeles-futurlog.ts';
import type { ModeleFuturlog } from '../lib/modeles-futurlog.ts';

export interface ValeursCommande { numero_suivi: string | null; transporteur: string | null }

const poser = (el: HTMLInputElement | HTMLTextAreaElement | null, v: string): void => {
  if (el === null) return;
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

export function ModeleFuturlogChoix({ modeles, valeurs, ticket }: {
  modeles: readonly ModeleFuturlog[]; valeurs: Readonly<Record<string, ValeursCommande>>; ticket?: { numero: string; commande: string | null };
}) {
  const ici = useRef<HTMLDivElement>(null);
  const [dit, setDit] = useState<string | null>(null);
  const [avant, setAvant] = useState<{ sujet: string | null; texte: string } | null>(null);
  if (modeles.length === 0) return null;
  // Dans un ticket : les relances d'abord ; pour un nouveau ticket : les premières demandes d'abord.
  const rubrique = (m: ModeleFuturlog) => (m.cle.startsWith(PREFIXE_MODELE_EQUIPE) ? 'Vos réponses types' : m.relance ? 'Relances' : 'Premières demandes');
  const tries = [...modeles].sort((a, b) => (ticket !== undefined ? Number(b.relance) - Number(a.relance) : Number(a.relance) - Number(b.relance)));
  const choisir = (cle: string) => {
    const m = modeles.find((x) => x.cle === cle);
    const form = ici.current?.closest('form');
    if (m === undefined || form == null) return;
    const sujetAvant = form.querySelector<HTMLInputElement>('input[name="sujet"]')?.value ?? null;
    const texteAvant = form.querySelector<HTMLTextAreaElement>('textarea[name="texte"]')?.value ?? '';
    setAvant(texteAvant.trim() === '' && (sujetAvant ?? '').trim() === '' ? null : { sujet: sujetAvant, texte: texteAvant });
    const commande = ticket?.commande ?? (form.querySelector<HTMLInputElement | HTMLSelectElement>('[name="commande"]')?.value ?? '');
    const v = { numero_commande: commande, numero_suivi: valeurs[commande]?.numero_suivi ?? null, transporteur: valeurs[commande]?.transporteur ?? null, numero_ticket: ticket?.numero ?? null };
    if (m.sujet !== '') poser(form.querySelector<HTMLInputElement>('input[name="sujet"]'), remplirFuturlog(m.sujet, v));
    const texte = form.querySelector<HTMLTextAreaElement>('textarea[name="texte"]');
    poser(texte, remplirFuturlog(m.texte, v));
    texte?.focus();
    setDit(/\[à compléter/.test(texte?.value ?? '') ? 'Texte posé. Remplacez les « [à compléter : …] » avant d’envoyer.' : 'Texte posé. Relisez-le avant d’envoyer.');
  };
  return (
    <div ref={ici} className="dm-modele-futurlog rangee" data-modele-futurlog>
      <ListeModeles libelle="Réponses types Futurlog" chercher="Chercher une réponse type" aucune="Aucune réponse type ne correspond." aCompleter="à compléter"
        elements={tries.map((m) => ({ cle: m.cle, rubrique: rubrique(m), titre: m.titre, apercu: apercu(m.texte), texte: m.sujet === '' ? m.texte : `Objet : ${m.sujet}\n\n${m.texte}` }))} onChoisir={choisir}
        remplace="Remplace le titre et le message ; la commande est remplie à l’insertion." />
      {avant !== null && (
        <button type="button" className="bouton bouton-secondaire" data-revenir-avant-modele onClick={() => {
          const form = ici.current?.closest('form');
          if (form == null) return;
          if (avant.sujet !== null) poser(form.querySelector<HTMLInputElement>('input[name="sujet"]'), avant.sujet);
          poser(form.querySelector<HTMLTextAreaElement>('textarea[name="texte"]'), avant.texte);
          setAvant(null); setDit(null);
        }}>Revenir au texte d’avant</button>
      )}
      {dit !== null && <p className="caption secondaire marge-nulle" role="status">{dit}</p>}
    </div>
  );
}
