import {useMemo} from 'react'
import {findDominoChains} from '../../../src/utils/domino'
import {clockHeadline,spendingClock} from '../../../src/utils/spendingClock'
import {percentChange,personalInflation} from '../../../src/utils/personalInflation'
import {yearEcho} from '../../../src/utils/yearEcho'
import {paceHeadline,payrollPace} from '../../../src/utils/payrollPace'
import {legacyMovements,legacySubscriptions,legacyWallets} from '../domain/legacy'
import {useBook} from '../store'
import {dateLabel,percent,readable} from '../ui/format'
import {Empty,KV,Money,Panel} from '../ui/kit'

const cents=(euros:number)=><Money cents={Math.round(euros*100)}/>
const day=(d:Date)=>dateLabel(d.toLocaleDateString('en-CA'),'short')

/** Ritmo de la nómina, eco del año pasado, dominó, reloj del gasto e inflación personal. Solo salen si hay datos. */
export function Habits(){
  const b=useBook()
  const data=useMemo(()=>{
    const moves=legacyMovements(b),wallets=legacyWallets(b)
    return {
      pace:payrollPace(moves,wallets),
      echo:yearEcho(moves,legacySubscriptions(b)),
      domino:findDominoChains(moves).cadenas,
      clock:spendingClock(moves),
      prices:personalInflation(moves),
    }
  },[b])
  const {pace,echo,domino,clock,prices}=data
  if(!pace&&!echo?.items.length&&!domino.length&&!clock.total&&!prices)return <Panel><Empty title="Todavía no hay hábitos que contar" hint="Aparecen solos cuando haya más movimientos."/></Panel>
  return <div className="grid-2">
    {pace&&<Panel title="Ritmo de la nómina" subtitle={paceHeadline(pace)}>
      <KV label="Gastado desde que cobraste">{cents(pace.gastado)}</KV>
      <KV label="Libre en este ciclo">{cents(pace.libre)}</KV>
    </Panel>}
    {!!echo?.items.length&&<Panel title="Eco del año pasado" subtitle={'Cargos que se repiten en los próximos '+echo.horizonte+' días'}>
      {echo.items.map(i=><KV key={i.key} label={i.nombre+' · '+(i.pagado?'ya cobrado':day(i.fecha))}>{cents(i.importe)}</KV>)}
      <hr/><KV label="Aún sin cobrar">{cents(echo.pendiente)}</KV>
    </Panel>}
    {domino.length>0&&<Panel title="Dominó" subtitle="Compras que suelen venir acompañadas · último año">
      {domino.slice(0,4).map(c=><KV key={c.clave} label={c.nombre+' con '+c.acompanantes.map(a=>a.nombre).join(', ')+' · '+readable(c.veces,'vez','veces')}>{cents(c.costeConjunto)}</KV>)}
    </Panel>}
    {clock.total>0&&<Panel title="Reloj del gasto" subtitle={clockHeadline(clock)}>
      {clock.dias.map(d=><KV key={d.dia} label={d.nombre+' · de media'}>{cents(d.media)}</KV>)}
      {clock.franja&&<KV label={'De '+clock.franja.desde+':00 a '+clock.franja.hasta+':00'}>{percent(clock.franja.parte)} del gasto</KV>}
    </Panel>}
    {prices&&<Panel title="Tu IPC personal" subtitle={percentChange(prices.indice)+' por visita frente a hace un año'}>
      {prices.comercios.slice(0,6).map(m=><KV key={m.key} label={m.nombre+' · '+percentChange(m.cambio)}>{cents(m.antes)} → {cents(m.ahora)}</KV>)}
    </Panel>}
  </div>
}
