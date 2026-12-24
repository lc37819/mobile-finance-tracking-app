const {Odds:O}=require('./engine.js'),A=require('assert');
const T=O.dn('2026-12-10');const g=(o,l=true)=>O.facts(O.unpack(o),T,l);
const base={settings:{balance:1000,anchorDate:'2026-12-10',anchorAt:100,start:'2026-12-10',weekly:210}};
const mk=(id,x)=>({['k-'+id]:{start:'2026-12-07',end:'2026-12-13',...x}});
A.equal(O.iso(O.weekStart(T)),'2026-12-07');A.equal(O.iso(O.monthEnd(T)),'2026-12-31');
let r={from:'2026-01-01',anchor:'2026-01-31',freq:'monthly'};
A.deepEqual(O.occurrences(r,O.dn('2026-02-01'),O.dn('2026-04-30')).map(O.iso),['2026-02-28','2026-03-31','2026-04-30']);
A.deepEqual(O.occurrences({...r,freq:'biweekly',anchor:'2026-12-18'},T,T+30).map(O.iso),['2026-12-18','2027-01-01']);
// balances: before/after anchor, same-day logic
let d={...base,'m-2026-12':{t:{a:{date:'2026-12-08',amt:50,dir:'out',cat:'eating',at:50},b:{date:'2026-12-10',amt:30,dir:'out',cat:'eating',at:150},c:{date:'2026-12-10',amt:20,dir:'out',cat:'eating',at:50}}}};
let f=g(d);A.equal(f.balanceAt(T),970);A.equal(f.balanceAt(T-1),1020);A.equal(f.balanceAt(T-3),1070);
// analytic check: prior mean spend, target price ~50 at mean
f=g(base,false);let s=O.simulate(f,[],{live:false,keep:true,paths:8000,horizon:60});let m=0;for(let p=0;p<8000;p++)m+=s.keep[p*61+60];m/=8000;console.log('mean end',m,'expected',1000-30*60);A(Math.abs(m+800)<40);
// monotonic preview
const M=O.unpack({...base,...mk('a',{type:'budget',scope:'every',amount:120}),...mk('t',{type:'target',amount:850,end:'2026-12-20'}),...mk('f',{type:'floor',amount:500,start:'2026-12-10',end:'2026-12-31'}),...mk('q',{type:'quiet',amount:2})}).markets;
let prev=null;for(const x of [0,10,40,80,119,200]){const e=x?{...base,'m-2026-12':{t:{z:{date:'2026-12-10',amt:x,dir:'out',cat:'eating',at:200}}}}:base;const P=O.simulate(g(e),M,{live:true}).prices;const v=M.map(k=>P[k.id].p);console.log(x,v);if(prev)v.forEach((y,i)=>A(y<=prev[i],'monotone'));prev=v}
A.equal(prev[0],0);
console.log('steer',O.steer(g(base),M[0]),O.steer(g(base),M[2]));
// calibration: true process known, price vs frequency
let y=O.simulate(g(base),M,{live:true}),z=O.simulate(g(base),M,{live:true,paths:20000});M.forEach(k=>A(Math.abs(y.prices[k.id].p-z.prices[k.id].p)<=4));
let t=Date.now();O.simulate(g(base),[{id:'k-x',type:'target',amount:0,s:T,e:T+365}],{live:true,keep:true});console.log('365d ms',Date.now()-t);
// settled
const L=O.facts(O.unpack(d),T+10);A.equal(O.status(L,{type:'budget',scope:'eating',amount:100,s:T-3,e:T+3}).known,true);A.equal(O.status(L,{type:'budget',scope:'eating',amount:99.99,s:T-3,e:T+3}).known,false);

// regressions from review
const D=(x,l)=>O.facts(O.unpack({...base,...x}),T,l);
{const F=D({'m-2026-12':{t:{a:{date:'2026-12-10',amt:-600,dir:'adj',cat:'other',at:200},b:{amt:5,dir:'out'}}}},true);A.equal(F.balanceAt(T),400);A.equal(F.balanceAt(T-1),1000);A.equal(O.spent(F,'every',T,T),0)}
{const F=D({'m-2026-12':{t:{a:{date:'2026-12-10',amt:.1,dir:'out',cat:'eating',at:200},b:{date:'2026-12-10',amt:.2,dir:'out',cat:'eating',at:201}}}},false);const m={id:'x',type:'budget',scope:'every',amount:.3,s:T-3,e:T};A.equal(O.status(F,m).known,true)}
{const x={'r-1':{name:'Rent',amt:1200,dir:'out',cat:'bills',freq:'monthly',anchor:'2027-01-01',from:'2027-01-01'},'m-2026-12':{t:{a:{date:'2026-12-01',amt:1200,dir:'out',cat:'bills',at:1}}}};A(O.habit(D(x,true)).mean[7]===0)}
{const days={};for(let i=1;i<90;i++){const d=T-i,k='m-'+O.iso(d).slice(0,7);(days[k]=days[k]||{t:{}}).t['x'+i]={date:O.iso(d),amt:O.dow(d)===6?120:10,dir:'out',cat:'groceries',at:1}}const F=O.facts(O.unpack({...base,...days}),O.weekStart(T)-1,false),q=a=>O.simulate(F,[{id:'x',type:'budget',scope:'every',amount:a,s:O.weekStart(T)-1,e:O.weekStart(T)+5}],{}).prices.x.p;console.log('Saturday shopper, true week 180:',q(140),q(180),q(230));A(q(140)<8&&q(230)>85)}

{const tx=(date,amt,dir,at,cat='eating')=>({date,amt,dir,cat,at});const s={...base.settings,anchorDate:'2026-12-01',start:'2026-12-01'};
 const F=x=>O.facts(O.unpack({settings:s,'m-2026-12':{t:x}}),T,true);
 A.equal(F({a:tx('2026-12-08',-300,'adj',500),b:tx('2026-12-05',50,'out',600)}).balanceAt(T),700);
 A.equal(F({a:tx('2026-12-08',-300,'adj',500),b:tx('2026-12-05',50,'out',400)}).balanceAt(T),650);
 A.equal(F({a:tx('2026-12-08',-300,'adj',500),b:tx('2026-11-20',50,'out',600)}).balanceAt(T),700);
 const G=F({b:tx('2026-12-10',1200,'out',9,'bills')});A.equal(O.spent(G,'every',T,T),0);A.equal(O.spent(G,'bills',T,T),1200);
 A.equal(O.status(G,{type:'quiet',amount:1,s:T,e:T}).known,false);
 O.unpack({settings:s,'k-x':{archived:false},'r-y':{until:'2026-01-01'}}).markets.length&&A.fail()}
console.log('ok');
