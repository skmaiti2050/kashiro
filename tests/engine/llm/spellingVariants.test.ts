import { describe, it, expect } from 'vitest';
import { switchesVariant, variantKey } from '@/engine/llm/spellingVariants';

describe('variantKey', () => {
  it('folds न् before a consonant into anusvara', () => {
    expect(variantKey('हिन्दी')).toBe(variantKey('हिंदी'));
  });

  it('folds chandrabindu into anusvara', () => {
    expect(variantKey('माँ')).toBe(variantKey('मां'));
  });

  it('drops the nukta, precomposed (U+095B) or combining (ज + U+093C)', () => {
    expect(variantKey('\u095Bरूर')).toBe(variantKey('जरूर'));
    expect(variantKey('\u091C\u093Cरूर')).toBe(variantKey('जरूर'));
  });

  it('ड़ and ढ़ are letters, not optional nukta variants', () => {
    expect(variantKey('बड़ा')).not.toBe(variantKey('बडा'));
    expect(variantKey('पढ़ना')).not.toBe(variantKey('पडना'));
    expect(variantKey('\u095Cा')).not.toBe(variantKey('डा'));
    expect(variantKey('\u0921\u093Cा')).not.toBe(variantKey('डा'));
  });

  it('chandrabindu folds even where the pair differs in meaning (fails safe)', () => {
    expect(variantKey('हँस')).toBe(variantKey('हंस'));
  });

  it('कि and की are not variants', () => {
    expect(variantKey('कि')).not.toBe(variantKey('की'));
  });
});

describe('switchesVariant', () => {
  it('a switched spelling counts', () => {
    expect(switchesVariant('मुझे हिन्दी पसंद है।', 'मुझे हिंदी पसंद है।')).toBe(true);
  });

  it('the same sentence does not', () => {
    expect(switchesVariant('मुझे हिन्दी पसंद है।', 'मुझे हिन्दी पसंद है।')).toBe(false);
  });

  it('an added word with the spelling kept does not', () => {
    expect(switchesVariant('मुझे हिंदी पसंद है।', 'मुझे हिंदी बहुत पसंद है।')).toBe(false);
  });
});
