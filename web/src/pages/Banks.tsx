import {ArrowRightLeft,CheckCheck,Landmark,Plus,Scale} from 'lucide-react'
import {useBook,useHistory,openDialog} from '../store'
import {reconciliation,withoutBank} from '../domain/banking'
import {Badge,Button,Empty,HistoryGate,Metric,Money,Note,Panel} from '../ui/kit'
import {readable} from '../ui/format'
import {AssignBankForm,BankForm,ReconcileForm,useHistoryWithoutBank} from '../features/BankForms'
import {BankCard} from '../features/BankCard'
import './banks.css'
const add=()=>openDialog('Añadir banco',<BankForm/>,{width:'wide'})
export default function Banks(){
  useHistory()
  return <HistoryGate><BankList/></HistoryGate>
}
function BankList(){
  const b=useBook()
  const {banks,wallets,difference}=reconciliation(b)
  const missing=b.banks.filter(x=>!x.reference)
  const unmatched=Math.max(useHistoryWithoutBank(),withoutBank(b).length)
  return <div className="stack banks-page">
    <Panel title="Conciliación bancaria" action={<Button variant="primary" icon={Plus} onClick={add}>Añadir banco</Button>}>
      <div className="bank-summary">
        <Metric label="Saldo bancario estimado" value={missing.length||!b.banks.length?'—':<Money cents={banks}/>} detail={readable(b.banks.length,'banco')}/>
        <Metric label="Saldo en carteras" value={<Money cents={wallets}/>} detail="Sin contar el efectivo"/>
        <Metric label="Diferencia" value={difference!==undefined?<Money cents={difference} sign className={difference?'warning':'up'}/>:'—'} detail={difference===undefined?'Faltan referencias':difference===0?'Todos los saldos cuadran':difference>0?'Hay más dinero en los bancos':'Hay más dinero en las carteras'}/>
        {difference===0?<Badge tone="positive"><CheckCheck size={16}/>Al día</Badge>:difference!==undefined&&<Button variant="soft" icon={Scale} onClick={()=>openDialog('Cuadrar diferencia',<ReconcileForm/>)}>Cuadrar diferencia</Button>}
      </div>
      {missing.length>0&&<Note tone="warn">Para calcular la diferencia, anota primero el saldo de {missing.map(x=>x.name).join(', ')}.</Note>}
    </Panel>
    {unmatched>0&&<Note icon={ArrowRightLeft} action={<Button size="sm" onClick={()=>b.banks.length?openDialog('Asignar movimientos',<AssignBankForm/>):add()}>{b.banks.length?'Asignar banco':'Añadir banco'}</Button>}>{readable(unmatched,'movimiento sin banco','movimientos sin banco')}. Puedes {unmatched===1?'asignarlo':'asignarlos en bloque'} a una entidad.</Note>}
    {b.banks.length?<div className="banks-grid">{b.banks.map(bank=><BankCard key={bank.id} bank={bank}/>)}</div>:<Panel><Empty icon={Landmark} title="Añade tu primer banco" hint="Anota su saldo para compararlo con lo que tienes en tus carteras."><Button icon={Plus} variant="soft" onClick={add}>Elegir entidad</Button></Empty></Panel>}
    {b.banks.length>0&&<p className="bank-caption">Las estimaciones parten del último saldo anotado y suman los movimientos posteriores. Comprueba las referencias de más de 30 días antes de cuadrar.</p>}
  </div>
}
