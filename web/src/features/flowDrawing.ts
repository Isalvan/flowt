import type {PublicBranch} from '../domain/flow'
import {percent} from '../ui/format'

export function flowLayout<T extends PublicBranch>(left:T[],right:T[]){
  const count=Math.max(1,left.length,right.length)
  const height=Math.max(310,46*count+178)
  const ribbon=Math.max(178,height-46*count)
  const first=(height-ribbon)/2
  function side(items:T[],source:boolean){
    const x0=source?4:556
    const x1=215
    const ctrl=(x1-x0)*.51
    const gap=Math.min(68,(height-ribbon)/items.length)
    let accumulated=0
    return items.map((item,i)=>{
      const h=ribbon*item.ratio
      const inner=first+accumulated
      const top=inner+(i-(items.length-1)/2)*gap
      const middle=top+h/2
      accumulated+=h
      const barHeight=Math.max(6,h)
      const path='M'+x0+' '+top+'C'+(x0+ctrl)+' '+top+' '+(x1-ctrl)+' '+inner+' '+x1+' '+inner+'V'+(inner+h)+'C'+(x1-ctrl)+' '+(inner+h)+' '+(x0+ctrl)+' '+(top+h)+' '+x0+' '+(top+h)+'Z'
      return {item,source,x0,x1,middle,path,barHeight}
    })
  }
  return {ribbon,height,first,nodes:[...side(left,true),...side(right,false)]}
}
export const fraction=(share:number)=>share===0?'< 0,1 %':percent(share,1)

// Los rótulos viven en HTML en la vista interactiva. Esta versión dibuja la misma
// geometría a doble resolución y solo admite ramas públicas, sin saldo ni movimientos.
export function drawFlow(canvas:HTMLCanvasElement,left:PublicBranch[],right:PublicBranch[],period:string,dark:boolean){
  const graph=flowLayout(left,right)
  const width=1000,height=graph.height+198
  const scale=Math.min(2,Math.floor(16000/height*10)/10)
  if(scale<.4)throw new Error('Demasiadas categorías en la imagen. Acorta el intervalo y vuelve a intentarlo.')
  canvas.width=width*scale
  canvas.height=height*scale
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('El navegador no ha podido generar la imagen.')
  const base=dark?'#111c31':'#ffffff'
  const ink=dark?'#edf4ff':'#0a1a42'
  const muted=dark?'#bfcee9':'#526588'
  const accent=dark?'#90afff':'#3155e7'
  ctx.scale(scale,scale)
  ctx.fillStyle=base
  ctx.fillRect(0,0,width,height)
  function label(name:string,x:number,y:number,size:number,color=ink,weight=600,max=760,align:CanvasTextAlign='left'){
    if(!ctx)return
    ctx.fillStyle=color
    ctx.font=weight+' '+size+'px "DM Sans Variable",sans-serif'
    ctx.textAlign=align
    ctx.fillText(name,x,y,max)
  }
  label('El recorrido del dinero',40,62,32,ink,770)
  label(period,41,95,18,muted,500)
  ctx.fillStyle=accent
  ctx.save()
  ctx.translate(840,36)
  ctx.fill(new Path2D('M4.6 20.5C4.6 10.1 11.5 3.8 22 3.8H36C34.6 10 30.9 13.2 23.8 13.2H16.4C10.7 13.2 7.7 15.9 4.6 20.5ZM2.4 34.6C2.4 23.7 8.6 16.8 18.4 16.8H29.5C28.1 22.9 24.7 26.3 18.1 26.3H15.9C9.8 26.3 6 29.8 2.4 34.6Z'))
  ctx.restore()
  label('Flowt',882,65,31,ink,800)
  ctx.strokeStyle=dark?'#2b3956':'#dce5f8'
  ctx.beginPath();ctx.moveTo(40,123);ctx.lineTo(960,123);ctx.stroke()
  ctx.translate(210,144)
  for(const n of graph.nodes){
    const grad=ctx.createLinearGradient(n.x0,0,n.x1,0)
    grad.addColorStop(0,n.item.color);grad.addColorStop(1,accent)
    ctx.fillStyle=grad
    ctx.globalAlpha=dark?.63:.45
    ctx.fill(new Path2D(n.path))
    ctx.globalAlpha=1
    ctx.fillStyle=n.item.color
    ctx.beginPath()
    ctx.roundRect(n.x0-4,n.middle-n.barHeight/2,8,n.barHeight,4)
    ctx.fill()
    const x=n.source?-13:574,align=n.source?'right':'left'
    label(n.item.name,x,n.middle-3,17,ink,640,n.source?157:181,align)
    label(fraction(n.item.share),x,n.middle+17,16,muted,520,164,align)
  }
  ctx.fillStyle=accent
  ctx.beginPath()
  ctx.roundRect(211,graph.first,8,graph.ribbon,4)
  ctx.fill()
}
