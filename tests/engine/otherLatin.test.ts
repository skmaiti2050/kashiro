import { describe, expect, it } from 'vitest';
import { isOtherLatinSentence } from '../../src/engine/otherLatin';

describe('isOtherLatinSentence', () => {
  it.each([
    "C'est la vie, mon ami, je suis très content.",
    'Estoy muy contento hoy con mis amigos.',
    'Ich bin heute sehr glücklich und müde.',
    'Eu estou muito feliz hoje com você.',
    'Oggi sono molto felice con gli amici.',
    'Estoy muy contento hoy',
    'ESTOY MUY CONTENTO HOY',
  ])('is true for %s', (sentence) => {
    expect(isOtherLatinSentence(sentence)).toBe(true);
  });

  it.each([
    'main ghar se aa raha hoon',
    'kal meeting hai but main late hoon',
    'mujhe tumse milna hai na',
    'We met at the café for a rendezvous.',
    'The quick brown fox jumps over the lazy dog.',
    'Muy bien.',
    'sei kotha sono',
    'Mia sent her résumé yesterday.',
    'El Niño brought rain to the El Paso café.',
    '',
  ])('is false for %j', (sentence) => {
    expect(isOtherLatinSentence(sentence)).toBe(false);
  });

  it('treats a decomposed é like the precomposed one', () => {
    // one marker word (nous) plus the accent decides, so the accent must survive as a letter
    expect(isOtherLatinSentence('Nous voulons un caf\u00e9 ici')).toBe(true);
    expect(isOtherLatinSentence('Nous voulons un caf\u0065\u0301 ici')).toBe(true);
  });

  it('matches a curly apostrophe like a straight one', () => {
    expect(isOtherLatinSentence('C\u2019est la vie, mon ami, je suis tr\u00e8s content.')).toBe(true);
  });

  it('does not take romanised Bengali je and mon for French', () => {
    expect(isOtherLatinSentence('ami jani je mon bhalo nei')).toBe(false);
  });
});
