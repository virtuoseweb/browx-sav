// Coquille commune de Mes chiffres (§K.1) : la feuille de style des pages et des graphiques. Un layout ne reçoit pas les paramètres d'URL : le sélecteur,
// le fil d'Ariane et le bandeau de fraîcheur sont rendus par chaque page, avec l'état de l'URL. Aucune garde ici : celle du layout de (app) et celles des
// pages et routes suffisent (une route d'export refait la sienne).
import type { ReactNode } from 'react';
import './chiffres.css';

export default function LayoutChiffres({ children }: { children: ReactNode }) {
  return <div className="cf-pages">{children}</div>;
}
