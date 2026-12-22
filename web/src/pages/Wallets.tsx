import {useState} from 'react'
import {Archive,ArrowDownUp,ArrowLeftRight,ArrowUpRight,CalendarCheck,Check,ChevronRight,Coins,GripVertical,Handshake,Info,Landmark,MoreHorizontal,PenLine,PieChart,Plus,RefreshCw,Repeat2,RotateCcw,Settings2,Sparkles,Star,Tag,Trash2,Wallet as WalletIcon} from 'lucide-react'
import {active,bankWallets,ensure,norm,sum,today,totalBalance} from '../domain/common'
import {distribute,distributableWallets,inactiveWallets,restoreWallet,saveWallet} from '../domain/ledger'
import {lastSalary} from '../domain/insights'
import {go,openDialog,closeDialog,commit,change,useBook} from '../store'
import {editWallet,transferFunds,viewWallet} from '../actions'
import {Badge,Button,Dropdown,Empty,Form,IconButton,LinkButton,Metric,Money,Note,Panel,Row,Segmented,Switch,confirmDialog,Amount} from '../ui/kit'
import {Mark,shade} from '../ui/icons'
import {decimal,money,number,percent} from '../ui/format'
import {DistributionView} from '../ui/fields'
import {ruleLabel,WalletProgress,retire} from '../features/WalletDetail'
import {toMoney} from '../domain/common'
import type {Wallet} from '../domain/model'
import '../features/wallets.css'

