import {useLayoutEffect,useRef} from 'react'

type Point={x:number;y:number}
const tau=Math.PI*2
const clamp=(t:number)=>Math.min(1,Math.max(0,t))
const ramp=(t:number)=>{const u=clamp(t);return u*u*(3-2*u)}
const travel=(t:number)=>.5-.5*Math.cos(Math.PI*clamp(t))

// La trayectoria depende únicamente de la lámpara y de seis destinos fijos.
// El lienzo nunca recibe cifras, imágenes de la interfaz ni el ancho del saldo.
function makeFlight(light:Point,dot:Point,i:number,scale:number){
  const phase=i*.79
  return (t:number)=>{
    const envelope=Math.sin(t*Math.PI)
    const swell=Math.sin(t*tau*1.14-.65)*34
    const braid=Math.sin(t*tau*1.72+phase)*21
    return {
      x:light.x+(dot.x-light.x)*t,
      y:light.y+(dot.y-light.y)*t+scale*envelope*(swell+braid+(scale<.76?36:9))
    }
  }
}

function paintSignal(ctx:CanvasRenderingContext2D,width:number,height:number,light:Point,dots:Point[],conceal:boolean,dark:boolean){
  const scale=Math.min(1,width/760,height/240)
  const paths=dots.map((dot,i)=>makeFlight(light,dot,i,scale))
  const colors=dark?['#a5e3ff','#f6cc92','#a0baff','#87caff','#eed6ae','#c9edff']:['#2050e7','#f99e39','#354ddd','#2476f6','#ec9133','#304cc9']
  const unit=Math.max(.65,scale)
  const circle=({x,y}:Point,r:number,fill:string,alpha:number)=>{
    ctx.globalAlpha=clamp(alpha)
    ctx.fillStyle=fill
    ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill()
  }
  function gleam({x,y}:Point,r:number,color:string,alpha:number){
    const glow=ctx.createRadialGradient(x,y,0,x,y,r)
    glow.addColorStop(0,'#fffdf9')
    glow.addColorStop(.14,color)
    glow.addColorStop(.41,color+'65')
    glow.addColorStop(1,color+'00')
    ctx.globalAlpha=clamp(alpha)
    ctx.fillStyle=glow
    ctx.fillRect(x-r,y-r,2*r,2*r)
  }
  function star(pos:Point,size:number,alpha:number){
    ctx.save()
    ctx.translate(pos.x,pos.y);ctx.scale(size,size)
    ctx.fillStyle='#fffcf4';ctx.globalAlpha=clamp(alpha)
    ctx.beginPath()
    for(let i=0;i<4;i++){
      ctx.moveTo(0,-1);ctx.quadraticCurveTo(.045,-.045,1,0);ctx.lineTo(0,0);ctx.fill()
      ctx.rotate(Math.PI/2)
    }
    ctx.restore()
  }
  ctx.lineCap='round'
  return (ms:number)=>{
    ctx.clearRect(0,0,width,height)
    const flare=conceal?ramp(ms/115)*(1-ramp((ms-220)/390)):ramp((ms-570)/340)*(1-ramp((ms-945)/315))
    if(flare>0){
      gleam(light,72*unit,'#ffb354',flare*.78)
      gleam(light,26*unit,'#ffe9b6',flare)
      star(light,19*unit,flare)
    }
    paths.forEach((path,i)=>{
      const delay=conceal?65+(5-i)*48:i*44
      const u=(ms-delay)/730
      if(u<=0||u>=1.36)return
      const color=colors[i],warm=i===1||i===4
      const at=(v:number)=>path(conceal?travel(v):1-travel(v))
      const head=at(u),opacity=ramp(u/.13)*(1-ramp((u-.92)/.17))
      const strength=unit*(warm ? .72 : 1)
      // Los filamentos se estrechan y se apagan en la cola. Las motas se
      // separan de la curva con la velocidad y se reúnen al llegar al destino.
      for(let j=25;j>0;j--){
        const v=u-j*.012
        if(v<0||v>=1)continue
        const a=at(v),b=at(v+.013),f=1-j/26
        const intensity=f*f*ramp(v*6)*(1-ramp((v-.95)/.05))
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y)
        ctx.globalAlpha=.16*intensity
        ctx.strokeStyle=color;ctx.lineWidth=10*strength*f;ctx.stroke()
        ctx.globalAlpha=.9*intensity;ctx.lineWidth=(.45+2.6*f)*strength;ctx.stroke()
        if(dark){ctx.strokeStyle='#ffffff';ctx.globalAlpha=intensity*.78;ctx.lineWidth=.85*strength;ctx.stroke()}
      }
      for(let j=0;j<34;j++){
        const seed=i*59+j*37
        const age=(j+1)/35
        const v=u-.35*age
        if(v<0||v>=1)continue
        const p=at(v)
        const drift=Math.sin(v*Math.PI)*Math.sqrt(age)*unit
        p.y+=drift*(Math.cos(seed)*28+Math.sin(7*v+seed)*9)
        p.x+=drift*16*Math.sin(seed*17)
        const sparkle=(.7+.3*Math.cos(v*19+seed))*(1-age*age)*Math.sin(v*Math.PI)
        circle(p,(j%5===0?1.8:1.04)*unit,dark&&j%3===0?'#fff':color,sparkle)
        if(j%13===0)star(p,5*unit,sparkle)
      }
      gleam(head,(warm?17:22)*unit,color,opacity*(dark ? .84 : .48))
      circle(head,4.2*strength,color,opacity)
      circle(head,2.7*strength,'#ffffff',opacity)
      if(!warm)star(head,6.6*unit,opacity)
      if(conceal&&u>=.95){
        const t=clamp((u-.95)/.39)
        const dot=dots[i]
        gleam(dot,28*unit,color,(1-t)**2)
        ctx.strokeStyle=color
        ctx.lineWidth=1.6*unit;ctx.globalAlpha=(1-t)**2*.9
        ctx.beginPath();ctx.arc(dot.x,dot.y,(9+19*travel(t))*unit,0,tau);ctx.stroke()
      }
    })
    if(!conceal){
      // La parte difusa queda detrás de las cifras que reaparecen.
      const edge=light.x*travel((ms-92)/820)*.88,fade=60*unit
      const mask=ctx.createLinearGradient(edge-fade,0,edge+fade,0)
      mask.addColorStop(0,'black');mask.addColorStop(1,'transparent')
      ctx.globalAlpha=1
      ctx.globalCompositeOperation='destination-out'
      ctx.fillStyle=mask;ctx.fillRect(0,0,width,height)
      ctx.globalCompositeOperation='source-over'
    }
  }
}

