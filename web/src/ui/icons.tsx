import {Wallet,House,Plane,ShieldCheck,Repeat,Banknote,ShoppingBag,Car,Palmtree,GraduationCap,Heart,Baby,Bike,BriefcaseBusiness,PiggyBank,Utensils,Music,Gamepad2,Gift,Coffee,ShoppingBasket,TrainFront,Stethoscope,TreePalm,Camera,Dog,Monitor,Dumbbell,Landmark,ReceiptText,ArrowRightLeft,ArrowDownLeft,ArrowUpRight,ArrowDownToLine,ShoppingCart,Ticket,Tag,Box,CreditCard,User,Lock,WalletCards,type LucideIcon} from 'lucide-react'
import type { CSSProperties } from 'react'
import {norm} from '../domain/common'
import {Glyph,glyphs} from './glyphs'
const items:Record<string,LucideIcon>={Wallet,House,Plane,ShieldCheck,Repeat,Banknote,ShoppingBag,Car,Palmtree,GraduationCap,Heart,Baby,Bike,BriefcaseBusiness,PiggyBank,Utensils,Music,Gamepad2,Gift,Coffee,ShoppingBasket,TrainFront,Stethoscope,TreePalm,Camera,Dog,Monitor,Dumbbell,Landmark,ReceiptText,ArrowRightLeft,ArrowDownLeft,ArrowUpRight,ArrowDownToLine,ShoppingCart,Ticket,Tag,Box,CreditCard,User,Lock,WalletCards}
export const shade=(color?:string)=>({'--hue':color??'#416aee'}) as CSSProperties
export function Mark({icon,color,size=40,round=false}:{icon?:string|LucideIcon;color?:string;size?:number;round?:boolean}){
  if(!round&&typeof icon==='string'&&Object.hasOwn(glyphs,icon))return <Glyph icon={icon} color={color} size={size}/>
  const Icon=typeof icon==='string'?items[icon]??Wallet:icon??Wallet
  return <span aria-hidden="true" className={'mark'+(round?' circle':'')} style={{...shade(color),width:size,height:size}}><Icon size={Math.round(size*.49)} strokeWidth={1.85}/></span>
}
export function Brand({small=false}:{small?:boolean}){
  return <span className="brand"><svg width="37" height="37" viewBox="0 0 38 38" fill="none" aria-hidden="true">
    <path d="M4.6 20.5C4.6 10.1 11.5 3.8 22 3.8H36C34.6 10 30.9 13.2 23.8 13.2H16.4C10.7 13.2 7.7 15.9 4.6 20.5Z" fill="currentColor"/>
    <path d="M2.4 34.6C2.4 23.7 8.6 16.8 18.4 16.8H29.5C28.1 22.9 24.7 26.3 18.1 26.3H15.9C12.8 26.3 11.5 29.7 11 34.6H2.4Z" fill="currentColor"/>
  </svg>{!small&&<span>Flowt</span>}</span>
}
export function ServiceMark({name,size=40,icon='Repeat',color}:{name:string;size?:number;icon?:string;color?:string}){
  const s=norm(name)
  const style={width:size,height:size,fontSize:size*.57}
  if(s.includes('spotify'))return <span aria-hidden className="service spotify" style={style}><svg viewBox="0 0 40 40"><g fill="none" stroke="#09261d" strokeLinecap="round"><path d="M8 14Q21 10 33 16.5" strokeWidth="3.7"/><path d="M9 20Q20 16.5 31 22.8" strokeWidth="3.1"/><path d="M10 26Q20 23 29 28.5" strokeWidth="2.6"/></g></svg></span>
  if(s.includes('netflix'))return <span aria-hidden className="service netflix" style={style}><svg viewBox="0 0 40 40"><path fill="#b20710" d="M12 9h5.6v21.4L12 31zM22.4 9H28v22l-5.6-.6z"/><path fill="#f31220" d="M12 9h5.6L28 31l-5.6-.6z"/></svg></span>
  if(s.includes('amazon'))return <span aria-hidden className="service amazon" style={style}><b>a</b><svg viewBox="0 0 40 40"><path d="M9 26q11 8 22 0m-4 0 4.5-1-.5 4" stroke="#ffa432" strokeWidth="1.8" strokeLinecap="round" fill="none"/></svg></span>
  if(s.includes('icloud'))return <span aria-hidden className="service cloud" style={style}><svg viewBox="0 0 40 40"><path d="M10 29a6 6 0 0 1 0-12 5 5 0 0 1 6-4 8 8 0 0 1 15 4 6 6 0 0 1-1 12Z" fill="white"/></svg></span>
  if(s.includes('filmin'))return <span aria-hidden className="service filmin" style={style}>f</span>
  if(s.includes('adobe lightroom'))return <span aria-hidden className="service adobe" style={{...style,fontSize:size*.42}}>Lr</span>
  if(s.includes('mercadona'))return <span aria-hidden className="service market" style={style}><ShoppingBasket size={size*.55} strokeWidth={2}/></span>
  if(s.includes('bizum'))return <span aria-hidden className="service bizum" style={style}><svg viewBox="0 0 40 40" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round"><path d="m13 21 9-9m-6 15 11-11m-5 12 4-4M13 14l2-2"/></svg></span>
  return <Mark icon={icon} color={color} size={size} round/>
}
