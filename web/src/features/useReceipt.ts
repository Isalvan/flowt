import {useLayoutEffect,useRef} from 'react'
import {getState} from '../store'

const center=(r:DOMRect)=>({x:r.left+r.width/2,y:r.top+r.height/2})
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value))

/** El mismo papel que ocupa la fila se abre en el panel real. No se copian
 * el concepto ni los importes, y se puede interactuar desde el primer fotograma. */
export function useReceipt(){
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const detail=ref.current
    const dialog=detail?.closest<HTMLElement>('.dialog')
    const mark=detail?.querySelector<HTMLElement>('.movement-intro>:first-child')
    const reduce=matchMedia('(prefers-reduced-motion: reduce)')
    if(!detail||!dialog||!mark||reduce.matches||!dialog.animate||document.hidden)return

    const trigger=getState().panels.at(-1)?.returnFocus
    const source=trigger?.isConnected&&trigger.matches('.activity-item,.row')?trigger:undefined
    const row=source?.getBoundingClientRect()
    const frame=dialog.getBoundingClientRect()
    const face=mark.getBoundingClientRect()
    const origin=source?.querySelector('.mark,.service')?.getBoundingClientRect()
    const fromRow=row&&origin&&row.bottom>0&&row.top<innerHeight&&origin.width>0
    const scale=fromRow?clamp(row.width/frame.width,.63,1.04):.86
    const top=center(face).y-frame.top
    const band=Math.max(68,Math.min(frame.height,fromRow?row.height/scale:80))
    const left=fromRow?clamp((center(origin).x-center(row).x)/scale,32-frame.width/2,0):0
    const dx=fromRow?center(origin).x-left*scale-center(frame).x:0
    const dy=(fromRow?center(origin).y:center(frame).y)-frame.y-top*scale
    const sign=dx>0?1:-1
    const base=matchMedia('(max-width:540px)').matches?'':'translate(-50%,-50%) '
    const start=top+band/2
    const end=frame.height
    const perf=clamp(detail.querySelector('.movement-intro')!.getBoundingClientRect().bottom-frame.y,start,end)
    const line=detail.querySelector('.movement-intro>.inline')
    const lineRect=line?.getBoundingClientRect()
    const animations:Animation[]=[]
    const animate=(node:Element,keyframes:Keyframe[],duration:number,delay=0,easing='cubic-bezier(.2,.72,.19,1)')=>{
      animations.push(node.animate(keyframes,{duration,delay,easing,fill:'backwards'}))
    }
    const roll=document.createElement('div')
    roll.className='paper-roll'
    roll.setAttribute('aria-hidden','true')
    dialog.append(roll)
    const corners=matchMedia('(max-width:540px)').matches?'22px 22px 0 0':'22px'
    const folds=[
      {offset:0,y:start,cut:Math.max(0,top-band/2),easing:'cubic-bezier(.35,.03,.38,.94)'},
      {offset:.37,y:perf,cut:0,easing:'cubic-bezier(.27,.12,.19,.96)'},
      {offset:.78,y:perf+(end-perf)*.85,cut:0,easing:'cubic-bezier(.23,.52,.33,1)'},
      {offset:1,y:end,cut:0,easing:'ease-out'}
    ]
    const duration=fromRow?745:540
    animate(dialog,folds.map(({offset,y,cut,easing})=>({
      offset,easing,clipPath:'inset('+cut+'px 0 '+Math.max(0,end-y)+'px round '+(offset===1?corners:'18px')+')'
    })),duration,0,'linear')
    animate(roll,folds.map(({offset,y,easing},i)=>({
      offset,easing,opacity:[0,1,.65,0][i],transform:'translateY('+y+'px)'
    })),duration,0,'linear')
    const position=(x:number,y:number,s:number,tilt:number,turn:number)=>
      base+'translate('+x+'px,'+y+'px) perspective(1200px) rotateX('+tilt+'deg) rotateZ('+turn+'deg) scale('+s+')'
    animate(dialog,[
      {transform:position(dx,dy,scale,0,0),offset:0,easing:'cubic-bezier(.33,.05,.22,.93)'},
      {transform:position(dx*.26,dy*.29-14,scale+(1-scale)*.62,8,sign*1.35),offset:.47,easing:'cubic-bezier(.19,.62,.22,1)'},
      {transform:position(0,0,1,0,0)}
    ],fromRow?580:425,0,'linear')
    const k=fromRow?origin.width/(scale*face.width):.84
    animate(mark,[
      {transform:'translateX('+left+'px) scale('+k+')',offset:0},
      {transform:'translate('+left*.42+'px,-5px) scale(.93)',offset:.52},
      {transform:'none'}
    ],fromRow?430:295,0,'cubic-bezier(.28,.03,.22,1)')
    const arrival=fromRow?150:60
    if(line&&lineRect){
      const offset=top+frame.top-center(lineRect).y
      const fit=Math.min(.83,(frame.width-142)/Math.max(1,lineRect.width))
      animate(line,[
        {opacity:fromRow?1:0,transform:'translate(8px,'+offset+'px) scale('+fit+')',offset:0},
        {opacity:1,transform:'translate(6px,-7px) scale(.93)',offset:.55},
        {opacity:1,transform:'none'}
      ],fromRow?410:290,fromRow?0:arrival,'cubic-bezier(.27,.05,.22,1)')
      const edit=line.querySelector('button')
      if(edit)animate(edit,[{opacity:0,scale:'.72'},{opacity:1,scale:'1'}],195,arrival+150)
    }
    const value=detail.querySelector('.movement-intro>strong')
    if(value)animate(value,[{clipPath:'inset(0 0 100%)',transform:'translateY(12px)'},{clipPath:'inset(0 0 0%)',transform:'none'}],340,arrival+74)
    const head=dialog.querySelector('.dialog-head')
    if(head)animate(head,[{opacity:0,translate:'0 7px'},{opacity:1,translate:'0 0'}],235,arrival)
    for(const node of detail.querySelectorAll('.movement-intro>small')){
      animate(node,[{opacity:0,translate:'0 6px'},{opacity:1,translate:'0 0'}],245,arrival+55)
    }
    const stop=()=>{
      roll.remove()
      for(const animation of animations)animation.cancel()
      window.removeEventListener('resize',stop)
      document.removeEventListener('visibilitychange',stop)
      reduce.removeEventListener('change',stop)
      dialog.removeEventListener('pointerdown',stop)
      dialog.removeEventListener('keydown',stop)
      dialog.removeEventListener('scroll',stop,true)
    }
    const timer=setTimeout(stop,duration+50)
    window.addEventListener('resize',stop)
    document.addEventListener('visibilitychange',stop)
    reduce.addEventListener('change',stop)
    dialog.addEventListener('pointerdown',stop)
    dialog.addEventListener('keydown',stop)
    dialog.addEventListener('scroll',stop,true)
    return ()=>{clearTimeout(timer);stop()}
  },[])
  return ref
}
