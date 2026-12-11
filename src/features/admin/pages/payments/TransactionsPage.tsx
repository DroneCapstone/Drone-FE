import { OperatorTable, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../../operator/components/OperatorTable";
import { useAdminConfirm } from '../../components/AdminConfirmDialog';
import { invalidateAdminReads } from '../../api/adminHttp';
import { AdminSelect } from '../../components/AdminSelect';
import { AdminDateRangePicker, calendarDateKey } from '../../components/AdminDateRangePicker';
import { useSearchParams } from 'react-router-dom';
import { adminDisplayText } from '../../utils/adminDisplayText';
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CreditCard, CircleCheck, Clock3, CircleX, Copy } from 'lucide-react';
import { ActionButton } from '../../../../components/ui/ActionButton';
import { Dialog, DialogTitle } from '../../../../components/ui/Dialog';
import { AdminDialogContent as DialogContent } from '../../components/AdminDialogContent';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { AdminSummaryCard } from '../../components/AdminSummaryCard';
import { OperatorPanel } from '../../../operator/components/OperatorPanel';
import { AdminPageShell } from '../../components/AdminPageShell';
import { AdminToolbar } from '../../components/AdminToolbar';
import { adminOperationsApi, apiError, type PaymentStatusApi, type RefundBankAccountApi, type RefundResultApi } from '../../api/adminOperationsApi';
import { adminUsersApi, type AdminApiUser } from '../../api/adminUsersApi';
import { extractRows, field, amount, money, timestamp, type JsonRow } from '../../api/adminFinanceAdapter';

const statusOf = (row: JsonRow) => field(row, 'payment_status', 'status').toUpperCase();
const orderOf = (row: JsonRow) => field(row, 'order_id', 'orderId');
const paymentOf = (row: JsonRow) => field(row, 'payment_id', 'transaction_id', 'id');
const customerIdOf = (row: JsonRow) => field(row, 'customer_id', 'user_id');
const amountOf = (row: JsonRow) => amount(row, 'amount', 'amount_vnd', 'total_amount', 'paid_amount');
const paidAt = (row: JsonRow) => timestamp(row, 'paid_at', 'payment_at');
// Match the calendar day displayed in Paid at (the existing browser-local time).
const paidDateKey = (row: JsonRow) => {
  const raw = field(row, 'paid_at', 'payment_at');
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? calendarDateKey(date) : '';
};
const matchesPaidDate = (row: JsonRow, from: string, to: string) => {
  if (!from && !to) return true;
  const date = paidDateKey(row);
  return Boolean(date && (!from || date >= from) && (!to || date <= to));
};
const statusTone = (row: JsonRow) => statusOf(row) === 'PAID' ? 'success' as const : statusOf(row) === 'FAILED' ? 'danger' as const : statusOf(row) === 'PENDING' ? 'warning' as const : 'neutral' as const;
// The BE is authoritative for eligibility and the amount still refundable.
const refundableOf = (row: JsonRow) => amount(row, 'refundable_amount');
const canRefund = (row: JsonRow) => {
  const paid = amountOf(row);
  const remaining = refundableOf(row);
  return row.can_refund === true && statusOf(row) === 'PAID' && orderOf(row) !== '—' && paid !== null &&
    remaining !== null && paid > 0 && remaining > 0 && remaining <= paid;
};
const refundUnavailableReason = (row: JsonRow) => {
  const reason = field(row, 'refund_unavailable_reason');
  return reason !== '—' ? reason : statusOf(row) === 'REFUNDED' ? 'Order has already been fully refunded.' : 'Refund eligibility or remaining balance is unavailable.';
};
const REFUND_PERCENTAGES = ['20', '50', '100'] as const;
// Partial rates are based on the original payment (Customer policy).
// Full refund always means the entire REMAINING refundable balance.
function refundAmountFor(row: JsonRow, percentage: string): number | null {
  if (!canRefund(row) || !REFUND_PERCENTAGES.some(value => value === percentage)) return null;
  const paid = amountOf(row)!;
  const remaining = refundableOf(row)!;
  // FULL uses the exact balance supplied by BE (API amount is a number).
  // Do not reject or round up a fractional balance returned by the API.
  if (percentage === '100') return remaining;
  const value = Math.round(paid * Number(percentage) / 100);
  return Number.isSafeInteger(value) && value > 0 && value <= remaining ? value : null;
}
const defaultPartialPercentage = (row: JsonRow) => ['50', '20'].find(value => refundAmountFor(row, value) !== null) ?? '';
// Known BIN labels from VietQR's public bank directory. Unknown codes stay visible as BINs.
// No third-party request receives a customer's account information.
const BANK_NAMES: Readonly<Record<string, string>> = {
  '970422': 'MBBank', '970436': 'Vietcombank', '970415': 'VietinBank',
  '970418': 'BIDV', '970405': 'Agribank', '970407': 'Techcombank',
  '970416': 'ACB', '970432': 'VPBank', '970423': 'TPBank', '970403': 'Sacombank',
};
function bankDetails(value: RefundBankAccountApi | null | undefined) {
  const clean = (v: unknown) => typeof v === 'string' ? v.trim() : '';
  return { name: clean(value?.payment_account_name), number: clean(value?.payment_account_number), bin: clean(value?.payment_bin) };
}
function bankComplete(bank: ReturnType<typeof bankDetails>) {
  return Boolean(bank.name && bank.number && /^\d{6}$/.test(bank.bin));
}
function bankLabel(bin: string) {
  if (!bin) return '—';
  const name = BANK_NAMES[bin];
  return name ? `${name} (${bin})` : `BIN ${bin}`;
}
function paymentRow(row: JsonRow, latest: PaymentStatusApi): JsonRow {
  // Keep sensitive account details out of the transaction table and its search state.
  return {
    ...row, order_id: latest.order_id, payment_status: latest.payment_status,
    paid_at: latest.paid_at, payment_transaction_id: latest.payment_transaction_id,
    amount: latest.amount, can_refund: latest.can_refund,
    refundable_amount: latest.refundable_amount, refund_unavailable_reason: latest.refund_unavailable_reason
  };
}
function validPaymentStatus(latest: PaymentStatusApi, orderId: string) {
  return latest?.order_id === orderId && typeof latest.can_refund === 'boolean' &&
    typeof latest.amount === 'number' && Number.isFinite(latest.amount) &&
    typeof latest.refundable_amount === 'number' && Number.isFinite(latest.refundable_amount) &&
    typeof latest.payment_status === 'string';
}
const shortId = (id: string) => id.length > 18 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;

