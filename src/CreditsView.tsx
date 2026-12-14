import React, { useMemo, useState } from 'react';
import { HandCoins, Plus, Search, ChevronDown, ChevronRight, Ban, AlertCircle, Check, ShieldCheck, Users } from 'lucide-react';
import { CreditCustomer, CreditPolicy, CustLedger, SaleRow, payLabel, r2, creditByShift, creditByStaff } from './credits';

/**
 * Credits: customers who take goods now and pay later.
 *  - Owner: approves customers, sets each customer's limit, blocks / unblocks, sets the credit rules, cancels a wrong payment.
 *  - Staff: see who owes what (to check a limit at the till) and add a customer only if the owner allows it. Staff do NOT record
 *    payments: a customer pays the owner (or hands money to staff who give it to the owner) and the owner records it here, in part or in full.
 */
type Props = {
  isOwner: boolean; user: { id: string; name: string };
  customers: CreditCustomer[]; policy: CreditPolicy; ledger: Map<string, CustLedger>; payments: any[];
  given: { count: number; total: number }; collected: { count: number; total: number; cash: number; mobile: number; card: number };
  canTakeCash: boolean; // false for a staff member with no open drawer (cash would have nowhere to go)
  onSaveCustomer: (c: CreditCustomer) => void; onSavePolicy: (p: CreditPolicy) => void;
  onReceive: (p: { customer: CreditCustomer; amount: number; method: string; note: string }) => string;
  onVoid: (payment: any) => void;
  creditSales?: any[]; shiftDrawers?: any[]; typeOf?: (productId: string) => string; // owner: credit by staff shift
  people?: { id: string; name: string; role?: string }[]; closedShifts?: any[]; currentShiftStart?: number; // owner: pick a person, see the date of each shift
  money: (n: any) => string; fmtDateTime: (ts: number) => string; currency: string; newId: () => string;
};

const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 mt-1 focus:outline-none focus:border-amber-500';
const parseLimit = (t: string): number | null | undefined => {           // '' = no limit, undefined = not a valid number
  if (t.trim() === '') return null;
  const v = parseFloat(t);
  return isFinite(v) && v >= 0 ? r2(v) : undefined;
};

