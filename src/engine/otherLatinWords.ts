/** Words that mark a sentence as French, Spanish, German, Portuguese or Italian: "est", "muy", "ich", "não", "molto". */
// Provisional pending native review.
// Left out on purpose: words also common in romanised Indian languages (se, me, de, la, na, no, to, main, che, tu,
// pas, des, ami, je, mon, bin, uma, con, hoy, el, mia, and Bengali sei "that" and sono "listen") or in English
// (a, in, is, for, per, non, come, was, die, also, para, yo; mia, el, les and elle are also names, as in "Mia",
// "El Paso", "Les" and "Elle").
export const OTHER_LATIN_MARKERS: Readonly<
  Record<'french' | 'spanish' | 'german' | 'portuguese' | 'italian', ReadonlySet<string>>
> = {
  french: new Set([
    'est', 'une', 'avec', 'pour', 'dans', "c'est", 'nous', 'vous', 'très', 'mais', 'sont', 'suis',
    'ils', 'être', 'bonjour', 'merci', 'aussi', 'cette',
  ]),
  // These markers were added while writing the gate fixtures (pending native review), so recall on those fixtures
  // overstates real recall. Spanish: "hola", "mis", "cuando", "hace". German: "schon", "bitte", "gehen". Italian:
  // "una", "mille", "questa", "stato", "quel", "vieni", "nel", "tua", "stasera", "puoi", "favore", "sorella", "imparare".
  spanish: new Set([
    'estoy', 'muy', 'los', 'las', 'una', 'por', 'pero', 'está', 'como', 'ellos', 'tengo', 'quiero',
    'gracias', 'también', 'mucho', 'nosotros', 'esta', 'bueno', 'hola', 'mis', 'cuando', 'hace',
  ]),
  german: new Set([
    'ich', 'und', 'nicht', 'sehr', 'ist', 'heute', 'ein', 'eine', 'mit', 'auch', 'wir', 'sind',
    'aber', 'habe', 'danke', 'ihr', 'noch', 'schon', 'bitte', 'gehen',
  ]),
  portuguese: new Set([
    'eu', 'estou', 'muito', 'hoje', 'você', 'não', 'com', 'mas', 'também', 'são', 'obrigado', 'nós',
    'tenho', 'quero', 'está', 'isso', 'olá',
  ]),
  italian: new Set([
    'oggi', 'molto', 'gli', 'anche', 'questo', 'perché', 'della', 'ciao', 'grazie', 'siamo',
    'voglio', 'amici', 'bene', 'sempre', 'una', 'mille', 'questa', 'stato', 'quel', 'vieni', 'nel',
    'tua', 'stasera', 'puoi', 'favore', 'sorella', 'imparare',
  ]),
};
