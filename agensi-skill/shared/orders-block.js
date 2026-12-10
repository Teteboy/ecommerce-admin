// ==== BEGIN SHARED ORDERS BLOCK ===================================================================
// Same code in each script that reads an order export (one row per order or per order line).
const ORDER_COLUMNS = {
  order: ['order_number', 'order_id', 'order', 'order_no', 'numero_de_commande', 'numero_commande', 'n_de_commande', 'n_commande', 'no_commande', 'commande', 'invoice', 'invoice_number', 'facture', 'numero_facture'],
  date: ['order_date', 'date', 'created_at', 'created', 'date_paid', 'paid_at', 'date_de_commande', 'date_commande', 'date_facture'],
  status: ['order_status', 'status', 'fulfillment_status', 'statut', 'statut_commande', 'etat'],
  payment: ['payment_status', 'financial_status', 'statut_paiement', 'etat_paiement', 'paiement'],
  customer: ['customer_email', 'email', 'billing_email', 'customer', 'customer_name', 'client', 'email_client', 'nom_client'],
  sku: ['sku', 'lineitem_sku', 'item_sku', 'variant_sku', 'product_code', 'reference', 'ref', 'code_article', 'code'],
  product: ['product_name', 'lineitem_name', 'item_name', 'product', 'item', 'name', 'produit', 'nom_du_produit', 'article', 'designation', 'libelle'],
  qty: ['quantity', 'lineitem_quantity', 'item_quantity', 'qty', 'quantite', 'qte', 'units'],
  unit: ['unit_price', 'lineitem_price', 'item_price', 'item_cost', 'price', 'prix_unitaire', 'prix', 'pu'],
  line: ['line_total', 'line_amount', 'item_total', 'subtotal_line', 'montant_ligne', 'total_ligne'],
  total: ['order_total', 'order_total_amount', 'total', 'total_amount', 'grand_total', 'amount', 'montant_total', 'total_ttc', 'montant'],
  currency: ['currency', 'order_currency', 'devise', 'monnaie'],
};
const ORDER_STATUS = {
  pending: ['pending', 'new', 'on_hold', 'awaiting_payment', 'en_attente', 'attente', 'nouveau', 'nouvelle'],
  processing: ['processing', 'confirmed', 'preparing', 'unfulfilled', 'partially_fulfilled', 'partial', 'en_cours', 'confirme', 'confirmee', 'en_preparation'],
  shipped: ['shipped', 'dispatched', 'out_for_delivery', 'expedie', 'expediee', 'en_livraison'],
  delivered: ['delivered', 'completed', 'complete', 'fulfilled', 'livre', 'livree', 'termine', 'terminee'],
  cancelled: ['cancelled', 'canceled', 'failed', 'void', 'annule', 'annulee', 'echoue', 'echouee'],
  refunded: ['refunded', 'returned', 'rembourse', 'remboursee', 'retourne', 'retournee'],
};
const statusOf = (raw) => Object.keys(ORDER_STATUS).find((k) => ORDER_STATUS[k].includes(norm(raw))) || norm(raw) || 'unknown';
const NOT_SOLD = ['cancelled', 'refunded'];

/**
 * Reads an order file into orders { id, date, status, cur, customer, payment, total, value, lines }.
 * opt: { dec, mark, dateFormat, currency, dedupe }. Duplicates and conflicts are counted, never hidden.
 */
