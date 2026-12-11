import { OperatorTable, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../../operator/components/OperatorTable";
import { useAdminConfirm } from '../../components/AdminConfirmDialog';
import { invalidateAdminReads } from '../../api/adminHttp';
import { AdminSelect } from '../../components/AdminSelect';
import { AdminTablePagination } from '../../components/AdminTablePagination';
import { AdminDateRangePicker, calendarDateKey } from '../../components/AdminDateRangePicker';
import { useSearchParams } from 'react-router-dom';
import { adminDisplayText } from '../../utils/adminDisplayText';
import { formatAdminDateTime } from '../../utils/adminDateTime';
import { OperatorLoadingState } from '../../../operator/components/OperatorLoadingState';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CreditCard, Undo2, Wallet, Copy } from 'lucide-react';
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
import { extractRows, field, amount, money, record, type JsonRow } from '../../api/adminFinanceAdapter';
import './PaymentDialogs.css';

const statusOf = (row: JsonRow) => field(row, 'payment_status', 'status').toUpperCase();
const orderOf = (row: JsonRow) => field(row, 'order_id', 'orderId');
const paymentOf = (row: JsonRow) => field(row, 'payment_id', 'transaction_id', 'id');
const customerIdOf = (row: JsonRow) => field(row, 'customer_id', 'user_id');
const amountOf = (row: JsonRow) => amount(row, 'amount', 'amount_vnd', 'total_amount', 'paid_amount');
const paidAt = (row: JsonRow) => formatAdminDateTime(field(row, 'paid_at', 'payment_at'));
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
// One refund per order, including a partial refund. A recorded failed refund
// is also blocked for manual review rather than automatically creating another.
const alreadyRefunded = (row: JsonRow) =>
  ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'].includes(field(row, 'refund_status').trim().toUpperCase()) ||
  (amount(row, 'refund_amount') ?? 0) > 0 || field(row, 'refund_at') !== '—';