export function usePrivacySignal(conceal:boolean,theme:string,dialogOpen:boolean){
  const hero=useRef<HTMLElement>(null)
  const previous=useRef(conceal)
  const anchors=useRef<Point[]>([])
  useLayoutEffect(()=>{
    const root=hero.current
    const mask=root?.querySelector('.masked-total')
    if(!root||!mask||!conceal)return
    const measure=()=>{
      const box=root.getBoundingClientRect()
      anchors.current=Array.from(mask.querySelectorAll('i'),dot=>{
        const r=dot.getBoundingClientRect()
        return {x:r.left+r.width*.5-box.left,y:r.top+r.height*.5-box.top}
      })
    }
    const observer=new ResizeObserver(measure)
    observer.observe(root);observer.observe(mask)
    measure()
    return ()=>observer.disconnect()
  },[conceal])
  useLayoutEffect(()=>{
    const root=hero.current
    const changed=previous.current!==conceal
    previous.current=conceal
    if(!root)return
    const scene=root.querySelector('.marine')
    const value=root.querySelector<HTMLElement>('.hero-money')
    if(!scene||!value)return
    const box=root.getBoundingClientRect()
    const dots=Array.from(value.querySelectorAll('i'))
    const reduce=matchMedia('(prefers-reduced-motion: reduce)')
    if(!changed||dialogOpen||reduce.matches||!anchors.current.length||document.hidden)return
    const sky=scene.getBoundingClientRect()
    const light={x:sky.left-box.left+sky.width*.8625,y:sky.top-box.top+sky.height*.266}
    const canvas=document.createElement('canvas')
    canvas.className='privacy-signal'
    canvas.setAttribute('aria-hidden','true')
    const ratio=Math.min(2,window.devicePixelRatio||1)
    canvas.width=Math.ceil(box.width*ratio);canvas.height=Math.ceil(box.height*ratio)
    const ctx=canvas.getContext('2d')
    if(!ctx)return
    ctx.scale(ratio,ratio)
    root.append(canvas)
    const draw=paintSignal(ctx,box.width,box.height,light,anchors.current,conceal,theme==='dark')
    const animations=conceal?dots.map((dot,i)=>dot.animate([
      {opacity:.33,transform:'scale(.64)'},{opacity:.75,transform:'scale(.85)',offset:.47},
      {opacity:1,transform:'scale(1.16)',offset:.69},{opacity:1,transform:'none'}
    ],{duration:380,delay:510+(5-i)*48,easing:'ease-in-out',fill:'backwards'})):[
      value.animate([{clipPath:'inset(-10% 100% -10% -4%)',translate:'0 7px'},
        {clipPath:'inset(-10% -4% -10% -4%)',translate:'0 0'}],
        {duration:480,delay:box.width<530?172:106,easing:'cubic-bezier(.38,.02,.4,1)',fill:'backwards'})
    ]
    const start=performance.now()
    let handle=0
    const stop=()=>{
      cancelAnimationFrame(handle);canvas.remove()
      animations.forEach(a=>a.cancel())
      window.removeEventListener('resize',stop)
      document.removeEventListener('visibilitychange',stop)
      reduce.removeEventListener('change',stop)
    }
    const tick=(now:number)=>{
      if(now-start>=1310){stop();return}
      draw(now-start)
      handle=requestAnimationFrame(tick)
    }
    handle=requestAnimationFrame(tick)
    window.addEventListener('resize',stop)
    document.addEventListener('visibilitychange',stop)
    reduce.addEventListener('change',stop)
    return stop
  },[conceal,theme,dialogOpen])
  return hero
}
