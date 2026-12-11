export const jobCategories = [
  ['property', '不動産・仕入れ', '#2563eb'],
  ['finance', '融資・会計', '#0f766e'],
  ['research', '物販・新規事業', '#7c3aed'],
  ['schedule', '予定・連絡・記録', '#be185d'],
  ['career', 'キャリア・求人', '#b45309'],
  ['system', 'システム・保守', '#475569'],
  ['other', 'その他・分類未確定', '#64748b'],
] as const;
export type JobCategory = typeof jobCategories[number][0];

export function jobCategory(category: string | null, title: string): JobCategory {
  const declared = (category ?? '').trim().toLowerCase();
  const aliases: Record<string, JobCategory> = {
    property: 'property', real_estate: 'property', finance: 'finance',
    research: 'research', commerce: 'research', schedule: 'schedule',
    career: 'career', system: 'system', ops: 'system',
  };
  if (Object.hasOwn(aliases, declared)) return aliases[declared];
  const s = declared + ' ' + title.toLowerCase();
  if (/信金|銀行|ローン|公庫|納税|決算|会計|融資|給与明細|freee/.test(s)) return 'finance';
  if (/内見|物件|仲介|戸建|不動産|買付|レインズ|terass|estate.?board/.test(s)) return 'property';
  if (/求人|キャリア|リモート|転職|応募/.test(s)) return 'career';
  if (/shopee|hanabi|物販|コンテナ|クラファン|実験|新規事業|リサーチ|ニュース/.test(s)) return 'research';
  if (/面談|日程|予定|カレンダー|リマインド|plaud|文字起こし|進捗|報告|wbs/.test(s)) return 'schedule';
  if (/監視|保守|稼働|同期|取得監査|cloudflare|github|引き継ぎ|統合db|ヘルス/.test(s)) return 'system';
  return 'other';
}