function refundRecordsByOrder(payload: unknown): Map<string, JsonRow> {
  // REFUND_INTEGRATION.md documents a complete array of orders with refund_amount > 0.
  const rows = extractRows(payload, ['refunds']);
  // If a newer API explicitly indicates a partial page, do not assume it is complete.
  const outer = record(payload);
  const envelopes = [outer, record(outer.data), record(outer.pagination), record(outer.meta), record(record(outer.data).pagination), record(record(outer.data).meta)];
  for (const info of envelopes) {
    const total = amount(info, 'total', 'total_count', 'total_items');
    const pages = amount(info, 'total_pages', 'page_count');
    const offset = amount(info, 'offset');
    if ((total !== null && total > rows.length) || (pages !== null && pages > 1) || (offset !== null && offset > 0) ||
      info.has_more === true || info.has_next === true || Boolean(info.next || info.next_page || info.next_cursor)) {
      throw new Error('Refund history is incomplete. Refunds are disabled until the complete history can be verified.');
    }
  }
  const records = new Map<string, JsonRow>();
  for (const row of rows) {
    const id = orderOf(row).trim();
    if (!id || id === '—') throw new Error('Refund history contains a record without an order ID.');
    // Every row in this endpoint is an existing refund record, regardless of status.
    // For legacy duplicate records, show the most recent dated record.
    const previous = records.get(id);
    const date = Date.parse(field(row, 'refund_at'));
    const previousDate = previous ? Date.parse(field(previous, 'refund_at')) : NaN;
    if (!previous || (Number.isFinite(date) && (!Number.isFinite(previousDate) || date >= previousDate))) records.set(id, row);
  }
  return records;
}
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
  const refundedOrders = useRef(new Set<string>());
  const [refundRecords, setRefundRecords] = useState<Map<string, JsonRow>>(() => new Map());
  const [refundView, setRefundView] = useState<JsonRow | null>(null);
  const [refundHistoryReady, setRefundHistoryReady] = useState(false);
  const [refundHistoryError, setRefundHistoryError] = useState('');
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

  const hasRefund = (row: JsonRow) => statusOf(row) === 'REFUNDED' || alreadyRefunded(row) || refundedOrders.current.has(orderOf(row).trim());
  // Preserve the actual BE payment status; refund history is independently viewable.
  const viewRecord = refundView ? refundRecords.get(orderOf(refundView).trim()) : undefined;
  const viewData = viewRecord ?? refundView;
  const viewAmount = viewData ? amount(viewData, 'refund_amount') : null;
  const viewPayment = refundView ? amountOf(refundView) : null;
  const viewRemaining = viewPayment !== null && viewAmount !== null && viewAmount >= 0 && viewAmount <= viewPayment ? viewPayment - viewAmount : null;
  const viewStatus = viewData ? field(viewData, 'refund_status').toUpperCase() : '—';
  const viewType = viewData ? field(viewData, 'refund_type').toUpperCase() : '—';
  const viewBank = viewRecord ? bankDetails({
    payment_account_name: typeof viewRecord.payment_account_name === 'string' ? viewRecord.payment_account_name : null,
    payment_account_number: typeof viewRecord.payment_account_number === 'string' ? viewRecord.payment_account_number : null,
    payment_bin: typeof viewRecord.payment_bin === 'string' ? viewRecord.payment_bin : null,
  }) : bankDetails(null);
  function openRefundView(row: JsonRow) {
    if (!hasRefund(row) || saving || submitting.current) return;
    setDetail(null);
    setRefundView(row);
  }
  const canStartRefund = (row: JsonRow) => refundHistoryReady && !hasRefund(row) && canRefund(row);
  const unavailableReason = (row: JsonRow) => hasRefund(row) ? 'This order already has a refund record.' :
    !refundHistoryReady ? 'Refund history has not been verified.' : refundUnavailableReason(row);

  async function verifyRefundHistory() {
    setRefundHistoryReady(false);
    setRefundHistoryError('');
    try {
      const records = refundRecordsByOrder(await adminOperationsApi.refunds());
      // Preserve refunds already observed or successfully submitted during this mount.
      records.forEach((_row, id) => refundedOrders.current.add(id));
      setRefundRecords(current => new Map([...current, ...records]));
      setRefundHistoryReady(true);
    } catch (cause) {
      setRefundHistoryError(apiError(cause));
      throw cause;
    }
  }
  async function refresh() {
    setLoading(true); setError('');
    try {
      const [transactions] = await Promise.allSettled([
        adminOperationsApi.transactions(), verifyRefundHistory(),
      ]);
      if (transactions.status === 'rejected') throw transactions.reason;
      setItems(extractRows(transactions.value, ['transactions', 'payments']));
    }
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
  // Sum the order-level recorded refund once, not the original order amount.
  // Prefer the Transactions aggregate; use the refund history when it is missing.
  // These are recorded refunds, not independently verified bank transfers.
  const refundAmounts = settled.map(row => {
    const paid = amountOf(row);
    const transactionRefund = amount(row, 'refund_amount');
    const history = refundRecords.get(orderOf(row).trim());
    const historyRefund = history ? amount(history, 'refund_amount') : null;
    const recordedRefund = transactionRefund !== null && transactionRefund > 0
      ? transactionRefund : historyRefund ?? transactionRefund;
    if (paid === null || paid < 0) return null;
    if (recordedRefund !== null && (recordedRefund < 0 || recordedRefund > paid)) return null;
    if (recordedRefund !== null && recordedRefund > 0) return recordedRefund;
    // Never silently treat a missing refund amount on a refunded order as zero.
    if (hasRefund(row) || history) return null;
    if (transactionRefund === 0 || row.refund_amount === null || refundHistoryReady) return 0;
    return null;
  });
  const knownRefunds = knownAmount && refundAmounts.every(value => value !== null);
  const totalRefunds = refundAmounts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const netCollected = collected - totalRefunds;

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
    if (!canStartRefund(row) || saving || submitting.current) return;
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
    if (!selected || !canStartRefund(selected) || recorded || uncertain || checking || !verified || submitting.current || saving || !reason.trim() || refundAmount === null || !refundType) return;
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
      if (hasRefund(freshRow) || !canRefund(freshRow)) {
        setRefundError(unavailableReason(freshRow));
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
      if (!(await confirmAction({ title: 'Confirm refund', message: `Submit a ${submittedType === 'FULL' ? 'full' : 'partial'} refund of ${money(submittedAmount)} for order ${orderId}? This records a refund for manual bank transfer. No money is transferred automatically.`, confirmLabel: 'Confirm Refund' }))) return;
      // Re-check the complete refund history after the confirmation dialog, bypassing cache.
      // This is a UI safeguard, not a substitute for an atomic BE uniqueness check.
      invalidateAdminReads('/payments/');
      await verifyRefundHistory();
      if (hasRefund(freshRow)) {
        setRefundError('This order already has a refund record. Only one refund is allowed per order.');
        return;
      }
      // Always send the reviewed exact amount, including FULL. Never silently increase it.
      postStarted = true;
      const result = await adminOperationsApi.refundOrder(orderId, { amount: submittedAmount, refund_type: submittedType, reason: submittedReason });
      // A successful POST records a refund, NOT a confirmed bank transfer.
      // Keep the same modal open and never allow another POST from it.
      refundedOrders.current.add(orderId.trim());
      setRecorded(true);
      const matching = result?.order_id === orderId;
      setResult(matching ? result : null);
      if (matching) setRefundRecords(current => new Map(current).set(orderId.trim(), {
        ...result, refund_type: submittedType,
      }));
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
        setRefundError('The refund outcome is unknown. Check the refund record in Transactions and refresh the payment status before making another request.');
        invalidateAdminReads();
        await refresh();
      } else setRefundError(apiError(cause));
    }
    finally { submitting.current = false; setSaving(false); }
  }

  return <AdminPageShell title="Transactions">
    {notice && <p role="status" className="mb-3 text-sm text-green-600">{notice}</p>}
    {refundHistoryError && <p role="alert" className="mb-3 text-sm text-red-500">Refund history could not be verified. Refund actions are temporarily unavailable. <button type="button" className="text-button" onClick={() => { invalidateAdminReads('/payments/'); void verifyRefundHistory().catch(() => { }); }}>Retry</button></p>}
    {loading ? <OperatorLoadingState label="Loading transactions..." /> : error ?
      <OperatorPanel><div role="alert" className="flex flex-wrap items-center justify-center gap-3 p-6 text-sm text-red-500">{error}<ActionButton variant="secondary" onClick={() => { invalidateAdminReads(); void refresh(); }}>Retry</ActionButton></div></OperatorPanel> : <>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <AdminSummaryCard label="Gross collected" value={knownAmount ? money(collected) : '—'} icon={CreditCard} />
          <AdminSummaryCard label="Total refunds" value={knownRefunds ? money(totalRefunds) : '—'} icon={Undo2} />
          <AdminSummaryCard label="Net collected" value={knownRefunds ? money(netCollected) : '—'} icon={Wallet} />
        </div>
        <OperatorPanel className="flush-panel">
          <AdminToolbar searchValue={query} onSearchChange={setQuery} placeholder="Search order, payment or customer..." filters={<><AdminSelect aria-label="Payment status" value={status} onChange={e => setStatus(e.target.value)}><option value="all">All payment statuses</option><option value="UNPAID">Unpaid</option><option value="PENDING">Pending</option><option value="PAID">Paid</option><option value="FAILED">Failed</option><option value="REFUNDED">Refunded</option></AdminSelect><AdminDateRangePicker label="Paid date range" placeholder="Paid date range" from={paidFrom} to={paidTo} onChange={(from, to) => { setPaidFrom(from); setPaidTo(to); }} />{(paidFrom || paidTo) && <button type="button" className="text-button" onClick={() => { setPaidFrom(''); setPaidTo(''); }}>Clear dates</button>}</>} meta={`${visible.length} of ${items.length} transactions`} />
          <AdminTablePagination totalItems={visible.length} filterKey={JSON.stringify([query, status, paidFrom, paidTo])}>{(start, end) => (
            <div className="table-wrap"><OperatorTable className="admin-pinned-actions"><TableHeader><TableRow><TableHead>No.</TableHead><TableHead>Order ID</TableHead><TableHead>Customer</TableHead><TableHead>Order amount</TableHead><TableHead>Payment status</TableHead><TableHead>Paid at</TableHead><TableHead>Action</TableHead></TableRow></TableHeader><TableBody>
              {visible.slice(start, end).map((row, index) => <TableRow key={`${paymentOf(row)}-${start + index}`} className="cursor-pointer" tabIndex={0} title="Double-click to view transaction details" aria-label={`Order ${orderOf(row)}. Press Enter to view transaction details.`} onDoubleClick={event => { if (!(event.target instanceof Element && event.target.closest('button, a'))) setDetail(row); }} onKeyDown={event => { if (event.target === event.currentTarget && event.key === 'Enter') { event.preventDefault(); setDetail(row); } }}>
                <TableCell>{start + index + 1}</TableCell>
                <TableCell><strong>{orderOf(row) !== '—' ? orderOf(row) : paymentOf(row)}</strong></TableCell>
                <TableCell><span title={customerIdOf(row) !== '—' ? customerIdOf(row) : undefined} className="break-words">{customerText(row)}</span></TableCell>
                <TableCell className="whitespace-nowrap">{money(amountOf(row))}</TableCell>
                <TableCell><StatusBadge tone={statusTone(row)}>{statusOf(row)}</StatusBadge></TableCell>
                <TableCell className="whitespace-nowrap">{paidAt(row)}</TableCell>
                <TableCell>{hasRefund(row) ? <ActionButton variant="secondary" disabled={saving} onClick={() => openRefundView(row)}>View</ActionButton> : canStartRefund(row) ? <ActionButton variant="secondary" disabled={saving} onClick={() => beginRefund(row)}>Refund</ActionButton> : <span title={unavailableReason(row)} aria-label={`Refund unavailable: ${unavailableReason(row)}`}>—</span>}</TableCell>
              </TableRow>)}
              {!visible.length && <TableRow><TableCell colSpan={7} className="p-5 text-center">{items.length === 0 ? 'No transactions yet.' : 'No transactions match your filters.'}</TableCell></TableRow>}
            </TableBody></OperatorTable></div>
          )}</AdminTablePagination>
        </OperatorPanel>
      </>}
    <Dialog open={!!detail} onOpenChange={open => { if (!open) setDetail(null); }}>
      {detail && <DialogContent className="admin-payment-dialog top-1/2 flex -translate-y-1/2 flex-col overflow-hidden">
        <div className="admin-payment-dialog__header"><DialogTitle className="text-lg font-semibold">Transaction Details</DialogTitle></div>
        <div className="admin-payment-dialog__body" tabIndex={0} role="region" aria-label="Transaction details content">
          <div className="px-5 py-4">
            <dl className="divide-y divide-border text-sm">
              {[
                ['Order ID', orderOf(detail)],
                ...(paymentOf(detail) !== orderOf(detail) ? [['Payment ID', paymentOf(detail)]] : []),
                ['Customer', customerName(detail) || customerIdOf(detail)],
                ['Order amount', money(amountOf(detail))],
                ['Created at', formatAdminDateTime(field(detail, 'created_at'))],
                ['Paid at', paidAt(detail)],
                ...(amount(detail, 'refund_amount') != null ? [['Refund amount', money(amount(detail, 'refund_amount'))]] : []),
                ...(field(detail, 'refund_at') !== '—' ? [['Refunded at', formatAdminDateTime(field(detail, 'refund_at'))]] : []),
                ...(field(detail, 'refund_reason') !== '—' ? [['Refund reason', adminDisplayText(field(detail, 'refund_reason'))]] : []),
              ].map(([label, value]) => <div key={label} className="grid grid-cols-[minmax(100px,1fr)_minmax(0,2fr)] gap-3 py-2"><dt className="text-muted-foreground">{label}</dt><dd className="break-words text-right font-medium">{value}</dd></div>)}
              <div className="flex justify-between gap-3 py-2"><dt className="text-muted-foreground">Payment status</dt><dd><StatusBadge tone={statusTone(detail)}>{statusOf(detail)}</StatusBadge></dd></div>
            </dl>
          </div>
        </div>
        <div className="admin-payment-dialog__footer"><ActionButton variant="secondary" onClick={() => setDetail(null)}>Close</ActionButton>{hasRefund(detail) ? <ActionButton variant="secondary" disabled={saving} onClick={() => openRefundView(detail)}>View</ActionButton> : canStartRefund(detail) && <ActionButton variant="secondary" disabled={saving} onClick={() => beginRefund(detail)}>Refund</ActionButton>}</div>
      </DialogContent>}
    </Dialog>
    <Dialog open={!!refundView} onOpenChange={open => { if (!open) setRefundView(null); }}>
      {refundView && viewData && <DialogContent className="admin-payment-dialog top-1/2 flex -translate-y-1/2 flex-col overflow-hidden">
        <div className="admin-payment-dialog__header"><DialogTitle className="text-lg font-semibold">Refund Details</DialogTitle>{viewStatus !== '—' && <StatusBadge tone={viewStatus === 'COMPLETED' ? 'success' : viewStatus === 'FAILED' ? 'danger' : 'warning'}>{viewStatus}</StatusBadge>}</div>
        <div className="admin-payment-dialog__body" tabIndex={0} role="region" aria-label="Refund Details content">
          <div className="px-5 py-4">
            <dl className="space-y-3 text-sm">
              {[
                ['Order ID', orderOf(refundView)],
                ['Refund ID', field(viewData, 'refund_id')],
                ['Refund type', viewType === 'FULL' ? 'Full refund' : viewType === 'PARTIAL' ? 'Partial refund' : viewType],
                ['Processed at', formatAdminDateTime(field(viewData, 'refund_at'))],
              ].map(([label, value]) => <div key={label} className="flex items-start justify-between gap-3"><dt className="shrink-0 text-muted-foreground">{label}</dt><dd className="min-w-0 break-all text-right font-medium">{value}</dd></div>)}
            </dl>
            <dl className="mt-4 space-y-3 rounded-md border border-border p-3 text-sm" style={{ background: 'var(--surface-2, #f5f6f8)' }}>
              <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Payment amount</dt><dd className="whitespace-nowrap text-right font-medium tabular-nums">{money(viewPayment)}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Refund amount</dt><dd className="whitespace-nowrap text-right font-semibold tabular-nums" style={{ color: 'var(--orange, #ea580c)' }}>{viewAmount === null ? '—' : `− ${money(viewAmount)}`}</dd></div>
              <div className="flex items-center justify-between gap-3 border-t border-border pt-3"><dt className="font-semibold">Remaining amount</dt><dd className="whitespace-nowrap text-right font-semibold tabular-nums">{money(viewRemaining)}</dd></div>
            </dl>
            <div className="mt-4 text-sm"><h3 className="font-medium">Refund reason</h3><div className="mt-2 whitespace-pre-wrap break-words rounded-md border border-border p-3" style={{ background: 'var(--surface-2, #f5f6f8)' }}>{field(viewData, 'refund_reason', 'reason')}</div></div>
            <section className="mt-4 border-t border-border pt-4">
              <h3 className="text-sm font-semibold">Bank account details</h3>
              <dl className="mt-2 space-y-3 rounded-md border border-border p-3 text-sm" style={{ background: 'var(--surface-2, #f5f6f8)' }}>
                <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Bank name</dt><dd className="break-words text-right font-medium">{bankLabel(viewBank.bin)}</dd></div>
                <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Account holder</dt><dd className="break-words text-right font-medium">{viewBank.name || '—'}</dd></div>
                <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Account number</dt><dd className="min-w-0 break-all select-all text-right font-medium">{viewBank.number || '—'}</dd></div>
              </dl>
              {!viewRecord && <p role="status" className="mt-2 text-xs text-muted-foreground">Full refund history is unavailable. Only transaction fields are shown. <button type="button" className="text-button" onClick={() => { invalidateAdminReads('/payments/'); void verifyRefundHistory().catch(() => { }); }}>Retry</button></p>}
              {viewRecord && !bankComplete(viewBank) && <p className="mt-2 text-xs text-muted-foreground">Bank details are incomplete or unavailable in the refund record.</p>}
              {/* <p className="mt-2 text-xs text-muted-foreground">Read-only refund record. Manual bank transfer completion is not verified by the system. Verify the recipient account and transfer history before transferring money.</p> */}
            </section>
          </div>
        </div>
        <div className="admin-payment-dialog__footer"><ActionButton variant="secondary" onClick={() => setRefundView(null)}>Back</ActionButton></div>
      </DialogContent>}
    </Dialog>
    <Dialog open={!!selected} onOpenChange={open => { if (!open) closeRefund(); }}>
      {selected && <DialogContent className="admin-payment-dialog top-1/2 flex -translate-y-1/2 flex-col overflow-hidden">
        <div className="admin-payment-dialog__header"><DialogTitle className="text-lg font-semibold">Refund Order</DialogTitle>{recorded && <StatusBadge tone="warning">Recorded</StatusBadge>}</div>
        <div className="admin-payment-dialog__body" tabIndex={0} role="region" aria-label="Refund Order content">
          <div className="px-5 py-4">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Order ID</dt><dd className="font-medium">{orderOf(selected)}</dd></div>
            </dl>
            <div className="mt-4 border-t border-border pt-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor="refund-type" className="block text-sm">Refund type *</label>
                  <AdminSelect id="refund-type" aria-label="Refund type" required value={refundType} disabled={saving || checking || recorded || uncertain || !verified || !canStartRefund(selected)} onChange={e => { setPercentage(e.target.value === 'FULL' ? '100' : defaultPartialPercentage(selected)); setRefundError(''); }}>
                    <option value="">Select refund type</option>
                    <option value="FULL" disabled={refundAmountFor(selected, '100') === null}>Full refund</option>
                    <option value="PARTIAL" disabled={!defaultPartialPercentage(selected)}>Partial refund</option>
                  </AdminSelect>
                </div>
                <div className="min-w-0 space-y-1.5">
                  <label htmlFor="refund-percentage" className="block text-sm">Percentage *</label>
                  <AdminSelect id="refund-percentage" aria-label="Refund percentage" required value={percentage} disabled={saving || checking || recorded || uncertain || !verified || !canStartRefund(selected)} onChange={e => { setPercentage(e.target.value); setRefundError(''); }}>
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
              {recorded && <div className="mt-3 space-y-1 text-sm"><div className="flex justify-between gap-3"><span className="text-muted-foreground">Refund ID</span><span className="break-all text-right font-medium">{result?.refund_id || '—'}</span></div><p className="text-xs text-muted-foreground">Refund recorded. Manual bank transfer is required. Transfer completion is not verified by the system.</p></div>}
            </section>
            {refundError && <p role="alert" className="mt-2 text-sm text-red-500">{refundError}</p>}
          </div>
        </div>
        <div className="admin-payment-dialog__footer"><ActionButton variant="secondary" disabled={saving} onClick={closeRefund}>{recorded || uncertain ? 'Back' : 'Cancel'}</ActionButton>{!recorded && !uncertain && <ActionButton variant="secondary" disabled={saving || checking || !verified || !canStartRefund(selected) || !reason.trim() || refundAmount === null} onClick={() => void refund()}>{saving ? 'Submitting...' : 'Confirm Refund'}</ActionButton>}</div>
      </DialogContent>}
    </Dialog>
  </AdminPageShell>;
}
