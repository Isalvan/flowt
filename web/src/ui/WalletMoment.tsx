import {useLayoutEffect,useState} from 'react'
import {X,ArrowRight,Check} from 'lucide-react'
import {patch,useBook,type Moment} from '../store'
import {Mark} from './icons'
import {money} from './format'
import './moments.css'

function anchor(id:string){
 const el=Array.from(document.querySelectorAll<HTMLElement>('#content [data-wallet]')).find(el=>el.dataset.wallet===id)
 const icon=el?.querySelector('.mark')
 if(!el||!icon)return
 const r=icon.getBoundingClientRect()
 if(r.width<1||r.top<0||r.bottom>innerHeight-(innerWidth<=760?75:0))return
 return {el,x:r.left+r.width/2,y:r.top+r.height/2}
}
function TransferLight({source,targets}:{source:string;targets:string[]}){
 const [paths,setPaths]=useState<string[]>([])
 useLayoutEffect(()=>{
   const reduce=matchMedia('(prefers-reduced-motion: reduce)')
   if(reduce.matches)return
   const start=anchor(source)
   if(!start)return
   const end=targets.map(anchor).filter(t=>t!==undefined)
   const lines=end.map(t=>{
     const dx=t.x-start.x,dy=t.y-start.y
     const lift=Math.min(94,Math.max(32,Math.abs(dx)*.14))
     const x=Math.abs(dx)<55?Math.min(innerWidth-20,start.x-54):start.x+dx*.5
     const origin='M'+start.x+' '+start.y
     if(Math.abs(dy)<56){
       const arch=Math.max(2,Math.min(start.y,t.y)-Math.max(75,lift))
       return origin+' C '+start.x+' '+arch+' '+t.x+' '+arch+' '+t.x+' '+t.y
     }
     return origin+' Q '+x+' '+Math.max(0,start.y+dy*.5-lift)+' '+t.x+' '+t.y
   })
   setPaths(lines)
   const effects=[start,...end].map((point,i)=>point.el.animate([
    {boxShadow:'0 0 0 0 transparent'},
    {boxShadow:'0 0 0 2px var(--chart),0 0 27px #5786ff2b'},
    {boxShadow:'0 0 0 5px transparent'}
   ],{duration:540,delay:i?675:30,easing:'ease-out'}))
   const clear=()=>{setPaths([]);effects.forEach(a=>a.cancel())}
   const timer=setTimeout(clear,1350)
   window.addEventListener('scroll',clear,{passive:true})
   window.addEventListener('resize',clear)
   reduce.addEventListener('change',clear)
   return ()=>{clearTimeout(timer);effects.forEach(a=>a.cancel());window.removeEventListener('resize',clear);window.removeEventListener('scroll',clear);reduce.removeEventListener('change',clear)}
 },[source,targets])
 if(!paths.length)return null
 return <svg className="money-current" aria-hidden>{paths.map((d,i)=><g key={i}>
    <path d={d} pathLength={1} strokeWidth={2} className="current-trail"/>
    <path d={d} pathLength={1} strokeWidth={6} className="current-spark"/>
 </g>)}</svg>
}

export function WalletMoment({moment,message}:{moment:Moment;message:string}){
 const b=useBook()
 const from=b.wallets.find(w=>w.id===moment.source)
 const targets=b.wallets.filter(w=>moment.destinations.includes(w.id))
 const goals=b.wallets.filter(w=>moment.goals.includes(w.id))
 const text=goals.length?'Objetivo alcanzado · '+goals.map(w=>w.name).join(' y '):message
 return <>
   {from&&<TransferLight source={from.id} targets={moment.destinations}/>}
   <div role="status" className={'toast settlement'+(goals.length?' achievement':'')}>
     {goals.length>0?<span className="signal-coast" aria-hidden><i/></span>:from&&targets.length>0?<span className="route-ends" aria-hidden>
      <Mark color={from.color} icon={from.icon} size={28}/><i><ArrowRight size={16}/></i>
      {targets.map(w=><Mark key={w.id} color={w.color} icon={w.icon} size={28}/>)}
     </span>:<Check size={18}/>}
     <span className="settlement-copy"><strong>{text}</strong>
       <small>{goals.length>0?message:targets.map(w=>w.name+' · '+money(w.balance)).join(' / ')}</small>
     </span>
     <button type="button" className="icon-btn" aria-label="Ocultar mensaje" onClick={()=>patch({toast:undefined})}><X size={17}/></button>
   </div>
 </>
}
