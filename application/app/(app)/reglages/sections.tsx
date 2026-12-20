// Les cinq questions de /reglages et leur tête (conception `h12/reglages-h13.md` §3) : props pures (lectures faites, rôle, retour), aucune lecture.
// Chaque section rend les entrées de l'inventaire qui y vivent, dans leur ordre ; Administration n'est jamais rendue pour l'équipe (filtre serveur).
import { EtiquetteEcran } from '../../../components/etiquette-ecran.tsx';
import { perimetreActif } from '../../../lib/perimetre.ts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EtatVide, Marqueur, dateParis } from '../../../lib/affichage.tsx';
import { compteurConnaissance } from '../../../lib/etat-service.ts';
import { libelleCleJournal, phraseJournal } from '../../../lib/journal-reglages.ts';
import { phraseVersionApi } from '../../../lib/actions-reglages.ts';
import { texteSurPourEquipe } from '../../../lib/mots-equipe.ts';
import { SIGNATURE_EQUIPE } from '../../../lib/libelles.ts';
import { CODES_EQUIPE } from '../../../lib/modeles.ts';
import {
  BOUTONS, FAIT_REGLAGE_AUTRE, FAIT_REGLAGE_EQUIPE, INCHANGE_REGLAGE, NAVIGATION, REFUS_INCONNU, REFUS_REGLAGE, REGLAGES_EQUIPE,
} from '../../../lib/vocabulaire-equipe.ts';
import { GesteConfirme, MessageReglage, typo } from './gabarits.tsx';
import type { Action } from './gabarits.tsx';
import { cleDeAncre, entree, entreesDe, equipeVoitRangee, sectionDeCle } from './inventaire.ts';
import type { PartSeul, SectionReglages } from './inventaire.ts';
import { RangeeDe } from './rangees.tsx';
import type { Contexte, Retour as Requete } from './rangees.tsx';
import type { LecturesReglages } from './lecture.ts';

export type Retour = Requete;
export const SECTIONS: readonly { id: SectionReglages; titre: string; court: string; phrase: string }[] = [
  { id: 'seul', titre: 'Que fait le service seul ?', court: 'Ce qu’il fait seul', phrase: 'Ce que le service fait sans votre clic, et ce qui le retient.' },
  { id: 'prepare', titre: 'Que vous prépare-t-il ?', court: 'Ce qu’il prépare', phrase: 'Ce que le service prépare pour vous, et ce qui part après votre clic.' },
  { id: 'limites', titre: 'Quelles sont ses limites ?', court: 'Ses limites', phrase: 'Ce que le service ne dépasse jamais. Seul Simon peut relever une limite ; vous pouvez en baisser certaines.' },
  { id: 'textes', titre: 'Textes et délais', court: 'Textes et délais', phrase: 'Ce que vos réponses disent, et quand le service relance.' },
  { id: 'administration', titre: 'Administration', court: 'Administration', phrase: 'Réglages réservés à Simon. L’équipe ne voit pas cette partie.' },
];

const un = (q: Retour, k: string): string | null => (typeof q[k] === 'string' ? q[k] : null);
const LANCEMENT: Readonly<Record<string, string>> = {
  accepte: 'La tournée est demandée : elle commence dans quelques secondes.',
  ambigu: 'Je ne sais pas si la tournée est partie. Regardez le journal du jour avant de relancer.',
};

