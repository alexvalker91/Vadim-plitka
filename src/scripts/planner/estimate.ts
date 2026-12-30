// Расчёт материалов по тем же правилам, что и калькулятор: плитка целыми рядами, борт целыми штуками.
export type PlannerProduct = {
  slug: string; category: string; model: string; color: string; colorSlug: string; colorHex: string; price: number; unit: string; thickness: number | null;
  sqmPerRow: number | null; rowsPerPallet: number | null; pcsPerPallet: number | null; weight: number | null; type: 'tile' | 'curb';
};
/** Цвет в смеси: product = null — такого цвета в каталоге у этой формы нет (под заказ), ref даёт ряд, поддон и вес */
export type Mix = { product: PlannerProduct | null; ref: PlannerProduct; color: string; share: number };
export type Line = {
  key: string; type: 'tile' | 'curb'; title: string; slug: string | null; custom: boolean; share: number;
  n: number; q: number; price: number; sum: number; pallets: number; kg: number;
};

// +1e-6: 67 × 0,785 должно давать 52,60, а не 52,59 из-за двоичной дроби
const r2 = (n: number) => Math.round(n * 100 + 1e-6) / 100;

function line(type: 'tile' | 'curb', ref: PlannerProduct, color: string, custom: boolean, share: number, n: number, q: number, perPallet: number | null): Line {
  const price = custom ? 0 : ref.price;
  return {
    key: `${ref.model}:${color}:${type}`, type, title: `${ref.model}, ${color.toLowerCase()}`, slug: custom ? null : ref.slug, custom, share,
    n, q, price, sum: r2(q * price), pallets: perPallet ? Math.ceil(n / perPallet) : 0, kg: (ref.weight || 0) * q,
  };
}

/** area — м² мощения, curbLength — м бордюра, reserve — запас на подрезку в %. Площадь делится между цветами по их долям. */
export function estimate(area: number, curbLength: number, mix: Mix[], curb: PlannerProduct | null, reserve: number, deposit: number) {
  const lines: Line[] = [];
  const need = r2(area * (1 + reserve / 100));
  for (const { product, ref, color, share } of mix) {
    const p = product ?? ref;
    const part = (need * share) / 100;
    const rows = p.sqmPerRow && part ? Math.ceil(part / p.sqmPerRow - 1e-9) : 0;
    if (rows) lines.push(line('tile', p, color, !product, share, rows, r2(rows * p.sqmPerRow!), p.rowsPerPallet));
  }
  const pcs = Math.ceil(curbLength - 1e-9);
  if (curb && pcs > 0) lines.push(line('curb', curb, curb.color, false, 100, pcs, pcs, curb.pcsPerPallet));
  const pallets = lines.reduce((s, l) => s + l.pallets, 0);
  return {
    lines, custom: lines.some((l) => l.custom), total: r2(lines.reduce((s, l) => s + l.sum, 0)),
    pallets, deposit: pallets * deposit, tons: lines.reduce((s, l) => s + l.kg, 0) / 1000,
  };
}
