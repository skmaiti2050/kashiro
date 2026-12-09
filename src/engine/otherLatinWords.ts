/** Words that mark a sentence as French, Spanish, German, Portuguese or Italian: "est", "muy", "ich", "não", "molto". */
// Provisional pending native review.
// Left out on purpose: words also common in romanised Indian languages (se, me, de, la, na, no, to, main, che, tu,
// pas, des, ami) or in English (a, in, is, for, per, non, come, was, die, also, para, yo).
export const OTHER_LATIN_MARKERS: Readonly<
  Record<'french' | 'spanish' | 'german' | 'portuguese' | 'italian', ReadonlySet<string>>
> = {
  french: new Set([
    'est', 'une', 'les', 'avec', 'pour', 'dans', "c'est", 'je', 'nous', 'vous', 'très', 'mais', 'sont', 'suis',
    'mon', 'elle', 'ils', 'être', 'bonjour', 'merci', 'aussi', 'cette',
  ]),
  spanish: new Set([
    'estoy', 'muy', 'los', 'las', 'una', 'por', 'pero', 'está', 'como', 'hoy', 'ellos', 'tengo', 'quiero',
    'gracias', 'también', 'mucho', 'nosotros', 'esta', 'bueno', 'hola',
  ]),
  german: new Set([
    'ich', 'und', 'nicht', 'sehr', 'ist', 'bin', 'heute', 'ein', 'eine', 'mit', 'auch', 'wir', 'sind',
    'aber', 'habe', 'danke', 'ihr', 'noch', 'schon',
  ]),
  portuguese: new Set([
    'eu', 'estou', 'muito', 'hoje', 'você', 'não', 'uma', 'com', 'mas', 'também', 'são', 'obrigado', 'nós',
    'tenho', 'quero', 'está', 'isso', 'olá',
  ]),
  italian: new Set([
    'oggi', 'sono', 'molto', 'gli', 'anche', 'questo', 'perché', 'della', 'con', 'ciao', 'grazie', 'siamo',
    'voglio', 'sei', 'amici', 'bene', 'sempre', 'una',
  ]),
};
