// Retouche du brouillon (COPILOTE-1218) : la signature de l'équipe, en fin de champ, est mise de côté avant l'appel et remise après ;
// l'IA ne la voit ni ne la change. Sans signature reconnue, tout le texte est retouché et rien n'est ajouté.
export function separerSignature(texte: string, signature: string): { corps: string; signature: string } {
  const t = texte.replace(/\r\n?/g, '\n').replace(/\s+$/u, '');
  const s = signature.trim();
  if (s === '' || !t.endsWith(s)) return { corps: t, signature: '' };
  return { corps: t.slice(0, t.length - s.length).replace(/\s+$/u, ''), signature: `\n\n${s}` };
}
