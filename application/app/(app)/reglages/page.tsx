// Réglages (docs/application.md §2, phase 6) : lecture et modification de l'interrupteur, d'envoi_actif, des alertes, du plafond, du mode
// et du disjoncteur de chaque flux ; lancement d'un passage ; journal de qui a changé quoi. Formulaires serveur sans JavaScript : chaque
// changement demande une case de confirmation qui nomme l'effet (vérifiée aussi côté serveur). Ce qui arrête est proposé à toute l'équipe ;
// ce qui peut faire partir des envois, aux adresses d'administration seulement (store/reglages.ts, à trancher par Simon).
import type { ReactNode } from 'react';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur } from '../../../lib/declencheur.ts';
import { EnTete, EtatVide, Marqueur, Section, Vide, dateParis } from '../../../lib/affichage.tsx';
import { MODE_PASSAGE, libelleFlux } from '../../../lib/libelles.ts';
import type { Famille } from '../../../lib/affichage.tsx';
import { FLUX } from '../../../../store/db.ts';
import { CLE_CAMPAGNE_JOURNAL, CLE_LANCEMENT, CLE_LEVEE_MANUEL, CLE_MAIN_PRISE, CLE_MAIN_RENDUE, CLE_RELANCE_FIL, reglagesAffiches, requeteJournal, roleDe } from '../../../../store/reglages.ts';
import { libelleCleJournal, phraseJournal } from '../../../lib/journal-reglages.ts';
import type { ReglageAffiche, Role } from '../../../../store/reglages.ts';
import { MODES_PASSAGE } from '../../../../store/schema.ts';
import { changer, lancer } from './commandes-reglages.ts';
import './reglages.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Réglages · SAV Brow.X' };

const LIGNES_JOURNAL = 50;

const REFUS: Record<string, string> = {
  reserve_admin: 'Refusé : ce changement peut faire partir des envois, il est réservé aux adresses d\'administration.',
  confirmation_requise: 'Refusé : la case de confirmation n\'était pas cochée.',
  verification_requise: 'Refusé : fermer un disjoncteur demande de cocher la vérification du jeu d\'or et des 20 actions en ombre.',
  valeur_invalide: 'Refusé : valeur invalide (destinataires des alertes : des adresses e-mail valides, 10 au plus).',
  cle_inconnue: 'Refusé : réglage inconnu.',
  auteur_invalide: 'Refusé : adresse de session illisible.',
  jeton_absent: 'Refusé : le serveur n\'a pas de jeton de déclenchement.',
};
const LANCEMENT: Record<string, { texte: string; famille: Famille }> = {
  accepte: { texte: 'Passage demandé : GitHub a accepté le lancement (le passage apparaît dans quelques secondes).', famille: 'etat-envoi' },
  ambigu: { texte: 'Issue inconnue : GitHub n\'a pas répondu à temps. Vérifier l\'onglet Actions avant de relancer.', famille: 'etat-attention' },
};

// Nom de chaque réglage en clair ; la clé technique (envoi_actif, mode_flux_1…) n'apparaît qu'en infobulle (docs/design.md §7).
const LIBELLES: Record<string, string> = {
  interrupteur_arret: 'Interrupteur d\'arrêt', envoi_actif: 'Envoi réel', envoi_manuel_actif: 'Envoi manuel depuis les dossiers',
  alertes_actives: 'Alertes par e-mail', alertes_destinataires: 'Destinataires des alertes', mode_cron: 'Mode du passage planifié',
  plafond_envois_passage: 'Plafond d\'envois par passage', [CLE_LANCEMENT]: 'Passage lancé', [CLE_RELANCE_FIL]: 'Flux relancé pour un fil',
  [CLE_LEVEE_MANUEL]: 'Levée d\'une issue incertaine', [CLE_MAIN_PRISE]: 'Prise de main', [CLE_MAIN_RENDUE]: 'Retour au service', [CLE_CAMPAGNE_JOURNAL]: 'Campagne',
};
// « le Flux 1 », « le flux Précision » : un flux nommé par son numéro garde sa majuscule, Précision se lit avec « flux ».
const leFlux = (f: string): string => (/^flux_\d+$/.test(f) ? `le ${libelleFlux(f)}` : `le flux ${libelleFlux(f)}`);
const duFlux = (f: string): string => leFlux(f).replace(/^le /, 'du ');
const libelle = (cle: string): string => LIBELLES[cle] ?? libelleCleJournal(cle)
  ?? (cle.startsWith('mode_') ? `Mode ${duFlux(cle.slice(5))}` : cle.startsWith('disjoncteur_') ? `Disjoncteur ${duFlux(cle.slice(12))}` : cle);
