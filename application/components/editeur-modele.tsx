'use client';
// Éditeur d'un modèle (page /modeles/[code]) : texte du .md entier, aperçu rendu par le serveur sur des variables d'exemple fictives
// (parseur du moteur, rien n'est écrit), enregistrement en nouvelle version active après confirmation. Aucune aide à la rédaction.
import { startTransition, useActionState, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { apercu, apercuTexte, enregistrer, enregistrerTexte } from '../app/(app)/modeles/commandes-modeles.ts';
import type { EtatApercu, EtatTexte } from '../app/(app)/modeles/commandes-modeles.ts';
import { LIEN_MAX, VALEUR_MAX, controleTexte, libelleVariable, segmentsDe, signesTapes, texteDe } from '../lib/modeles.ts';
import type { Segment } from '../lib/modeles.ts';
import { versReponseType } from '../lib/variables-reponse.ts';
import { DEPART_REPONSE, REFUS_TEXTE_EQUIPE, REPONSES_TYPES, VALEURS_EQUIPE } from '../lib/vocabulaire-equipe.ts';

const VIDE: EtatApercu = { erreur: null, objet: null, corps: null, pieces: [], sansNumero: null };

// Lot L13 : la saisie est un état du composant (textarea contrôlé) et l'aperçu part d'un bouton hors soumission (type="button", FormData bâti ici).
// Un bouton à `formAction` dans le formulaire déclenchait la réinitialisation du formulaire de React 19 après l'action : le texte revenait à la
// version chargée et la saisie était perdue après « Voir l'aperçu ». Ici, l'aperçu ne soumet rien, donc ne réinitialise rien ; la case de
// confirmation reste cochée aussi.
// `attendue` : empreinte de la version effective au chargement ; le serveur refuse l'enregistrement si elle a changé depuis (version_changee).
// `principal` : faux quand l'éditeur de l'équipe est déjà sur la page (réponses types T) : un seul bouton en encre par page.
export function EditeurModele({ code, contenu, attendue, principal = true, origine = null }: { code: string; contenu: string; attendue: string; principal?: boolean; origine?: string | null }) {
  const [etat, demanderApercu, enCours] = useActionState(apercu, VIDE);
  const [texte, setTexte] = useState(contenu);
  const voirApercu = () => {
    const f = new FormData();
    f.set('code', code);
    f.set('contenu', texte);
    startTransition(() => demanderApercu(f));
  };
  return (
    <form action={enregistrer} className="md-editeur" data-editeur={code}>
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="attendue" value={attendue} />
      {origine !== null && <input type="hidden" name="origine" value={origine} />}
      <label className="md-champ">
        <span className="caption-mono secondaire">Texte du modèle (format du fichier : le bloc entre ``` est envoyé)</span>
        <textarea className="champ md-texte" name="contenu" value={texte} onChange={(e) => setTexte(e.target.value)} spellCheck lang="fr" rows={18} required />
      </label>
      <div className="md-boutons">
        <button type="button" className="bouton bouton-secondaire" onClick={voirApercu} disabled={enCours}>
          {enCours ? 'Aperçu…' : 'Voir l’aperçu'}
        </button>
      </div>
      <section className="md-apercu" aria-live="polite" aria-label="Aperçu rendu" data-apercu={etat.erreur !== null ? 'erreur' : etat.corps !== null ? 'rendu' : 'vide'}>
        {etat.erreur !== null && <p className="md-erreur marge-nulle" role="alert">{etat.erreur}</p>}
        {etat.corps !== null && (
          <>
            <p className="caption-mono secondaire marge-nulle">Objet : {etat.objet ?? 'réponse dans le fil (« Re: » + objet du message de la cliente)'}</p>
            <pre className="md-rendu">{etat.corps}</pre>
            {etat.sansNumero !== null && (
              <details>
                <summary className="caption secondaire">Variante sans n° de commande</summary>
                <pre className="md-rendu">{etat.sansNumero}</pre>
              </details>
            )}
            {etat.pieces.length > 0 && <p className="caption secondaire marge-nulle">Pièce jointe : <span className="code">{etat.pieces.join(', ')}</span></p>}
          </>
        )}
        {etat.erreur === null && etat.corps === null && <p className="caption secondaire marge-nulle">L&apos;aperçu rend le texte saisi, sans l&apos;enregistrer.</p>}
      </section>
      <label className="rg-case">
        <input type="checkbox" name="confirme" value="oui" required />
        <span>Je confirme : ce texte devient la version active, utilisée par les prochains brouillons et envois de ce modèle.</span>
      </label>
      <button type="submit" className={`bouton ${principal ? 'bouton-principal' : 'bouton-secondaire'} md-enregistrer`}>Enregistrer la version</button>
    </form>
  );
}

// --- Lot U7 : éditeur de l'équipe (docs/ux-equipe.md §3.8 bis) ---
// Texte simple, dans une zone éditable en texte brut (contenteditable « plaintext-only » : le collage arrive sans mise en forme). Les informations
// remplies pour chaque cliente (`{prenom}`…) sont des marqueurs non éditables : on ne les tape pas, on écrit autour, on peut en retirer ou en rajouter.
// La zone n'est pas un enfant géré par React : son contenu initial est du HTML bâti ici (texte échappé, marqueurs) et le navigateur le modifie ; React ne
// le réconcilie jamais (la même chaîne d'un rendu à l'autre), donc un refus rendu par l'action laisse le texte tapé en place. Annuler le recharge.
// `data-texte-brow-x` : seul porteur de l'application (garde de lib/mots-equipe.spec.ts) ; le texte de Brow.X n'est pas le vocabulaire de l'application.
const echapper = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const marqueur = (nom: string): string =>
  `<span class="rt-variable" contenteditable="false" data-variable="${echapper(nom)}">${echapper(libelleVariable(nom))}</span>`;
// Valeur à renseigner (H10) : case non éditable, nommée par sa description ; elle se remplace par le champ de la même valeur, sous le texte.
const aRenseigner = (nom: string, description: string): string =>
  `<span class="rt-a-renseigner" contenteditable="false" data-marqueur="${echapper(nom)}">${echapper(VALEURS_EQUIPE.marqueur(description))}</span>`;
export const htmlDuTexte = (segments: readonly Segment[], descriptions: Readonly<Record<string, string>> = {}): string =>
  segments.map((x) => ('variable' in x ? marqueur(x.variable) : 'marqueur' in x ? aRenseigner(x.marqueur, descriptions[x.marqueur] ?? x.marqueur) : echapper(x.texte))).join('');

// Lecture de la zone en segments : texte, marqueurs, retours à la ligne (« \n » du texte brut, ou <br> et blocs qu'un navigateur peut insérer).
export function lireZone(racine: HTMLElement): Segment[] {
  const out: Segment[] = [];
  const texte = (t: string) => {
    const dernier = out.at(-1);
    if (dernier !== undefined && 'texte' in dernier) dernier.texte += t; else out.push({ texte: t });
  };
  const finit = () => { const d = out.at(-1); return d === undefined || ('texte' in d && d.texte.endsWith('\n')); };
  const visiter = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) { texte((n as Text).data); return; }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const e = n as HTMLElement;
    if (e.dataset.variable !== undefined) { out.push({ variable: e.dataset.variable }); return; }
    if (e.dataset.marqueur !== undefined) { out.push({ marqueur: e.dataset.marqueur }); return; }
    if (e.tagName === 'BR') {
      // Le <br> final qu'un navigateur ajoute pour montrer une dernière ligne vide n'est pas un retour à la ligne de plus.
      if (e.nextSibling === null && e.parentNode === racine && finit() && out.length > 0) return;
      texte('\n');
      return;
    }
    const bloc = e.tagName === 'DIV' || e.tagName === 'P';
    if (bloc && !finit()) texte('\n');
    e.childNodes.forEach(visiter);
  };
  racine.childNodes.forEach(visiter);
  return out;
}

const SANS_REFUS: EtatTexte = { refus: null };

// Le prénom ne va que dans la ligne « Bonjour …, » (core/modeles.ts) : « Ajouter » le pose là, et seulement s'il manque et que la ligne existe.
// « Bonjour, » ou « Bonjour , » (marqueur retiré, l'espace reste) : la ligne qui attend le prénom.
const BONJOUR_SANS_PRENOM = /^Bonjour[ \t\u00a0]*(,?)[ \t\u00a0]*$/m;
const aPrenom = (texte: string) => texte.includes('{prenom}');

// `valeurs` : valeurs à renseigner du texte (H10), avec leur description en mots simples ; chacune a son champ sous le texte (nom `valeur_<nom>`).
// `depart` : réponses enregistrées par l'équipe (« Partir d'une réponse enregistrée », H12 c) ; `permises` : variables que ce texte peut recevoir.
// Le texte choisi remplace celui de la zone, côté navigateur seulement, après traduction de ses variables par la table fermée ; rien n'est
// enregistré tant que la personne ne clique pas sur « Enregistrer » (même contrôle serveur que toute saisie).
// `departChoisi` (réunion du 2026-12-17) : réponse enregistrée déjà choisie (lien « Utiliser pour… » de la liste des réponses de l'équipe) ; son texte
// est montré, rien n'est remplacé avant « Utiliser ce texte », rien n'est enregistré avant « Enregistrer ».
export function EditeurTexte({ code, corps, attendue, variables, retour = null, valeurs = [], depart = [], permises = variables, origine = null, departChoisi = '' }: {
  code: string; corps: string; attendue: string; variables: readonly string[]; retour?: string | null; origine?: string | null; departChoisi?: string;
  valeurs?: readonly { nom: string; description: string }[];
  depart?: readonly { id: number; titre: string; texte: string }[]; permises?: readonly string[];
}) {
  const descriptions = Object.fromEntries(valeurs.map((v) => [v.nom, v.description]));
  const initial = useRef(htmlDuTexte(segmentsDe(corps), descriptions));
  const zone = useRef<HTMLDivElement>(null);
  const plage = useRef<Range | null>(null);
  const id = useId();
  const [refusLocal, setRefusLocal] = useState<string | null>(null);
  const [etat, envoyer, enCours] = useActionState(async (avant: EtatTexte, f: FormData) => enregistrerTexte(avant, f), SANS_REFUS);
  const [modifie, setModifie] = useState(false);
  const [texteCourant, setTexteCourant] = useState(corps);
  // MODELES-APERCU-EQUIPE : « Voir comme la cliente » rend le texte saisi par le même chemin que l'enregistrement, sans rien écrire ; un bouton hors
  // soumission (comme l'aperçu de l'administration) : le formulaire n'est pas réinitialisé, la saisie reste.
  const [vu, demanderApercu, apercuEnCours] = useActionState(apercuTexte, VIDE);
  const voirApercu = (e: { currentTarget: HTMLButtonElement }) => {
    const form = e.currentTarget.form;
    if (form === null || zone.current === null) return;
    const f = new FormData(form);
    f.set('corps', texteDe(lireZone(zone.current)));
    startTransition(() => demanderApercu(f));
  };

  // Dernière position du curseur dans la zone : « Ajouter » y pose le marqueur, même après le clic sur le bouton.
  useEffect(() => {
    const noter = () => {
      const sel = document.getSelection();
      if (sel && sel.rangeCount > 0 && zone.current?.contains(sel.anchorNode)) plage.current = sel.getRangeAt(0).cloneRange();
    };
    document.addEventListener('selectionchange', noter);
    return () => document.removeEventListener('selectionchange', noter);
  }, []);

  const changement = useCallback(() => {
    setModifie(true);
    setRefusLocal(null);
    if (zone.current) setTexteCourant(texteDe(lireZone(zone.current)));
  }, []);
  // Variables proposées : le prénom seulement s'il manque et que « Bonjour, » l'attend ; les autres telles que la page les donne.
  const proposees = variables.filter((v) => v !== 'prenom' || (!aPrenom(texteCourant) && BONJOUR_SANS_PRENOM.test(texteCourant)));

  const ajouter = (nom: string) => {
    const z = zone.current;
    if (z === null) return;
    if (nom === 'prenom') {
      // « Bonjour, » devient « Bonjour {prenom}, » : le seul endroit où le moteur l'accepte.
      const t = texteDe(lireZone(z)).replace(BONJOUR_SANS_PRENOM, 'Bonjour {prenom}$1');
      z.innerHTML = htmlDuTexte(segmentsDe(t), descriptions);
      z.focus();
      changement();
      return;
    }
    const gabarit = document.createElement('template');
    gabarit.innerHTML = marqueur(nom);
    const m = gabarit.content.firstChild!;
    const r = plage.current && z.contains(plage.current.startContainer) ? plage.current : (() => { const x = document.createRange(); x.selectNodeContents(z); x.collapse(false); return x; })();
    r.deleteContents();
    r.insertNode(m);
    // Curseur après le marqueur, la zone garde le focus.
    const apres = document.createRange();
    apres.setStartAfter(m);
    apres.collapse(true);
    z.focus();
    const sel = document.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(apres);
    plage.current = apres.cloneRange();
    changement();
  };

  const [choisie, setChoisie] = useState(depart.some((d) => String(d.id) === departChoisi) ? departChoisi : '');
  // Réponse reprise dans la zone, pas encore enregistrée : dit sous le choix jusqu'à « Annuler » ou l'enregistrement.
  const [reprise, setReprise] = useState<string | null>(null);
  const vueChoisie = depart.find((d) => String(d.id) === choisie) ?? null;
  const partirDe = () => {
    const z = zone.current;
    const r = vueChoisie;
    if (z === null || r === null) return;
    const t = versReponseType(r.texte, permises);
    if (!t.ok) { setRefusLocal(DEPART_REPONSE.sans(t.sans.map((n) => DEPART_REPONSE.variables[n] ?? libelleVariable(n)))); return; }
    z.innerHTML = htmlDuTexte(segmentsDe(t.texte), descriptions);
    z.focus();
    changement();
    setReprise(r.titre);
  };

  const annuler = () => {
    if (zone.current) {
      zone.current.innerHTML = initial.current;
      // Les champs des valeurs à renseigner reviennent vides, comme le texte (revue de la tranche 3a).
      zone.current.closest('form')?.querySelectorAll<HTMLInputElement>('input[data-valeur]').forEach((c) => { c.value = ''; });
    }
    setModifie(false);
    setRefusLocal(null);
    setTexteCourant(corps);
    setReprise(null);
  };

  const soumettre = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); // pas de réinitialisation du formulaire par React : la case reste cochée, le texte reste
    if (zone.current === null) return;
    const segments = lireZone(zone.current);
    const texte = texteDe(segments);
    const controle = controleTexte(code, texte);
    if (controle === 'texte_cloture') { setRefusLocal(REFUS_TEXTE_EQUIPE.cloture); return; }
    if (signesTapes(segments)) { setRefusLocal(REFUS_TEXTE_EQUIPE.signes); return; }
    if (controle === 'numero_une_fois') { setRefusLocal(REFUS_TEXTE_EQUIPE.numeroUneFois); return; }
    const f = new FormData(e.currentTarget);
    f.set('corps', texte);
    setRefusLocal(null);
    startTransition(() => envoyer(f));
  };

  const refus = refusLocal ?? etat.refus;
  // Retour du dernier enregistrement : seulement tant que rien n'a changé et qu'aucun refus n'est dit (jamais « Enregistré » au-dessus d'un refus).
  const montrerRetour = retour !== null && !modifie && refus === null;
  // Parcours réel (2026-11-18, défaut 6) : après l'envoi, le focus restait sur le corps de la page. Il va au message (refus ou retour), lu tout de suite.
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (refus !== null || montrerRetour) message.current?.focus(); }, [refus, montrerRetour]);
  return (
    <form className="rt-editeur" data-editeur-equipe={code} onSubmit={soumettre} noValidate={false}>
      {montrerRetour && <p ref={message} tabIndex={-1} className="rg-message md-fait marge-nulle" role="status" data-retour="">{retour}</p>}
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="attendue" value={attendue} />
      {/* Éditeur ouvert depuis le canvas d'un flux : l'enregistrement y revient (relu côté serveur, lib/canvas.ts retourCanvas). */}
      {origine !== null && <input type="hidden" name="origine" value={origine} />}
      {depart.length > 0 && (
        <div className="rt-depart" id="depart" role="group" aria-labelledby={`${id}-depart`} data-depart-reponse="">
          <label className="rt-etiquette" id={`${id}-depart`} htmlFor={`${id}-choix`}>{DEPART_REPONSE.titre}</label>
          <div className="rt-depart-ligne">
            {/* Réunion du 2026-12-17 : choisir ne fait rien d'autre que montrer le texte ; « Utiliser ce texte » le pose, « Enregistrer » l'enregistre. */}
            <select id={`${id}-choix`} className="champ" value={choisie} onChange={(e) => setChoisie(e.target.value)} data-depart-choix="">
              <option value="">{DEPART_REPONSE.choisir}</option>
              {depart.map((d) => <option key={d.id} value={d.id}>{d.titre}</option>)}
            </select>
            <button type="button" className="bouton bouton-secondaire" onClick={partirDe} disabled={choisie === ''} data-depart-reprendre="">{DEPART_REPONSE.reprendre}</button>
          </div>
          {vueChoisie !== null && <pre className="md-rendu rt-depart-texte" data-depart-texte="">{vueChoisie.texte}</pre>}
          {reprise !== null && modifie
            ? <p className="rg-message etat-attention marge-nulle" role="status" data-depart-repris="">{DEPART_REPONSE.reprise(reprise)}</p>
            : <p className="caption secondaire marge-nulle">{DEPART_REPONSE.aide}</p>}
        </div>
      )}
      <span className="rt-etiquette" id={`${id}-etiquette`}>{REPONSES_TYPES.champ}</span>
      <div
        ref={zone}
        className="rt-texte"
        contentEditable="plaintext-only"
        role="textbox"
        aria-multiline="true"
        aria-labelledby={`${id}-etiquette`}
        aria-describedby={`${id}-aide`}
        spellCheck
        lang="fr"
        data-texte-brow-x=""
        onInput={changement}
        dangerouslySetInnerHTML={{ __html: initial.current }}
      />
      <p className="rt-aide caption" id={`${id}-aide`}>{REPONSES_TYPES.aide}{valeurs.length > 0 ? ` ${REPONSES_TYPES.aideValeurs}` : ''}</p>
      {proposees.length > 0 && (
        <div className="rt-ajouts" role="group" aria-label={REPONSES_TYPES.ajouter}>
          <span className="caption secondaire" aria-hidden="true">{REPONSES_TYPES.ajouter}</span>
          {proposees.map((v) => (
            <button key={v} type="button" className="rt-ajout" onMouseDown={(e) => e.preventDefault()} onClick={() => ajouter(v)} data-ajout={v}>
              {libelleVariable(v)}
            </button>
          ))}
        </div>
      )}
      {valeurs.length > 0 && (
        <fieldset className="rt-valeurs" data-valeurs-a-renseigner="">
          <legend className="rt-etiquette">{VALEURS_EQUIPE.titre}</legend>
          <p className="caption secondaire marge-nulle">{VALEURS_EQUIPE.intro}</p>
          {valeurs.map((v) => (
            <label key={v.nom} className="champ-etiquete">
              <span className="caption">{VALEURS_EQUIPE.champ(v.description)}</span>
              <input name={`valeur_${v.nom}`} className="champ" type="text" maxLength={v.nom.startsWith('lien_') ? LIEN_MAX : VALEUR_MAX} autoComplete="off" onInput={() => { setModifie(true); setRefusLocal(null); }} data-valeur={v.nom} />
            </label>
          ))}
        </fieldset>
      )}
      <section className="md-apercu" aria-live="polite" aria-label={REPONSES_TYPES.apercuTitre} data-apercu-equipe={vu.erreur !== null ? 'erreur' : vu.corps !== null ? 'rendu' : 'vide'}>
        {vu.erreur !== null && <p className="md-erreur marge-nulle" role="alert">{vu.erreur}</p>}
        {vu.corps !== null && (
          <>
            <p className="caption secondaire marge-nulle">{REPONSES_TYPES.objet} : {vu.objet ?? REPONSES_TYPES.apercuObjetFil}</p>
            <pre className="md-rendu" data-rendu-cliente="">{vu.corps}</pre>
          </>
        )}
        <p className="caption secondaire marge-nulle">{REPONSES_TYPES.apercuAide}</p>
      </section>
      {refus !== null && <p ref={message} tabIndex={-1} className="rg-message md-refus marge-nulle" role="alert" data-refus-equipe="">{refus}</p>}
      {/* ENREGISTRER-TEXTE-1228 : le clic sur « Enregistrer » est la confirmation ; l'historique permet de revenir. */}
      <input type="hidden" name="confirme" value="oui" />
      <p className="caption secondaire marge-nulle">{REPONSES_TYPES.effet}</p>
      <div className="rt-actions">
        <button type="submit" className="bouton bouton-principal" disabled={enCours}>{enCours ? REPONSES_TYPES.enregistrement : REPONSES_TYPES.enregistrer}</button>
        <button type="button" className="bouton bouton-secondaire" onClick={voirApercu} disabled={apercuEnCours} data-voir-cliente="">{apercuEnCours ? REPONSES_TYPES.voirEnCours : REPONSES_TYPES.voir}</button>
        <button type="button" className="bouton bouton-secondaire" onClick={annuler} disabled={!modifie || enCours}>{REPONSES_TYPES.annuler}</button>
      </div>
    </form>
  );
}
