import {useState} from 'react'
import {Download,FileText} from 'lucide-react'
import {defaultRentaYear,rentaCsv,rentaSummary} from '../../domain/renta'
import {fail,useApp,useBook} from '../../store'
import {Button,Empty,Money,Note,Panel,Row,Segmented} from '../../ui/kit'
import {RentaPicker} from '../../features/Renta'
import {viewMovement} from '../../actions'
import {csvFile,dateLabel,readable} from '../../ui/format'
import {PrivateNotice} from '../../ui/sections'

/** En el móvil se comparte; en el ordenador se descarga. */
function send(csv:string,year:number){
  const name='flowt_renta_'+year+'.csv'
  const file=new File(['\ufeff'+csv],name,{type:'text/csv;charset=utf-8'})
  if(navigator.canShare?.({files:[file]}))void navigator.share({files:[file],title:'Renta '+year}).catch(e=>{if(e.name!=='AbortError')fail(e)})
  else csvFile(csv,name)
}

export function RentaSection(){
  const b=useBook()
  const {day,conceal}=useApp()
  const [year,setYear]=useState(()=>defaultRentaYear(day))
  if(conceal)return <Panel><PrivateNotice hint="La Renta incluye importes."/></Panel>
  const now=Number(day.slice(0,4))
  const summary=rentaSummary(b.movements,year)
  return <div className="stack">
    <Segmented label="Año" value={String(year)} onChange={v=>setYear(Number(v))} options={[now,now-1].map(y=>({key:String(y),name:String(y)}))}/>
    {summary.pending>0&&<Note tone="warn">La IA ha marcado {readable(summary.pending,'movimiento')}: confírmalos o quítalos.</Note>}
    {!summary.total&&<Panel><Empty icon={FileText} title={'Aún no hay nada marcado en '+year} hint="La IA marca sola intereses, dividendos, inversiones, pensiones, donativos y cuotas. También puedes marcar cualquier movimiento desde su detalle."/></Panel>}
    {summary.groups.map(g=><Panel key={g.id} title={g.label} subtitle={g.apartado} action={<strong>{g.income>0&&<Money cents={g.income} sign/>} {g.expenses>0&&<Money cents={-g.expenses} sign/>}</strong>}>
      <div className="list">{g.rows.map(({m})=><div key={m.id} className="tight">
        <Row title={m.concept} description={dateLabel(m.date,'short')} tail={<Money cents={m.kind==='income'?m.amount:-m.amount} sign/>} onClick={()=>viewMovement(m)}/>
        <RentaPicker m={m}/>
      </div>)}</div>
    </Panel>)}
    <small>Una ayuda para preparar la declaración: compruébalo con tus datos fiscales en Renta Web.</small>
    {summary.total>0&&<Button icon={Download} onClick={()=>send(rentaCsv(summary),year)}>Descargar CSV</Button>}
  </div>
}
