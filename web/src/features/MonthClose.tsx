import {CalendarDays,ChevronRight,Info} from 'lucide-react'
import {useBook,openDialog,go} from '../store'
import {Mark,ServiceMark} from '../ui/icons'
import {dateLabel,readable,money} from '../ui/format'
import {KV,LinkButton,Metric,Money,Note,Panel,Row} from '../ui/kit'
import {forecastWallets,schedule,type ScheduledCharge,type WalletForecast} from '../domain/planning'
import {distribute} from '../domain/ledger'
import {active,defaultWallet,monthEnd,sum,today,totalBalance} from '../domain/common'
import {viewSubscription,viewWallet} from '../actions'

function WalletMonth({value,charges}:{value:WalletForecast;charges:ScheduledCharge[]}){
  const {wallet,days,daily,variable,scheduled,salary,balance}=value
  return <div className="stack">
    <div className="inline"><Mark icon={wallet.icon} color={wallet.color} size={48}/><Metric label={'Saldo al '+dateLabel(monthEnd(today()))} value={<Money cents={balance} className={balance<0?'down':''}/>}/></div>
    <div className="tight">
      <KV label="Saldo actual">{money(wallet.balance)}</KV>
      <KV label="Próxima nómina">{money(salary,true)}</KV>
      <KV label="Cuotas pendientes">{money(-scheduled)}</KV>
      <KV label={'Gasto variable · '+readable(days,'día')}>{variable===undefined?'Sin estimar':money(-variable)}</KV>
      {daily!==undefined&&<small>Se han previsto {money(daily)} diarios en gastos variables, sin incluir las suscripciones.</small>}
    </div>
    {charges.length>0&&<div className="flow"><h3>Cuotas pendientes de este mes</h3>
      <div className="list">{charges.map(item=><Row key={item.sub.id+item.date} icon={<ServiceMark name={item.sub.name}/>} title={item.sub.name} description={dateLabel(item.date,'long')} tail={<Money cents={item.amount}/>} onClick={()=>viewSubscription(item.sub)}/>)}</div>
    </div>}
    <LinkButton onClick={()=>viewWallet(wallet)}>Ver cartera</LinkButton>
  </div>
}
export function MonthClose(){
  const b=useBook()
  const wallets=forecastWallets(b,distribute)
  const days=wallets[0]?.days??0
  const projected=sum(wallets,w=>w.balance)
  const variable=wallets[0]?.variable===undefined?undefined:sum(wallets,w=>w.variable??0)
  const scheduled=sum(wallets,w=>w.scheduled)
  const salary=sum(wallets,w=>w.salary)
  const charges=schedule(b,today(),monthEnd(today()))
  const defaultId=active(b).find(w=>w.kind==='subscriptions')?.id??defaultWallet(b)?.id
  const byWallet=(id:string)=>charges.filter(c=>(active(b).find(w=>w.id===c.sub.walletId)?.id??defaultId)===id)
  const losses=wallets.filter(w=>w.balance<0)
  return <>
    <Panel className="month-end">
      <div className="spread wrap"><Metric label={'Saldo previsto el '+dateLabel(monthEnd(today()),'full')} value={<Money cents={projected}/>}/>
        <div className="inline"><CalendarDays size={18}/>{days?days===1?'Queda un día':'Quedan '+days+' días':'Hoy cierra el mes'}</div>
      </div>
      <div className="month-estimates">
        <Metric label="Saldo de hoy" value={<Money cents={totalBalance(b)}/>}/>
        <Metric label="Gasto variable" value={variable===undefined?'Sin estimar':<Money cents={-variable}/>}/>
        <Metric label="Cuotas pendientes" value={<Money cents={-scheduled}/>}/>
        <Metric label="Nómina prevista" value={<Money cents={salary} sign/>}/>
      </div>
    </Panel>
    {variable===undefined&&<Note tone="warn">Se necesitan al menos 14 días de actividad para estimar el gasto variable. De momento solo se tienen en cuenta la nómina y los cobros previstos.</Note>}
    {!!losses.length&&<Note tone="warn" action={<LinkButton onClick={()=>go('carteras')}>Carteras</LinkButton>}>{losses.map(w=>w.wallet.name).join(', ')} {losses.length===1?'podría quedar':'podrían quedar'} en negativo al cierre.</Note>}
    <Panel title="Previsión por cartera" subtitle="Elige una cartera para consultar su cálculo diario y los cobros pendientes.">
      <div className="wallet-estimates">
        <div aria-hidden className="estimate-grid eyebrow"><span>Cartera</span><span>Actual</span><span>Variable</span><span>Cuotas</span><span>Nómina</span><span>Al cierre</span><span/></div>
        {wallets.map(w=><button type="button" className="estimate-grid" key={w.wallet.id} onClick={()=>openDialog(w.wallet.name,<WalletMonth value={w} charges={byWallet(w.wallet.id)}/>)}>
          <span className="inline"><Mark icon={w.wallet.icon} color={w.wallet.color} size={36}/><strong>{w.wallet.name}</strong></span>
          <span>{money(w.wallet.balance)}</span>
          <span>{w.variable===undefined?'—':money(-w.variable)}</span>
          <span>{money(-w.scheduled)}</span>
          <span>{money(w.salary,true)}</span>
          <strong><Money cents={w.balance} className={w.balance<0?'down':''}/></strong>
          <ChevronRight className="muted" size={16}/>
        </button>)}
      </div>
      <div className="panel-footer"><small>El gasto diario utiliza hasta 90 días de actividad. Las cuotas se calculan por separado y la nómina solo se añade si sigue pendiente este mes.</small></div>
    </Panel>
  </>
}
