'use client';
// « Renvoyer des articles » d'une demande (RENVOI-ARTICLES-1228) : les articles de la commande arrivent cochés avec leur quantité ; on décoche, on change une
// quantité, on ajoute un produit de la boutique par son nom ou sa référence. Deux suites : « Préparer le renvoi » (fiche à confirmer) et « Préparer un brouillon
// dans Shopify ». Toute la saisie vit dans l'état du composant : un refus la garde et dit quelle ligne pose problème. Rien n'est appelé d'ici : l'action
// serveur contrôle tout de nouveau (app/(app)/remboursements/commandes-geste.ts).
import { startTransition, useActionState, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { REPOS_RENVOI } from '../lib/renvoi-etat.ts';
import type { ArticleRenvoi, BrouillonAffiche, CommandeRenvoi, EtatRenvoi } from '../lib/renvoi-etat.ts';
import { RENVOI } from '../lib/vocabulaire-renvoi.ts';
import { BlocAdresse } from './bloc-adresse-renvoi.tsx';
import { Rafraichir } from './rafraichir.tsx';

export interface PropsRenvoyerArticles {
  dossierId: number;
  constats: readonly (keyof typeof RENVOI.constat)[]; // « perte confirmée » seulement si « renvoi après une perte » est ouvert dans Réglages
  suite: string; // ce qui se passe après « Préparer le renvoi », selon Réglages
  bornes: { lignes: number; quantite: number }; // core/gestes.ts
  commandes: CommandeRenvoi[]; // celle de la demande d'abord
  brouillons: BrouillonAffiche[];
  action: (avant: EtatRenvoi, f: FormData) => Promise<EtatRenvoi>;
  chercher: (saisie: string) => Promise<ArticleRenvoi[] | null>;
}
interface Ligne { cle: number; sku: string; titre: string | null; variante: string | null; max: number | null; quantite: string; garde: boolean; genre: 'commande' | 'ajout' | 'libre' }

const nomDe = (a: { titre: string | null; variante: string | null; sku: string }): string => (a.titre === null || a.titre === '' ? a.sku : a.variante === null ? a.titre : `${a.titre}, ${a.variante}`);

// Articles de la commande, tous gardés (aucun au-delà de la limite : la personne choisit). `reprise` : articles d'un brouillon refusé, la saisie n'est pas perdue.
function lignesDe(c: CommandeRenvoi | undefined, reprise: readonly { sku: string; quantite: number }[] | null, bornes: PropsRenvoyerArticles['bornes']): Ligne[] {
  const articles = c?.articles ?? [];
  const tous = articles.length <= bornes.lignes;
  const lignes: Ligne[] = articles.map((a, i) => {
    const r = reprise?.find((x) => x.sku === a.sku);
    return { cle: i, ...a, quantite: String(r?.quantite ?? Math.min(a.max ?? 1, bornes.quantite)), garde: reprise === null ? tous : r !== undefined, genre: 'commande' };
  });
  for (const r of reprise ?? []) if (!articles.some((a) => a.sku === r.sku)) lignes.push({ cle: lignes.length, sku: r.sku, titre: null, variante: null, max: null, quantite: String(r.quantite), garde: true, genre: 'libre' });
  if (c !== undefined && c.articles === null && lignes.length === 0) lignes.push({ cle: 0, sku: '', titre: null, variante: null, max: null, quantite: '1', garde: true, genre: 'libre' });
  return lignes;
}

export function RenvoyerArticles({ dossierId, constats, suite, bornes, commandes, brouillons, action, chercher }: PropsRenvoyerArticles) {
  const id = useId();
  const [etat, lancer, enCours] = useActionState(action, REPOS_RENVOI);
  const [numero, setNumero] = useState(commandes[0]?.numero ?? '');
  const refuse = brouillons[0]?.etat === 'refuse' && brouillons[0].commande === numero ? brouillons[0].lignes : null;
  const [lignes, setLignes] = useState<Ligne[]>(() => lignesDe(commandes[0], refuse, bornes));
  const suivante = useRef(1000);
  const [constat, setConstat] = useState<string>(constats[0] ?? '');
  const [confirme, setConfirme] = useState(false);
  const [malgre, setMalgre] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [trouves, setTrouves] = useState<{ etat: 'repos' | 'cherche' | 'panne' } | { etat: 'ok'; articles: ArticleRenvoi[] }>({ etat: 'repos' });
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (etat.version === 0) return;
    setMalgre(false);
    if (etat.statut === 'ok') setConfirme(false);
    // Un article refusé est au-dessus des boutons, souvent hors de l'écran : le curseur y va ; sinon au message.
    const fautif = Object.keys(etat.erreurs).length === 0 ? null : message.current?.closest('form')?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (fautif ?? message.current)?.focus();
  }, [etat]);
  // « Écrire une référence » : la personne tape tout de suite.
  const derniere = lignes.at(-1);
  const vide = useRef<HTMLInputElement>(null);
  const cleLibre = derniere?.genre === 'libre' && derniere.cle >= 1000 ? derniere.cle : null;
  useEffect(() => { if (cleLibre !== null) vide.current?.focus(); }, [cleLibre]);

  const commande = commandes.find((c) => c.numero === numero);
  const changer = (cle: number, p: Partial<Ligne>) => setLignes((l) => l.map((x) => (x.cle === cle ? { ...x, ...p } : x)));
  const retirer = (cle: number) => setLignes((l) => l.filter((x) => x.cle !== cle));
  const ajouter = (a: ArticleRenvoi | null) => setLignes((l) => [...l, { cle: suivante.current++, sku: a?.sku ?? '', titre: a?.titre ?? null, variante: a?.variante ?? null, max: null, quantite: '1', garde: true, genre: a === null ? 'libre' : 'ajout' }]);
  const dansLaListe = (sku: string) => lignes.some((l) => l.sku === sku && l.garde);
  const prendre = (a: ArticleRenvoi) => {
    const deja = lignes.find((l) => l.sku === a.sku);
    if (deja === undefined) ajouter(a);
    else changer(deja.cle, { garde: true });
  };
  const lancerRecherche = () => {
    if (recherche.trim() === '') return;
    setTrouves({ etat: 'cherche' });
    startTransition(async () => {
      const r = await chercher(recherche).catch(() => null);
      setTrouves(r === null ? { etat: 'panne' } : { etat: 'ok', articles: r });
    });
  };
  // Envoi hors de `<form action>` : React y remettrait les champs à leur valeur de départ après l'action.
  const envoyer = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const bouton = (e.nativeEvent as SubmitEvent).submitter;
    const f = new FormData(e.currentTarget);
    f.set('geste', bouton instanceof HTMLButtonElement && bouton.value === 'brouillon' ? 'brouillon' : 'renvoi');
    startTransition(() => lancer(f));
  };
  const erreurDe = (l: Ligne): string | undefined => (l.garde ? etat.erreurs[l.sku] : undefined);
  const attend = brouillons.some((b) => b.etat === 'demande' || b.etat === 'en_cours');

  return (
    <section className="section" aria-labelledby="titre-preparer-renvoi" data-renvoyer-articles={dossierId}>
      <h2 id="titre-preparer-renvoi" className="display-sm">{RENVOI.titre}</h2>
      {attend && <Rafraichir />}
      {brouillons.length > 0 && (
        <ul className="dm-renvoi-brouillons" aria-label={RENVOI.brouillons}>
          {brouillons.map((b) => (
            <li key={b.id} className={`message-etat ${b.etat === 'cree' ? 'etat-envoi' : b.etat === 'refuse' || b.etat === 'ambigu' ? 'etat-attention' : 'etat-brouillon'}`} data-brouillon-renvoi={b.etat}>
              <p className="marge-nulle">{RENVOI.brouillonDe(b.commande, b.quand, b.par)} {b.droit ? RENVOI.brouillonEtat[b.etat] : RENVOI.droitManquant}</p>
              {b.lien !== null && <a href={b.lien} target="_blank" rel="noopener noreferrer" data-lien-brouillon>{RENVOI.ouvrirBrouillon}</a>}
            </li>
          ))}
        </ul>
      )}
      {commandes.length === 0 ? <p className="message-etat etat-attention" data-sans-commande>{RENVOI.sansCommande}</p> : (
        <form onSubmit={envoyer} className="formulaire carte" data-geste="preparer_renvoi" aria-busy={enCours}>
          <p className="secondaire marge-nulle">{RENVOI.aide} {suite}</p>
          <input type="hidden" name="dossier" value={dossierId} />
          {commandes.length === 1 ? <input type="hidden" name="commande" value={numero} /> : (
            <label className="champ-etiquete"><span className="dm-etiquette">{RENVOI.commande}</span>
              <select name="commande" className="champ" value={numero} onChange={(e) => { setNumero(e.target.value); setLignes(lignesDe(commandes.find((c) => c.numero === e.target.value), null, bornes)); }}>
                {commandes.map((c) => <option key={c.numero} value={c.numero}>{c.numero}</option>)}
              </select>
            </label>
          )}
          <fieldset className="dm-fiche-groupe" data-articles={commande?.articles === null ? 'illisible' : 'lus'}>
            <legend className="dm-etiquette">{RENVOI.articles} {numero}</legend>
            {commande?.articles === null && <p className="message-etat etat-attention">{RENVOI.illisible}</p>}
            <ul className="dm-renvoi-liste">
              {lignes.map((l) => {
                const nom = l.genre === 'libre' ? l.sku || RENVOI.reference.toLocaleLowerCase('fr-FR') : nomDe(l);
                const erreur = erreurDe(l);
                const idErreur = `${id}-e${l.cle}`;
                return (
                  <li key={l.cle} className="dm-renvoi-ligne" data-ligne-renvoi={l.genre} data-garde={l.garde ? '' : undefined}>
                    {l.genre === 'libre' ? (
                      <label className="champ-etiquete dm-renvoi-nom"><span className="dm-etiquette">{RENVOI.reference}</span>
                        <input ref={l.cle === cleLibre ? vide : undefined} name="sku" className="champ" maxLength={80} value={l.sku} onChange={(e) => changer(l.cle, { sku: e.target.value })} autoCapitalize="characters" autoComplete="off" spellCheck={false}
                          aria-invalid={erreur !== undefined} aria-describedby={erreur === undefined ? undefined : idErreur} />
                      </label>
                    ) : (
                      <div className="dm-renvoi-nom">
                        {l.genre === 'commande' ? (
                          <label className="dm-fiche-case"><input type="checkbox" checked={l.garde} onChange={(e) => changer(l.cle, { garde: e.target.checked })} aria-label={RENVOI.garder(nom)} /><span>{nom}</span></label>
                        ) : <span>{nom}</span>}
                        <span className="caption secondaire"><span className="code">{l.sku}</span>{l.max !== null ? ` · ${RENVOI.commandes(l.max)}` : ` · ${RENVOI.ajoute}`}</span>
                        {l.garde && <input type="hidden" name="sku" value={l.sku} />}
                      </div>
                    )}
                    <label className="champ-etiquete dm-renvoi-quantite"><span className="dm-etiquette">{RENVOI.quantite}</span>
                      <input name={l.garde ? 'quantite' : undefined} className="champ" type="number" inputMode="numeric" min={1} max={bornes.quantite} value={l.quantite} disabled={!l.garde}
                        onChange={(e) => changer(l.cle, { quantite: e.target.value })} aria-label={RENVOI.quantiteDe(nom)} aria-invalid={erreur !== undefined} aria-describedby={erreur === undefined ? undefined : idErreur} />
                    </label>
                    {l.genre !== 'commande' && <button type="button" className="lien-bouton" onClick={() => retirer(l.cle)} aria-label={RENVOI.retirerDe(nom)}>{RENVOI.retirer}</button>}
                    {erreur !== undefined && <p id={idErreur} className="dm-raison marge-nulle dm-renvoi-erreur" data-erreur-ligne>{erreur}</p>}
                  </li>
                );
              })}
            </ul>
            {commande !== undefined && commande.sansReference.length > 0 && <p className="caption secondaire marge-nulle">{RENVOI.sansReference(commande.sansReference)}</p>}
          </fieldset>
          <div className="dm-fiche-groupe" role="group" aria-label={RENVOI.ajouterTitre} data-ajouter-article>
            <label className="champ-etiquete" htmlFor={`${id}-recherche`}><span className="dm-etiquette">{RENVOI.ajouterTitre}</span></label>
            <div className="form-ligne">
              <input id={`${id}-recherche`} className="champ dm-renvoi-recherche" type="search" maxLength={100} placeholder={RENVOI.ajouterChamp} value={recherche} autoComplete="off" onChange={(e) => setRecherche(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); lancerRecherche(); } }} />
              <button type="button" className="bouton bouton-secondaire" onClick={lancerRecherche} disabled={trouves.etat === 'cherche'}>{RENVOI.chercher}</button>
              <button type="button" className="lien-bouton" onClick={() => ajouter(null)}>{RENVOI.ajouterReference}</button>
            </div>
            <div aria-live="polite">
              {trouves.etat === 'cherche' && <p className="caption secondaire marge-nulle">{RENVOI.chercheEnCours}</p>}
              {trouves.etat === 'panne' && <p className="dm-raison marge-nulle">{RENVOI.rechercheEnPanne}</p>}
              {trouves.etat === 'ok' && trouves.articles.length === 0 && <p className="caption secondaire marge-nulle">{RENVOI.rienTrouve}</p>}
              {trouves.etat === 'ok' && trouves.articles.length > 0 && (
                <ul className="dm-renvoi-trouves">
                  {trouves.articles.map((a) => (
                    <li key={a.sku}>
                      <span>{nomDe(a)} <span className="caption secondaire code">{a.sku}</span></span>
                      {dansLaListe(a.sku) ? <span className="caption secondaire">{RENVOI.dejaDansLaListe}</span>
                        : <button type="button" className="bouton bouton-secondaire" onClick={() => prendre(a)} aria-label={`${RENVOI.ajouter} ${nomDe(a)}`}>{RENVOI.ajouter}</button>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {commande?.autreAdresse ? <p className="message-etat etat-attention" data-autre-adresse>{RENVOI.autreAdresse}</p>
            : <BlocAdresse lignes={commande?.adresse ?? null} pointRelais={commande?.pointRelais === true} />}
          <fieldset className="dm-fiche-groupe dm-renvoi-constats">
            <legend className="dm-etiquette">{RENVOI.pourquoi}</legend>
            {constats.map((c) => (
              <label className="dm-fiche-case" key={c}>
                <input type="radio" name="constat" value={c} checked={constat === c} onChange={() => setConstat(c)} />
                <span>{RENVOI.constat[c]}</span>
              </label>
            ))}
          </fieldset>
          <label className="dm-fiche-case">
            <input type="checkbox" name="confirme" value="oui" required checked={confirme} onChange={(e) => setConfirme(e.target.checked)} />
            <span>{RENVOI.confirme}</span>
          </label>
          {etat.malgre !== null && (
            <label className="dm-fiche-case" data-malgre={etat.malgre}>
              <input type="checkbox" name="malgre" value="oui" checked={malgre} onChange={(e) => setMalgre(e.target.checked)} />
              <span>{RENVOI.malgre[etat.malgre]}</span>
            </label>
          )}
          {etat.statut !== 'repos' && (
            <div ref={message} tabIndex={-1} role={etat.statut === 'refus' ? 'alert' : 'status'} className={`message-etat ${etat.statut === 'refus' ? 'etat-attention' : 'etat-envoi'}`} data-issue-renvoi={etat.statut}>
              <p className="marge-nulle">{etat.texte}</p>
              {etat.lien !== null && <a href={etat.lien} target="_blank" rel="noopener noreferrer">{RENVOI.ouvrirBrouillon}</a>}
            </div>
          )}
          <div className="form-ligne">
            <button type="submit" value="renvoi" className="bouton bouton-principal" disabled={enCours} data-preparer-renvoi-bouton={dossierId}>{enCours ? RENVOI.enCours : RENVOI.bouton}</button>
            {/* Sans la case ni la contrainte des champs : un brouillon n'expédie rien, le serveur contrôle les articles. */}
            <button type="submit" value="brouillon" formNoValidate className="bouton bouton-secondaire" disabled={enCours} aria-describedby={`${id}-brouillon`} data-brouillon-bouton>{RENVOI.boutonBrouillon}</button>
          </div>
          <p id={`${id}-brouillon`} className="caption secondaire marge-nulle">{RENVOI.brouillonAide}</p>
        </form>
      )}
    </section>
  );
}