const modeEnClair = (m: string): string => (Object.hasOwn(MODE_PASSAGE, m) ? MODE_PASSAGE[m as keyof typeof MODE_PASSAGE].libelle : m);
// Titre de carte : le nom en clair, la clé en infobulle.
const Titre = ({ cle }: { cle: string }) => <h3 className="display-sm" title={cle}>{libelle(cle)}</h3>;

function Valeur({ r, rendu }: { r: ReglageAffiche; rendu: (v: string) => { texte: string; famille: Famille } }) {
  if (r.effective === null) return <Marqueur famille="etat-echec">illisible en base : écritures arrêtées, correction réservée à l&apos;administration</Marqueur>;
  const v = rendu(r.effective);
  return <Marqueur famille={v.famille}>{v.texte}{r.brute === null ? ' (par défaut)' : ''}</Marqueur>;
}

// Case de confirmation obligatoire, qui nomme l'effet ; le serveur la revérifie (confirme=oui).
function Confirmer({ effet }: { effet: string }) {
  return (
    <label className="rg-case">
      <input type="checkbox" name="confirme" value="oui" required />
      <span>Je confirme : {effet}</span>
    </label>
  );
}

// Un changement vers une valeur fixe : un formulaire, sa confirmation et son bouton (destructif pour un arrêt, secondaire sinon : la seule
// action principale de l'écran est « Lancer le passage maintenant », docs/design.md §1).
function Bascule({ cle, valeur, bouton, effet, arret, reserve, role, children }: {
  cle: string; valeur: string; bouton: string; effet: string; arret: boolean; reserve: boolean; role: Role; children?: ReactNode;
}) {
  if (reserve && role !== 'admin') return <p className="secondaire marge-nulle rg-reserve" data-reserve={cle} title="Réservé aux adresses d'administration (ADRESSES_ADMIN)">{bouton} : réservé aux adresses d&apos;administration (ce changement peut faire partir des envois).</p>;
  return (
    <form action={changer} className="rg-form" data-cle={cle} data-valeur={valeur}>
      <input type="hidden" name="cle" value={cle} />
      <input type="hidden" name="valeur" value={valeur} />
      {children}
      <Confirmer effet={effet} />
      <button type="submit" className={`bouton ${arret ? 'rg-destructif' : 'bouton-secondaire'}`}>{bouton}</button>
    </form>
  );
}

const ouiNon = (actif: Famille, coupe: Famille, texteOui: string, texteNon: string) => (v: string) =>
  (v === 'oui' ? { texte: texteOui, famille: actif } : { texte: texteNon, famille: coupe });

