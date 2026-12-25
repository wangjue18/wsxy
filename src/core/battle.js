// Order one record at a time. Missing counters are distinct from measured zero.
export function sortBattleRows(rows,key) {
  if (!key) return rows.slice();
  return rows.toSorted((a,b)=>{
    const left=Number.isFinite(a[key]), right=Number.isFinite(b[key]);
    return left && right ? b[key]-a[key] : Number(right)-Number(left);
  });
}
