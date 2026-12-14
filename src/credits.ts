/**
 * Customer credit (selling now, paying later): pure helpers (no React), so the SAME maths is used at the till,
 * on the Credits screen, in the owner's Staff Drawers and in the shift records.
 *
 *  - A credit SALE is a normal sale with method 'credit' and sale.credit = { customerId, customerName, phone, dueDate, note }.
 *    It reduces stock and counts as a sale, but NO money is received, so it never touches the cash drawer.
 *  - A credit PAYMENT (append-only, synced like refunds) is money received later: cash / mobile money / card.
 *    Cash received goes into the drawer of the staff member who collected it, in the shift it was collected.
 *  - What a customer owes = their credit sales - refunds on those sales - payments received. Payments are matched to the
 *    OLDEST unpaid sale first.
 *  - The owner approves credit customers and sets a limit for each. A limit left empty means "no limit".
 */

export const r2 = (n: number) => Math.round(n * 100) / 100;
const EPS = 0.005;

export type CreditCustomer = {
  kind: 'cust'; id: string; name: string; phone: string;
  limit: number | null;      // most this customer may owe at one time; null = no limit
  blocked: boolean;          // no more credit until the owner unblocks
  createdAt: number; createdBy: string; addedByStaff?: boolean;
  typedAtTill?: boolean;     // created because a name was typed at the checkout (not saved by the owner as a regular customer)
};
export type CreditPolicy = { kind: 'cpol'; staffMayAdd: boolean; defaultLimit: number | null };
export const DEFAULT_POLICY: CreditPolicy = { kind: 'cpol', staffMayAdd: false, defaultLimit: 100 };

export const isCreditSale = (s: any) => (s?.method || s?.paymentMethod) === 'credit' && !!s?.credit?.customerId;
export const payLabel = (m: string) => (m === 'mobile' ? 'Mobile money' : m === 'card' ? 'Card' : m === 'cash' ? 'Cash' : m === 'credit' ? 'On credit' : m || '-');

/** A sale paid on credit (no money came in yet). Used for profit, where the whole amount is held back until it is paid. */
export const isOnCredit = (s: any) => (s?.method || s?.paymentMethod) === 'credit';
export const creditSaleIds = (sales: any[]) => new Set<string>(sales.filter(isOnCredit).map(s => s.id));

/**
 * PROFIT RULE (credit is held back until it is paid):
 *   money in = ordinary sales - ordinary refunds  +  credit payments actually received
 *   cost of goods still counts on the day of the sale (the drinks are gone).
 * So credit given comes OUT of profit, and each payment received goes back IN on the day it is received.
 * A refund on a credit sale only reduces what the customer owes (no cash moved), so it does not change money in.
 *
 *   given     = credit sales made in the window
 *   refunded  = refunds in the window that belong to credit sales (any date of sale)
 *   held      = given - refunded      (taken out of profit)
 *   collected = payments received in the window (put back into profit)
 */
export function creditHold(windowSales: any[], windowRefunds: any[], windowPayments: any[], allCreditIds: Set<string>) {
  const given = windowSales.filter(isOnCredit).reduce((a, s) => a + (s.total || 0), 0);
  const refunded = windowRefunds.filter(r => allCreditIds.has(r.saleId)).reduce((a, r) => a + (r.amount || 0), 0);
  const collected = windowPayments.reduce((a, p) => a + (p.amount || 0), 0);
  return { given: r2(given), refunded: r2(refunded), held: r2(given - refunded), collected: r2(collected) };
}

/** "2026-12-05" -> the end of that day, or null */
export const dueTs = (d: any): number | null => {
  if (!d || typeof d !== 'string') return null;
  const t = new Date(`${d}T23:59:59`).getTime();
  return isNaN(t) ? null : t;
};

export type SaleRow = { sale: any; due: number; paid: number; open: number; overdue: boolean };
export type CustLedger = {
  id: string; billed: number; refunded: number; paid: number; balance: number;
  rows: SaleRow[]; openRows: SaleRow[]; payments: any[]; lastTs: number; overdue: boolean; overdueAmount: number;
};

