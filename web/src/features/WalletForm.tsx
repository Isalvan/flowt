import {useState} from 'react'
import {ChevronDown,Paintbrush,Target,Wallet as WalletIcon} from 'lucide-react'
import {closeDialog,commit,useBook} from '../store'
import {activePercentTotal,distributableWallets,saveWallet} from '../domain/ledger'
import {ensure,norm,toMoney,uid,walletName} from '../domain/common'
import {newWallet,colors} from '../data/catalog'
import {Amount,Button,Form,Input,Note,Segmented,Switch} from '../ui/kit'
import {StylePicker,WalletSelect} from '../ui/fields'
import {Mark} from '../ui/icons'
import {decimal,money,number} from '../ui/format'
import type {Wallet,AllocationRule} from '../domain/model'
import './wallets.css'

const months=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']
export default function WalletForm({wallet:w}:{wallet?:Wallet}){
  const b=useBook()
  const [name,setName]=useState(w?.name??''),[icon,setIcon]=useState(w?.icon??'PiggyBank'),[color,setColor]=useState(w?.color??colors[0])
  const [style,setStyle]=useState(false)
  const [main,setMain]=useState(w?.main??false),[remainder,setRemainder]=useState(w?.remainder??false)
  const [rule,setRule]=useState<AllocationRule['type']>(w?.rule.type??'none')
  const [amount,setAmount]=useState(decimal(w?.rule.value||undefined))
  const [priority,setPriority]=useState(String(w?.priority??Math.max(0,...distributableWallets(b).map(x=>x.priority))+1))
  const [goal,setGoal]=useState(decimal(w?.goal)),[cap,setCap]=useState(w?.cap??false)
  const [hasExtra,setHasExtra]=useState(!!w?.extra),[extra,setExtra]=useState(decimal(w?.extra?.amount)),[selected,setSelected]=useState(w?.extra?.months??[])
  const [hasMin,setHasMin]=useState(!!w?.minimum),[minimum,setMin]=useState(decimal(w?.minimum?.amount)),[lender,setLender]=useState(w?.minimum?.lenderId??'')
  const editable=!w||w.kind==='bank',canBorrow=editable||w?.kind==='subscriptions'
  const value=rule==='none'?0:toMoney(amount)
  const otherPercent=activePercentTotal(b.wallets.filter(x=>x.id!==w?.id))
  const used=otherPercent+(rule==='percent'&&value>0?value:0)
  const toggleMonth=(n:number)=>setSelected(selected.includes(n)?selected.filter(v=>v!==n):[...selected,n])
  const previousMain=b.wallets.find(x=>x.active&&x.main&&x.id!==w?.id)
  const previousRemainder=b.wallets.find(x=>x.active&&x.remainder&&x.id!==w?.id)
  const handleSave=async()=>{
    ensure(name.trim(),'Pon un nombre a la cartera.')
    ensure(!b.wallets.some(x=>x.id!==w?.id&&x.active&&norm(x.name)===norm(name)),'Ya tienes una cartera activa con este nombre.')
    ensure(Number.isInteger(Number(priority))&&Number(priority)>=1,'Indica una prioridad entera desde 1.')
    const next:Wallet={
      ...(w??newWallet(uid(),name,icon,color,Number(priority))),name:name.trim(),color,icon,
      priority:Number(priority),main,remainder,
      rule:editable?{type:rule,value}:w!.rule,
      goal:goal?toMoney(goal):undefined,cap:!!goal&&cap,
      extra:editable&&hasExtra?{amount:toMoney(extra),months:selected}:undefined,
      minimum:canBorrow&&hasMin?{amount:toMoney(minimum),lenderId:lender||undefined}:undefined
    }
    await commit(book=>saveWallet(book,next),w?'Cartera actualizada':'Cartera creada');closeDialog()
  }
  return <Form onSubmit={handleSave} submit={w?'Guardar cambios':'Crear cartera'}>
    <div className="inline wallet-name">
      <button type="button" className="edit-mark" aria-label="Cambiar icono y color" aria-expanded={style} onClick={()=>setStyle(!style)}><Mark icon={icon} color={color} size={48}/><Paintbrush size={14}/></button>
      <Input label="Nombre de la cartera" required className="flex-1" data-focus placeholder="Ej. Vacaciones" value={name} onChange={e=>setName(e.target.value)}/>
    </div>
    {style&&<StylePicker icon={icon} color={color} onIcon={setIcon} onColor={setColor}/>}
    {editable?<div className="flow">
      <div className="field"><span className="field-label">Aportación por ingreso</span>
      <Segmented<AllocationRule['type']> label="Regla de aportación" value={rule} onChange={type=>{if(rule!==type)setAmount('');setRule(type)}} options={[{key:'none',name:'Sin regla'},{key:'fixed',name:'Cantidad fija'},{key:'percent',name:'Porcentaje'}]}/></div>
      {(rule!=='none'||hasExtra)&&<div className="grid-2 keep">{rule!=='none'&&<Amount label={rule==='percent'?'Porcentaje del ingreso':'Aportación fija'} unit={rule==='percent'?'%':'€'} value={amount} onChange={e=>setAmount(e.target.value)}/>}
        <Input label="Prioridad" hint="1 se cubre primero." type="number" step={1} min={1} required value={priority} onChange={e=>setPriority(e.target.value)}/></div>}
      {rule==='percent'&&<Note tone={used>10000?'error':'neutral'}>El reparto porcentual sumará {number(used/100)} %. {used>10000?'Reduce las aportaciones hasta el 100 %.':'Se aplica sobre el ingreso original.'}</Note>}
    </div>:<Note tone="neutral">{w.kind==='subscriptions'?'La aportación de '+money(w.rule.value)+' se calcula a partir de las cuotas activas.':'El efectivo no participa en los repartos automáticos.'}</Note>}
    <Amount label="Objetivo de ahorro (opcional)" required={false} placeholder="Sin objetivo" value={goal} onChange={e=>setGoal(e.target.value)}/>
    {goal&&<Switch label="Limitar al objetivo" checked={cap} onChange={setCap} hint="El exceso pasa a la cartera de remanente."/>}
    {editable&&<><hr/>
      <Switch label="Principal para gastos" checked={main} onChange={setMain} hint={main&&previousMain?'Sustituirá a '+previousMain.name+'.':'Aparece por defecto al registrar un gasto.'}/>
      <Switch label="Recibir el remanente" checked={remainder} onChange={setRemainder} hint={remainder&&previousRemainder?'Sustituirá a '+previousRemainder.name+'.':'Se queda con lo que sobre tras el reparto.'}/>
      <Switch label="Aportación extra de nómina" checked={hasExtra} onChange={setHasExtra} hint="Se aplica una vez en cada mes que elijas."/>
      {hasExtra&&<div className="inset flow">
        <Amount label="Importe extra" value={extra} onChange={e=>setExtra(e.target.value)}/>
        <div className="month-picker" role="group" aria-label="Meses de aportación extra">{months.map((label,i)=><button type="button" aria-pressed={selected.includes(i+1)} key={label} onClick={()=>toggleMonth(i+1)}>{label}</button>)}</div>
      </div>}
    </>}
    {canBorrow&&<><Switch label="Definir un saldo mínimo" checked={hasMin} onChange={setHasMin} hint="Podrás cubrir la diferencia con un préstamo cuando lo pidas."/>
      {hasMin&&<div className="inset flow">
        <Amount label="Saldo que quieres recuperar" value={minimum} onChange={e=>setMin(e.target.value)}/>
        <WalletSelect label="Cartera prestamista" value={lender} onChange={setLender} wallets={distributableWallets(b).filter(x=>x.id!==w?.id)} blank="Remanente o principal"/>
        {w?.debt&&<small>Mientras haya deuda solo puede prestar {walletName(b,w.debt.lenderId)}.</small>}
      </div>}
    </>}
  </Form>
}