function RulePreview(){
  const b=useBook()
  const [income,set]=useState(decimal(lastSalary(b)?.amount??200000)),[salary,setSalary]=useState(true)
  const amount=toMoney(income)
  return <div className="stack">
    <Amount label="Prueba con un ingreso" value={income} onChange={e=>set(e.target.value)}/>
    <Switch label="Es una nómina" checked={salary} onChange={setSalary}/>
    {amount>0?<DistributionView value={distribute(b,amount,today(),salary)}/>:<Note tone="warn">Escribe una cantidad positiva para consultar el reparto.</Note>}
    <small>Primero se cubren las cantidades fijas. Después, los extras de nómina y los porcentajes. El resto va al remanente o a la principal. Esta prueba no modifica saldos.</small>
  </div>
}
function WalletCard({w}:{w:Wallet}){
  const special=w.kind==='subscriptions'
  return <div data-wallet={w.id} className="panel wallet-card" style={shade(w.color)}>
    <div className="spread">
      <button className="wallet-label" onClick={()=>viewWallet(w)}><Mark icon={w.icon} color={w.color} size={42}/><span><h2>{w.name}</h2><small>{w.main?'Cartera principal':w.kind==='cash'?'Efectivo':special?'Gestión automática':w.goal?'Objetivo de ahorro':'Cartera bancaria'}</small></span></button>
      <Dropdown label={'Opciones de '+w.name} items={[
        {label:'Ver detalle',icon:ArrowUpRight,onSelect:()=>viewWallet(w)},
        {label:'Editar cartera',icon:PenLine,onSelect:()=>editWallet(w)},
        {label:'Traspasar dinero',icon:ArrowLeftRight,onSelect:()=>transferFunds(w.id)},
        w.kind!=='cash'&&{label:'Prestar dinero',icon:Handshake,onSelect:()=>transferFunds(w.id,true)},
        !special&&{label:'Eliminar cartera',icon:Trash2,onSelect:()=>retire(w),danger:true,divider:true}
      ]}/>
    </div>
    <button className="wallet-main" onClick={()=>viewWallet(w)}>
      <strong key={w.balance}><Money cents={w.balance} className={w.balance<0?'down':''}/></strong>
      {w.goal?<WalletProgress w={w}/>:<div className="inline wrap wallet-chips">
        {w.remainder&&w.rule.type!=='none'&&<Badge>Remanente</Badge>}
        {w.kind==='cash'&&<small>Fuera del saldo bancario</small>}
        {special&&<small>Reserva para tus próximas cuotas</small>}
        {w.minimum&&<Badge tone={w.balance<w.minimum.amount?'warn':''}>Mínimo {money(w.minimum.amount)}</Badge>}
        {w.debt&&<Badge tone="warn">Deuda {money(w.debt.amount)}</Badge>}
        {!w.minimum&&!w.debt&&!w.remainder&&w.kind==='bank'&&<small>Sin objetivo de ahorro</small>}
      </div>}
      <span className="wallet-bottom"><span>{w.kind==='cash'?<Coins size={16}/>:<Repeat2 size={16}/>} {ruleLabel(w)}{w.extra&&<Sparkles size={14} aria-label="Con extras programados"/>}</span><ChevronRight size={16}/></span>
    </button>
  </div>
}
function Inactive(){
  const b=useBook()
  const values=inactiveWallets(b)
  return <Panel title="Carteras inactivas">
    {!values.length?<Empty icon={Archive} title="No hay carteras inactivas" hint="Cuando retires una cartera podrás restaurarla aquí."/>:<div className="list">{values.map(w=><Row key={w.id} title={w.name} description={ruleLabel(w)} icon={<Mark color={w.color} icon={w.icon}/>} tail={<Button size="sm" icon={RotateCcw} onClick={()=>confirmDialog('Restaurar '+w.name,'Se reactivará con su regla de aportación. No se moverán fondos.',()=>commit(d=>restoreWallet(d,w.id),'Cartera reactivada'),'Restaurar',false)}>Restaurar</Button>}/>)}</div>}
  </Panel>
}
export default function Wallets(){
  const b=useBook()
  const wallets=active(b)
  const [tab,setTab]=useState<'all'|'goals'|'inactive'>('all')
  const [hover,setHover]=useState<string>()
  const overview=wallets.find(w=>w.id===hover)
  const total=totalBalance(b)
  const positive=sum(wallets,w=>Math.max(0,w.balance))
  const goals=wallets.filter(w=>w.goal)
  const displayed=tab==='goals'?goals:wallets
  return <div className="stack wallet-page">
    <Panel className="wallet-summary">
      <div className="spread wrap">
        <Metric label={overview?.name??'Saldo en '+wallets.length+' carteras'} value={<Money cents={overview?.balance??total}/>}/>
        <div className="inline wrap">
          <Button icon={ArrowLeftRight} onClick={()=>transferFunds()}>Traspasar</Button>
          <Button icon={Handshake} onClick={()=>transferFunds(undefined,true)}>Prestar</Button>
          <Button icon={Plus} variant="primary" onClick={()=>editWallet()}>Nueva cartera</Button>
        </div>
      </div>
      {positive>0&&<div className="balance-stack">{wallets.map(w=>w.balance>0&&<button type="button" onClick={()=>viewWallet(w)} onMouseEnter={()=>setHover(w.id)} onMouseLeave={()=>setHover(undefined)} onFocus={()=>setHover(w.id)} onBlur={()=>setHover(undefined)} aria-label={w.name+' · '+percent(w.balance/positive)} title={w.name+' · '+percent(w.balance/positive)} key={w.id} style={{width:(w.balance/positive*100)+'%',background:w.color,opacity:hover&&hover!==w.id?0.45:1}}/>)}</div>}
      <div className="wallet-legend">{wallets.map(w=><button type="button" key={w.id} onClick={()=>viewWallet(w)} onMouseEnter={()=>setHover(w.id)} onMouseLeave={()=>setHover(undefined)}><i style={{background:w.color}}/>{w.name}</button>)}</div>
    </Panel>
    <div className="spread wrap">
      <Segmented<'all'|'goals'|'inactive'> label="Mostrar carteras" value={tab} onChange={setTab} options={[{key:'all',name:'Activas ('+wallets.length+')'},{key:'goals',name:'Objetivos ('+goals.length+')'},{key:'inactive',name:'Inactivas ('+inactiveWallets(b).length+')'}]}/>
      <LinkButton onClick={()=>openDialog('Vista previa del reparto',<RulePreview/>)}><PieChart size={16}/>Probar reparto</LinkButton>
    </div>
    {tab==='inactive'?<Inactive/>:displayed.length?<div className="wallet-grid">{displayed.map(w=><WalletCard key={w.id} w={w}/>)}</div>:<Panel><Empty icon={WalletIcon} title="Aún no tienes objetivos" hint="Elige una cantidad que quieras ahorrar al crear o editar una cartera."><Button onClick={()=>editWallet()}>Nueva cartera</Button></Empty></Panel>}
    <div className="inline wrap"><Button icon={Tag} onClick={()=>go('ajustes',{tab:'categorias'})}>Categorías y asociaciones</Button><Button icon={CalendarCheck} onClick={()=>go('prevision',{tab:'cierre'})}>Estimación a fin de mes</Button></div>
  </div>
}
