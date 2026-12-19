// Affichage seulement (lot UI 6) : un « ! », « ? », « : », « ; » ou « » » ne part jamais seul à la ligne, et « « » ne reste pas en fin de ligne.
// Le texte envoyé n'est pas touché : la fonction ne sert qu'aux aperçus (réponses types, carte « Le service aurait… »).
export const insecables = (t: string): string =>
  t.replace(/ ([!?:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
