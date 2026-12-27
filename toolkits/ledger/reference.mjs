// Independent check for the annual fixture. No runtime, formula interpreter,
// graph cache or metadata. Rebuild every row in whole fen and 1/10000 of a
// percentage point, following the declared allocation and rounding policy.
export function annualReference(rows,{rise='0',firstShare='40',settled=false} = {}) {
  function units(text,digits) {
    const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(String(text));
    if (!match || /[1-9]/.test((match[3] || '').slice(digits))) throw Error('Inexact input ' + text);
    const frac = (match[3] || '').slice(0,digits).padEnd(digits,'0');
    return BigInt(match[2] + frac) * (match[1] === '-' ? -1n : 1n);
  }
  function even(n,d) {
    const sign = (n < 0n) !== (d < 0n) ? -1n : 1n;
    const x = n < 0n ? -n : n, y = d < 0n ? -d : d;
    const low = x / y, high = low + 1n;
    const a = x - low*y, b = high*y - x;
    return sign * (a < b || (a === b && !(low & 1n)) ? low : high);
  }
  function text(x,digits) {
    const v = x < 0n ? -x : x, radix = 10n ** BigInt(digits);
    const tail = String(v % radix).padStart(digits,'0').replace(/0+$/,'');
    return (x < 0n ? '-' : '') + v / radix + (tail ? '.'+tail : '');
  }
  const base = 1000000n, frac = units(firstShare,4), adjust = base+units(rise,4);
  const percent = (x,y) => y === 0n ? null : text(even(x*base,y),4);
  const totals = {};
  for (const r of rows) {
    const priorRevenue = units(r.priorRevenue,6), priorCost = units(r.priorCost,6);
    const revenue = units(r.revenue,6), baseCost = units(r.baseCost,6);
    const h1Revenue = even(revenue*frac,base), h2Revenue = revenue-h1Revenue;
    const h1Base = even(baseCost*frac,base), h2Base = baseCost-h1Base;
    const h1Cost = settled ? h1Base : even(h1Base*adjust,base);
    const h2Cost = even(h2Base*adjust,base);
    const cost = h1Cost+h2Cost;
    const row = {priorRevenue,priorCost,priorProfit:priorRevenue-priorCost,
      revenue,baseCost,baseProfit:revenue-baseCost,h1Revenue,h2Revenue,
      h1Base,h2Base,h1Cost,h2Cost,h1Profit:h1Revenue-h1Cost,h2Profit:h2Revenue-h2Cost,
      cost,profit:revenue-cost,delta:baseCost-cost};
    for (const [k,v] of Object.entries(row)) totals[k] = (totals[k] ?? 0n) + v;
  }
  if (!rows.length) throw Error('The annual control requires at least one row');
  const result = Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,text(v,6)]));
  result.margin = percent(totals.profit,totals.revenue);
  result.growth = percent(totals.profit-totals.priorProfit,totals.priorProfit);
  return result;
}
