// Расчёт материалов по тем же правилам, что и калькулятор: плитка целыми рядами, борт целыми штуками.
export type PlannerProduct = {
  slug: string; category: string; model: string; color: string; colorHex: string; price: number; unit: string; thickness: number | null;
  sqmPerRow: number | null; rowsPerPallet: number | null; pcsPerPallet: number | null; weight: number | null; type: 'tile' | 'curb';
};
export type Line = { p: PlannerProduct; n: number; q: number; sum: number; pallets: number; kg: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

function line(p: PlannerProduct, n: number, q: number, perPallet: number | null): Line {
  return { p, n, q, sum: r2(q * p.price), pallets: perPallet ? Math.ceil(n / perPallet) : 0, kg: (p.weight || 0) * q };
}

/** area — м² мощения, curbLength — м бордюра. Смесь цветов делит площадь поровну. */
export function estimate(area: number, curbLength: number, tiles: PlannerProduct[], curb: PlannerProduct | null, reserve: boolean, deposit: number) {
  const lines: Line[] = [];
  const share = r2(area * (reserve ? 1.05 : 1)) / (tiles.length || 1);
  for (const p of tiles) {
    const rows = p.sqmPerRow && share ? Math.ceil(share / p.sqmPerRow - 1e-9) : 0;
    if (rows) lines.push(line(p, rows, +(rows * p.sqmPerRow!).toFixed(2), p.rowsPerPallet));
  }
  const pcs = Math.ceil(curbLength - 1e-9);
  if (curb && pcs > 0) lines.push(line(curb, pcs, pcs, curb.pcsPerPallet));
  const pallets = lines.reduce((s, l) => s + l.pallets, 0);
  return { lines, total: r2(lines.reduce((s, l) => s + l.sum, 0)), pallets, deposit: pallets * deposit, tons: lines.reduce((s, l) => s + l.kg, 0) / 1000 };
}
