type Tone = 'ok' | 'running' | 'error' | 'stale' | 'unknown';

const labels: Record<Tone, string> = {
  ok: '正常', running: '処理中', error: 'エラー', stale: '更新遅延', unknown: '未確認',
};

const timeFormat = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export default function OllamaHealth({data}: {data: {status?: string; updatedAt?: string | null} | null}) {
  const status = data?.status && Object.hasOwn(labels, data.status) ? data.status as Tone : 'unknown';
  const time = data?.updatedAt ? Date.parse(data.updatedAt) : NaN;
  return <div className={`ov-ollama-health ${status}`} aria-label="Ollama 稼働状況">
    <strong>Ollama</strong>
    <span role="status">{labels[status]}</span>
    <small>最終更新: {Number.isFinite(time)
      ? <time dateTime={data!.updatedAt!}>{timeFormat.format(time)} JST</time> : '未取得'}</small>
  </div>;
}