/** One ledger line per customer id, from every credit sale, refund and (non-cancelled) payment. */
export function buildLedger(sales: any[], refunds: any[], payments: any[], now = Date.now()): Map<string, CustLedger> {
  const out = new Map<string, CustLedger>();
  const creditSales = sales.filter(isCreditSale);
  const saleIds = new Set(creditSales.map(s => s.id));
  const refBySale = new Map<string, number>();
  refunds.forEach(r => { if (saleIds.has(r.saleId)) refBySale.set(r.saleId, (refBySale.get(r.saleId) || 0) + (r.amount || 0)); });

  const get = (id: string): CustLedger => {
    if (!out.has(id)) out.set(id, { id, billed: 0, refunded: 0, paid: 0, balance: 0, rows: [], openRows: [], payments: [], lastTs: 0, overdue: false, overdueAmount: 0 });
    return out.get(id)!;
  };
  const byCust = new Map<string, any[]>();
  creditSales.forEach(s => { const a = byCust.get(s.credit.customerId) || []; a.push(s); byCust.set(s.credit.customerId, a); });
  payments.forEach(p => { if (p.customerId) get(p.customerId).payments.push(p); });

  byCust.forEach((list, id) => {
    const L = get(id);
    list.sort((a, b) => a.ts - b.ts);
    let pool = L.payments.reduce((a, p) => a + (p.amount || 0), 0);
    L.paid = r2(pool);
    list.forEach(s => {
      const refunded = Math.min(s.total || 0, refBySale.get(s.id) || 0);
      const due = r2((s.total || 0) - refunded);
      const apply = Math.min(pool, due); pool -= apply;
      const open = r2(due - apply);
      const dt = dueTs(s.credit?.dueDate);
      const overdue = open > EPS && dt !== null && dt < now;
      const row = { sale: s, due, paid: r2(apply), open, overdue };
      L.rows.push(row);
      L.billed += s.total || 0; L.refunded += refunded;
      if (open > EPS) { L.openRows.push(row); L.balance += open; if (overdue) { L.overdue = true; L.overdueAmount += open; } }
      L.lastTs = Math.max(L.lastTs, s.ts || 0);
    });
    L.billed = r2(L.billed); L.refunded = r2(L.refunded); L.balance = r2(L.balance); L.overdueAmount = r2(L.overdueAmount);
    L.payments.sort((a, b) => b.ts - a.ts);
  });
  return out;
}

export const balanceOf = (ledger: Map<string, CustLedger>, id: string) => ledger.get(id)?.balance || 0;

/** May this customer be given `amount` more on credit right now? (Staff are stopped; the owner may override.) */
export function checkGive(c: CreditCustomer | undefined, balance: number, amount: number): { ok: boolean; reason: string; room: number | null } {
  if (!c) return { ok: false, reason: 'Choose the customer who is taking credit.', room: null };
  if (c.blocked) return { ok: false, reason: `${c.name} is blocked from credit. Ask the owner.`, room: 0 };
  if (c.limit === null || c.limit === undefined) return { ok: true, reason: '', room: null };
  const room = r2(c.limit - balance);
  if (amount > room + EPS) return { ok: false, reason: `${c.name} can only take ${Math.max(0, room)} more on credit (limit ${c.limit}, already owes ${balance}).`, room: Math.max(0, room) };
  return { ok: true, reason: '', room: Math.max(0, room) };
}

/** Credit given by one staff member in a time window (used for drawers and shifts). */
export function creditGiven(sales: any[], match: (s: any) => boolean) {
  const mine = sales.filter(s => isCreditSale(s) && match(s));
  return { count: mine.length, total: r2(mine.reduce((a, s) => a + (s.total || 0), 0)) };
}

// ---------- OWNER VIEW: credit given, grouped by staff shift (staff drawer) and by customer ----------
export type ShiftCustomer = { key: string; name: string; phone: string; total: number; sales: any[] };
export type CreditShift = {
  key: string; staffName: string; from: number; to: number | null; open: boolean; outside: boolean;
  total: number; count: number; customers: ShiftCustomer[];
};

/**
 * Groups every credit sale by the staff member's shift (their drawer: open or closed) and then by customer.
 * A credit sale made outside any drawer is grouped by staff and day instead, so nothing is ever left out.
 */