export function TransactionsPage() {
  const confirmAction = useAdminConfirm();
  const [params] = useSearchParams();
  const initialQuery = params.get('q') ?? '';
  const [items, setItems] = useState<JsonRow[]>([]);
  const [users, setUsers] = useState<AdminApiUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [refundError, setRefundError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState(initialQuery);
  const [status, setStatus] = useState('all');
  const [paidFrom, setPaidFrom] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [selected, setSelected] = useState<JsonRow | null>(null);
  const [detail, setDetail] = useState<JsonRow | null>(null);
  const [reason, setReason] = useState('');
  const [percentage, setPercentage] = useState('');
  const submitting = useRef(false);
  const previewRequest = useRef<AbortController | null>(null);
  const [bank, setBank] = useState(bankDetails(null));
  const [checking, setChecking] = useState(false);
  const [verified, setVerified] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const [result, setResult] = useState<RefundResultApi | null>(null);
  const [copyNotice, setCopyNotice] = useState('');
  const [uncertain, setUncertain] = useState(false);
  useEffect(() => () => previewRequest.current?.abort(), []);
  const refundAmount = selected ? refundAmountFor(selected, percentage) : null;
  const refundType = percentage === '100' ? 'FULL' : percentage ? 'PARTIAL' : '';
  const paymentAmount = selected ? amountOf(selected) : null;
  const refundableAmount = selected ? refundableOf(selected) : null;
  const previouslyRefunded = paymentAmount !== null && refundableAmount !== null && refundableAmount >= 0 && refundableAmount <= paymentAmount
    ? paymentAmount - refundableAmount : null;
  // The display uses whole VND; do not show a redundant deduction of 0 ₫.
  const hasPreviousRefund = previouslyRefunded !== null && Math.round(previouslyRefunded) > 0;
  const recordedAmount = recorded && result?.order_id === (selected ? orderOf(selected) : '') && typeof result.refund_amount === 'number' && Number.isFinite(result.refund_amount) && result.refund_amount > 0 ? result.refund_amount : null;
  const displayRefundAmount = recorded ? recordedAmount : refundAmount;
  const remainingAfterRefund = refundableAmount !== null && displayRefundAmount !== null && displayRefundAmount <= refundableAmount
    ? refundableAmount - displayRefundAmount : null;
  useEffect(() => { setQuery(initialQuery); setStatus('all'); setPaidFrom(''); setPaidTo(''); }, [initialQuery]);

  async function refresh() {
    setLoading(true); setError('');
    try { setItems(extractRows(await adminOperationsApi.transactions(), ['transactions', 'payments'])); }
    catch (cause) { setItems([]); setError(apiError(cause)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    let active = true;
    // Resolve names in a single request. A failed lookup must not hide payments.
    void adminUsersApi.listUsers().then(value => { if (active) setUsers(value); }).catch(() => { });
    return () => { active = false; };
  }, []);
  const userMap = useMemo(() => new Map(users.map(user => [user.id, user])), [users]);
  const customerName = (row: JsonRow) => {
    const supplied = field(row, 'customer_name', 'sender_name', 'full_name');
    return supplied !== '—' ? supplied : userMap.get(customerIdOf(row))?.full_name?.trim() || '';
  };
  const customerText = (row: JsonRow) => customerName(row) || shortId(customerIdOf(row));
  const visible = items.filter(row => {
    const user = userMap.get(customerIdOf(row));
    const search = query.trim().toLowerCase();
    return (status === 'all' || statusOf(row) === status) &&
      matchesPaidDate(row, paidFrom, paidTo) &&
      [orderOf(row), paymentOf(row), customerIdOf(row), customerName(row), user?.email ?? ''].some(value => value.toLowerCase().includes(search));
  });
  const settled = items.filter(row => ['PAID', 'REFUNDED'].includes(statusOf(row)));
  const knownAmount = items.every(row => statusOf(row) !== '—') && settled.every(row => amountOf(row) !== null);
  const collected = settled.reduce((sum, row) => sum + (amountOf(row) ?? 0), 0);

  function closeRefund() {
    if (submitting.current || saving) return;
    previewRequest.current?.abort();
    previewRequest.current = null;
    setSelected(null); setBank(bankDetails(null)); setResult(null); setRecorded(false);
    setChecking(false); setVerified(false); setReason(''); setPercentage('');
    setRefundError(''); setCopyNotice(''); setUncertain(false);
  }
  async function loadRefundPreview(row: JsonRow) {
    previewRequest.current?.abort();
    const controller = new AbortController();
    previewRequest.current = controller;
    setChecking(true); setVerified(false); setBank(bankDetails(null)); setRefundError('');
    try {
      const latest = await adminOperationsApi.paymentStatus(orderOf(row), controller.signal);
      if (controller.signal.aborted) return;
      if (!validPaymentStatus(latest, orderOf(row))) throw new Error('Unable to verify the current payment status.');
      const freshRow = paymentRow(row, latest);
      setSelected(freshRow);
      setItems(rows => rows.map(item => orderOf(item) === orderOf(row) ? paymentRow(item, latest) : item));
      setBank(bankDetails(latest));
      setVerified(true);
      setPercentage(current => refundAmountFor(freshRow, current) !== null ? current : defaultPartialPercentage(freshRow) || (refundAmountFor(freshRow, '100') !== null ? '100' : ''));
    } catch (cause) {
      if (!controller.signal.aborted) setRefundError(apiError(cause));
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  }
  function beginRefund(row: JsonRow) {
    if (!canRefund(row) || saving || submitting.current) return;
    setSelected(row); setDetail(null); setReason(''); setPercentage(defaultPartialPercentage(row) || '100'); setRefundError(''); setNotice('');
    setRecorded(false); setResult(null); setCopyNotice(''); setUncertain(false);
    void loadRefundPreview(row);
  }
  async function copyAccountNumber() {
    if (!bank.number) return;
    try { await navigator.clipboard.writeText(bank.number); setCopyNotice('Account number copied.'); }
    catch { setCopyNotice('Unable to copy. Select and copy the account number manually.'); }
  }
  async function refund() {
    if (!selected || recorded || uncertain || checking || !verified || submitting.current || saving || !reason.trim() || refundAmount === null || !refundType) return;
    const orderId = orderOf(selected);
    const submittedAmount = refundAmount;
    const submittedReason = reason.trim();
    const submittedType = refundType;
    submitting.current = true;
    setSaving(true); setRefundError('');
    let postStarted = false;
    try {
      // Bypass the normal 30-second payment cache before a financial mutation.
      invalidateAdminReads('/payments/');
      const latest = await adminOperationsApi.paymentStatus(orderId);
      if (!validPaymentStatus(latest, orderId)) throw new Error('Unable to verify the current payment status. No refund was submitted.');
      const freshRow = paymentRow(selected, latest);
      const freshBank = bankDetails(latest);
      setBank(freshBank);
      setItems(rows => rows.map(row => orderOf(row) === orderId ? paymentRow(row, latest) : row));
      setSelected(freshRow);
      if (!canRefund(freshRow)) {
        setRefundError(refundUnavailableReason(freshRow));
        return;
      }
      if (amountOf(freshRow) !== amountOf(selected) || refundableOf(freshRow) !== refundableOf(selected) || refundAmountFor(freshRow, percentage) !== submittedAmount) {
        if (refundAmountFor(freshRow, percentage) === null) setPercentage('');
        setRefundError('The refundable balance has changed. Review the updated amount before confirming again.');
        return;
      }
      if (freshBank.name !== bank.name || freshBank.number !== bank.number || freshBank.bin !== bank.bin) {
        setRefundError('Bank account details have changed. Review the updated information before confirming again.');
        return;
      }
      if (!(await confirmAction({ title: 'Confirm refund', message: `Submit a ${submittedType === 'FULL' ? 'full' : 'partial'} refund of ${money(submittedAmount)} for order ${orderId}? This records a refund for manual bank transfer.`, confirmLabel: 'Confirm Refund' }))) return;
      // Always send the reviewed exact amount, including FULL. Never silently increase it.
      postStarted = true;
      const result = await adminOperationsApi.refundOrder(orderId, { amount: submittedAmount, refund_type: submittedType, reason: submittedReason });
      // A successful POST records a refund, NOT a confirmed bank transfer.
      // Keep the same modal open and never allow another POST from it.
      setRecorded(true);
      const matching = result?.order_id === orderId;
      setResult(matching ? result : null);
      setBank(matching ? bankDetails(result) : bankDetails(null));
      setCopyNotice('');
      setNotice(`Refund recorded for order ${orderId}. Manual bank transfer is required.`);
      if (!matching || typeof result.refund_amount !== 'number' || !Number.isFinite(result.refund_amount) || result.refund_amount <= 0 || result.refund_amount !== submittedAmount) {
        setRefundError('Refund response could not be fully verified. Check the recorded refund before transferring or submitting another request.');
      }
      // The write adapter also clears its shared cache: Refunds, Details and
      // Financial Overview fetch fresh data when opened after this mutation.
      invalidateAdminReads();
      await refresh();
    } catch (cause) {
      const statusCode = cause && typeof cause === 'object' && 'status' in cause ? Number(cause.status) : 0;
      if (postStarted && (statusCode === 0 || statusCode >= 500)) {
        setUncertain(true);
        setRefundError('The refund outcome is unknown. Check Refunds and refresh the payment status before making another request.');
        invalidateAdminReads();
        await refresh();
      } else setRefundError(apiError(cause));
    }
    finally { submitting.current = false; setSaving(false); }
  }

  return <AdminPageShell title="Transactions">
    {notice && <p role="status" className="mb-3 text-sm text-green-600">{notice}</p>}
    {loading ? <OperatorLoadingState label="Loading transactions..." /> : error ?
      <OperatorPanel><div role="alert" className="flex flex-wrap items-center justify-center gap-3 p-6 text-sm text-red-500">{error}<ActionButton variant="secondary" onClick={() => { invalidateAdminReads(); void refresh(); }}>Retry</ActionButton></div></OperatorPanel> : <>
        <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <AdminSummaryCard label="Gross collected" value={knownAmount ? money(collected) : '—'} icon={CreditCard} />
          <AdminSummaryCard label="Paid" value={items.filter(row => statusOf(row) === 'PAID').length} icon={CircleCheck} />
          <AdminSummaryCard label="Pending" value={items.filter(row => statusOf(row) === 'PENDING').length} icon={Clock3} />
          <AdminSummaryCard label="Failed / refunded" value={items.filter(row => ['FAILED', 'REFUNDED'].includes(statusOf(row))).length} icon={CircleX} />
        </div>
        <OperatorPanel className="flush-panel">
          <AdminToolbar searchValue={query} onSearchChange={setQuery} placeholder="Search order, payment or customer..." filters={<><AdminSelect aria-label="Payment status" value={status} onChange={e => setStatus(e.target.value)}><option value="all">All payment statuses</option><option value="PENDING">Pending</option><option value="PAID">Paid</option><option value="FAILED">Failed</option><option value="REFUNDED">Refunded</option></AdminSelect><AdminDateRangePicker label="Paid date range" placeholder="Paid date range" from={paidFrom} to={paidTo} onChange={(from, to) => { setPaidFrom(from); setPaidTo(to); }} />{(paidFrom || paidTo) && <button type="button" className="text-button" onClick={() => { setPaidFrom(''); setPaidTo(''); }}>Clear dates</button>}</>} meta={`${visible.length} of ${items.length} transactions`} />
          <div className="table-wrap"><OperatorTable className="admin-pinned-actions"><TableHeader><TableRow><TableHead>Order ID</TableHead><TableHead>Customer</TableHead><TableHead>Amount</TableHead><TableHead>Payment status</TableHead><TableHead>Paid at</TableHead><TableHead>Action</TableHead></TableRow></TableHeader><TableBody>
            {visible.map((row, index) => <TableRow key={`${paymentOf(row)}-${index}`} className="cursor-pointer" tabIndex={0} title="Double-click to view transaction details" aria-label={`Order ${orderOf(row)}. Press Enter to view transaction details.`} onDoubleClick={event => { if (!(event.target instanceof Element && event.target.closest('button, a'))) setDetail(row); }} onKeyDown={event => { if (event.target === event.currentTarget && event.key === 'Enter') { event.preventDefault(); setDetail(row); } }}>
              <TableCell><strong>{orderOf(row) !== '—' ? orderOf(row) : paymentOf(row)}</strong></TableCell>
              <TableCell><span title={customerIdOf(row) !== '—' ? customerIdOf(row) : undefined} className="break-words">{customerText(row)}</span></TableCell>
              <TableCell className="whitespace-nowrap">{money(amountOf(row))}</TableCell>
              <TableCell><StatusBadge tone={statusTone(row)}>{statusOf(row)}</StatusBadge></TableCell>
              <TableCell className="whitespace-nowrap">{paidAt(row)}</TableCell>
              <TableCell>{canRefund(row) ? <ActionButton variant="secondary" disabled={saving} onClick={() => beginRefund(row)}>Refund</ActionButton> : <span title={refundUnavailableReason(row)} aria-label={`Refund unavailable: ${refundUnavailableReason(row)}`}>—</span>}</TableCell>
            </TableRow>)}
            {!visible.length && <TableRow><TableCell colSpan={6} className="p-5 text-center">{items.length === 0 ? 'No transactions yet.' : 'No transactions match your filters.'}</TableCell></TableRow>}
          </TableBody></OperatorTable></div>
        </OperatorPanel>
      </>}
    <Dialog open={!!detail} onOpenChange={open => { if (!open) setDetail(null); }}>
      {detail && <DialogContent><div className="p-5">
        <DialogTitle className="text-lg font-semibold">Transaction Details</DialogTitle>
        <dl className="mt-4 divide-y divide-border text-sm">
          {[
            ['Order ID', orderOf(detail)],
            ...(paymentOf(detail) !== orderOf(detail) ? [['Payment ID', paymentOf(detail)]] : []),
            ['Customer', customerName(detail) || customerIdOf(detail)],
            ...(customerName(detail) && customerIdOf(detail) !== '—' ? [['Customer ID', customerIdOf(detail)]] : []),
            ['Amount', money(amountOf(detail))],
            ...(refundableOf(detail) !== null ? [['Refundable amount', money(refundableOf(detail))]] : []),
            ...(detail.can_refund === false && field(detail, 'refund_unavailable_reason') !== '—' ? [['Refund unavailable reason', field(detail, 'refund_unavailable_reason')]] : []),
            ['Created at', timestamp(detail, 'created_at')],
            ['Paid at', paidAt(detail)],
            ...(amount(detail, 'refund_amount') != null ? [['Refund amount', money(amount(detail, 'refund_amount'))]] : []),
            ...(field(detail, 'refund_at') !== '—' ? [['Refunded at', timestamp(detail, 'refund_at')]] : []),
            ...(field(detail, 'refund_reason') !== '—' ? [['Refund reason', adminDisplayText(field(detail, 'refund_reason'))]] : []),
          ].map(([label, value]) => <div key={label} className="grid grid-cols-[minmax(100px,1fr)_minmax(0,2fr)] gap-3 py-2"><dt className="text-muted-foreground">{label}</dt><dd className="break-words text-right font-medium">{value}</dd></div>)}
          <div className="flex justify-between gap-3 py-2"><dt className="text-muted-foreground">Payment status</dt><dd><StatusBadge tone={statusTone(detail)}>{statusOf(detail)}</StatusBadge></dd></div>
        </dl>
        <div className="form-actions mt-5"><ActionButton variant="secondary" onClick={() => setDetail(null)}>Close</ActionButton>{canRefund(detail) && <ActionButton variant="secondary" disabled={saving} onClick={() => beginRefund(detail)}>Refund</ActionButton>}</div>
      </div></DialogContent>}
    </Dialog>
    <Dialog open={!!selected} onOpenChange={open => { if (!open) closeRefund(); }}>
      {selected && <DialogContent className="max-h-[84dvh] overflow-y-auto"><div className="p-5">
        <div className="flex items-center justify-between gap-3"><DialogTitle className="text-lg font-semibold">Refund Order</DialogTitle>{recorded && <StatusBadge tone="warning">Recorded</StatusBadge>}</div>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Order ID</dt><dd className="font-medium">{orderOf(selected)}</dd></div>
        </dl>
        <div className="mt-4 border-t border-border pt-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1.5">
              <label htmlFor="refund-type" className="block text-sm">Refund type *</label>
              <AdminSelect id="refund-type" aria-label="Refund type" required value={refundType} disabled={saving || checking || recorded || uncertain || !verified || !canRefund(selected)} onChange={e => { setPercentage(e.target.value === 'FULL' ? '100' : defaultPartialPercentage(selected)); setRefundError(''); }}>
                <option value="">Select refund type</option>
                <option value="FULL" disabled={refundAmountFor(selected, '100') === null}>Full refund</option>
                <option value="PARTIAL" disabled={!defaultPartialPercentage(selected)}>Partial refund</option>
              </AdminSelect>
            </div>
            <div className="min-w-0 space-y-1.5">
              <label htmlFor="refund-percentage" className="block text-sm">Percentage *</label>
              <AdminSelect id="refund-percentage" aria-label="Refund percentage" required value={percentage} disabled={saving || checking || recorded || uncertain || !verified || !canRefund(selected)} onChange={e => { setPercentage(e.target.value); setRefundError(''); }}>
                <option value="">Select percentage</option>
                {REFUND_PERCENTAGES.map(value => <option key={value} value={value} disabled={refundAmountFor(selected, value) === null}>{value}%</option>)}
              </AdminSelect>
            </div>
          </div>
          {hasPreviousRefund && <p className="mt-2 text-xs text-muted-foreground">20% and 50% are based on the original payment. 100% refunds the remaining balance.</p>}
          <dl aria-live="polite" aria-atomic="true" className="mt-4 space-y-3 rounded-md border border-border p-3 text-sm" style={{ background: 'var(--surface-2, #f5f6f8)' }}>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Payment amount</dt>
              <dd className="whitespace-nowrap text-right font-medium tabular-nums">{money(paymentAmount)}</dd>
            </div>
            {hasPreviousRefund && <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Previously refunded</dt>
              <dd className="whitespace-nowrap text-right font-medium tabular-nums">− {money(previouslyRefunded)}</dd>
            </div>}
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Refund amount{percentage && displayRefundAmount !== null ? ` (${percentage}%)` : ''}</dt>
              <dd className="whitespace-nowrap text-right font-semibold tabular-nums" style={{ color: 'var(--orange, #ea580c)' }}>{displayRefundAmount === null ? '—' : `− ${money(displayRefundAmount)}`}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
              <dt className="font-semibold">Remaining amount</dt>
              <dd className="whitespace-nowrap text-right font-semibold tabular-nums">{money(remainingAfterRefund)}</dd>
            </div>
          </dl>
          {!recorded && !canRefund(selected) && !refundError && <p role="alert" className="mt-2 text-sm text-red-500">{refundUnavailableReason(selected)}</p>}
        </div>
        <label className="mt-4 block text-sm"><span>Reason for refund *</span><textarea rows={3} maxLength={500} className="mt-2 w-full rounded-md border border-border p-2" required disabled={saving || recorded || uncertain} placeholder="Enter refund reason..." value={reason} onChange={e => setReason(e.target.value)} /></label>
        <section className="mt-4 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Bank account details</h3>
          <dl className="mt-2 space-y-3 rounded-md border border-border p-3 text-sm" style={{ background: 'var(--surface-2, #f5f6f8)' }}>
            <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Bank name</dt><dd className="break-words text-right font-medium">{bankLabel(bank.bin)}</dd></div>
            <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Account holder</dt><dd className="break-words text-right font-medium">{bank.name || '—'}</dd></div>
            <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Account number</dt><dd className="flex min-w-0 items-center gap-2 text-right font-medium"><span className="break-all select-all">{bank.number || '—'}</span>{bankComplete(bank) && <button type="button" className="inline-flex items-center text-muted-foreground hover:text-foreground" aria-label="Copy account number" onClick={() => void copyAccountNumber()}><Copy size={14} /></button>}</dd></div>
            <div className="flex items-center justify-between gap-3 border-t border-border pt-3"><dt className="font-semibold">Refund amount</dt><dd className="whitespace-nowrap text-right font-semibold tabular-nums" style={{ color: 'var(--orange, #ea580c)' }}>{money(displayRefundAmount)}</dd></div>
          </dl>
          {checking ? <p className="mt-2 text-xs text-muted-foreground" role="status">Loading payment and bank account details…</p> : !bankComplete(bank) ? <p className="mt-2 text-xs text-muted-foreground">{recorded ? 'Bank details are incomplete. Verify the recipient account before transferring.' : verified ? 'Bank details are not available yet. They may be returned after the refund is recorded.' : 'Payment status could not be verified.'}</p> : null}
          {!recorded && !checking && !verified && !uncertain && <button type="button" className="mt-2 text-button" onClick={() => void loadRefundPreview(selected)}>Retry</button>}
          {copyNotice && <p className="mt-2 text-xs text-muted-foreground" role="status">{copyNotice}</p>}
          {recorded && <div className="mt-3 space-y-1 text-sm"><div className="flex justify-between gap-3"><span className="text-muted-foreground">Refund ID</span><span className="break-all text-right font-medium">{result?.refund_id || '—'}</span></div><p className="text-xs text-muted-foreground">Refund recorded. Manual bank transfer is required.</p></div>}
        </section>
        {refundError && <p role="alert" className="mt-2 text-sm text-red-500">{refundError}</p>}
        <div className="form-actions mt-5"><ActionButton variant="secondary" disabled={saving} onClick={closeRefund}>{recorded || uncertain ? 'Back' : 'Cancel'}</ActionButton>{!recorded && !uncertain && <ActionButton variant="secondary" disabled={saving || checking || !verified || !reason.trim() || refundAmount === null} onClick={() => void refund()}>{saving ? 'Submitting...' : 'Confirm Refund'}</ActionButton>}</div>
      </div></DialogContent>}
    </Dialog>
  </AdminPageShell>;
}