// Retour d'un changement hors des rangées : en tête pour la pause et un refus sans rangée connue, au-dessus de la tournée pour son lancement. Celui
// d'une rangée est rendu dans la rangée (rangees.tsx RetourRangee).
export function Retour({ q, ou, role }: { q: Retour; ou: 'haut' | 'tournee'; role: 'equipe' | 'admin' }) {
  const [refus, fait, inchange, a, lancement] = [un(q, 'refus'), un(q, 'fait'), un(q, 'inchange'), un(q, 'a'), un(q, 'lancement')];
  if (ou === 'tournee') {
    if (lancement === null && refus !== 'jeton_absent') return null;
    const t = refus === 'jeton_absent' ? 'La tournée n’a pas pu être lancée : ce bouton n’est pas disponible pour l’instant.'
      : LANCEMENT[lancement!] ?? 'La tournée n’a pas pu être lancée. Réessayez dans une minute.';
    return <MessageReglage texte={t} famille={lancement === 'accepte' ? 'etat-envoi' : 'etat-attention'} alerte={lancement !== 'accepte'} code={lancement ?? refus ?? undefined} />;
  }
  const ancre = refus !== null ? a : fait ?? inchange;
  const cle = ancre === null ? null : cleDeAncre(ancre);
  const section = cle === null ? (refus !== null && refus !== 'jeton_absent' ? 'haut' : null) : sectionDeCle(cle);
  if (section !== 'haut') return null;
  if (refus !== null) {
    const t = Object.hasOwn(REFUS_REGLAGE, refus) ? REFUS_REGLAGE[refus as keyof typeof REFUS_REGLAGE] : REFUS_INCONNU;
    return <MessageReglage texte={texteSurPourEquipe(t, REFUS_INCONNU)} famille="etat-echec" alerte code={refus} />;
  }
  const nom = cle === null ? '' : entree(cle)?.libelle ?? '';
  if (fait !== null) {
    const t = role === 'admin' ? `Enregistré et journalisé : ${nom}.` : texteSurPourEquipe(FAIT_REGLAGE_EQUIPE[cle!] ?? FAIT_REGLAGE_AUTRE, FAIT_REGLAGE_AUTRE);
    return <MessageReglage texte={t} famille="etat-envoi" alerte={false} code="fait" />;
  }
  return <MessageReglage texte={INCHANGE_REGLAGE} famille="etat-ombre" alerte={false} code="inchange" />;
}

// Un groupe nommé de plus de GROUPE_REPLIE_AU_DELA rangées est replié (la page faisait plus de 9 000 px) : ouvert quand un retour vise l'une
// de ses rangées ; un lien vers une rangée (#r-…) l'ouvre aussi (OuvrirAncre). `replier` faux : la section se replie déjà toute entière.
export const GROUPE_REPLIE_AU_DELA = 6;

function Groupes({ section, c, replier = true }: { section: SectionReglages; c: Contexte; replier?: boolean }) {
  const entrees = entreesDe(section).filter((e) => c.role === 'admin' || equipeVoitRangee(e, c.cartes));
  const groupes = [...new Set(entrees.map((e) => e.groupe ?? ''))];
  const ancre = un(c.q, 'a') ?? un(c.q, 'fait') ?? un(c.q, 'inchange');
  const cleVisee = ancre === null ? null : cleDeAncre(ancre);
  return groupes.map((g) => {
    const dans = entrees.filter((e) => (e.groupe ?? '') === g);
    const liste = (
      <ul className="carte rg-liste" aria-labelledby={g !== '' ? `g-${section}-${g.length}` : `t-${section}`}>
        {dans.map((e) => <RangeeDe key={e.ancre} e={e} c={c} />)}
      </ul>
    );
    const replie = replier && g !== '' && dans.length > GROUPE_REPLIE_AU_DELA;
    const ouvert = dans.some((e) => e.ancre === ancre || e.cle === ancre || (cleVisee !== null && e.cle === cleVisee));
    return (
      <div key={g || 'tete'} className="rg-groupe">
        {g !== '' && <p className="carte-libelle rg-groupe-titre" id={`g-${section}-${g.length}`}>{g}</p>}
        {replie ? (
          <details className="rg-replie" data-replie={`g-${section}-${g.length}`} open={ouvert || undefined}>
            <summary className="bouton bouton-secondaire">
              <span className="rg-geste-ferme">Voir les {dans.length} réglages</span><span className="rg-geste-ouvert">Replier</span>
            </summary>
            <div className="rg-replie-corps">{liste}</div>
          </details>
        ) : liste}
      </div>
    );
  });
}

export function Section({ id, children }: { id: SectionReglages; children: ReactNode }) {
  const s = SECTIONS.find((x) => x.id === id)!;
  return (
    <section className="rg-section" id={id} aria-labelledby={`t-${id}`}>
      <div className="rg-section-tete">
        <h2 className="display-sm" id={`t-${id}`}>{s.titre}</h2>
        <p className="marge-nulle secondaire">{s.phrase}</p>
      </div>
      {children}
    </section>
  );
}