function Interrupteurs({ r, role }: { r: Record<string, ReglageAffiche>; role: Role }) {
  const arret = r.interrupteur_arret!;
  const envoi = r.envoi_actif!;
  const manuel = r.envoi_manuel_actif!;
  const alertes = r.alertes_actives!;
  return (
    <div className="cartes rg-cartes">
      <div className="carte" data-reglage="interrupteur_arret">
        <Titre cle="interrupteur_arret" />
        <Valeur r={arret} rendu={ouiNon('etat-echec', 'etat-envoi', 'arrêt demandé', 'aucun arrêt')} />
        {arret.effective !== 'oui' && (
          <Bascule cle="interrupteur_arret" valeur="oui" bouton="Arrêter le service" arret reserve={false} role={role}
            effet="aucune écriture (e-mail, ticket, brouillon) ne part tant que l'arrêt est actif" />
        )}
        {arret.effective !== 'non' && (
          <Bascule cle="interrupteur_arret" valeur="non" bouton="Lever l'arrêt" arret={false} reserve role={role}
            effet="les écritures reprennent, selon l'envoi réel, le mode de chaque flux et les disjoncteurs" />
        )}
      </div>
      <div className="carte" data-reglage="envoi_actif">
        <Titre cle="envoi_actif" />
        <Valeur r={envoi} rendu={ouiNon('etat-envoi', 'etat-ombre', 'actif', 'coupé')} />
        {envoi.effective !== 'non' && (
          <Bascule cle="envoi_actif" valeur="non" bouton="Couper l'envoi" arret reserve={false} role={role} effet="plus aucun e-mail ni ticket réel ne part" />
        )}
        {envoi.effective !== 'oui' && (
          <Bascule cle="envoi_actif" valeur="oui" bouton="Activer l'envoi" arret={false} reserve role={role}
            effet="les flux en mode envoi, disjoncteur fermé, écrivent réellement (e-mails aux clients, tickets Futurlog)" />
        )}
        {/* Le plafond borne l'envoi réel : il vit dans sa carte (quatre cartes, sans rangée à trou). */}
        <Plafond r={r.plafond_envois_passage!} role={role} />
      </div>
      <div className="carte" data-reglage="envoi_manuel_actif">
        <Titre cle="envoi_manuel_actif" />
        <Valeur r={manuel} rendu={ouiNon('etat-envoi', 'etat-ombre', 'actif', 'coupé')} />
        {manuel.effective !== 'non' && (
          <Bascule cle="envoi_manuel_actif" valeur="non" bouton="Couper l'envoi manuel" arret reserve={false} role={role}
            effet="plus aucun message écrit dans un dossier ne part (ceux en attente restent en attente)" />
        )}
        {manuel.effective !== 'oui' && (
          <Bascule cle="envoi_manuel_actif" valeur="oui" bouton="Activer l'envoi manuel" arret={false} reserve role={role}
            effet="un message écrit par l'équipe dans un dossier part réellement à la cliente, au passage suivant, quel que soit le mode des flux" />
        )}
      </div>
      <div className="carte" data-reglage="alertes_actives">
        <Titre cle="alertes_actives" />
        <Valeur r={alertes} rendu={ouiNon('etat-envoi', 'etat-ombre', 'actives', 'coupées')} />
        {alertes.effective !== 'non' && (
          <Bascule cle="alertes_actives" valeur="non" bouton="Couper les alertes" arret reserve={false} role={role} effet="les alertes restent en base, aucun e-mail ne part" />
        )}
        {alertes.effective !== 'oui' && (
          <Bascule cle="alertes_actives" valeur="oui" bouton="Activer les alertes" arret={false} reserve role={role}
            effet="les alertes partent par e-mail aux destinataires des alertes" />
        )}
        <Destinataires r={r.alertes_destinataires!} role={role} />
      </div>
    </div>
  );
}

// Lot L13 : liste d'adresses de l'ÉQUIPE (jamais une cliente), au plus 10 ; elle ne s'affiche que sur cette page, et seulement à l'administration (qui
// seule peut la changer) ; l'équipe voit le nombre et peut vider la liste (plus aucune alerte). Vide, aucune alerte ne part, même actives.
function Destinataires({ r, role }: { r: ReglageAffiche; role: Role }) {
  const n = r.effective === null ? null : r.effective === '' ? 0 : r.effective.split(',').length;
  return (
    <div className="rg-sous" data-reglage="alertes_destinataires" data-destinataires={n ?? 'illisible'}>
      <Titre cle="alertes_destinataires" />
      {n === null
        ? <Marqueur famille="etat-echec">illisible en base : aucune alerte ne partira, correction réservée à l&apos;administration</Marqueur>
        : n === 0
          ? <Marqueur famille="etat-attention">aucun destinataire : aucune alerte ne partira</Marqueur>
          : <Marqueur famille="etat-envoi">{n} destinataire{n > 1 ? 's' : ''}</Marqueur>}
      {role === 'admin' ? (
        <form action={changer} className="rg-form" data-cle="alertes_destinataires">
          <input type="hidden" name="cle" value="alertes_destinataires" />
          <label className="rg-champ">
            <span className="caption-mono secondaire">Adresses de l&apos;équipe, une par ligne (10 au plus)</span>
            <textarea className="champ" name="valeur" rows={4} spellCheck={false} autoComplete="off" defaultValue={(r.effective ?? '').split(',').join('\n')} />
          </label>
          <Confirmer effet="les alertes partent à ces adresses de l'équipe, et à elles seules (laisser vide : aucune alerte ne part)" />
          <button type="submit" className="bouton bouton-secondaire">Changer les destinataires</button>
        </form>
      ) : (
        <>
          {n !== null && n !== 0 && (
            <Bascule cle="alertes_destinataires" valeur="" bouton="Vider la liste" arret reserve={false} role={role} effet="plus aucune alerte ne part par e-mail (elles restent en base)" />
          )}
          <p className="secondaire marge-nulle">Changer les adresses est réservé aux adresses d&apos;administration ; vider la liste est permis à toute l&apos;équipe.</p>
        </>
      )}
    </div>
  );
}

