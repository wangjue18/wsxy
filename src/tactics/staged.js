// Four matched pilot samples select candidates for full, matched-seed evaluation.
// Uncertainty widens the shortlist. Exact ties do not retain every duplicate outcome.
export function shortlistStages(scores, runs, {gain,guardOrder,tieOrder=guardOrder,minimum=8,maximum=16}) {
  const guard=scores.toSorted(guardOrder);
  const stack=scores.toSorted((a,b)=>gain(b)-gain(a)||tieOrder(a,b));
  const safe=guard[0],best=stack[0];
  const loss=s=>Math.max((s.leaks-safe.leaks)/(best.leaks-safe.leaks||1),
    (gain(best)-gain(s))/(gain(best)-gain(safe)||1));
  const balance=scores.toSorted((a,b)=>loss(a)-loss(b)||tieOrder(a,b));
  const selected=new Set([scores[0]]);
  for(const list of [guard,stack,balance])for(const score of list.slice(0,2))selected.add(score);
  for(let i=0;selected.size<Math.min(minimum,scores.length);i++)
    for(const list of [guard,stack,balance])if(list[i]&&selected.size<minimum)selected.add(list[i]);
  const radius=(score,read)=>{
    const values=runs.get(score).map(read),mean=values.reduce((a,b)=>a+b,0)/values.length;
    return values.length>1?1.96*Math.sqrt(values.reduce((s,x)=>s+(x-mean)**2,0)/(values.length-1)/values.length):Infinity;
  };
  const leakRadius=score=>radius(score,r=>r.leaks);
  const gainRadius=score=>radius(score,r=>gain({layers:Object.values(r.gains).reduce((a,b)=>a+b,0),byBond:r.gains}));
  const near=balance.filter(score=>!selected.has(score)&&(
    (score.leaks>safe.leaks&&score.leaks-leakRadius(score)<=safe.leaks+leakRadius(safe))||
    (gain(score)<gain(best)&&gain(score)+gainRadius(score)>=gain(best)-gainRadius(best))));
  for(const score of near){if(selected.size>=maximum)break;selected.add(score);}
  return scores.filter(score=>selected.has(score));
}
