/**
 * Unit checks for commercial quote math (no DB).
 * Run: node scripts/test-control-commercial.mjs
 */
function computeQuoteTotals(input) {
  const items = input.items.map((it) => {
    const quantity = Math.round(Number(it.quantity) * 1000) / 1000;
    const unitPrice = Math.round(Number(it.unitPrice) * 100) / 100;
    const lineTotal = Math.round(quantity * unitPrice * 100) / 100;
    return { description: String(it.description || ""), quantity, unitPrice, lineTotal };
  });
  if (!items.length || items.some((i) => !i.description || i.quantity <= 0 || i.unitPrice < 0)) {
    return { ok: false, error: "invalid_items" };
  }
  const subtotal = Math.round(items.reduce((s, i) => s + i.lineTotal, 0) * 100) / 100;
  const discount = Math.round(Math.max(0, Number(input.discount || 0)) * 100) / 100;
  if (discount > subtotal) return { ok: false, error: "discount_exceeds_subtotal" };
  const taxable = Math.round((subtotal - discount) * 100) / 100;
  const taxRate = input.taxRate == null || Number.isNaN(Number(input.taxRate)) ? null : Number(input.taxRate);
  if (taxRate != null && (taxRate < 0 || taxRate > 1)) return { ok: false, error: "invalid_tax_rate" };
  const tax = taxRate == null ? 0 : Math.round(taxable * taxRate * 100) / 100;
  const total = Math.round((taxable + tax) * 100) / 100;
  return { ok: true, items, subtotal, discount, tax, taxRate, total };
}

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL", msg);
    failed += 1;
  } else console.log("OK", msg);
}

const a = computeQuoteTotals({
  items: [
    { description: "Visita", quantity: 1, unitPrice: 25 },
    { description: "Material", quantity: 2, unitPrice: 10.5 },
  ],
  discount: 5,
  taxRate: null,
});
assert(a.ok && a.subtotal === 46 && a.total === 41, "subtotal/discount no tax");

const b = computeQuoteTotals({
  items: [{ description: "Servicio", quantity: 1, unitPrice: 100 }],
  discount: 0,
  taxRate: 0.07,
});
assert(b.ok && b.tax === 7 && b.total === 107, "7% tax when configured");

const c = computeQuoteTotals({
  items: [{ description: "X", quantity: 1, unitPrice: 10 }],
  discount: 20,
});
assert(!c.ok && c.error === "discount_exceeds_subtotal", "discount guard");

if (failed) process.exit(1);
console.log("ALL_PASS");