function Plafond({ r, role }: { r: ReglageAffiche; role: Role }) {
  const actuel = r.effective === null ? null : Number(r.effective);
  return (
    <div className="rg-sous" data-reglage="plafond_envois_passage">
      <Titre cle="plafond_envois_passage" />
      <Valeur r={r} rendu={(v) => ({ texte: `${v} envois au plus`, famille: 'etat-ombre' })} />
      <form action={changer} className="rg-form" data-cle="plafond_envois_passage">
        <input type="hidden" name="cle" value="plafond_envois_passage" />
        <label className="rg-champ">
          <span className="caption-mono secondaire">Nouveau plafond</span>
          <input className="champ" type="number" name="valeur" inputMode="numeric" min={1} required
            max={role === 'admin' || actuel === null ? 9999 : Math.max(1, actuel - 1)} defaultValue={actuel ?? undefined} />
        </label>
        <Confirmer effet="le nombre d'envois réels par passage change" />
        <button type="submit" className="bouton bouton-secondaire">Changer le plafond</button>
      </form>
      {role !== 'admin' && <p className="secondaire marge-nulle">Baisser le plafond est permis à toute l&apos;équipe ; le monter est réservé aux adresses d&apos;administration.</p>}
    </div>
  );
}

const FAMILLE_MODE: Record<string, Famille> = { ombre: 'etat-ombre', brouillon: 'etat-brouillon', envoi: 'etat-envoi' };