// Ligne qui n'est pas une clé (lien, texte fixe, tournée) : mêmes gabarits, `data-ligne` au lieu de `data-r`.
function Ligne({ id, titre, etat, controle, children }: { id: string; titre: string; etat?: ReactNode; controle?: ReactNode; children?: ReactNode }) {
  return (
    <li className="rg-rangee" id={`r-${id}`} data-ligne={id}>
      <div className="rg-rangee-texte">
        <div className="rg-rangee-tete"><h3 className="carte-libelle rg-rangee-titre">{titre}</h3>{etat}</div>
        {children}
      </div>
      {controle !== undefined && <div className="rg-rangee-geste">{controle}</div>}
    </li>
  );
}

export function SectionSeul({ c }: { c: Contexte }) {
  return (
    <Section id="seul">
      <Groupes section="seul" c={c} />
      {/* Réunion du 17/12 : couper un sujet (partenariat, ambassadrice…) se fait sur l'écran des flux, que personne ne trouvait depuis Réglages ;
          raccourci visible ici pour l'administration (l'écran des flux lui est réservé, lib/role.ts ESPACE_SIMON). */}
      {c.role === 'admin' && (
        <ul className="carte rg-liste" aria-label="Couper un sujet">
          <Ligne id="couper-sujet" titre="Couper un sujet (partenariat, ambassadrice…)"
            controle={<Link className="bouton bouton-secondaire" href="/canvas#interrupteurs">Ouvrir les interrupteurs</Link>}>
            <p className="marge-nulle secondaire">Un sujet coupé ne prépare plus rien : ses demandes viennent à l’équipe.</p>
          </Ligne>
        </ul>
      )}
    </Section>
  );
}

export function SectionPrepare({ c, q, l, lancer }: { c: Contexte; q: Retour; l: LecturesReglages; lancer: Action }) {
  const mode = c.r.mode_cron?.effective ?? null;
  return (
    <Section id="prepare">
      <Retour q={q} ou="tournee" role={c.role} />
      <Groupes section="prepare" c={c} />
      <ul className="carte rg-liste" aria-label="Faire une tournée maintenant">
        <Ligne id="tournee" titre="Faire une tournée maintenant"
          controle={l.jeton && mode !== null ? (
            <details className="rg-geste" data-geste="tournee">
              <summary className="bouton bouton-secondaire"><span className="rg-geste-ferme">Lancer</span><span className="rg-geste-ouvert">{REGLAGES_EQUIPE.annuler}</span></summary>
              <form action={lancer} className="rg-confirmation">
                <input type="hidden" name="confirme" value="oui" />
                <p className="marge-nulle">Une tournée commence tout de suite, comme celles de 11 h et de 19 h 30 : rien ne part de plus que ce que les réglages permettent.</p>
                <button type="submit" className="bouton bouton-secondaire">Oui, lancer la tournée</button>
              </form>
            </details>
          ) : undefined}>
          <p className="marge-nulle secondaire">{l.jeton && mode !== null ? 'Hors des horaires, pour traiter tout de suite les nouvelles demandes.' : 'Indisponible pour l’instant.'}</p>
        </Ligne>
      </ul>
    </Section>
  );
}

// Équipe : les limites repliées (elle les lit rarement, la page reste courte) ; ouvertes quand un retour vise l'une d'elles.
export function SectionLimites({ c, q }: { c: Contexte; q: Retour }) {
  if (c.role === 'admin') return <Section id="limites"><Groupes section="limites" c={c} /></Section>;
  const n = entreesDe('limites').filter((e) => equipeVoitRangee(e, c.cartes)).length;
  return (
    <Section id="limites">
      <details className="rg-replie" data-replie="limites" open={visee(q, 'limites') || undefined}>
        <summary className="bouton bouton-secondaire">
          <span className="rg-geste-ferme">Voir les {n} limites</span><span className="rg-geste-ouvert">Replier les limites</span>
        </summary>
        <div className="rg-replie-corps"><Groupes section="limites" c={c} replier={false} /></div>
      </details>
    </Section>
  );
}

