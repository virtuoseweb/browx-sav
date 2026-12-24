'use client';
// « Échanges avec Futurlog » : choisir une réponse type pour Futurlog (tickets F1 à F9) pose son objet et son texte dans le formulaire, remplis
// pour la commande choisie ; ce qui manque reste « [à compléter : …] » et bloque l'envoi. Rien n'est envoyé d'ici.
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ListeModeles, apercu } from './liste-modeles.tsx';
import { ProduitsDeLaCommande, choixRepere } from './produits-futurlog.tsx';
import { PREFIXE_MODELE_EQUIPE, ajusterTexte, remplirFuturlog, valeursProduits } from '../lib/modeles-futurlog.ts';
import type { ModeleFuturlog, ValeursFuturlog } from '../lib/modeles-futurlog.ts';
import type { ProduitsLus } from '../lib/produits-futurlog.ts';

export interface ValeursCommande { numero_suivi: string | null; transporteur: string | null }

const poser = (el: HTMLInputElement | HTMLTextAreaElement | null, v: string): void => {
  if (el === null) return;
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

// Dernière réponse type posée : pour la remplir de nouveau quand les cases changent, sans écraser les retouches.
interface Pose { sujetModele: string; texteModele: string; valeurs: ValeursFuturlog; sujet: string | null; texte: string }

export function ModeleFuturlogChoix({ modeles, valeurs, ticket, produits, commandeInitiale, demande }: {
  modeles: readonly ModeleFuturlog[]; valeurs: Readonly<Record<string, ValeursCommande>>; ticket?: { numero: string; commande: string | null; datePremiere?: string | null };
  produits?: Readonly<Record<string, Promise<ProduitsLus>>>; commandeInitiale?: string; demande?: number;
}) {
  const ici = useRef<HTMLDivElement>(null);
  const [dit, setDit] = useState<string | null>(null);
  const [avant, setAvant] = useState<{ sujet: string | null; texte: string } | null>(null);
  const [commande, setCommande] = useState(ticket?.commande ?? commandeInitiale ?? '');
  const [choix, setChoix] = useState<Record<number, number>>({});
  const lus = useRef<ProduitsLus | null>(null);
  const coches = useRef<Record<number, number>>({});
  const initiee = useRef<string | null>(null); // commande dont le repérage a déjà été posé : une relecture de la page ne refait pas les cases
  const pose = useRef<Pose | null>(null);
  const champs = () => {
    const form = ici.current?.closest('form') ?? null;
    return { sujet: form?.querySelector<HTMLInputElement>('input[name="sujet"]') ?? null, texte: form?.querySelector<HTMLTextAreaElement>('textarea[name="texte"]') ?? null };
  };
  const valeursDe = (c: string, cases: Record<number, number>): ValeursFuturlog => ({
    numero_commande: c, numero_suivi: valeurs[c]?.numero_suivi ?? null, transporteur: valeurs[c]?.transporteur ?? null, numero_ticket: ticket?.numero ?? null,
    date_premiere_demande: ticket?.datePremiere ?? null, ...valeursProduits(lus.current?.etat === 'ok' ? lus.current.produits : [], cases),
  });
  const appliquer = (c: string, cases: Record<number, number>) => {
    coches.current = cases;
    setChoix(cases);
    const p = pose.current;
    const { sujet, texte } = champs();
    if (p === null || texte === null) return;
    const apres = valeursDe(c, cases);
    const neuf = (modele: string, actuel: string, pose: string) => (actuel === pose ? remplirFuturlog(modele, apres) : ajusterTexte(actuel, p.valeurs, apres));
    const retouche = texte.value !== p.texte;
    const t = neuf(p.texteModele, texte.value, p.texte);
    const change = t !== texte.value;
    if (change) poser(texte, t);
    let s = p.sujet;
    if (sujet !== null && p.sujet !== null && p.sujetModele !== '') { s = neuf(p.sujetModele, sujet.value, p.sujet); if (s !== sujet.value) poser(sujet, s); }
    pose.current = { ...p, valeurs: apres, sujet: s, texte: t };
    const quantiteARevoir = retouche && /\{quantite\}/.test(p.texteModele) && (p.valeurs.quantite ?? '') !== '' && p.valeurs.quantite !== apres.quantite;
    if (quantiteARevoir) setDit('Vérifiez la quantité dans le message.');
    else if (change) setDit(/\[à compléter/.test(t) ? 'Remplacez les « [à compléter : …] » avant d’envoyer.' : 'Texte mis à jour. Relisez-le avant d’envoyer.');
    else if (retouche && Object.keys(cases).length > 0) setDit('Le message a été modifié à la main : écrivez-y les références.');
  };
  // Nouveau ticket : la commande se choisit hors de ce composant ; les cases repartent de la nouvelle commande.
  useEffect(() => {
    const form = ici.current?.closest('form');
    if (form == null || ticket !== undefined) return;
    const suivre = (e: Event) => {
      const el = e.target as HTMLSelectElement;
      if (el.name !== 'commande') return;
      lus.current = null;
      initiee.current = null;
      setCommande(el.value);
      appliquer(el.value, {});
    };
    form.addEventListener('change', suivre);
    return () => form.removeEventListener('change', suivre);
  }, []);
  if (modeles.length === 0) return null;
  // Celles de l'équipe d'abord ; puis, dans un ticket, les relances, et pour un nouveau ticket les premières demandes.
  const equipe = (m: ModeleFuturlog) => m.cle.startsWith(PREFIXE_MODELE_EQUIPE);
  const rubrique = (m: ModeleFuturlog) => (equipe(m) ? 'Vos réponses types' : m.relance ? 'Relances' : 'Premières demandes');
  const tries = [...modeles].sort((a, b) => Number(equipe(b)) - Number(equipe(a)) || (ticket !== undefined ? Number(b.relance) - Number(a.relance) : Number(a.relance) - Number(b.relance)));
  const choisir = (cle: string) => {
    const m = modeles.find((x) => x.cle === cle);
    const { sujet, texte } = champs();
    if (m === undefined || texte === null) return;
    const texteAvant = texte.value;
    const sujetAvant = sujet?.value ?? null;
    setAvant(texteAvant.trim() === '' && (sujetAvant ?? '').trim() === '' ? null : { sujet: sujetAvant, texte: texteAvant });
    const v = valeursDe(commande, coches.current);
    let s: string | null = null;
    if (m.sujet !== '' && sujet !== null) { s = remplirFuturlog(m.sujet, v); poser(sujet, s); }
    const t = remplirFuturlog(m.texte, v);
    poser(texte, t);
    texte.focus();
    pose.current = { sujetModele: m.sujet, texteModele: m.texte, valeurs: v, sujet: s, texte: t };
    setDit(/\[à compléter/.test(t) ? 'Texte posé. Remplacez les « [à compléter : …] » avant d’envoyer.' : 'Texte posé. Relisez-le avant d’envoyer.');
  };
  const promesse = produits?.[commande];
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
          pose.current = null;
          setAvant(null); setDit(null);
        }}>Revenir au texte d’avant</button>
      )}
      <Link className="caption dm-lien-detail" href={`/modeles/futurlog${demande === undefined ? '' : `?demande=${demande}`}`} data-modifier-modeles-futurlog>Modifier ces réponses types</Link>
      {dit !== null && <p className="caption secondaire marge-nulle dm-pleine" role="status">{dit}</p>}
      {promesse !== undefined && (
        <Suspense key={commande} fallback={<p className="caption secondaire marge-nulle dm-pleine">Lecture des produits de la commande…</p>}>
          <div className="dm-pleine">
            <ProduitsDeLaCommande promesse={promesse} choix={choix} onChoix={(c) => appliquer(commande, c)}
              onLus={(l) => {
              lus.current = l;
              if (initiee.current === commande) return;
              initiee.current = commande;
              appliquer(commande, l.etat === 'ok' ? choixRepere(l.produits) : {});
            }} />
          </div>
        </Suspense>
      )}
    </div>
  );
}