function Flux({ r, role }: { r: Record<string, ReglageAffiche>; role: Role }) {
  return (
    <div className="rg-flux">
      {FLUX.map((f) => {
        const mode = r[`mode_${f}`]!;
        const disj = r[`disjoncteur_${f}`]!;
        return (
          <div key={f} className="carte" data-flux={f}>
            <div className="rg-flux-tete">
              <h3 className="display-sm" title={f}>{libelleFlux(f)}</h3>
              <span className="rangee">
                <Valeur r={mode} rendu={(v) => ({ texte: `mode ${modeEnClair(v)}`, famille: FAMILLE_MODE[v] ?? 'etat-ombre' })} />
                <Valeur r={disj} rendu={(v) => (v === 'ouvert' ? { texte: 'disjoncteur ouvert', famille: 'etat-echec' } : { texte: 'disjoncteur fermé', famille: 'etat-envoi' })} />
              </span>
            </div>
            <form action={changer} className="rg-form" data-cle={`mode_${f}`}>
              <input type="hidden" name="cle" value={`mode_${f}`} />
              <label className="rg-champ">
                <span className="caption-mono secondaire">Mode du flux</span>
                {/* Équipe : ombre présélectionné (seul choix permis) ; l'option courante désactivée ne serait pas soumise. */}
                <select className="champ" name="valeur" defaultValue={role === 'admin' ? (mode.effective ?? 'ombre') : 'ombre'}>
                  {MODES_PASSAGE.map((m) => (
                    <option key={m} value={m} disabled={m !== 'ombre' && role !== 'admin'}>{modeEnClair(m)}{m !== 'ombre' && role !== 'admin' ? ' (administration)' : ''}</option>
                  ))}
                </select>
              </label>
              <Confirmer effet={`le mode ${duFlux(f)} change (brouillon et envoi : réservés à l'administration)`} />
              <button type="submit" className="bouton bouton-secondaire">Appliquer le mode</button>
            </form>
            {disj.effective !== 'ouvert' && (
              <Bascule cle={`disjoncteur_${f}`} valeur="ouvert" bouton="Ouvrir le disjoncteur" arret reserve={false} role={role}
                effet={`${leFlux(f)} n'écrit plus rien dehors jusqu'à sa fermeture`} />
            )}
            {disj.effective !== 'ferme' && (
              <Bascule cle={`disjoncteur_${f}`} valeur="ferme" bouton="Fermer le disjoncteur" arret={false} reserve role={role}
                effet={`${leFlux(f)} peut de nouveau écrire dehors, selon son mode`}>
                <label className="rg-case">
                  <input type="checkbox" name="verifie" value="oui" required />
                  <span>Le jeu d&apos;or passe à 0 erreur et les 20 dernières actions en ombre de ce flux ont été vérifiées (docs/routage.md §8.4).</span>
                </label>
                <p className="secondaire marge-nulle">
                  Fermer un flux ne remet pas à zéro le critère global : tant qu&apos;il tient sur ses 3 jours, le flux se rouvre au contrôle
                  suivant. Fermeture globale : <span className="code">jobs/disjoncteur.ts --fermer tous --accord-simon</span>.
                </p>
              </Bascule>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Lot L13 : plafond du passage planifié (mode_cron), réglé comme le mode d'un flux : ombre à toute l'équipe, brouillon et envoi à l'administration.
// Le moteur lit ce mode à chaque passage planifié et le prend comme plafond de chaque flux (store/db.ts, modeEffectif).
function PassagePlanifie({ r, role }: { r: ReglageAffiche; role: Role }) {
  return (
    <div className="cartes rg-cartes rg-cartes-une">
      <div className="carte" data-reglage="mode_cron">
        <Titre cle="mode_cron" />
        <Valeur r={r} rendu={(v) => ({ texte: `mode ${modeEnClair(v)}`, famille: FAMILLE_MODE[v] ?? 'etat-ombre' })} />
        <p className="secondaire marge-nulle">
          Plafond de chaque passage planifié, du bouton « Lancer le passage maintenant », des relances d&apos;un fil et des campagnes : un flux ne va jamais au-delà. En envoi, rien ne part encore tant que
          l&apos;envoi réel, le mode du flux et son disjoncteur ne l&apos;autorisent pas.
        </p>
        <form action={changer} className="rg-form" data-cle="mode_cron">
          <input type="hidden" name="cle" value="mode_cron" />
          <label className="rg-champ">
            <span className="caption-mono secondaire">Mode du passage planifié</span>
            <select className="champ" name="valeur" defaultValue={role === 'admin' ? (r.effective ?? 'ombre') : 'ombre'}>
              {MODES_PASSAGE.map((m) => (
                <option key={m} value={m} disabled={m !== 'ombre' && role !== 'admin'}>{modeEnClair(m)}{m !== 'ombre' && role !== 'admin' ? ' (administration)' : ''}</option>
              ))}
            </select>
          </label>
          <Confirmer effet="le mode des prochains passages (planifiés, lancés à la main, relances d'un fil et campagnes) change : en brouillon, ils écrivent des brouillons Gmail ; en envoi, les flux autorisés écrivent réellement (réservés à l'administration)" />
          <button type="submit" className="bouton bouton-secondaire">Appliquer le mode</button>
        </form>
      </div>
    </div>
  );
}

// Lot L7a : un seul choix, le passage dans le mode en vigueur (mode_cron en base, comme le planifié), lancé tout de suite et non planifié. Le mode
// affiché est relu en base ; illisible, le passage s'arrêterait sans rien décider (le moteur refuse une valeur inconnue).
function Lancement({ modeCron }: { modeCron: string | null }) {
  const jeton = jetonDeclencheur(process.env) !== null;
  const raison = !jeton ? 'Indisponible : le serveur n\'a pas de jeton de déclenchement.' : null; // lot L15 : ouvert à l'équipe
  return (
    <form action={lancer} className="carte rg-form" data-lancement={raison === null ? 'actif' : 'desactive'}>
      <p className="secondaire marge-nulle">
        Lance un passage tout de suite (hors horaires), dans le mode en vigueur, celui du passage planifié. Il décide les fils nouveaux comme le
        planifié l&apos;aurait fait. Le mode est un plafond : en envoi, rien ne part tant que l&apos;envoi réel, le mode du flux et son disjoncteur ne l&apos;autorisent pas.
      </p>
      <p className="marge-nulle">
        <span className="secondaire" title="mode_cron">Mode en vigueur : </span>
        {modeCron === null ? <Marqueur famille="etat-echec">illisible en base</Marqueur> : <span className="fort" data-mode-cron={modeCron}>{modeEnClair(modeCron)}</span>}
      </p>
      <fieldset className="rg-fieldset" disabled={raison !== null}>
        <Confirmer effet={`un passage démarre maintenant sur GitHub Actions, dans le mode en vigueur${modeCron === null ? '' : ` (${modeEnClair(modeCron)})`}`} />
        <button type="submit" className="bouton bouton-principal">Lancer le passage maintenant</button>
      </fieldset>
      {raison !== null && <p className="rg-raison marge-nulle" role="note" title={jeton ? undefined : 'GITHUB_JETON_DECLENCHEUR'}>{raison}</p>}
    </form>
  );
}

async function Journal() {
  const lignes = await requeteJournal(base().db, LIGNES_JOURNAL);
  if (lignes.length === 0) return <EtatVide variante="ligne">Aucun changement journalisé.</EtatVide>;
  return (
    <div className="tableau-cadre">
      <table className="empilable compacte">
        <caption className="masque">Journal des réglages et des passages lancés</caption>
        <thead><tr><th>Quand</th><th>Qui</th><th>Réglage</th><th>Changement</th><th>Issue</th></tr></thead>
        <tbody>
          {lignes.map((l) => {
            const p = phraseJournal(l);
            return (
              <tr key={l.id} data-journal={l.id}>
                <td data-libelle="Quand" data-rang="1" className="code">{dateParis(l.le)}</td>
                <td data-libelle="Qui" data-rang="2" className="code identifiant">{l.auteur}</td>
                <td data-libelle="Réglage" data-rang="1" className="td-souple" title={l.cle}>{libelle(l.cle)}</td>
                <td data-libelle="Changement" data-rang="3" className="rg-coupe" title={p.codes}>{p.changement}</td>
                <td data-libelle="Issue" data-rang="2" title={l.motif ?? undefined}>{p.motif ?? <Vide />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Message({ q }: { q: Record<string, string | string[] | undefined> }) {
  const un = (k: string): string | null => (typeof q[k] === 'string' ? q[k] : null);
  const refus = un('refus');
  const fait = un('fait');
  const inchange = un('inchange');
  const lancement = un('lancement');
  if (refus !== null) return <p className="rg-message etat-echec" role="alert">{REFUS[refus] ?? 'Refusé.'}</p>;
  if (fait !== null) return <p className="rg-message etat-envoi" role="status">Réglage enregistré et journalisé : {libelle(fait)}.</p>;
  if (inchange !== null) return <p className="rg-message etat-ombre" role="status">Aucun changement : {libelle(inchange)} avait déjà cette valeur.</p>;
  if (lancement !== null) {
    const l = LANCEMENT[lancement] ?? { texte: `Lancement refusé par GitHub (${lancement.replace(/^refus_/, '')}).`, famille: 'etat-echec' as const };
    return <p className={`rg-message ${l.famille}`} role="status">{l.texte}</p>;
  }
  return null;
}

export default async function Reglages({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) ?? 'equipe';
  const [r, q] = await Promise.all([reglagesAffiches(base().db), searchParams]);
  const modeCron = r.mode_cron!.effective; // null : illisible en base
  return (
    <>
      <EnTete
        titre="Réglages"
        phrase={<>
          Chaque changement est relu par le moteur et journalisé. Rôle : <span className="fort" data-role={role}>{role === 'admin' ? 'administration' : 'équipe'}</span>
          {role !== 'admin' && <> : vous pouvez arrêter (interrupteur, envoi, alertes, mode ombre, disjoncteur ouvert, plafond plus bas), lancer un passage, relancer un fil et prendre la main ; lever l&apos;arrêt, activer l&apos;envoi et ouvrir un mode restent à l&apos;administration.</>}
        </>}
      />
      <Message q={q} />
      <Section titre="Service" id="titre-service"><Interrupteurs r={r} role={role} /></Section>
      <Section titre="Passage planifié" id="titre-planifie"><PassagePlanifie r={r.mode_cron!} role={role} /></Section>
      <Section titre="Flux" id="titre-flux"><Flux r={r} role={role} /></Section>
      <Section titre="Lancer le passage maintenant" id="titre-lancement"><Lancement modeCron={modeCron} /></Section>
      <Section titre="Journal" id="titre-journal"><Journal /></Section>
    </>
  );
}
