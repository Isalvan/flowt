import {useEffect,useState} from 'react'
import {CalendarRange,Clock3,Monitor,Moon,Sun,Undo2,Wallet} from 'lucide-react'
import {active,ensure,toMoney} from '../../domain/common'
import {hourly,lastSalary} from '../../domain/insights'
import {period,setPeriodSetting} from '../../domain/planning'
import type {Settings} from '../../domain/model'
import {commit,preference,useBook} from '../../store'
import {dateLabel,decimal,money,number,readable} from '../../ui/format'
import {Amount,Button,Input,KV,Money,Note,Panel,Segmented,Select,useTask} from '../../ui/kit'

const days=Array.from({length:28},(_,i)=>i+1)

export function PreferencesTab(){
  const book=useBook()
  const wallets=active(book)
  const salary=lastSalary(book)
  const currentRange=period(book)
  const rate=hourly(book)

  const [smallInput,setSmallInput]=useState(()=>decimal(book.settings.small))
  const [hoursInput,setHoursInput]=useState(()=>book.settings.hours!==undefined?String(book.settings.hours).replace('.',','):'')
  const periodTask=useTask()
  const smallTask=useTask()
  const hoursTask=useTask()

  useEffect(()=>{setSmallInput(decimal(book.settings.small))},[book.settings.small])
  useEffect(()=>{setHoursInput(book.settings.hours!==undefined?String(book.settings.hours).replace('.',','):'')},[book.settings.hours])

  const periodMode:'day'|'salary'=book.settings.period==='salary'?'salary':'day'
  const periodDay=typeof book.settings.period==='number'?book.settings.period:1

  const updatePeriod=(next:number|'salary')=>{
    void periodTask.run(async()=>{
      await commit(b=>setPeriodSetting(b,next),next==='salary'?'Período ajustado a la fecha de nómina':'Inicio del período actualizado')
    })
  }

  const saveSmall=()=>void smallTask.run(async()=>{
    const cents=toMoney(smallInput)
    ensure(Number.isSafeInteger(cents)&&cents>=100&&cents<=10000,'Introduce un importe entre 1,00 € y 100,00 €.')
    await commit(b=>{b.settings.small=cents},'Umbral de compra pequeña guardado')
  })

  const resetSmall=()=>void smallTask.run(async()=>{
    await commit(b=>{b.settings.small=500},'Umbral restablecido a 5,00 €')
  })

  const saveHours=()=>void hoursTask.run(async()=>{
    const raw=hoursInput.trim()
    if(!raw){
      await commit(b=>{delete b.settings.hours},'Jornada laboral retirada')
      return
    }
    const clean=raw.replace(',','.')
    ensure(/^\d+(?:\.\d{1,2})?$/.test(clean),'Indica un número válido entre 1 y 80 horas semanales.')
    const parsed=Number(clean)
    ensure(Number.isFinite(parsed)&&parsed>=1&&parsed<=80,'La jornada semanal debe estar entre 1 y 80 horas.')
    await commit(b=>{b.settings.hours=parsed},'Jornada laboral guardada')
  })

  const clearHours=()=>void hoursTask.run(async()=>{
    await commit(b=>{delete b.settings.hours},'Jornada laboral retirada')
  })

  const parsedSmall=toMoney(smallInput)
  const smallChanged=Number.isSafeInteger(parsedSmall)?parsedSmall!==book.settings.small:smallInput.trim()!==decimal(book.settings.small)
  const hoursTrimmed=hoursInput.trim().replace(',','.')
  const hoursChanged=hoursTrimmed===''?book.settings.hours!==undefined:Number(hoursTrimmed)!==book.settings.hours

  const formatHours=(value:number)=>number(value,Number.isInteger(value)?0:Number.isInteger(value*10)?1:2)

  return <div className="settings-grid">
    <Panel title="Apariencia y saldo" subtitle="Personaliza el aspecto y el balance que ves primero en el resumen.">
      <div className="flow">
        <div className="field">
          <span className="field-label">Tema</span>
          <Segmented<Settings['theme']>
            label="Tema de la interfaz"
            value={book.settings.theme}
            onChange={theme=>preference({theme},'Tema actualizado')}
            options={[
              {key:'light',name:'Claro',icon:Sun},
              {key:'dark',name:'Oscuro',icon:Moon},
              {key:'system',name:'Sistema',icon:Monitor}
            ]}
          />
        </div>
        <Select
          label={<span className="inline"><Wallet size={15} className="accent"/>Saldo de referencia</span>}
          value={wallets.some(w=>w.id===book.settings.reference)?book.settings.reference:''}
          onChange={e=>preference({reference:e.target.value||undefined},'Saldo de referencia actualizado')}
          hint="Puedes alternarlo también desde la cabecera del resumen."
        >
          <option value="">Saldo total ({readable(wallets.length,'cartera activa','carteras activas')})</option>
          {wallets.map(w=><option key={w.id} value={w.id}>{w.name} · {money(w.balance)}</option>)}
        </Select>
      </div>
    </Panel>

    <Panel
      title={<span className="inline"><CalendarRange size={18} className="accent"/>Inicio del período financiero</span>}
      subtitle="Se usa en el resumen, el análisis y los resúmenes mensuales cerrados."
    >
      <div className="flow">
        <Segmented<'day'|'salary'>
          label="Tipo de inicio de período"
          value={periodMode}
          onChange={next=>updatePeriod(next==='salary'?'salary':periodDay)}
          options={[
            {key:'day',name:'Día fijo del mes'},
            {key:'salary',name:'Fecha de nómina'}
          ]}
        />
        {periodMode==='day'&&(
          <Select
            label="Día de inicio"
            value={String(periodDay)}
            disabled={periodTask.loading}
            onChange={e=>updatePeriod(Number(e.target.value))}
            hint="Elige un día del 1 al 28. La preferencia se conserva en tu cuenta."
          >
            {days.map(d=><option key={d} value={d}>Día {d} de cada mes</option>)}
          </Select>
        )}
        {periodTask.alert}
        <div className="inset tight">
          <KV label="Período actual">{dateLabel(currentRange.from,'long')} – {dateLabel(currentRange.to,'long')}</KV>
          <small>
            {periodMode==='salary'
              ?salary
                ?'Cada período empieza el día de cobro de tu nómina (última registrada el '+dateLabel(salary.date,'long')+').'
                :'Aún no hay ninguna nómina registrada; mientras tanto se usa el mes natural.'
              :'Cada período empieza el día '+periodDay+' y termina el día anterior al siguiente inicio.'}
          </small>
        </div>
      </div>
    </Panel>

    <Panel
      title="Compras pequeñas"
      subtitle="Define el umbral para agrupar los gastos cotidianos en Análisis."
    >
      <form className="form" onSubmit={e=>{e.preventDefault();saveSmall()}}>
        <Amount
          label="Umbral de compra pequeña"
          value={smallInput}
          onChange={e=>{smallTask.setError('');setSmallInput(e.target.value)}}
          hint="Entre 1,00 € y 100,00 € (5,00 € por defecto). Solo cuenta gastos netos positivos inferiores al umbral y excluye suscripciones."
        />
        {smallTask.alert}
        <div className="spread wrap">
          <small>Valor activo: <strong><Money cents={book.settings.small}/></strong></small>
          <div className="inline wrap">
            {book.settings.small!==500&&(
              <Button size="sm" variant="ghost" icon={Undo2} disabled={smallTask.loading} onClick={resetSmall}>
                Restablecer (5 €)
              </Button>
            )}
            <Button size="sm" type="submit" variant="primary" disabled={!smallChanged} loading={smallTask.loading}>
              Guardar umbral
            </Button>
          </div>
        </div>
      </form>
    </Panel>

    <Panel
      title={<span className="inline"><Clock3 size={18} className="accent"/>Jornada laboral</span>}
      subtitle="Expresa tus gastos netos en tiempo de trabajo cuando equivalgan al menos a media hora."
    >
      <form className="form" onSubmit={e=>{e.preventDefault();saveHours()}}>
        <Input
          label="Horas de trabajo semanales"
          inputMode="decimal"
          placeholder="Ej. 40"
          value={hoursInput}
          onChange={e=>{hoursTask.setError('');setHoursInput(e.target.value)}}
          hint="Entre 1 y 80 horas semanales. Déjalo vacío o retira el dato para ocultar estas equivalencias."
        />
        {hoursTask.alert}
        <div className="spread wrap">
          <div className="inline wrap">
            {book.settings.hours!==undefined&&(
              <Button size="sm" variant="ghost" disabled={hoursTask.loading} onClick={clearHours}>
                Retirar dato
              </Button>
            )}
          </div>
          <Button size="sm" type="submit" variant="primary" disabled={!hoursChanged} loading={hoursTask.loading}>
            Guardar jornada
          </Button>
        </div>
        <div className="inset tight">
          {book.settings.hours&&salary&&rate>0?<>
            <KV label="Valor de una hora"><Money cents={Math.round(rate)}/></KV>
            <KV label="Última nómina de referencia"><Money cents={salary.amount}/></KV>
            <KV label="Jornada activa">{formatHours(book.settings.hours)} h / semana</KV>
            <small>Calculado dividiendo tu última nómina entre las horas semanales × 52 ÷ 12.</small>
          </>:book.settings.hours?
            <small>Tienes configuradas {formatHours(book.settings.hours)} h semanales. Cuando haya una nómina registrada calcularemos el valor de tu hora.</small>
            :<small>Sin jornada configurada. Si la añades, verás cuánto tiempo de trabajo representa cada compra desde media hora.</small>}
        </div>
      </form>
    </Panel>
  </div>
}