function readOrders(file, opt) {
  const table = readTable(file);
  const { map, ignored } = mapColumns(table.headers, ORDER_COLUMNS);
  // Shopify order exports hold the order number ("#1001") in "Name" next to "Lineitem name".
  const shop = !map.order && norm(map.product || '') === 'lineitem_name' && ignored.find((h) => norm(h) === 'name');
  if (shop) (map.order = shop), ignored.splice(ignored.indexOf(shop), 1);
  const lineLevel = Boolean((map.sku || map.product) && map.qty && (map.unit || map.line));
  if (!map.date) throw new InputError('NO_DATE_COLUMN', 'No order date column found.', { columns: table.headers, accepted: ORDER_COLUMNS.date });
  if (!lineLevel && !map.total) throw new InputError('NO_AMOUNT_COLUMNS', 'Need an order total, or product, quantity and price.', { columns: table.headers });
  const dateOrder = detectDateOrder(table.records.map((r) => r[map.date]), opt.dateFormat);
  if (dateOrder === 'AMBIGUOUS') throw new InputError('AMBIGUOUS_DATES', 'Dates like 03/04/2026 can be day- or month-first: ask the user, then use --date-format.');
  const rejects = makeRejects();
  const c = { duplicateLines: 0, duplicateOrders: 0, conflicts: 0, totalMismatch: 0, ambiguous: 0 };
  const orders = new Map();
  const seen = new Set();
  const num = (rec, f) => {
    const r = map[f] ? parseNumber(rec[map[f]], opt.mark) : { empty: true };
    if (r.ambiguous) c.ambiguous++;
    return r;
  };
  for (const rec of table.records) {
    const date = parseDate(rec[map.date], dateOrder);
    if (!date) {
      rejects.add(rec.__line, `date "${rec[map.date]}" is invalid`);
      continue;
    }
    const total = num(rec, 'total');
    if (total.invalid) {
      rejects.add(rec.__line, `total "${rec[map.total]}" is invalid`);
      continue;
    }
    const id = (map.order && rec[map.order]) || `line ${rec.__line}`;
    const cur = (map.currency && rec[map.currency].toUpperCase()) || opt.currency || '';
    let status = map.status ? statusOf(rec[map.status]) : 'unknown';
    const payment = map.payment ? norm(rec[map.payment]) || 'unknown' : null;
    // A refunded or voided payment means no sale, even when the order status says otherwise.
    if (['refunded', 'voided', 'rembourse', 'remboursee'].includes(payment) && !NOT_SOLD.includes(status)) status = 'refunded';
    const tot = total.value !== undefined ? toMinor(total.value, opt.dec) : null;
    let ord = orders.get(id);
    if (ord && !lineLevel) {
      c.duplicateOrders++;
      if (ord.total !== tot) c.conflicts++;
      continue;
    }
    if (!ord) {
      ord = { id, date, status, cur, customer: map.customer ? rec[map.customer].toLowerCase() : '', payment, total: tot, lines: [] };
      orders.set(id, ord);
      // Later lines may leave status, currency and total blank (Shopify): blank means "as above".
    } else if (ord.date !== date || (rec[map.status] && ord.status !== status) || (cur && ord.cur !== cur) || (tot !== null && ord.total !== null && ord.total !== tot)) c.conflicts++;
    if (!lineLevel) continue;
    const [qty, unit, line] = ['qty', 'unit', 'line'].map((f) => num(rec, f));
    if (qty.invalid || unit.invalid || line.invalid || qty.value === undefined || (line.value ?? unit.value) === undefined) {
      rejects.add(rec.__line, 'quantity or price missing or invalid');
      continue;
    }
    const key = [id, rec[map.sku] || '', rec[map.product] || '', qty.value, unit.value, line.value].join('|');
    if (seen.has(key)) {
      c.duplicateLines++;
      if (opt.dedupe) continue;
    }
    seen.add(key);
    const amount = line.value !== undefined ? toMinor(line.value, opt.dec) : Math.round(qty.value * toMinor(unit.value, opt.dec));
    ord.lines.push({ sku: map.sku ? rec[map.sku] : '', name: map.product ? rec[map.product] : '', qty: qty.value, amount });
  }
  const all = [...orders.values()];
  for (const ord of all) {
    const sum = ord.lines.reduce((s, l) => s + l.amount, 0);
    if (ord.total !== null && ord.lines.length && sum !== ord.total) c.totalMismatch++;
    ord.value = ord.total !== null ? ord.total : sum;
  }
  if (!all.length) throw new InputError('NO_VALID_ROWS', 'No row could be read.', { rejectedRows: rejects.result() });
  // Data issues are counts; references/data-formats.md explains each one to the user.
  const issues = Object.fromEntries(Object.entries({ ...c, noOrderNumberColumn: !map.order, severalCurrencies: new Set(all.map((x) => x.cur)).size > 1, duplicateLinesDropped: opt.dedupe && c.duplicateLines }).filter(([, v]) => v));
  const warnings = [...table.notes];
  const source = { file, format: table.format, rows: table.records.length, shape: lineLevel ? 'order lines' : 'orders', ordersRead: all.length, dateFormat: dateOrder, columns: map, ignoredColumns: ignored, issues };
  return { all, map, lineLevel, counts: c, rejects, warnings, source };
}

/** Options every order-reading script accepts. */
const ORDER_OPTIONS = { 'date-format': 'string', decimals: 'number', currency: 'string', 'decimal-mark': 'string', 'dedupe-lines': 'boolean', 'include-cancelled': 'boolean', 'as-of': 'string', help: 'boolean' };
function orderOptions(o) {
  const dec = o.decimals ?? 2;
  if (!Number.isInteger(dec) || dec > 3) throw new InputError('BAD_OPTION', '--decimals must be 0, 1, 2 or 3.');
  const mark = o['decimal-mark'] ?? 'auto';
  if (!['auto', ',', '.'].includes(mark)) throw new InputError('BAD_OPTION', '--decimal-mark must be "," or ".".');
  return { dec, mark, dateFormat: o['date-format'], currency: o.currency, dedupe: o['dedupe-lines'] };
}
// ==== END SHARED ORDERS BLOCK =====================================================================
