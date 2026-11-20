// État du service dans la barre du haut (docs/ux-equipe.md §2, lot U1) : une phrase courte qui ouvre un panneau (explication, état par sujet,
// « Mettre en pause »). Phrase choisie par lib/etat-service.ts (phraseEtat, table de vérité testée) d'après les réglages lus en base
// (store/tableau.ts, reglages ; store/db.ts, reglagesEnvoiManuel), le jeton de déclenchement et le départ des messages de l'équipe.
// L'administration voit en plus, dans le panneau, les marqueurs techniques d'avant (arrêt, envoi réel, mode, disjoncteurs) sous « Détails
// techniques », rendus pour elle seule. Composant serveur ; les lectures sont mises en cache pour la requête (barre et menu les affichent).
import Link from 'next/link';
import { cache } from 'react';
import { reglagesEnvoiManuel } from '../../store/db.ts';
import { reglages, requeteComptesAlertes, requeteComptesExceptions } from '../../store/tableau.ts';
import type { Lu, ReglagesLus } from '../../store/tableau.ts';
import type { Role } from '../../store/reglages.ts';
import { changer } from '../app/(app)/reglages/commandes-reglages.ts';
import { base } from '../lib/base.ts';
import { Marqueur } from '../lib/affichage.tsx';
import { jetonDeclencheur } from '../lib/declencheur.ts';
import { DELAI_PASSAGE_MS, departPrevu } from '../lib/envoi-manuel.ts';
import { compteurAffiche, compteurConnaissance, compteurRemboursements, marquesEtat, phraseEtat } from '../lib/etat-service.ts';
import { nombreAValider } from '../../store/remboursements.ts';
import { nombreAConfirmer } from '../../store/gestes.ts';
import { compterAVerifier } from '../../store/connaissance.ts';
import type { Compteurs, EtatSujet } from '../lib/etat-service.ts';
import type { Famille } from '../lib/libelles.ts';
import { BOUTONS, PANNEAU_ETAT } from '../lib/vocabulaire-equipe.ts';
import { PanneauEtat } from './navigation.tsx';

const lire = cache(async (): Promise<{ r: ReglagesLus | null; manuel: Lu<boolean> }> => {
  const { db } = base();
  const [r, manuel] = await Promise.all([
    reglages(db).catch(() => null),
    reglagesEnvoiManuel(db).then((m): Lu<boolean> => ({ valeur: m.actif }), (e: unknown): Lu<boolean> => ({ illisible: e instanceof Error ? e.message : 'illisible' })),
  ]);
  return { r, manuel };
});

const FAMILLE_SUJET: Record<EtatSujet, Famille> = { observe: 'etat-ombre', prepare: 'etat-brouillon', repond: 'etat-envoi', pause: 'etat-attention' };

export async function EtatService({ variante, role }: { variante: 'barre' | 'menu'; role: Role }) {
  const { r, manuel } = await lire();
  const maintenant = new Date();
  const p = phraseEtat({
    reglages: r, envoiManuelActif: manuel, jeton: jetonDeclencheur(process.env) !== null,
    departImmediat: departPrevu(maintenant).getTime() - maintenant.getTime() <= DELAI_PASSAGE_MS,
  });
  const id = `etat-${variante}`;
  return (
    <PanneauEtat id={id} courte={p.courte} famille={p.famille} variante={variante}>
      <div className="etat-longue" data-cas={p.cas}>{p.longue.map((t) => <p key={t}>{t}</p>)}</div>
      {p.sujets.length > 0 && (
        <div className="etat-sujets">
          <p className="etat-sujets-titre" id={`${id}-sujets`}>{PANNEAU_ETAT.titreSujets}</p>
          <ul aria-labelledby={`${id}-sujets`}>
            {p.sujets.map((s) => (
              <li key={s.flux} data-sujet={s.flux} data-etat={s.etat}>
                <span>{s.sujet}</span>
                <Marqueur famille={FAMILLE_SUJET[s.etat]}>{s.texte}</Marqueur>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!p.arretActif && (
        // Action existante (reglages/commandes-reglages.ts, changer) : l'arrêt est permis à toute adresse autorisée, la case est revérifiée côté serveur.
        <form action={changer} className="etat-pause">
          <input type="hidden" name="cle" value="interrupteur_arret" />
          <input type="hidden" name="valeur" value="oui" />
          <label className="case">
            <input type="checkbox" name="confirme" value="oui" required />
            <span>{PANNEAU_ETAT.confirmerPause}</span>
          </label>
          <button type="submit" className="bouton bouton-destructif">{BOUTONS.mettreEnPause}</button>
        </form>
      )}
      {role === 'admin' && (
        <details className="etat-details">
          <summary>Détails techniques</summary>
          {r === null ? <Marqueur famille="etat-echec">État illisible</Marqueur> : (
            <div className="intentions">
              {marquesEtat(r).map((m) => (
                <Marqueur key={m.cle} famille={m.famille} titre={m.detail}><span data-marque={m.cle}>{m.nom} : {m.texte}</span></Marqueur>
              ))}
              {'illisible' in manuel && <Marqueur famille="etat-echec" titre={manuel.illisible}>Envoi manuel : illisible</Marqueur>}
            </div>
          )}
          <Link href="/reglages">Ouvrir les réglages</Link>
        </details>
      )}
    </PanneauEtat>
  );
}

// Compteur de « À confirmer » (D7 ; remboursements à valider et actions à confirmer ; équipe et administration) : lecture en échec, aucune pastille (jamais une page cassée).
export async function CompteurRemboursements() {
  const [n, g] = await Promise.all([nombreAValider(base().db).catch(() => null), nombreAConfirmer(base().db).catch(() => null)]);
  const c = compteurRemboursements(n, g);
  if (c === null) return null;
  return (
    <span className={`compteur ${c.famille}`} title={c.libelle} data-compteur="remboursements">
      <span aria-hidden="true">{c.texte}</span><span className="masque">{c.libelle}</span>
    </span>
  );
}

export async function CompteurConnaissance() {
  const c = compteurConnaissance(await compterAVerifier(base().db).catch(() => null));
  if (c === null) return null;
  return (
    <span className={`compteur ${c.famille}`} title={c.libelle} data-compteur="connaissance">
      <span aria-hidden="true">{c.texte}</span><span className="masque">{c.libelle}</span>
    </span>
  );
}

// Compteurs du menu de l'administration : exceptions urgentes sur 7 jours, alertes non acquittées (texte et famille : lib/etat-service.ts).
export const compteurs = cache(async (): Promise<Compteurs> => {
  try {
    const { db } = base();
    const [[e], [a]] = [await requeteComptesExceptions(db, new Date(Date.now() - 7 * 86_400_000)), await requeteComptesAlertes(db)];
    return { urgentes: e?.urgentes ?? 0, alertes: a?.nonAcquittees ?? 0 };
  } catch {
    return null;
  }
});

export async function Compteur({ de }: { de: 'urgentes' | 'alertes' }) {
  const c = compteurAffiche(await compteurs(), de);
  if (c === null) return null;
  return (
    <span className={`compteur ${c.famille}`} title={c.libelle}>
      <span aria-hidden="true">{c.texte}</span><span className="masque">{c.libelle}</span>
    </span>
  );
}
