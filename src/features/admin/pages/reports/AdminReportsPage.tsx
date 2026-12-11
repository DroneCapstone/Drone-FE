import { OPERATOR_PAGE_SIZE, OperatorPagination } from '../../../operator/components/OperatorPagination';
import { AdminTablePagination, AdminUnknownTotalPagination } from '../../components/AdminTablePagination';
import { formatAdminDate } from '../../utils/adminDateTime';
import { OperatorTable, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../../operator/components/OperatorTable";
import { invalidateAdminReads } from '../../api/adminHttp';
import { AdminDateRangePicker } from '../../components/AdminDateRangePicker';
import { AdminSelect } from '../../components/AdminSelect';
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Download, FileSpreadsheet, MessageSquare, Plane, RotateCw, Star, Wallet } from 'lucide-react';
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { AdminPageShell } from '../../components/AdminPageShell';
import { AdminApiError } from '../../api/adminOperationsApi';
import { adminReportsApi, type ReportKind, type MissionReportStatus, type RatingFilter } from '../../api/adminReportsApi';
import { adminDisplayText } from '../../utils/adminDisplayText';
import './AdminReportsPage.css';

type LoadState<T> = { key: string; phase: 'loading' | 'success' | 'error'; data?: T; error?: string };
function useReport<T>(key: string, load: () => Promise<T>, enabled = true) {
  const [state, setState] = useState<LoadState<T>>({ key, phase: 'loading' });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setState({ key, phase: 'loading' });
    load().then(data => { if (active) setState({ key, phase: 'success', data }); })
      .catch(error => { if (active) setState({ key, phase: 'error', error: reportError(error, 'Unable to load report. Please try again.') }); });
    return () => { active = false; };
    // The key contains every request parameter; the inline loader need not be stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, retry, enabled]);
  const current: LoadState<T> = state.key === key ? state : { key, phase: 'loading' };
  return { ...current, retry: () => { invalidateAdminReads(key.startsWith('rating') ? '/admin/orders/ratings' : '/admin/reports'); setRetry(v => v + 1); } };
}
function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="report-panel"><div className="report-panel-head"><h2>{title}</h2>{action}</div>{children}</section>;
}
function ReportContent<T>({ state, label, children }: { state: ReturnType<typeof useReport<T>>; label: string; children: (data: T) => ReactNode }) {
  if (state.phase === 'loading') return <OperatorLoadingState label={`Loading ${label}…`} compact />;
  if (state.phase === 'error') return <div className="report-message" role="alert"><span>{state.error}</span><button className="text-button" type="button" onClick={state.retry}>Retry</button></div>;
  return state.data === undefined ? null : <>{children(state.data)}</>;
}
function reportError(error: unknown, fallback: string) {
  if (error instanceof AdminApiError) {
    if (error.status === 401) return 'Your session has expired. Please sign in again.';
    if (error.status === 403) return 'You do not have permission to access this report.';
    if (error.status === 0) return 'Unable to connect. Check your connection and try again.';
  }
  return fallback;
}
const money = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'VND', currencyDisplay: 'code', maximumFractionDigits: 0 }).format(n);
// Report ranges are calendar dates in Vietnam, not rolling 24-hour windows.
type ChartPeriod = '1' | '7' | '30' | '90';
type ChartRange = { from: string; to: string };
const reportDayFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
});
function reportToday(now = new Date()) {
  const parts = reportDayFormat.formatToParts(now);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86400000;
function shiftDay(date: string, offset: number) {
  return new Date((dayNumber(date) + offset) * 86400000).toISOString().slice(0, 10);
}
function periodRange(today: string, period: ChartPeriod): ChartRange {
  if (period === '1') {
    const yesterday = shiftDay(today, -1);
    return { from: yesterday, to: yesterday };
  }
  return { from: shiftDay(today, 1 - Number(period)), to: today };
}
function chartRequestDays(today: string, from: string) { return dayNumber(today) - dayNumber(from) + 1; }
function filterChartDates<T extends { date: string }>(rows: T[], from: string, to: string) { return rows.filter(row => row.date >= from && row.date <= to); }
function ChartPeriodSelect({ label, period, custom, onChange }: {
  label: string; period: ChartPeriod; custom: boolean; onChange: (period: ChartPeriod) => void;
}) {
  return <AdminSelect className="report-chart-period" aria-label={`${label} period`} value={custom ? 'custom' : period} disabled={custom} onChange={event => onChange(event.target.value as ChartPeriod)}>
    <option value="1">Yesterday</option>
    <option value="7">Last 7 days</option>
    <option value="30">Last 30 days</option>
    <option value="90">Last 90 days</option>
    {custom && <option value="custom">Custom range</option>}
  </AdminSelect>;
}
const count = (n: number) => n.toLocaleString('en-US');
const cancellationReasonLabel = (reason: string) => adminDisplayText(reason).replace(/_/g, ' ').replace(/^./u, char => char.toUpperCase());
const cancellationShare = (orders: number, total: number) => total > 0 ? `${(orders / total * 100).toFixed(1)}%` : null;
const compact = (n: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const dateLabel = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const series = [{ label: 'Completed', color: '#16A36A' }, { label: 'Failed', color: '#E05252' }, { label: 'Cancelled', color: '#9CA3AF' }];

type ChartRow = { date: string; values: number[]; missionCount?: number };
type ChartGranularity = 'Daily' | 'Weekly' | 'Monthly';
type ChartBucket = {
  from: string;
  to: string;
  values: number[];
  missionCount?: number;
  hasData: boolean;
};

// Calendar buckets use Vietnam report dates already selected by the page.
// Weeks start on Monday; the first/last week or month is clipped to the range.
// Missing API dates have an empty slot, not an invented daily record.
function chartBuckets(rows: ChartRow[], range: ChartRange, seriesCount: number) {
  const days = dayNumber(range.to) - dayNumber(range.from) + 1;
  const granularity: ChartGranularity = days <= 31 ? 'Daily' : days <= 90 ? 'Weekly' : 'Monthly';
  const buckets: ChartBucket[] = [];
  const sorted = rows.filter(row => row.date >= range.from && row.date <= range.to)
    .slice().sort((a, b) => a.date.localeCompare(b.date));
  let rowIndex = 0;
  for (let from = range.from; from <= range.to;) {
    const date = new Date(dayNumber(from) * 86400000);
    const end = granularity === 'Daily' ? from : granularity === 'Weekly'
      ? shiftDay(from, (7 - date.getUTCDay()) % 7)
      : new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const to = end < range.to ? end : range.to;
    const bucket: ChartBucket = { from, to, values: Array<number>(seriesCount).fill(0), hasData: false };
    while (rowIndex < sorted.length && sorted[rowIndex].date <= to) {
      const row = sorted[rowIndex++];
      bucket.hasData = true;
      row.values.forEach((value, index) => { bucket.values[index] += value; });
      if (row.missionCount !== undefined) bucket.missionCount = (bucket.missionCount ?? 0) + row.missionCount;
    }
    buckets.push(bucket);
    if (to === range.to) break;
    from = shiftDay(to, 1);
  }
  return { buckets, granularity };
}

// Use readable tick steps (1, 2, 2.5, 5, 10 × powers of ten).
// Mission counts always have integer ticks; the upper limit never clips a bar.
function chartScale(max: number, currency: boolean) {
  if (max <= 0) return { step: 1, limit: 4, ticks: [0, 1, 2, 3, 4] };
  const rough = Math.max(1, max / (currency ? 5 : 4));
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].map(n => n * power)
    .find(n => n >= rough && (currency || Number.isInteger(n)))) ?? 10 * power;
  const intervals = Math.max(1, Math.ceil(max / step));
  return { step, limit: intervals * step, ticks: Array.from({ length: intervals + 1 }, (_, i) => i * step) };
}
const monthLabel = new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const tooltipDate = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
function bucketDateLabel(bucket: ChartBucket, granularity: ChartGranularity) {
  return granularity === 'Monthly' ? monthLabel.format(new Date(dayNumber(bucket.from) * 86400000)) : dateLabel(bucket.from);
}
function bucketRangeLabel(bucket: ChartBucket) {
  const start = tooltipDate.format(new Date(dayNumber(bucket.from) * 86400000));
  return bucket.from === bucket.to ? start : `${start} – ${tooltipDate.format(new Date(dayNumber(bucket.to) * 86400000))}`;
}
function DailyChart({ rows, range, labels, currency = false }: { rows: ChartRow[]; range: ChartRange; labels: { label: string; color: string }[]; currency?: boolean }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  if (!rows.length) return <p className="report-message">No data for this period.</p>;
  const { buckets, granularity } = chartBuckets(rows, range, labels.length);
  if (!buckets.length) return <p className="report-message">No data for this period.</p>;
  const max = buckets.reduce((highest, bucket) => Math.max(highest, bucket.values.reduce((a, b) => a + b, 0)), 0);
  const scale = chartScale(max, currency);
  const left = 58, right = 32, width = 480;
  const plot = width - left - right;
  const slot = plot / buckets.length;
  const xAt = (index: number) => left + slot * (index + 0.5);
  const bar = Math.min(36, slot * 0.68);
  const tickCount = buckets.length <= 7 ? buckets.length : granularity === 'Monthly' ? 5 : 6;
  const ticks = Array.from({ length: tickCount }, (_, i) => tickCount === 1 ? 0 : Math.round(i * (buckets.length - 1) / (tickCount - 1)));
  const activeIndex = buckets.findIndex(bucket => bucket.from === (hovered ?? focused));
  const active = buckets[activeIndex];
  const top = 10, height = 150;
  const baseline = top + height;
  const detailLabel = (bucket: ChartBucket) => `${bucketRangeLabel(bucket)}: ${bucket.hasData
    ? `${bucket.values.map((n, j) => `${labels[j].label}: ${currency ? money(n) : count(n)}`).join(' · ')}${bucket.missionCount !== undefined ? ` · Missions: ${count(bucket.missionCount)}` : ''}`
    : 'No data recorded'}`;
  return <>
    <div className="report-legend">{labels.map(item => <span key={item.label}><i style={{ background: item.color }} />{item.label}</span>)}<span className="report-unit">{granularity}{currency ? ' · VND' : ''}</span></div>
    <div className="report-chart-scroll" style={{ position: 'relative', overflow: 'hidden' }} onMouseLeave={() => setHovered(null)}>
      <svg viewBox={`0 0 ${width} 190`} role="group" aria-label={`${granularity} ${currency ? 'revenue bar chart' : 'mission status stacked bar chart'}, ${range.from} to ${range.to}`}>
        {scale.ticks.map(value => { const y = baseline - value / scale.limit * height; return <g key={value}><line x1={left} x2={width - right} y1={y} y2={y} stroke="var(--admin-border, var(--border))" /><text x={left - 8} y={y + 4} textAnchor="end" className="report-axis">{compact(value)}</text></g>; })}
        {buckets.map((bucket, index) => {
          let cumulative = 0;
          const x = xAt(index);
          return <g key={bucket.from}>
            {index === activeIndex && <rect x={x - slot / 2} y={top} width={slot} height={height} fill="var(--report-muted)" opacity={0.07} />}
            {bucket.hasData && bucket.values.map((v, j) => {
              const h = v / scale.limit * height;
              cumulative += h;
              return <rect key={j} x={x - bar / 2} y={baseline - cumulative} width={bar} height={h} fill={labels[j].color} />;
            })}
            <rect x={x - slot / 2} y={top} width={slot} height={height} fill="transparent" tabIndex={0} aria-label={detailLabel(bucket)}
              onMouseEnter={() => setHovered(bucket.from)} onFocus={() => setFocused(bucket.from)} onBlur={() => setFocused(null)} />
          </g>;
        })}
        {ticks.map(index => <text key={index} x={xAt(index)} y={baseline + 17} textAnchor="middle" className="report-axis">{bucketDateLabel(buckets[index], granularity)}</text>)}
      </svg>
      {active && <div aria-hidden="true" style={{ position: 'absolute', top: 4,
        ...(activeIndex < buckets.length / 2 ? { right: 8 } : { left: 8 }),
        maxWidth: 'calc(100% - 16px)', width: 220, boxSizing: 'border-box', pointerEvents: 'none',
        background: 'var(--report-surface)', color: 'var(--report-text)', border: '1px solid var(--report-border)',
        borderRadius: 6, padding: '9px 11px', fontSize: 12, boxShadow: '0 2px 8px rgba(0,0,0,.08)' }}>
        <strong style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>{bucketRangeLabel(active)}</strong>
        {active.hasData ? <>
          {labels.map((item, index) => <div key={item.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <span style={{ color: 'var(--report-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: item.color }} />{item.label}</span>
            <strong style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{currency ? money(active.values[index]) : count(active.values[index])}</strong>
          </div>)}
          {active.missionCount !== undefined && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 4 }}><span style={{ color: 'var(--report-muted)' }}>Missions</span><strong style={{ fontWeight: 600 }}>{count(active.missionCount)}</strong></div>}
        </> : <span style={{ color: 'var(--report-muted)' }}>No data recorded</span>}
      </div>}
    </div>
    <details className="report-details"><summary>Daily breakdown</summary><AdminTablePagination totalItems={rows.length} filterKey={JSON.stringify(rows.map(row => row.date))}>{(start, end) => (
<div className="report-table-scroll"><OperatorTable><TableHeader><TableRow><TableHead>Date</TableHead>{labels.map(s => <TableHead key={s.label}>{s.label}</TableHead>)}{currency && <TableHead>Missions</TableHead>}</TableRow></TableHeader><TableBody>{rows.slice(start, end).map((r, i) => <TableRow key={`${r.date}-${i}`}><TableCell>{formatAdminDate(r.date)}</TableCell>{r.values.map((v, j) => <TableCell key={j}>{currency ? money(v) : count(v)}</TableCell>)}{currency && <TableCell>{r.missionCount === undefined ? "—" : count(r.missionCount)}</TableCell>}</TableRow>)}</TableBody></OperatorTable></div>
)}</AdminTablePagination></details>
  </>;
}

type ReportTab = 'performance' | 'feedback';
const ratingPageSize = OPERATOR_PAGE_SIZE;
const reviewDate = formatAdminDate;
export function AdminReportsPage() {
  const [tab, setTab] = useState<ReportTab>('performance');
  const [rating, setRating] = useState<RatingFilter>('');
  const [page, setPage] = useState(0);
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');
  const invalidExportRange = !!exportFrom && !!exportTo && exportFrom > exportTo;
  const exportRange = { from_date: exportFrom || undefined, to_date: exportTo || undefined };
  const ratingSummary = useReport('rating-summary', () => adminReportsApi.ratings('', 1, 0), tab === 'feedback');
  const ratingRows = useReport(`rating-${rating}-${page}`, () => adminReportsApi.ratings(rating, ratingPageSize + 1, page * ratingPageSize), tab === 'feedback');
  const changeRating = (value: RatingFilter) => { setRating(value); setPage(0); };

  const [revenuePeriod, setRevenuePeriod] = useState<ChartPeriod>('30');
  const [missionPeriod, setMissionPeriod] = useState<ChartPeriod>('30');
  const [chartRange, setChartRange] = useState<ChartRange>({ from: '', to: '' });
  const today = reportToday();
  const custom = !!chartRange.from || !!chartRange.to;
  const chartRangeError = custom && (!chartRange.from || !chartRange.to ? 'Select a start and end date.' : chartRange.from > chartRange.to ? 'End date must be on or after the start date.' : chartRange.to > today || chartRange.from > today ? 'Dates cannot be in the future.' : '');
  const revenueRange = custom ? chartRange : periodRange(today, revenuePeriod);
  const missionRange = custom ? chartRange : periodRange(today, missionPeriod);
  const revenueDays = chartRangeError ? 0 : chartRequestDays(today, revenueRange.from);
  const missionDays = chartRangeError ? 0 : chartRequestDays(today, missionRange.from);
  const clearChartRange = () => {
    setChartRange({ from: '', to: '' });
    setRevenuePeriod('30');
    setMissionPeriod('30');
  };

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [showAllCancellationReasons, setShowAllCancellationReasons] = useState(false);
  const [status, setStatus] = useState<MissionReportStatus>('');
  const [downloading, setDownloading] = useState<ReportKind | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const invalidRange = !!from && !!to && from > to;
  const range = { from_date: from || undefined, to_date: to || undefined };
  const revenue = useReport(`revenue-${revenueRange.from}-${revenueRange.to}-${revenueDays}`, async () => {
    const rows = await adminReportsApi.revenue(revenueDays);
    return filterChartDates(rows, revenueRange.from, revenueRange.to);
  }, tab === 'performance' && !chartRangeError);
  const missions = useReport(`missions-${missionRange.from}-${missionRange.to}-${missionDays}`, async () => {
    const rows = await adminReportsApi.missions(missionDays);
    return filterChartDates(rows, missionRange.from, missionRange.to);
  }, tab === 'performance' && !chartRangeError);
  const cancellations = useReport(`cancellations-${from}-${to}`, () => adminReportsApi.cancellations(range), tab === 'performance' && !invalidRange);
  async function download(kind: ReportKind) {
    if (downloading || (kind !== 'fleet' && invalidExportRange)) return;
    setDownloading(kind); setDownloadError('');
    try { await adminReportsApi.exportCsv(kind, exportRange, status); }
    catch (error) { setDownloadError(reportError(error, 'Unable to download report. Please try again.')); }
    finally { setDownloading(null); }
  }
  const exports: { kind: ReportKind; label: string; icon: typeof Wallet }[] = [
    { kind: 'revenue', label: 'Revenue report', icon: Wallet },
    { kind: 'missions', label: 'Mission report', icon: FileSpreadsheet },
    { kind: 'fleet', label: 'Fleet report', icon: Plane },
  ];
  return <AdminPageShell title="Reports" actions={<button type="button" className="button button-secondary" onClick={() => { if (tab === 'performance') { if (!chartRangeError) { revenue.retry(); missions.retry(); } if (!invalidRange) cancellations.retry(); } else if (tab === 'feedback') { ratingSummary.retry(); ratingRows.retry(); } }}><RotateCw size={15} /> Refresh</button>}>
    <div className="admin-reports">
      <nav className="report-tabs" aria-label="Reports navigation">
        {([{ id: 'performance', label: 'Performance' }, { id: 'feedback', label: 'Customer Feedback' }] as const).map(item => <button key={item.id} type="button" className={tab === item.id ? 'active' : undefined} aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>{item.label}</button>)}
      </nav>
      {tab === 'performance' && <>
      <div className="report-section-head"><h2>Performance</h2><div className="report-range"><AdminDateRangePicker label="Performance date range" from={chartRange.from} to={chartRange.to} max={today} onChange={(start, end) => setChartRange({ from: start, to: end })} /><button type="button" className="button button-secondary" onClick={clearChartRange}>Clear</button></div></div>
      {chartRangeError && <p className="report-validation" role="alert">{chartRangeError}</p>}
      <div className="report-grid">
        <Panel title="Revenue" action={<ChartPeriodSelect label="Revenue" period={revenuePeriod} custom={custom} onChange={setRevenuePeriod} />}>{chartRangeError ? <p className="report-message">Select a valid date range.</p> : <ReportContent state={revenue} label="revenue">{data => <>
          {data.length > 0 && <div className="report-metrics"><div><span>Total revenue</span><strong>{money(data.reduce((sum, row) => sum + row.revenue, 0))}</strong></div><div><span>Missions</span><strong>{count(data.reduce((sum, row) => sum + row.mission_count, 0))}</strong></div></div>}
          <DailyChart key={`${revenueRange.from}-${revenueRange.to}`} range={revenueRange} rows={data.map(row => ({ date: row.date, values: [row.revenue], missionCount: row.mission_count }))} labels={[{ label: 'Revenue', color: '#FF6B00' }]} currency />
        </>}</ReportContent>}</Panel>
        <Panel title="Mission performance" action={<ChartPeriodSelect label="Mission performance" period={missionPeriod} custom={custom} onChange={setMissionPeriod} />}>{chartRangeError ? <p className="report-message">Select a valid date range.</p> : <ReportContent state={missions} label="missions">{data => <>
          {data.length > 0 && <div className="report-metrics">{series.map(({ label, color }, i) => <div key={label}><span>{label}</span><strong style={{ color }}>{count(data.reduce((sum, row) => sum + [row.completed, row.failed, row.cancelled][i], 0))}</strong></div>)}</div>}
          <DailyChart key={`${missionRange.from}-${missionRange.to}`} range={missionRange} rows={data.map(row => ({ date: row.date, values: [row.completed, row.failed, row.cancelled] }))} labels={series} />
        </>}</ReportContent>}</Panel>
      </div>
      <div className="report-section-head report-range-head"><h2>Cancellation statistics</h2><div className="report-range"><AdminDateRangePicker label="Cancellation date range" from={from} to={to} onChange={(start, end) => { setFrom(start); setTo(end); setShowAllCancellationReasons(false); }} /><button type="button" className="button button-secondary" onClick={() => { setFrom(''); setTo(''); setShowAllCancellationReasons(false); }}>Clear</button></div></div>
      {invalidRange && <p className="report-validation" role="alert">End date must be on or after the start date.</p>}
      <div>
        <Panel title="Cancellation reasons">{invalidRange ? <p className="report-message">Select a valid date range.</p> : <ReportContent state={cancellations} label="cancellation statistics">{data => {
          const visibleReasons = showAllCancellationReasons ? data.reasons : data.reasons.slice(0, 5);
          return <>
            <div className="report-metrics"><div><span>Cancelled orders</span><strong>{count(data.total)}</strong></div></div>
            {visibleReasons.length ? <>
              <div className="report-reason-label report-reasons-heading">
                <span>Cancellation breakdown</span>
                <span>Orders · Share of cancellations</span>
              </div>
              <div className="report-reasons">{visibleReasons.map((row, i) => {
                const share = cancellationShare(row.count, data.total);
                return <div key={`${row.reason}-${i}`}>
                  <div className="report-reason-label">
                    <span>{cancellationReasonLabel(row.reason)}</span>
                    <strong>{count(row.count)} {row.count === 1 ? 'order' : 'orders'}{share !== null && <span className="report-reason-share">({share})</span>}</strong>
                  </div>
                  <div className="report-track"><div style={{ width: `${data.total > 0 ? Math.min(100, row.count / data.total * 100) : 0}%` }} /></div>
                </div>;
              })}</div>
              {data.reasons.length > 5 && <div className="report-reasons-toggle-row">
                <button type="button" className="report-reasons-toggle" aria-expanded={showAllCancellationReasons} onClick={() => setShowAllCancellationReasons(value => !value)}>
                  {showAllCancellationReasons ? 'Show less' : 'Show more'}
                  {showAllCancellationReasons ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                </button>
              </div>}
            </> : <p className="report-message">{data.total === 0 ? 'No cancelled orders for this period.' : 'No cancellation reasons available.'}</p>}
          </>;
        }}</ReportContent>}</Panel>
      </div>
        <div className="report-section-head"><h2>Export reports</h2><div className="report-range"><AdminDateRangePicker label="Export date range" from={exportFrom} to={exportTo} onChange={(start, end) => { setExportFrom(start); setExportTo(end); }} /><button type="button" className="button button-secondary" onClick={() => { setExportFrom(''); setExportTo(''); setStatus(''); }}>Clear</button></div></div>
        {invalidExportRange && <p className="report-validation" role="alert">End date must be on or after the start date.</p>}
        <Panel title="CSV reports">
          <div className="report-exports">{exports.map(({ kind, label, icon: Icon }) => <div key={kind} className="report-export-row"><Icon size={19} className="report-export-icon" /><div className="report-export-name"><strong>{label}</strong>{kind === 'fleet' && <span>All drones</span>}{kind === 'missions' && <label className="report-status-filter"><span>Status</span><AdminSelect aria-label="Mission status" value={status} onChange={e => setStatus(e.target.value as MissionReportStatus)}><option value="">All statuses</option><option value="Completed">Completed</option><option value="Failed">Failed</option><option value="Cancelled">Cancelled</option></AdminSelect></label>}</div><button type="button" className="button button-secondary report-download" aria-label={`Download ${label.toLowerCase()} as CSV`} disabled={downloading !== null || (invalidExportRange && kind !== 'fleet')} onClick={() => void download(kind)}><Download size={15} />{downloading === kind ? 'Downloading…' : 'CSV'}</button></div>)}</div>
          {downloadError && <p className="report-validation" role="alert">{downloadError}</p>}
        </Panel>
      </>}
      {tab === 'feedback' && <>
        <ReportContent state={ratingSummary} label="rating statistics">{data => <>
          <div className="report-grid report-feedback-metrics">
            <section className="report-panel"><div className="report-panel-head"><h2>Total Ratings</h2><MessageSquare size={18} className="report-export-icon" /></div><strong>{count(data.total)}</strong></section>
            <section className="report-panel"><div className="report-panel-head"><h2>Average Rating</h2><Star size={18} className="report-export-icon" /></div><strong>{data.average === null ? '—' : data.average.toFixed(1)}{data.average !== null && <small> / 5</small>}</strong></section>
          </div>
          <Panel title="Rating Distribution">
            {data.total === 0 ? <p className="report-message">No ratings yet.</p> : data.distribution === null ? <p className="report-message">Rating distribution is unavailable.</p> : <div className="report-rating-distribution">
              {data.distribution.map(row => { const value = String(row.stars) as RatingFilter; const percent = row.count / data.total * 100; return <button type="button" key={row.stars} className={`report-rating-row${rating === value ? ' active' : ''}`} aria-pressed={rating === value} onClick={() => changeRating(rating === value ? '' : value)}><span className="report-star-label">{row.stars}<Star size={15} /></span><span className="report-track"><span style={{ width: `${percent}%` }} /></span><span className="report-rating-count">{count(row.count)}</span><span className="report-rating-percent">{percent.toFixed(1)}%</span></button>; })}
            </div>}
          </Panel>
        </>}</ReportContent>
        <Panel title="Customer Reviews" action={<AdminSelect aria-label="Filter by rating" value={rating} onChange={e => changeRating(e.target.value as RatingFilter)}><option value="">All ratings</option>{[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n} {n === 1 ? 'star' : 'stars'}</option>)}</AdminSelect>}>
          <ReportContent state={ratingRows} label="customer reviews">{data => {
            const visible = data.ratings.slice(0, ratingPageSize);
            const hasNext = data.ratings.length > ratingPageSize;
            const knownTotal = rating === '' ? data.total : ratingSummary.data?.distribution?.find(row => row.stars === Number(rating))?.count;
            const loadedEnd = page * ratingPageSize + visible.length;
            // A stale or unfiltered total must not create nonexistent pages.
            const exactTotal = !hasNext && (page === 0 || visible.length > 0)
              ? loadedEnd
              : knownTotal !== undefined && hasNext && knownTotal > loadedEnd ? knownTotal : undefined;
            return <>
              {visible.length ? <div className="report-table-scroll"><OperatorTable className="report-review-table"><TableHeader><TableRow><TableHead>Order</TableHead><TableHead>Customer</TableHead><TableHead>Rating</TableHead><TableHead>Comment</TableHead><TableHead>Date</TableHead></TableRow></TableHeader><TableBody>{visible.map(review => <TableRow key={review.id}><TableCell>{review.order_id}</TableCell><TableCell>{review.customer_id}</TableCell><TableCell><span className="report-star-label">{review.rating}.0<Star size={15} /></span></TableCell><TableCell className="report-review-comment">{review.comment.trim() || '—'}</TableCell><TableCell>{reviewDate(review.created_at)}</TableCell></TableRow>)}</TableBody></OperatorTable></div> : <p className="report-message">No reviews found.</p>}
              {exactTotal !== undefined ? <OperatorPagination currentPage={page + 1} totalItems={exactTotal} pageSize={ratingPageSize} itemLabel="reviews" onPageChange={next => setPage(next - 1)} /> : <AdminUnknownTotalPagination page={page + 1} pageSize={ratingPageSize} rowCount={visible.length} hasNext={hasNext} itemLabel="reviews" onPageChange={next => setPage(next - 1)} />}
            </>;
          }}</ReportContent>
        </Panel>
      </>}
    </div>
  </AdminPageShell>;
}