export default function CreditsView(p: Props) {
  const { isOwner, user, customers, policy, ledger, payments, given, collected, canTakeCash, money, fmtDateTime, currency } = p;
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [payFor, setPayFor] = useState<string | null>(null);
  const [pay, setPay] = useState({ amount: '', method: 'cash', note: '' });
  const [payKind, setPayKind] = useState<'partial' | 'full'>('partial');
  const [selPerson, setSelPerson] = useState('');
  const [add, setAdd] = useState({ name: '', phone: '', limit: '' });
  const [showAdd, setShowAdd] = useState(false);
  const [limitEdit, setLimitEdit] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [onlyOwing, setOnlyOwing] = useState(false);
  const [openShift, setOpenShift] = useState<string | null>(null);
  const [openShiftCust, setOpenShiftCust] = useState<string | null>(null);
  const [showAllShifts, setShowAllShifts] = useState(false);
  const shifts = useMemo(() => (isOwner ? creditByShift(p.creditSales || [], p.shiftDrawers || []) : []), [isOwner, p.creditSales, p.shiftDrawers]);
  const shiftsGrand = useMemo(() => ({ total: r2(shifts.reduce((a, x) => a + x.total, 0)), customers: new Set(shifts.flatMap(x => x.customers.map(c => c.key))).size }), [shifts]);

  // staff cards: credit given by each staff member (staff see only their own card)
  const [openStaff, setOpenStaff] = useState<string | null>(null);        // null = default, '' = closed on purpose
  const [openStaffCust, setOpenStaffCust] = useState<string | null>(null);
  const [showAllSalesFor, setShowAllSalesFor] = useState<string | null>(null);
  const staffCards = useMemo(() => {
    const all = creditByStaff(ledger);
    return isOwner ? all : all.filter(x => x.key === user.id || x.name === user.name);
  }, [ledger, isOwner, user.id, user.name]);
  const activeStaffKey = openStaff ?? (!isOwner ? staffCards[0]?.key ?? '' : '');
  const activeStaff = staffCards.find(x => x.key === activeStaffKey) || null;
  // owner: everyone who can give credit (all accounts, owner included) plus anyone who appears on a credit sale
  const personOptions = useMemo(() => {
    if (!isOwner) return [] as { key: string; name: string; label: string }[];
    const out = new Map<string, { key: string; name: string; label: string }>();
    const add = (key: string, name: string, role?: string) => { if (key && !out.has(key)) out.set(key, { key, name, label: `${name}${role === 'owner' ? ' (Owner)' : ''}` }); };
    (p.people || []).forEach(x => add(x.id, x.name, x.role));
    add(user.id, user.name, 'owner');
    creditByStaff(ledger).forEach(x => { if (![...out.values()].some(o => o.key === x.key || o.name === x.name)) add(x.key, x.name); });
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [isOwner, p.people, ledger, user.id, user.name]);
  const selOption = personOptions.find(o => o.key === selPerson) || null;
  const selCard = selOption ? creditByStaff(ledger).find(x => x.key === selOption.key || x.name === selOption.name) || null : null;
  const itemsText = (s: any) => (s.items || []).map((i: any) => `${p.typeOf ? p.typeOf(i.productId) + ': ' : ''}${i.qty} × ${[i.name, i.variant].filter(Boolean).join(' ')}${i.pack && i.pack !== 'single' ? ' (' + (i.packUnit || i.pack) + ')' : ''} = ${money((i.price || 0) * (i.qty || 0))}`).join('  ·  ');
  const saleStatus = (r: SaleRow) => r.open <= 0.005 ? { t: 'Paid', tone: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' }
    : r.overdue ? { t: 'Overdue', tone: 'text-rose-400 bg-rose-500/10 border-rose-500/30' }
    : r.paid > 0 ? { t: 'Part paid', tone: 'text-amber-400 bg-amber-500/10 border-amber-500/30' }
    : { t: 'Unpaid', tone: 'text-sky-300 bg-sky-500/10 border-sky-500/30' };
  const dateLong = (ts: number) => new Date(ts).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const hm = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  // which shift a credit sale was made in (closed shifts first, then the shift that is open now)
  const shiftOf = (s: any) => {
    const sh = (p.closedShifts || []).find((c: any) => s.ts >= c.openedAt && s.ts <= c.closedAt && (!c.deviceId || !s.deviceId || c.deviceId === s.deviceId));
    if (sh) return `Shift of ${dateLong(sh.openedAt)} · ${hm(sh.openedAt)}–${hm(sh.closedAt)}`;
    if (p.currentShiftStart && s.ts >= p.currentShiftStart) return `Current shift · ${dateLong(p.currentShiftStart)}`;
    return `Day of ${dateLong(s.ts)}`;
  };
  const saleLine = (r: SaleRow, withShift = false) => (
    <div key={r.sale.id} className="border-t border-slate-800 pt-1.5 text-slate-400">
      <div className="flex flex-wrap justify-between gap-2">
        <span>{withShift && <b className="text-amber-400">{shiftOf(r.sale)} · </b>}#{r.sale.txId} · {fmtDateTime(r.sale.ts)} · {r.sale.cashier}{r.sale.credit?.dueDate ? ` · due ${r.sale.credit.dueDate}` : ''}{r.sale.credit?.note ? ` · ${r.sale.credit.note}` : ''}</span>
        <span className="flex items-center gap-2">
          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${saleStatus(r).tone}`}>{saleStatus(r).t}</span>
          <span className="font-mono text-slate-200">{money(r.sale.total)}</span>
        </span>
      </div>
      <div className="text-slate-500">{itemsText(r.sale)}</div>
      {(r.paid > 0 || r.due < (r.sale.total || 0) - 0.005) && (
        <div className="text-slate-500">
          {r.due < (r.sale.total || 0) - 0.005 ? `refunded ${money(r.sale.total - r.due)} · ` : ''}paid {money(r.paid)}{r.open > 0.005 ? <> · <b className="text-amber-400">still owes {money(r.open)}</b></> : null}
        </div>
      )}
    </div>
  );

  const canAdd = isOwner || policy.staffMayAdd;
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return customers
      .filter(c => !t || c.name.toLowerCase().includes(t) || (c.phone || '').includes(t))
      .map(c => ({ c, L: ledger.get(c.id) }))
      .filter(x => !onlyOwing || (x.L?.balance || 0) > 0.005)
      .sort((a, b) => (b.L?.balance || 0) - (a.L?.balance || 0) || a.c.name.localeCompare(b.c.name));
  }, [customers, ledger, q, onlyOwing]);
  const outstanding = r2([...ledger.values()].reduce((a, l) => a + l.balance, 0));
  const owing = [...ledger.values()].filter(l => l.balance > 0.005).length;
  const paymentCount = [...ledger.values()].reduce((a, l) => a + l.payments.length, 0);
  const takenTotal = r2([...ledger.values()].reduce((a, l) => a + l.billed, 0));       // every credit sale ever made
  const paidTotal = r2([...ledger.values()].reduce((a, l) => a + l.paid, 0));          // every payment received

  const kpi = (label: string, value: React.ReactNode, tone = 'text-slate-100', sub?: string) => (
    <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl min-w-0">
      <span className="text-xs text-slate-500 uppercase font-bold">{label}</span>
      <p className={`text-2xl font-extrabold font-mono mt-1 whitespace-nowrap ${tone}`}>{value}</p>
      {sub && <span className="text-[11px] text-slate-500">{sub}</span>}
    </div>
  );

  const submitAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const name = add.name.trim();
    if (!name) { setMsg('Type the customer\'s name.'); return; }
    if (customers.some(c => c.name.trim().toLowerCase() === name.toLowerCase())) { setMsg(`${name} is already on the list.`); return; }
    let limit: number | null = policy.defaultLimit;
    if (isOwner) { const l = parseLimit(add.limit); if (l === undefined) { setMsg('The limit must be a number (leave it empty for no limit).'); return; } limit = l; }
    p.onSaveCustomer({ kind: 'cust', id: p.newId(), name, phone: add.phone.trim(), limit, blocked: false, createdAt: Date.now(), createdBy: user.name, addedByStaff: !isOwner });
    setAdd({ name: '', phone: '', limit: '' }); setShowAdd(false); setMsg('');
  };

  const submitPay = (e: React.FormEvent, c: CreditCustomer, balance: number) => {
    e.preventDefault();
    if (!isOwner || !canTakeCash) { setMsg('Only the owner records payments. Hand the money to the owner.'); return; }
    const amount = payKind === 'full' ? r2(balance) : parseFloat(pay.amount);
    if (!(amount > 0)) { setMsg('Type the amount received.'); return; }
    if (amount > balance + 0.005) { setMsg(`${c.name} only owes ${money(balance)}.`); return; }
    if (!window.confirm(`${amount >= balance - 0.005 ? 'Full payment' : 'Part payment'}: receive ${money(amount)} by ${payLabel(pay.method)} from ${c.name}?\n\nAfter this they will owe ${money(Math.max(0, r2(balance - amount)))}.`)) return;
    const err = p.onReceive({ customer: c, amount, method: pay.method, note: pay.note.trim() });
    if (err) { setMsg(err); return; }
    setPay({ amount: '', method: 'cash', note: '' }); setPayFor(null); setMsg('');
  };

  const dateOnly = (ts: number) => new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div className="flex-1 p-3 sm:p-4 lg:p-6 overflow-y-auto">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-extrabold text-slate-100 flex items-center gap-2"><HandCoins className="h-6 w-6 text-amber-400" /> Credits</h2>
            <p className="text-sm text-slate-400">Customers who take now and pay later. Credit is a sale, but no money comes in until the customer pays.</p>
          </div>
          {canAdd && <button onClick={() => { setShowAdd(!showAdd); setMsg(''); }} className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm rounded-xl flex items-center gap-2"><Plus className="h-4 w-4" /> Add credit customer</button>}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
          {kpi('Total owed to you', money(outstanding), outstanding > 0 ? 'text-amber-400' : 'text-slate-100', `${owing} customer${owing === 1 ? '' : 's'} owing`)}
          {kpi('Credit paid so far', money(paidTotal), 'text-emerald-400', `${paymentCount} payment${paymentCount === 1 ? '' : 's'} received`)}
          {kpi('Total credit given (all time)', money(takenTotal), 'text-slate-100', `${money(outstanding)} still owed`)}
          {kpi(isOwner ? 'Credit given this shift' : 'My credit this shift', money(given.total), 'text-slate-100', `${given.count} credit sale${given.count === 1 ? '' : 's'}`)}
          {kpi('Paid back this shift', money(collected.total), 'text-emerald-400', `cash ${money(collected.cash)} · mobile ${money(collected.mobile)}${collected.card ? ` · card ${money(collected.card)}` : ''}`)}
        </div>

        {msg && <p className="text-xs text-rose-400 flex items-center gap-1.5"><AlertCircle className="h-3.5 w-3.5" /> {msg}</p>}

        {showAdd && canAdd && (
          <form onSubmit={submitAdd} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-slate-100">New credit customer</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
              <div><label className="text-xs font-bold text-slate-400">Name</label><input className={input} value={add.name} onChange={e => setAdd({ ...add, name: e.target.value })} placeholder="e.g. Mr. Banda" /></div>
              <div><label className="text-xs font-bold text-slate-400">Phone (optional)</label><input className={input} inputMode="tel" value={add.phone} onChange={e => setAdd({ ...add, phone: e.target.value })} placeholder="097..." /></div>
              {isOwner
                ? <div><label className="text-xs font-bold text-slate-400">Credit limit ({currency})</label><input className={input + ' font-mono'} inputMode="decimal" value={add.limit} onChange={e => setAdd({ ...add, limit: e.target.value })} placeholder="Empty = no limit" /></div>
                : <div><label className="text-xs font-bold text-slate-400">Credit limit</label><p className="text-sm text-slate-300 mt-3">{policy.defaultLimit === null ? 'No limit' : `${money(policy.defaultLimit)} (set by the owner)`}</p></div>}
            </div>
            <div className="flex gap-2">
              <button className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm rounded-xl">Save customer</button>
              <button type="button" onClick={() => setShowAdd(false)} className="px-5 py-2.5 bg-slate-800 text-slate-200 font-bold text-sm rounded-xl border border-slate-700">Cancel</button>
            </div>
          </form>
        )}

        {isOwner && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-slate-100 flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-amber-400" /> Credit rules (owner)</h3>
            <p className="text-xs text-slate-400">Staff can only give credit to customers on this list, and never above the customer's limit. Only you can raise a limit, block a customer, or sell above a limit.</p>
            <label className="flex items-start gap-2 text-sm text-slate-200 cursor-pointer">
              <input type="checkbox" className="mt-1" checked={policy.staffMayAdd} onChange={e => p.onSavePolicy({ ...policy, staffMayAdd: e.target.checked })} />
              <span>Staff may add new credit customers themselves <span className="text-slate-500">(they get the default limit below, which you can change later)</span></span>
            </label>
            {policy.staffMayAdd && (
              <div className="max-w-xs">
                <label className="text-xs font-bold text-slate-400">Default limit for customers added by staff ({currency})</label>
                <input className={input + ' font-mono'} inputMode="decimal" defaultValue={policy.defaultLimit === null ? '' : String(policy.defaultLimit)} placeholder="Empty = no limit"
                  onBlur={e => { const l = parseLimit(e.target.value); if (l === undefined) { setMsg('The default limit must be a number.'); return; } if (l !== policy.defaultLimit) p.onSavePolicy({ ...policy, defaultLimit: l }); }} />
              </div>
            )}
          </div>
        )}

        {/* CREDIT BY STAFF: one card per staff member; click a card to see the people they gave credit to */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-slate-100 flex items-center gap-2"><Users className="h-4 w-4 text-amber-400" /> {isOwner ? 'Credit by staff' : 'My credit'}</h3>
            <span className="text-xs text-slate-500">{isOwner ? 'Tap a staff card to see the customers they gave credit to.' : 'The customers you gave credit to.'}</span>
          </div>
          {staffCards.length === 0 ? <p className="text-xs text-slate-500">No credit has been given yet.</p> : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                {staffCards.map(st => {
                  const on = st.key === activeStaffKey;
                  return (
                    <button key={st.key} onClick={() => { setOpenStaff(on ? '' : st.key); setOpenStaffCust(null); }}
                      className={`text-left rounded-2xl border p-4 transition-colors ${on ? 'bg-amber-500/10 border-amber-500' : 'bg-slate-950/60 border-slate-800 hover:border-amber-500/50'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-extrabold text-slate-100 truncate">{st.name}</p>
                        {on ? <ChevronDown className="h-4 w-4 text-amber-400 shrink-0" /> : <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">{st.customers.length} customer{st.customers.length === 1 ? '' : 's'} · {st.count} credit sale{st.count === 1 ? '' : 's'}</p>
                      <div className="grid grid-cols-2 gap-2 mt-3">
                        <div><p className="text-[10px] uppercase font-bold text-slate-500">Credit given</p><p className="font-mono font-bold text-slate-100 text-sm whitespace-nowrap">{money(st.given)}</p></div>
                        <div><p className="text-[10px] uppercase font-bold text-slate-500">Still owed</p><p className={`font-mono font-bold text-sm whitespace-nowrap ${st.owed > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>{money(st.owed)}</p></div>
                      </div>
                      {st.overdueAmount > 0.005 && <p className="text-[11px] font-bold text-rose-400 mt-2">Overdue {money(st.overdueAmount)}</p>}
                    </button>
                  );
                })}
              </div>

              {activeStaff && (
                <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-slate-100 text-sm">People {isOwner ? activeStaff.name : 'you'} gave credit to</p>
                    <span className="text-xs text-slate-400">Given <b className="text-slate-100 font-mono">{money(activeStaff.given)}</b> · Paid back <b className="text-emerald-400 font-mono">{money(activeStaff.paid)}</b>{activeStaff.refunded > 0.005 ? <> · Refunded <b className="text-slate-300 font-mono">{money(activeStaff.refunded)}</b></> : null} · Still owed <b className="text-amber-400 font-mono">{money(activeStaff.owed)}</b></span>
                  </div>
                  {activeStaff.customers.map(c => {
                    const ck = `${activeStaff.key}|${c.id}`;
                    const co = openStaffCust === ck;
                    return (
                      <div key={ck} className="bg-slate-900/60 rounded-xl text-xs">
                        <button onClick={() => setOpenStaffCust(co ? null : ck)} className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-left">
                          <span className="flex items-center gap-2 text-slate-100 font-semibold text-sm">
                            {co ? <ChevronDown className="h-4 w-4 text-slate-500" /> : <ChevronRight className="h-4 w-4 text-slate-500" />}
                            {c.name}{c.phone ? <span className="text-slate-500 font-normal text-xs"> · {c.phone}</span> : null}
                            {c.overdue && <span className="text-[10px] font-bold text-rose-400 border border-rose-500/30 bg-rose-500/10 rounded-full px-1.5 py-0.5">Overdue</span>}
                          </span>
                          <span className="text-slate-400">Took <b className="text-slate-100 font-mono">{money(c.taken)}</b> · Paid <b className="text-emerald-400 font-mono">{money(c.paid)}</b> · Owes <b className={`font-mono ${c.owes > 0.005 ? 'text-amber-400' : 'text-slate-400'}`}>{money(c.owes)}</b></span>
                        </button>
                        {co && <div className="px-3 pb-3 space-y-1.5">{c.rows.map(r => saleLine(r))}</div>}
                      </div>
                    );
                  })}
                  <p className="text-[11px] text-slate-600">"Still owed" counts only the unpaid part of this person's credit sales. A customer's payments are matched to their oldest unpaid sale first.</p>
                </div>
              )}
            </>
          )}
        </div>

        {/* PICK A PERSON (owner): choose a staff member or the owner's own account to see all the credit they gave, with each shift's date */}
        {isOwner && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-bold text-slate-100 flex items-center gap-2"><Users className="h-4 w-4 text-amber-400" /> Credit by person</h3>
              <select value={selPerson} onChange={e => { setSelPerson(e.target.value); setOpenStaffCust(null); }} className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500 min-w-[240px]">
                <option value="">Choose a staff member or an owner account…</option>
                {personOptions.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </div>
            {!selOption ? <p className="text-xs text-slate-500">Choose someone to see every customer they gave credit to, what each customer still owes, and the date of the shift each sale was made in.</p>
              : !selCard ? <p className="text-xs text-slate-500">{selOption.name} has not given any credit yet.</p> : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
                  {[['Credit given', money(selCard.given), 'text-slate-100'], ['Refunded', money(selCard.refunded), 'text-slate-300'], ['Paid back', money(selCard.paid), 'text-emerald-400'], ['Still owed', money(selCard.owed), selCard.owed > 0.005 ? 'text-amber-400' : 'text-slate-400'], ['Customers · sales', `${selCard.customers.length} · ${selCard.count}`, 'text-slate-100']].map(([lb, v, tone]) => (
                    <div key={lb} className="bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2"><p className="text-[10px] uppercase font-bold text-slate-500">{lb}</p><p className={`font-mono font-extrabold text-sm whitespace-nowrap ${tone}`}>{v}</p></div>
                  ))}
                </div>
                <div className="space-y-2">
                  {selCard.customers.map(c => {
                    const ck = `sel|${selCard.key}|${c.id}`;
                    const co = openStaffCust === ck;
                    return (
                      <div key={ck} className="bg-slate-950/60 border border-slate-800 rounded-xl text-xs">
                        <button onClick={() => setOpenStaffCust(co ? null : ck)} className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-left">
                          <span className="flex items-center gap-2 text-slate-100 font-semibold text-sm">
                            {co ? <ChevronDown className="h-4 w-4 text-slate-500" /> : <ChevronRight className="h-4 w-4 text-slate-500" />}
                            {c.name}{c.phone ? <span className="text-slate-500 font-normal text-xs"> · {c.phone}</span> : null}
                          </span>
                          <span className="text-slate-400">Took <b className="text-slate-100 font-mono">{money(c.taken)}</b> · Paid <b className="text-emerald-400 font-mono">{money(c.paid)}</b> · Owes <b className={`font-mono ${c.owes > 0.005 ? 'text-amber-400' : 'text-slate-400'}`}>{money(c.owes)}</b></span>
                        </button>
                        {co && <div className="px-3 pb-3 space-y-1.5">{c.rows.map(r => saleLine(r, true))}</div>}
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-600">Each sale shows the shift it was made in. A customer's payments are matched to their oldest unpaid sale first.</p>
              </>
            )}
          </div>
        )}

        {isOwner && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-slate-100">Credit given, shift by shift</h3>
              <span className="text-xs text-slate-400">All shifts: <b className="text-slate-100 font-mono">{money(shiftsGrand.total)}</b> · {shiftsGrand.customers} customer{shiftsGrand.customers === 1 ? '' : 's'}</span>
            </div>
            {shifts.length === 0 ? <p className="text-xs text-slate-500">No credit has been given yet.</p> : (
              <div className="space-y-2">
                {(showAllShifts ? shifts : shifts.slice(0, 15)).map(sh => {
                  const isOpen = openShift === sh.key;
                  return (
                    <div key={sh.key} className="bg-slate-950 border border-slate-800 rounded-xl">
                      <button onClick={() => setOpenShift(isOpen ? null : sh.key)} className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-left">
                        <span className="flex items-center gap-2 text-sm text-slate-100 font-bold">
                          {isOpen ? <ChevronDown className="h-4 w-4 text-slate-500" /> : <ChevronRight className="h-4 w-4 text-slate-500" />}
                          {sh.staffName}
                          <span className="text-xs font-normal text-slate-500">{sh.outside ? new Date(sh.from).toLocaleDateString() + ' (no drawer)' : `${fmtDateTime(sh.from)} → ${sh.to ? fmtDateTime(sh.to) : 'still open'}`}</span>
                        </span>
                        <span className="text-xs text-slate-400">{sh.customers.length} customer{sh.customers.length === 1 ? '' : 's'} · {sh.count} sale{sh.count === 1 ? '' : 's'} · <b className="text-amber-400 font-mono text-sm">{money(sh.total)}</b></span>
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-3 space-y-2 text-xs">
                          {sh.customers.map(c => {
                            const ck = `${sh.key}|${c.key}`;
                            const co = openShiftCust === ck;
                            return (
                              <div key={ck} className="bg-slate-900/60 rounded-lg">
                                <button onClick={() => setOpenShiftCust(co ? null : ck)} className="w-full flex flex-wrap justify-between gap-2 px-3 py-2 text-left">
                                  <span className="text-slate-200 font-semibold">{c.name}{c.phone ? <span className="text-slate-500 font-normal"> · {c.phone}</span> : null}</span>
                                  <span className="text-slate-400">{c.sales.length} sale{c.sales.length === 1 ? '' : 's'} · <b className="text-slate-100 font-mono">{money(c.total)}</b></span>
                                </button>
                                {co && (
                                  <div className="px-3 pb-2 space-y-1.5">
                                    {c.sales.map((s: any) => (
                                      <div key={s.id} className="border-t border-slate-800 pt-1.5 text-slate-400">
                                        <div className="flex flex-wrap justify-between gap-2"><span>#{s.txId} · {fmtDateTime(s.ts)}{s.credit?.dueDate ? ` · due ${s.credit.dueDate}` : ''}{s.credit?.note ? ` · ${s.credit.note}` : ''}</span><span className="font-mono text-slate-200">{money(s.total)}</span></div>
                                        <div className="text-slate-500">{(s.items || []).map((i: any) => `${p.typeOf ? p.typeOf(i.productId) + ': ' : ''}${i.qty} × ${[i.name, i.variant].filter(Boolean).join(' ')}${i.pack && i.pack !== 'single' ? ' (' + (i.packUnit || i.pack) + ')' : ''} = ${money((i.price || 0) * (i.qty || 0))}`).join('  ·  ')}</div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          <div className="flex justify-between px-3 pt-1 text-slate-300 font-bold"><span>Total credit in this shift</span><span className="font-mono text-amber-400">{money(sh.total)}</span></div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {shifts.length > 15 && <button onClick={() => setShowAllShifts(v => !v)} className="text-xs text-amber-400 underline">{showAllShifts ? 'Show fewer' : `Show all ${shifts.length} shifts`}</button>}
              </div>
            )}
          </div>
        )}

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center gap-3 justify-between">
            <h3 className="font-bold text-slate-100">Credit customers ({customers.length})</h3>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-400 cursor-pointer"><input type="checkbox" checked={onlyOwing} onChange={e => setOnlyOwing(e.target.checked)} /> Only who owes</label>
              <div className="relative"><Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or phone" className="bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-500" /></div>
            </div>
          </div>

          {customers.length === 0 ? <p className="text-xs text-slate-500">{canAdd ? 'No credit customers yet. Tap "Add credit customer".' : 'No credit customers yet. Ask the owner to add the customer.'}</p>
            : rows.length === 0 ? <p className="text-xs text-slate-500">Nobody matches.</p> : (
            <div className="space-y-2">
              {rows.map(({ c, L }) => {
                const bal = L?.balance || 0;
                const isOpen = openId === c.id;
                const room = c.limit === null ? null : Math.max(0, r2(c.limit - bal));
                const status = c.blocked ? { t: 'Blocked', tone: 'text-rose-400 bg-rose-500/10 border-rose-500/30' }
                  : L?.overdue ? { t: `Overdue ${money(L.overdueAmount)}`, tone: 'text-rose-400 bg-rose-500/10 border-rose-500/30' }
                  : room === 0 ? { t: 'At limit', tone: 'text-amber-400 bg-amber-500/10 border-amber-500/30' }
                  : bal > 0 ? { t: 'Owing', tone: 'text-amber-400 bg-amber-500/10 border-amber-500/30' }
                  : { t: 'Clear', tone: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' };
                return (
                  <div key={c.id} className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden">
                    <button onClick={() => { setOpenId(isOpen ? null : c.id); setPayFor(null); setMsg(''); }} className="w-full text-left p-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-900/60">
                      <div className="flex items-center gap-2 min-w-0">
                        {isOpen ? <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" /> : <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />}
                        <div className="min-w-0">
                          <p className="font-bold text-slate-100 text-sm truncate">{c.name}{c.typedAtTill ? <span className="ml-2 text-[10px] font-bold text-sky-300">typed at till by {c.createdBy}</span> : c.addedByStaff && <span className="ml-2 text-[10px] font-bold text-slate-500">added by {c.createdBy}</span>}</p>
                          <p className="text-[11px] text-slate-500">{c.phone || 'no phone'} · limit {c.limit === null ? 'none' : money(c.limit)}{room !== null && !c.blocked ? ` · can still take ${money(room)}` : ''}</p>
                          <p className="text-[11px] text-slate-400">Took {money(L?.billed || 0)} in total · paid back {money(L?.paid || 0)}{(L?.refunded || 0) > 0.005 ? ` · refunded ${money(L?.refunded || 0)}` : ''}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${status.tone}`}>{status.t}</span>
                        <span className={`font-mono font-extrabold text-base ${bal > 0 ? 'text-amber-400' : 'text-slate-400'}`}>{money(bal)}</span>
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-slate-800 p-3 space-y-3 text-xs">
                        {payFor === c.id ? (
                          <form onSubmit={e => submitPay(e, c, bal)} className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2">
                            <p className="font-bold text-slate-200 text-sm">{payKind === 'full' ? 'Full payment' : 'Part payment'} from {c.name} <span className="font-normal text-slate-500">· owes {money(bal)}</span></p>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                              <div><label className="text-[11px] font-bold text-slate-400">Amount received ({currency})</label>
                                <input className={input + ' font-mono font-bold disabled:opacity-60'} type="number" min="0" step="0.01" inputMode="decimal" disabled={payKind === 'full'} value={payKind === 'full' ? String(bal) : pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} />
                                {payKind === 'partial' && pay.amount !== '' && parseFloat(pay.amount) > 0 && parseFloat(pay.amount) <= bal + 0.005 && <p className="text-[11px] text-slate-500 mt-1">They will owe {money(Math.max(0, r2(bal - parseFloat(pay.amount))))} after this.</p>}</div>
                              <div><label className="text-[11px] font-bold text-slate-400">Paid by</label>
                                <select className={input} value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })}>
                                  <option value="cash">Cash</option><option value="mobile">Mobile money</option><option value="card">Card</option>
                                </select></div>
                              <div><label className="text-[11px] font-bold text-slate-400">Note (optional)</label>
                                <input className={input} value={pay.note} onChange={e => setPay({ ...pay, note: e.target.value })} placeholder="e.g. paid part" /></div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button type="button" onClick={() => setPayKind(payKind === 'full' ? 'partial' : 'full')} className="px-3 py-1.5 bg-slate-800 text-slate-200 font-bold rounded-lg border border-slate-700">{payKind === 'full' ? 'Switch to part payment' : `Pay everything instead (${money(bal)})`}</button>
                              <button className="px-4 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold rounded-lg flex items-center gap-1.5"><Check className="h-3.5 w-3.5" /> Record {payKind === 'full' ? 'full' : 'part'} payment</button>
                              <button type="button" onClick={() => setPayFor(null)} className="px-4 py-1.5 bg-slate-800 text-slate-300 font-bold rounded-lg border border-slate-700">Cancel</button>
                            </div>
                          </form>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {isOwner && bal > 0.005 && <>
                              <button onClick={() => { setPayFor(c.id); setPayKind('partial'); setPay({ amount: '', method: 'cash', note: '' }); setMsg(''); }} className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold rounded-lg">Part payment</button>
                              <button onClick={() => { setPayFor(c.id); setPayKind('full'); setPay({ amount: '', method: 'cash', note: '' }); setMsg(''); }} className="px-4 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-extrabold rounded-lg border border-emerald-500/40">Full payment ({money(bal)})</button>
                            </>}
                            {!isOwner && bal > 0.005 && <p className="text-slate-500 self-center">When {c.name} pays, hand the money to the owner. The owner records the payment.</p>}
                            {isOwner && c.typedAtTill && <button onClick={() => p.onSaveCustomer({ ...c, typedAtTill: false })} className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-lg border border-slate-700">Save as regular customer</button>}
                            {isOwner && (
                              <>
                                <div className="flex items-center gap-1.5">
                                  <input className="w-32 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500" inputMode="decimal" placeholder="Limit (empty = none)"
                                    value={limitEdit[c.id] ?? (c.limit === null ? '' : String(c.limit))} onChange={e => setLimitEdit({ ...limitEdit, [c.id]: e.target.value })} />
                                  <button onClick={() => { const l = parseLimit(limitEdit[c.id] ?? (c.limit === null ? '' : String(c.limit))); if (l === undefined) { setMsg('The limit must be a number.'); return; } p.onSaveCustomer({ ...c, limit: l }); setLimitEdit(({ [c.id]: _x, ...rest }) => rest); setMsg(''); }}
                                    className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-lg border border-slate-700">Save limit</button>
                                </div>
                                <button onClick={() => p.onSaveCustomer({ ...c, blocked: !c.blocked })} className={`px-3 py-2 font-bold rounded-lg border flex items-center gap-1.5 ${c.blocked ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' : 'bg-rose-500/10 text-rose-400 border-rose-500/30'}`}><Ban className="h-3.5 w-3.5" /> {c.blocked ? 'Allow credit again' : 'Block credit'}</button>
                              </>
                            )}
                          </div>
                        )}

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                          {[['Total taken on credit', money(L?.billed || 0), 'text-slate-100'], ['Refunded', money(L?.refunded || 0), 'text-slate-300'], ['Paid back', money(L?.paid || 0), 'text-emerald-400'], ['Still owes', money(bal), bal > 0.005 ? 'text-amber-400' : 'text-slate-400']].map(([lb, v, tone]) => (
                            <div key={lb} className="bg-slate-900/60 rounded-lg px-3 py-2"><p className="text-[10px] uppercase font-bold text-slate-500">{lb}</p><p className={`font-mono font-extrabold text-sm whitespace-nowrap ${tone}`}>{v}</p></div>
                          ))}
                        </div>

                        <div>
                          <p className="font-bold uppercase text-slate-500 mb-1">All credit taken ({L?.rows.length || 0} sale{(L?.rows.length || 0) === 1 ? '' : 's'}, newest first)</p>
                          {!L || L.rows.length === 0 ? <p className="text-slate-500">Nothing taken on credit yet.</p> : (
                            <div className="space-y-1.5">
                              {[...L.rows].reverse().slice(0, showAllSalesFor === c.id ? undefined : 10).map(r => saleLine(r))}
                              {L.rows.length > 10 && <button onClick={() => setShowAllSalesFor(showAllSalesFor === c.id ? null : c.id)} className="text-amber-400 underline">{showAllSalesFor === c.id ? 'Show fewer' : `Show all ${L.rows.length} sales`}</button>}
                            </div>
                          )}
                        </div>

                        <div>
                          <p className="font-bold uppercase text-slate-500 mb-1">Payments received</p>
                          {!L || L.payments.length === 0 ? <p className="text-slate-500">No payments yet.</p> : (
                            <div className="space-y-1">
                              {L.payments.map(pm => (
                                <div key={pm.id} className="flex flex-wrap justify-between items-center gap-2 bg-slate-900/60 rounded-lg px-3 py-2">
                                  <span className="text-slate-300">{dateOnly(pm.ts)} · {payLabel(pm.method)} · received by {pm.by}{pm.note ? ` · ${pm.note}` : ''}</span>
                                  <span className="flex items-center gap-2"><b className="font-mono text-emerald-400">{money(pm.amount)}</b>
                                    {isOwner && <button onClick={() => { if (window.confirm(`Cancel this ${money(pm.amount)} payment? ${c.name} will owe it again.${pm.method === 'cash' ? ' The drawer of whoever received it will expect that cash less.' : ''}`)) p.onVoid(pm); }} title="Cancel (it was a mistake)" className="p-1 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800"><Ban className="h-3.5 w-3.5" /></button>}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <p className="text-[11px] text-slate-600">What a customer owes = credit sales − refunds on them − payments received. A payment is matched to the oldest unpaid sale first.</p>
        </div>
      </div>
    </div>
  );
}