export function SectionTextes({ c, l }: { c: Contexte; l: LecturesReglages }) {
  const base = compteurConnaissance(l.aVerifier);
  return (
    <Section id="textes">
      <ul className="carte rg-liste" aria-label="Textes">
        <Ligne id="reponses-types" titre={REGLAGES_EQUIPE.reponsesTypes} controle={<Link className="bouton bouton-secondaire" href="/modeles">{REGLAGES_EQUIPE.lesVoir}</Link>}>
          <p className="marge-nulle secondaire">{l.textesModifies === null ? 'Je n’arrive pas à compter les textes modifiés.' : REGLAGES_EQUIPE.textes(CODES_EQUIPE.length, l.textesModifies)}</p>
        </Ligne>
        <Ligne id="signature" titre={REGLAGES_EQUIPE.signature}>
          <p className="marge-nulle rg-signature">{SIGNATURE_EQUIPE}</p>
          <p className="marge-nulle secondaire">{REGLAGES_EQUIPE.signaturePhrase}</p>
        </Ligne>
        <Ligne id="connaissance" titre={NAVIGATION.connaissance} etat={base === null ? undefined : <Marqueur famille={base.famille}>{base.libelle}</Marqueur>}
          controle={<Link className="bouton bouton-secondaire" href="/connaissance">Ouvrir</Link>}>
          <p className="marge-nulle secondaire">Les informations sur les produits et la livraison que le service peut reprendre dans une réponse.</p>
        </Ligne>
      </ul>
      <Groupes section="textes" c={c} />
    </Section>
  );
}

export function SectionAdministration({ c, q, l }: { c: Contexte; q: Retour; l: LecturesReglages }) {
  return (
    <details className="carte rg-admin" open={visee(q, 'administration') || undefined}>
      <summary className="rg-admin-titre display-sm">Administration <span className="caption secondaire">réservée à Simon</span></summary>
      <Section id="administration">
        <Groupes section="administration" c={c} />
        {/* Simon, 2026-11-22 : la marche et l'arrêt de chaque flux se règlent sur l'écran des flux ; ici, une seule ligne qui y renvoie. */}
        <ul className="carte rg-liste" aria-label="Marche et arrêt des flux">
          <Ligne id="marche-des-flux" titre="Marche et arrêt des flux"><p className="marge-nulle secondaire">Un interrupteur par flux, sur l’<Link href="/canvas#interrupteurs">écran des flux</Link>.</p></Ligne>
        </ul>
        <ul className="carte rg-liste" aria-label="Version de l’API Shopify">
          <Ligne id="version-api" titre="Version de l’API Shopify"><p className="marge-nulle secondaire">{phraseVersionApi(l.faits?.versionApi ?? null)}</p></Ligne>
        </ul>
        <Journal l={l} />
      </Section>
    </details>
  );
}
// Un retour (refus, fait, inchangé) vise une rangée de cette section : la partie repliée s'ouvre pour que le message se voie.
const visee = (q: Retour, section: SectionReglages): boolean => {
  const ancre = un(q, 'a') ?? un(q, 'fait') ?? un(q, 'inchange');
  const cle = ancre === null ? null : cleDeAncre(ancre);
  return cle !== null && sectionDeCle(cle) === section;
};

