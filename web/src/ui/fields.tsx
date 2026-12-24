import {useState,type ReactNode} from 'react'
import {Check,Plus} from 'lucide-react'
import {useBook} from '../store'
import {Button,Field,Money,Select,Note} from './kit'
import {Mark} from './icons'
import {colors,walletIcons} from '../data/catalog'
import {money} from './format'
import {compatible,defaultWallet,bankWallets,norm,walletName} from '../domain/common'
import {createCategory} from '../actions'
import type {Wallet,Kind,Distribution} from '../domain/model'

type FieldProps={label?:string;value:string;onChange:(value:string)=>void;hint?:ReactNode}
export function WalletSelect({label='Cartera',wallets,blank,showBalance=true,value,onChange,hint}:FieldProps&{wallets?:Wallet[];blank?:string;showBalance?:boolean}){
  const b=useBook()
  const options=wallets??bankWallets(b)
  const selected=showBalance?options.find(w=>w.id===value):undefined
  const heading=selected?<span className="wallet-field-label">{label}<Money cents={selected.balance}/></span>:label
  return <Select label={heading} aria-label={label} aria-description={selected?'Saldo '+money(selected.balance):undefined} value={value} onChange={e=>onChange(e.target.value)} required={!blank} hint={hint}>
    {blank?<option value="">{blank}</option>:!value&&<option value="">Elige una cartera</option>}
    {options.map(w=><option key={w.id} value={w.id}>{w.name}{showBalance&&w.id!==value?' · '+money(w.balance):''}</option>)}
  </Select>
}
export function BankSelect({label='Banco',value,onChange,hint}:FieldProps){
  const b=useBook()
  return <Select label={label} value={value} onChange={e=>onChange(e.target.value)} required={b.banks.length>0} hint={hint}>
    {!b.banks.length&&<option value="">Sin banco</option>}{value&&!b.banks.some(a=>a.name===value)&&<option>{value}</option>}
    {b.banks.map(a=><option key={a.id}>{a.name}</option>)}
  </Select>
}
export function CategorySelect({kind,label='Categoría',value,onChange,hint,required=false,blank='Sin categoría'}:FieldProps&{kind:Kind;required?:boolean;blank?:string}){
  const b=useBook()
  return <div className="category-field"><Select label={label} hint={hint} value={value} onChange={e=>onChange(e.target.value)} required={required}>
    <option value="">{blank}</option>{compatible(b,kind).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
  </Select><Button icon={Plus} title="Crear categoría" aria-label="Crear categoría" onClick={()=>createCategory(kind,onChange)}/></div>
}
export function StylePicker({icon,color,onIcon,onColor}:{icon:string;color:string;onIcon:(v:string)=>void;onColor:(v:string)=>void}){
  return <div className="flow"><div className="field"><span className="field-label">Icono</span><div className="style-icons">
    {walletIcons.map((s,i)=><button type="button" aria-pressed={s===icon} key={s} onClick={()=>onIcon(s)} aria-label={'Icono '+['cartera','casa','avión','escudo','suscripciones','billete','compras','coche','palmera','estudios','corazón','bebé','bicicleta','trabajo','ahorro','comida','música','juegos','regalo','café','cesta','tren','salud','maleta','cámara','mascota','pantalla','deporte','banco','recibo','tarjeta','persona','candado','carteras'][i]}><Mark icon={s} color={color} size={34}/></button>)}
  </div></div>
  <div className="field"><span className="field-label">Color</span><div className="style-colors">{colors.map((c,i)=><button key={c} type="button" aria-pressed={c===color} aria-label={['Cobalto','Azul','Coral','Violeta','Ámbar','Rosa','Celeste','Lavanda','Rojo','Gris'][i]} style={{background:c}} onClick={()=>onColor(c)}>{color===c&&<Check size={17}/>}</button>)}</div></div></div>
}
export function DistributionView({value,title='Reparto del ingreso'}:{value:Distribution;title?:string}){
  const b=useBook()
  return <div className="inset tight"><strong className="small">{title}</strong>{value.allocations.map((a,i)=>{
    const w=b.wallets.find(w=>w.id===a.walletId)
    return <div className="spread small" key={i}><div className="inline"><Mark icon={w?.icon} color={w?.color} size={27}/><span>{w?.name??'Cartera retirada'} <small>· {({fixed:'Fija',percent:'Porcentaje',remainder:'Remanente',extra:'Extra',repayment:'Deuda',explicit:'Manual'})[a.reason]}</small></span></div><Money cents={a.amount}/></div>
  })}{value.repayments.map(r=><small key={r.borrowerId}>{walletName(b,r.borrowerId)} devuelve {money(r.amount)} a {walletName(b,r.lenderId)}.</small>)}
  {value.unassigned>0&&<Note tone="warn">Hay {money(value.unassigned)} sin asignar. La capacidad de las carteras se ha agotado.</Note>}</div>
}
