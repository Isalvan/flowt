import {useLayoutEffect,useId,useRef,useState, type CSSProperties, type ReactNode} from 'react'
import {dateLabel, money, number,percent} from './format'
import {Empty} from './kit'
import type {Breakdown,Point} from '../domain/insights'
import {sum} from '../domain/common'
import {roundedShares} from '../domain/flow'
import {ChartPie,EyeOff} from 'lucide-react'
import {useApp,patch} from '../store'
import './charts.css'

type PlotPoint=Point&{low?:number;high?:number;alt?:number;label?:string}
function useWidth(){
  const ref=useRef<HTMLDivElement>(null)
  const [width,setWidth]=useState(460)
  useLayoutEffect(()=>{
    const node=ref.current
    if(!node)return
    const resize=()=>setWidth(Math.round(node.clientWidth))
    const ro=new ResizeObserver(resize);resize();ro.observe(node)
    return ()=>ro.disconnect()
  },[])
  return {ref,width}
}
const friendly=(amount:number)=>{
  if(Math.abs(amount)>=100000000)return number(amount/100000000,amount%100000000===0?0:1)+' M'
  if(Math.abs(amount)>=100000)return number(amount/100000,amount%100000===0?0:1)+' mil'
  return number(amount/100,amount%100===0?0:1)
}
const tickStep=(r:number,n:number)=>{
  const raw=Math.max(1,r/n),exp=10**Math.floor(Math.log10(raw))
  return ([1,1.5,2,2.5,3,4,5,6,8,10].find(f=>f*exp>=raw)??10)*exp
}
function linePath(points:{x:number;y:number}[],soft:number){
  return points.map(({x,y},i)=>{
    if(!i)return 'M'+x+' '+y
    const prev=points[i-1]
    const handle=(x-prev.x)*soft
    return 'C'+(prev.x+handle)+' '+prev.y+' '+(x-handle)+' '+y+' '+x+' '+y
  }).join(' ')
}
// Interpola sobre el eje del tiempo normalizado. No se fabrican nuevos datos de consulta.
type Vertex={x:number;y:number}
function sample(vertices:Vertex[],t:number){
  const n=t*(vertices.length-1)
  const a=vertices[Math.floor(n)],b=vertices[Math.ceil(n)]
  return {x:a.x+(b.x-a.x)*(n%1),y:a.y+(b.y-a.y)*(n%1)}
}
function Trace({points,shade,base,soft,color,active}:{points:Vertex[];shade:string;base:number;soft:number;color:string;active:boolean}){
  const line=useRef<SVGPathElement>(null)
  const area=useRef<SVGPathElement>(null)
  const end=useRef<SVGGElement>(null)
  const previous=useRef<Vertex[]>(points)
  const d=linePath(points,soft)
  const close=(s:string,p:Vertex[])=>s+' L '+p[p.length-1].x+' '+base+' H '+p[0].x+' Z'
  useLayoutEffect(()=>{
    const from=previous.current
    const render=(pts:Vertex[],curve:string)=>{
      previous.current=pts
      line.current?.setAttribute('d',curve)
      area.current?.setAttribute('d',close(curve,pts))
      const last=pts[pts.length-1]
      end.current?.setAttribute('transform','translate('+last.x+' '+last.y+')')
    }
    const finish=()=>render(points,d)
    if(active||from===points||Math.abs(from.at(-1)!.x-points.at(-1)!.x)>3||matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return}
    const n=Math.max(from.length,points.length,2)
    const pairs=Array.from({length:n},(_,i)=>[sample(from,i/(n-1)),sample(points,i/(n-1))])
    const start=performance.now()
    let handle=0
    const animate=(now:number)=>{
      const t=Math.max(0,(now-start)/490)
      if(t>=1){finish();return}
      const u=t*t*(3-2*t)
      const next=pairs.map(([a,b])=>({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u}))
      render(next,linePath(next,soft))
      handle=requestAnimationFrame(animate)
    }
    animate(start)
    return ()=>cancelAnimationFrame(handle)
  },[d,base,active])
  return <>
    <path ref={area} className="plot-fill" d={close(d,points)} fill={shade}/>
    <path ref={line} d={d} stroke={color} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" fill="none"/>
    <g ref={end} visibility={active?'hidden':undefined} transform={'translate('+points.at(-1)!.x+' '+points.at(-1)!.y+')'}><g className="plot-end">
      <circle r={10} fill={color} fillOpacity=".16"/><circle r={5.5} fill={color} stroke="var(--paper)" strokeWidth={2.4}/>
    </g></g>
  </>
}
function Wake({point,color}:{point:Vertex;color:string}){
 const ref=useRef<SVGGElement>(null)
 const prev=useRef(point)
 useLayoutEffect(()=>{
   const origin=prev.current
   prev.current=point
   const el=ref.current
   if(!el||matchMedia('(prefers-reduced-motion: reduce)').matches)return
   const dx=origin.x-point.x,dy=origin.y-point.y
   if(Math.hypot(dx,dy)>130)return
   Array.from(el.children).forEach((node,i)=>{
     node.getAnimations().forEach(a=>a.cancel())
     node.animate([{transform:'translate('+dx+'px,'+dy+'px)',opacity:.46},{transform:'translate(0px,0px)',opacity:0}],{duration:110+56*i,easing:'cubic-bezier(.15,.55,.3,1)'})
   })
 },[point.x,point.y])
 return <g transform={'translate('+point.x+' '+point.y+')'}>
    <g ref={ref}>{[5,4,3,2].map(r=><circle key={r} r={r} fill={color} opacity="0"/>)}</g>
    <circle r={15} fill={color} opacity=".13"/>
    <circle r={7} fill="var(--paper)" stroke={color} strokeWidth={2.7} style={{filter:'drop-shadow(0 0 4px '+color+')'}}/>
    <circle r={3.5} fill={color}/>
 </g>
}
export function LineChart({data,height=222,description='Evolución',label='Saldo',altLabel='Original',color='var(--chart)',labels=6,format='short',showRange=false,fullNumbers=false,onPick,soft=.35}:{data:PlotPoint[];height?:number;description?:string;label?:string;altLabel?:string;color?:string;labels?:number;format?:'short'|'mini'|'month'|'tiny';showRange?:boolean;fullNumbers?:boolean;onPick?:(item:PlotPoint)=>void;soft?:number}){
  const id=useId().replace(/:/g,'')
  const {ref,width}=useWidth()
  const [index,setIndex]=useState<number>()
  const [focus,setFocus]=useState(false)
  const concealed=useApp().conceal
  if(concealed)return <div ref={ref} style={{height}} className="private-plot"><EyeOff size={25}/><strong>Importes ocultos</strong><button type="button" className="text-link" onClick={()=>patch({conceal:false})}>Mostrar importes</button></div>
  const values=data.flatMap(d=>[d.value,d.low??d.value,d.high??d.value,d.alt??d.value])
  if(!data.length)return <div ref={ref}><Empty title="Sin datos para esta gráfica" hint="Cambia el intervalo para consultar otro período."/></div>
  const hi=Math.max(...values),lo=Math.min(...values)
  const span=hi-lo||Math.max(100,Math.abs(hi)*.2)
  const step=Math.round(tickStep(span,4))||1
  const min=hi===lo?Math.floor(lo/step)*step-step:Math.floor(lo/step)*step
  const max=hi===lo?min+step*4:Math.ceil(hi/step)*step
  const ticks=Array.from({length:Math.round((max-min)/step)+1},(_,i)=>min+step*i)
  const tickLabel=(v:number)=>fullNumbers&&width>380?money(v,false,0):friendly(v)+' €'
  const left=8+Math.max(...ticks.map(t=>tickLabel(t).length))*6.6
  const right=width-12,top=13,bottom=height-32,inner=right-left
  const x=(i:number)=>left+inner*i/Math.max(1,data.length-1)
  const y=(v:number)=>top+(max-v)*(bottom-top)/(max-min||1)
  const idx=index!==undefined&&index>=0&&index<data.length?index:data.length-1
  const current=data[idx]
  const path=(key:'value'|'high'|'low'|'alt')=>linePath(data.map((d,i)=>({x:x(i),y:y(d[key]??d.value)})),soft)
  const coords=data.map((d,i)=>({x:x(i),y:y(d.value)}))
  const alt=data.some(d=>d.alt!==undefined)
  const band=showRange&&data.some(d=>d.low!==undefined)
  const axisCount=Math.min(data.length,width<380?4:labels)
  const isActive=index!==undefined||focus
  const move=(clientX:number)=>{
    const x0=ref.current?.getBoundingClientRect().left??0
    setIndex(Math.max(0,Math.min(data.length-1,Math.round((clientX-x0-left)/inner*(data.length-1)))))
  }
  return <div ref={ref} className="plot" style={{height,'--plot-color':color} as CSSProperties}
    role="slider" aria-label={description} aria-valuetext={dateLabel(current.date,'long')+', '+money(current.value)} aria-valuemin={0} aria-valuemax={data.length-1} aria-valuenow={idx} tabIndex={0}
    onPointerMove={e=>move(e.clientX)} onPointerDown={e=>move(e.clientX)} onPointerLeave={()=>{if(!focus)setIndex(undefined)}}
    onFocus={e=>{if(e.currentTarget.matches(':focus-visible'))setFocus(true)}} onBlur={()=>{setFocus(false);setIndex(undefined)}} onClick={()=>onPick?.(current)}
    onKeyDown={e=>{
      const i=({ArrowLeft:idx-1,ArrowRight:idx+1,ArrowUp:idx+1,ArrowDown:idx-1,Home:0,End:data.length-1} as Record<string,number>)[e.key]
      if(i!==undefined){e.preventDefault();setIndex(Math.min(data.length-1,Math.max(0,i)))}
      if(e.key==='Escape'){setFocus(false);setIndex(undefined)}
      if((e.key==='Enter'||e.key===' ')&&onPick){e.preventDefault();onPick(current)}
    }}>
    <svg aria-hidden width={width} height={height} viewBox={'0 0 '+width+' '+height}>
      <defs><clipPath id={'wipe'+id}><rect className="plot-wipe" x={0} y={0} width={width+12} height={height}/></clipPath><linearGradient id={'fill'+id} x1={0} y1={0} x2={0} y2={1}><stop offset="0%" stopColor={color} stopOpacity=".25"/><stop offset="100%" stopColor={color} stopOpacity=".015"/></linearGradient></defs>
      {ticks.map(v=><g key={v}><path d={'M '+left+' '+y(v)+' H '+right} stroke="var(--line)" strokeDasharray={v===0?'':'4 4'}/><text x={0} y={y(v)+4}>{tickLabel(v)}</text></g>)}
      {Array.from({length:axisCount},(_,i)=>{
        const k=Math.round(i*(data.length-1)/Math.max(1,axisCount-1))
        const item=data[k]
        const s=item.label??dateLabel(item.date,format)
        return <text key={i} x={x(k)} y={height-4} textAnchor={i===0?'start':i===axisCount-1?'end':'middle'}>{s.charAt(0).toUpperCase()+s.slice(1)}</text>
      })}
      <g clipPath={isActive?undefined:'url(#wipe'+id+')'}>
      {band&&<path d={path('high')+' '+linePath(data.map((d,i)=>({x:x(i),y:y(d.low??d.value)})).reverse(),soft).replace(/^M/,'L')+' Z'} fill={color} opacity=".13"/>}
      {alt&&<path d={path('alt')} stroke="var(--subtle)" strokeWidth={2} fill="none" strokeLinecap="round" strokeDasharray="4 5"/>}
      <Trace base={bottom} soft={soft} points={coords} color={color} shade={'url(#fill'+id+')'} active={isActive}/>
      </g>
      {isActive&&<path d={'M '+x(idx)+' '+top+' V '+bottom} stroke={color} opacity={.55} strokeDasharray="4 4"/>}
      {isActive&&<Wake point={coords[idx]} color={color}/>} 
    </svg>
    {isActive&&<div className="plot-tooltip" style={{left:x(idx)>width/2?undefined:x(idx)+12,right:x(idx)>width/2?width-x(idx)+12:undefined,top:Math.max(0,Math.min(height-(band?139:90),y(current.value)-48))}}>
      <span>{dateLabel(current.date,'long')}</span>
      <strong>{label} <span className="money">{money(current.value)}</span></strong>
      {current.alt!==undefined&&<span>{altLabel} {money(current.alt)}</span>}{band&&current.high!==undefined&&current.low!==undefined&&<span>{money(current.low)} – {money(current.high)}</span>}
    </div>}
  </div>
}
export function Donut({groups,select,title='Total gastado',className='',center,asPercent=false}:{groups:Breakdown;select?:(g:Breakdown[number])=>void;title?:string;className?:string;center?:ReactNode;asPercent?:boolean}){
  const [active,setActive]=useState<number>()
  const total=sum(groups,g=>g.amount)
  const rounded=roundedShares(groups.map(g=>g.amount),0)
  if(!total)return <Empty title="No hay gastos" icon={ChartPie} hint="Cuando haya gastos netos aparecerán sus categorías."/>
  let offset=0
  const current=groups[active??-1]
  return <div className={'donut-wrap '+className}>
    <div className="donut">
      <svg viewBox="0 0 200 200" aria-hidden>{groups.map((g,i)=>{
        const start=offset
        offset+=g.share
        const gap=groups.length>1?Math.min(.005,g.share*.12):0
        return <circle key={g.key} style={{animationDelay:Math.round(100+start*345)+'ms'}} cx="100" cy="100" r={82} pathLength={1000} fill="none" stroke={g.color} strokeWidth={i===active?31:25} opacity={current&&i!==active?.45:1} strokeDasharray={((g.share-gap)*1000)+' 1000'} strokeDashoffset={-(start+gap/2)*1000} transform="rotate(-90 100 100)" onMouseEnter={()=>setActive(i)} onMouseLeave={()=>setActive(undefined)} onClick={()=>select?.(g)}/>
      })}</svg>
      <div className="donut-center">{!current&&center?center:<><span>{current?.name??title}</span><strong className="money">{money(current?.amount??total)}</strong>{current&&<small>{percent(current.share)}</small>}</>}</div>
    </div>
    <div className="donut-list">{groups.map((g,i)=><button key={g.key} type="button" aria-description={asPercent?money(g.amount):undefined} onFocus={()=>setActive(i)} onBlur={()=>setActive(undefined)} onMouseEnter={()=>setActive(i)} onMouseLeave={()=>setActive(undefined)} onClick={()=>select?.(g)}><i style={{background:g.color}}/><span>{g.name}{!asPercent&&<small> {percent(g.share)}</small>}</span><strong className={asPercent?'':'money'}>{asPercent?percent(rounded[i],0):money(g.amount)}</strong></button>)}</div>
  </div>
}
export function Dots({items}:{items:[string,string][]}){return <div className="dots">{items.map(([name,color])=><span key={name}><i style={{background:color}}/>{name}</span>)}</div>}
export function MonthBars({data,selected,onPick}:{data:{from:string;income:number;expenses:number}[];selected?:string;onPick:(from:string)=>void}){
  if(useApp().conceal)return <div className="private-plot" style={{height:215}}><EyeOff size={25}/>Importes ocultos</div>
  const max=Math.max(...data.flatMap(d=>[d.income,d.expenses]),1)
  return <div className="month-bars">{data.map((d,i)=><button style={{animationDelay:Math.min(i*35,320)+'ms'}} type="button" aria-pressed={selected===d.from} key={d.from} onClick={()=>onPick(d.from)} aria-label={dateLabel(d.from,'mini')+' · '+dateLabel(d.from,'month')+', ingresos '+money(d.income)+', gastos '+money(d.expenses)}>
    <span><i style={{height:d.income*100/max+'%'}}/><i style={{height:d.expenses*100/max+'%'}}/></span><small>{dateLabel(d.from,'mini')}</small></button>)}</div>
}