export function creditByShift(sales: any[], drawers: any[]): CreditShift[] {
  const same = (s: any, d: any) => (s.cashierId && d.staffId ? s.cashierId === d.staffId : (s.cashier || '') === (d.staffName || ''));
  const out = new Map<string, CreditShift>();
  sales.filter(isCreditSale).forEach(s => {
    const d = drawers.find(x => same(s, x) && (!s.deviceId || !x.deviceId || s.deviceId === x.deviceId) && s.ts >= x.openedAt && s.ts <= (x.closedAt ?? Infinity));
    let key: string, shift: CreditShift;
    if (d) { key = `d:${d.id || d.staffId}:${d.openedAt}`; shift = out.get(key) || { key, staffName: d.staffName || s.cashier || 'Unknown', from: d.openedAt, to: d.closedAt ?? null, open: d.closedAt == null, outside: false, total: 0, count: 0, customers: [] }; }
    else {
      const day = new Date(s.ts); const dk = `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
      key = `o:${s.cashierId || s.cashier}:${dk}`;
      const from = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
      shift = out.get(key) || { key, staffName: s.cashier || 'Unknown', from, to: from + 86399999, open: false, outside: true, total: 0, count: 0, customers: [] };
    }
    const ck = s.credit.customerId;
    let c = shift.customers.find(x => x.key === ck);
    if (!c) { c = { key: ck, name: s.credit.customerName || s.customer || 'Unknown', phone: s.credit.phone || '', total: 0, sales: [] }; shift.customers.push(c); }
    c.sales.push(s); c.total = r2(c.total + (s.total || 0));
    shift.total = r2(shift.total + (s.total || 0)); shift.count += 1;
    out.set(key, shift);
  });
  const list = [...out.values()];
  list.forEach(sh => { sh.customers.sort((a, b) => b.total - a.total); sh.customers.forEach(c => c.sales.sort((a, b) => a.ts - b.ts)); });
  return list.sort((a, b) => b.from - a.from);
}

// ---------- STAFF CARDS: credit given by each staff member, then by customer, from the ledger ----------
export type StaffCustomer = {
  id: string; name: string; phone: string;
  taken: number; refunded: number; paid: number; owes: number; overdue: boolean;
  rows: SaleRow[];           // this staff member's sales to this customer, oldest first (each has .sale.items)
};
export type StaffCredit = {
  key: string; name: string; given: number; refunded: number; paid: number; owed: number; count: number; overdueAmount: number;
  customers: StaffCustomer[];
};

/**
 * One entry per staff member (the cashier who rang up the credit sale). "owed" counts only the still-unpaid part of THEIR sales,
 * using the same oldest-first matching as the ledger, so every figure agrees with the Credits screen.
 */
export function creditByStaff(ledger: Map<string, CustLedger>): StaffCredit[] {
  const out = new Map<string, StaffCredit>();
  ledger.forEach(L => {
    L.rows.forEach(r => {
      const s = r.sale;
      const key = s.cashierId || s.cashier || '?';
      let st = out.get(key);
      if (!st) { st = { key, name: s.cashier || 'Unknown', given: 0, refunded: 0, paid: 0, owed: 0, count: 0, overdueAmount: 0, customers: [] }; out.set(key, st); }
      const cid = s.credit.customerId;
      let c = st.customers.find(x => x.id === cid);
      if (!c) { c = { id: cid, name: s.credit.customerName || s.customer || 'Unknown', phone: s.credit.phone || '', taken: 0, refunded: 0, paid: 0, owes: 0, overdue: false, rows: [] }; st.customers.push(c); }
      const refunded = r2((s.total || 0) - r.due);
      c.rows.push(r); c.taken = r2(c.taken + (s.total || 0)); c.refunded = r2(c.refunded + refunded); c.paid = r2(c.paid + r.paid); c.owes = r2(c.owes + r.open);
      if (r.overdue) c.overdue = true;
      st.given = r2(st.given + (s.total || 0)); st.refunded = r2(st.refunded + refunded); st.paid = r2(st.paid + r.paid); st.owed = r2(st.owed + r.open); st.count += 1;
      if (r.overdue) st.overdueAmount = r2(st.overdueAmount + r.open);
    });
  });
  const list = [...out.values()];
  list.forEach(st => { st.customers.sort((a, b) => b.owes - a.owes || b.taken - a.taken); st.customers.forEach(c => c.rows.sort((a, b) => a.sale.ts - b.sale.ts)); });
  return list.sort((a, b) => b.owed - a.owed || b.given - a.given);
}
