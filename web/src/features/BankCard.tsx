import {ArrowUpRight,CalendarCheck,Check,Landmark,PenLine,Trash2} from 'lucide-react'
import type {Bank} from '../domain/model'
import {estimate,isStaleReference,removeBank} from '../domain/banking'
import {norm} from '../domain/common'
import {go,commit,openDialog,useBook} from '../store'
import {Badge,Button,Dropdown,KV,LinkButton,Metric,Money,Panel,confirmDialog} from '../ui/kit'
import {dateTime,readable} from '../ui/format'
import {ReferenceForm} from './BankForms'
import {BankWord,bankColors} from '../ui/BankWord'
function Tides({name}:{name:string}){
  const variant=[...norm(name)].reduce((acc,c)=>acc+c.charCodeAt(0),0)%4
  const lines=Array.from({length:28},(_,i)=>{
    if(variant===1)return 'M114 '+(176+i*4)+'C204 '+(182-i*3)+' 240 '+(9+5*i)+' 415 '+(30+5*i)
    if(variant===2)return 'M91 '+(155+i*4)+'C240 -50 280 '+(303-i*9)+' 403 '+(45+i)
    if(variant===3)return 'M98 '+(160+i*5)+'Q'+(227+i)+' '+(55-i*3)+' '+(420+i*2)+' '+(138-i*5)
    return 'M0 '+(180+i*5)+' C110 '+(60+i*6)+' 150 '+(250-i*4)+' 248 '+(125-i*4)+' S348 '+(50+i*3)+' 420 '+(-55+i*7)
  })
  return <svg className="bank-waves" aria-hidden="true" focusable="false" viewBox="0 0 380 155" preserveAspectRatio="xMaxYMid slice">
    {lines.map((d,i)=><path d={d} key={i}/>)}
  </svg>
}
export function BankCard({bank}:{bank:Bank}){
  const b=useBook()
  const e=estimate(b,bank)
  const stale=isStaleReference(e)
  const ref=bank.reference
  const edit=()=>openDialog('Anotar saldo de '+bank.name,<ReferenceForm id={bank.id}/>)
  const activity=()=>go('movimientos',{banco:bank.name})
  return <Panel className="bank-card flow">
    <div className="bank-surface" style={bankColors(bank.name)}>
      <Tides name={bank.name}/>
      <div className="spread"><h2><BankWord name={bank.name}/></h2><Dropdown label={'Opciones de '+bank.name} items={[
        {label:'Anotar saldo',icon:PenLine,onSelect:edit},
        {label:'Ver movimientos',icon:ArrowUpRight,onSelect:activity},
        {label:'Quitar banco',icon:Trash2,danger:true,divider:true,onSelect:()=>confirmDialog('¿Quitar '+bank.name+'?','Se perderá la referencia de saldo de esta entidad. Se conservarán sus movimientos y podrás volver a añadirla.',()=>commit(d=>removeBank(d,bank.id),'Banco retirado'),'Quitar banco')}
      ]}/></div>
      <Metric label="Saldo estimado" value={e.balance!==undefined?<Money cents={e.balance}/>:<span>Sin referencia</span>}/>
    </div>
    <div className="bank-details">
      <div className="spread wrap"><LinkButton onClick={activity}>{readable(e.count,'movimiento')}</LinkButton>{ref?<Badge tone={stale?'warn':'positive'}>{!stale&&<Check size={14}/>}{stale?'Revisar · ':''}{!e.age?'Hoy':e.age===1?'Ayer':'Hace '+e.age+' días'}</Badge>:<Badge tone="warn">Falta anotar saldo</Badge>}</div>
      {ref?<><KV label="Última anotación"><Money cents={ref.balance}/></KV>
        <KV label={dateTime(ref.at)}>{readable(e.since,'operación','operaciones')} desde entonces</KV>
        {ref.difference!==undefined&&<KV label="Diferencia al renovar"><Money cents={ref.difference} sign paint/></KV>}
      </>:<p className="small muted">Añade una referencia para que podamos estimar el saldo con tus movimientos posteriores.</p>}
    </div>
    <Button variant={stale||!ref?'soft':'secondary'} icon={CalendarCheck} onClick={edit}>{ref?'Renovar saldo':'Anotar saldo'}</Button>
  </Panel>
}