function Journal({ l }: { l: LecturesReglages }) {
  if (l.journal === null) return <p className="marge-nulle secondaire">Je n’arrive pas à lire le journal des réglages.</p>;
  if (l.journal.length === 0) return <p className="marge-nulle secondaire">Aucun changement journalisé.</p>;
  return (
    <div className="tableau-cadre" role="group" aria-labelledby="t-journal" tabIndex={0}>
      <p className="carte-libelle rg-groupe-titre" id="t-journal">Journal des 50 derniers changements</p>
      <table className="empilable compacte">
        <thead><tr><th>Quand</th><th>Qui</th><th>Réglage</th><th>Changement</th><th>Issue</th></tr></thead>
        <tbody>
          {l.journal.map((j) => {
            const p = phraseJournal(j);
            return (
              <tr key={j.id} data-journal={j.id}>
                <td data-libelle="Quand" className="code">{dateParis(j.le)}</td>
                <td data-libelle="Qui" className="code identifiant">{j.auteur}</td>
                <td data-libelle="Réglage" className="td-souple" title={j.cle}>{entree(j.cle)?.libelle ?? libelleJournal(j.cle)}</td>
                <td data-libelle="Changement" className="rg-coupe" title={p.codes}>{p.changement}</td>
                <td data-libelle="Issue" title={j.motif ?? undefined}>{p.motif ?? '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
const libelleJournal = (cle: string): string => libelleCleJournal(cle) ?? cle;

// Tête « En ce moment » (§3.2) : la phrase vraie, la ligne des réponses, la pause, puis ce qui part seul et ce qui attend un clic.
export function Tete({ phrase, part, pause, illisible, aConfirmer, aValider, role, action, q, titre }: {
  phrase: string; part: readonly PartSeul[]; pause: boolean; illisible: boolean; aConfirmer: number | null; aValider: number | null;
  role: 'equipe' | 'admin'; action: Action; q: Retour; titre: string;
}) {
  const attente = aConfirmer === null || aValider === null ? null : [
    aConfirmer > 0 ? `${aConfirmer} action${aConfirmer > 1 ? 's' : ''} à confirmer` : null,
    aValider > 0 ? `${aValider} remboursement${aValider > 1 ? 's' : ''} à valider` : null,
  ].filter((x): x is string => x !== null);
  return (
    <header className="rg-tete" id="haut" data-r="pause">
      <div className="rg-tete-haut">
        {perimetreActif()
          ? <div className="entete-titre"><h1 className="display-md">{titre}</h1><EtiquetteEcran /></div>
          : <h1 className="display-md">{titre}</h1>}
        {!pause ? <GesteConfirme ancre="pause" valeur="oui" bouton={BOUTONS.mettreEnPause} oui={REGLAGES_EQUIPE.ouiPause} effet={REGLAGES_EQUIPE.confirmerPause} destructif action={action} />
          : role === 'admin' ? <GesteConfirme ancre="pause" valeur="non" bouton="Reprendre le service" oui="Oui, reprendre" effet="Les écritures reprennent, selon les envois du service, le mode de chaque sujet et leurs pauses." destructif={false} action={action} />
            : <p className="marge-nulle secondaire">Seul Simon peut le relancer.</p>}
      </div>
      <Retour q={q} ou="haut" role={role} />
      {illisible ? (
        <div data-tete={0}>
          <EtatVide action={<Link className="bouton bouton-secondaire" href="/reglages">Réessayer</Link>}>{typo(phrase)}</EtatVide>
        </div>
      ) : <p className="rg-verite display-sm" data-tete={part.length}>{typo(phrase)}</p>}
      {!pause && !illisible && (
        <>
          <div className="rg-listes">
            <section className="carte rg-lecture" aria-labelledby="l-seul">
              <div className="rg-lecture-tete">
                <h2 id="l-seul" className="carte-libelle rg-lecture-titre">Part sans votre clic</h2>
                {part.length > 0 && <p className="caption rg-legende marge-nulle"><span className="rg-legende-filet" aria-hidden="true" />Trait noir à gauche : part sans votre clic</p>}
              </div>
              {part.length === 0 ? <p className="marge-nulle secondaire rg-lecture-vide">Rien pour l’instant : chaque envoi attend une personne.</p> : (
                <ul>{part.map((p) => <li key={p.ancre} className="rg-ligne-filet"><a href={`#r-${p.ancre}`}>{p.nom}</a><span className="caption secondaire">{p.groupe}</span></li>)}</ul>
              )}
            </section>
            <section className="carte rg-lecture" aria-labelledby="l-attend">
              <div className="rg-lecture-tete"><h2 id="l-attend" className="carte-libelle rg-lecture-titre">Attend votre clic dans {NAVIGATION.remboursements}</h2></div>
              {attente === null ? <p className="marge-nulle secondaire rg-lecture-vide">Je n’arrive pas à compter ce qui attend.</p>
                : attente.length === 0 ? <p className="marge-nulle secondaire rg-lecture-vide">Rien n’attend votre clic.</p>
                  : <ul>{attente.map((t) => <li key={t}><Link href="/remboursements">{t}</Link></li>)}</ul>}
              <p className="caption secondaire marge-nulle rg-toujours">
                Toujours à votre accord, dans chaque demande : les réclamations à Futurlog pour une erreur de produit ou un colis dit livré mais pas reçu, et le texte écrit par « Proposer une réponse ».
              </p>
            </section>
          </div>
        </>
      )}
    </header>
  );
}

export function Sommaire({ role }: { role: 'equipe' | 'admin' }) {
  const s = SECTIONS.filter((x) => role === 'admin' || x.id !== 'administration');
  const liens = <ul>{s.map((x) => <li key={x.id}><a href={`#${x.id}`}>{x.court}</a></li>)}</ul>;
  return (
    <>
      <nav className="rg-nav" aria-label="Sections des réglages"><p className="caption rg-nav-titre">Sections</p>{liens}</nav>
      <details className="rg-sommaire"><summary>Aller à une section</summary><nav aria-label="Sections des réglages, téléphone">{liens}</nav></details>
    </>
  );
}
