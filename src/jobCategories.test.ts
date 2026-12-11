import { describe, expect, it } from 'vitest';
import { jobCategory } from './jobCategories';

describe('automation dashboard categories', () => {
  it('retains any explicit recognised category before title inference', () => {
    expect(jobCategory('property','売却益と銀行ローン')).toBe('property');
  });
  it('classifies ambiguous jobs by the more specific finance category', () => {
    expect(jobCategory(null,'かながわ信金｜一棟アパート')).toBe('finance');
    expect(jobCategory(null,'銀行提出2件：完了まで毎時リマインド')).toBe('finance');
    expect(jobCategory(null,'物件Spaceの同期')).toBe('property');
  });
  it('does not let prototype property names bypass fallback', () => {
    expect(jobCategory('__proto__','不明')).toBe('other');
    expect(jobCategory(null,'PLAUD録音の文字起こし')).toBe('schedule');
    expect(jobCategory(null,'HANABI・Shopee自作検証')).toBe('research');
    expect(jobCategory(null,'求人の最新候補')).toBe('career');
  });
});
