import {useState} from 'react'
import {remote} from '../data/aether/writes'
import {Plus,Trash2} from 'lucide-react'
import type {Movement,Book,ExplicitRule} from '../domain/model'
import {active,bankWallets,defaultWallet,linked,toMoney,walletName} from '../domain/common'
import {convertMovement,distributableWallets} from '../domain/ledger'
import {Form,IconButton,Segmented,Amount,Note,Button,Select,KV,Money} from '../ui/kit'
import {WalletSelect,DistributionView} from '../ui/fields'
import {closeDialog,commit,message,useBook} from '../store'
import {decimal,money} from '../ui/format'

type Entry={walletId:string;type:ExplicitRule['type'];amount:string}
export function Conversion({id}:{id:string}){
  const b=useBook()
  const m=b.movements.find(x=>x.id===id)
  const [wallet,setWallet]=useState(defaultWallet(b)?.id??'')
  const [mode,setMode]=useState<'automatic'|'custom'>('automatic')
  const [entries,setEntries]=useState<Entry[]>([{walletId:wallet,type:'remainder',amount:''}])
  if(!m)return <Note tone="warn">El movimiento ya no existe.</Note>
  const expense=m.kind==='income',cash=m.method==='cash'
  const rules:ExplicitRule[]=entries.map(e=>({walletId:e.walletId,type:e.type,value:e.type==='remainder'?0:toMoney(e.amount)}))
  const change=(draft:Book)=>convertMovement(draft,id,expense&&!cash?wallet:undefined,mode==='custom'?rules:undefined)
  const preview=structuredClone(b)
  let result:Movement|undefined,error:string|undefined
  try{result=change(preview)}catch(e){error=message(e)}
  const edit=(index:number,patch:Partial<Entry>)=>setEntries(entries.map((e,i)=>i===index?{...e,...patch}:e))
  const hasLinks=linked(b,id).length>0
  return <Form submit={expense?'Convertir en gasto':'Convertir en ingreso'} disabled={!!error} onSubmit={async()=>{
    await commit(d=>{const m=change(d);delete m.suggestion;if(m.kind==='income')delete m.subscriptionId},'Movimiento convertido y saldos actualizados',false,
      remote.convert(m,expense&&!cash?wallet:undefined,mode==='custom'?result?.distribution?.allocations.map(a=>({walletId:a.walletId,amount:a.amount})):undefined))
    closeDialog()
  }}>
    <p className="body-copy"><strong>{m.concept} · {money(m.amount)}</strong><br/>{expense?'Se revertirá el ingreso, incluidas sus aportaciones y las deudas amortizadas.':'Se devolverá el cargo a '+walletName(b,m.walletId)+' y se registrará el ingreso.'}</p>
    {hasLinks&&<Note tone="warn">Se desharán las compensaciones relacionadas al cambiar el tipo.</Note>}
    {cash?<Note tone="neutral">Se aplicará el cambio en la cartera de efectivo.</Note>:expense?<WalletSelect label="Cargar el gasto en" value={wallet} onChange={setWallet}/>:<>
      <Segmented<'automatic'|'custom'> label="Reparto" value={mode} onChange={setMode} options={[{key:'automatic',name:'Automático'},{key:'custom',name:'Personalizar'}]}/>
      {mode==='custom'&&<div className="flow">
        <Note tone="neutral">Los importes manuales se aplican sin topes ni amortización de deuda. El remanente se calcula al final.</Note>
        {entries.map((e,i)=><div className="inset tight" key={i}>
          <div className="inline"><div className="flex-1"><WalletSelect label={'Destino '+(i+1)} wallets={distributableWallets(b)} value={e.walletId} onChange={walletId=>edit(i,{walletId})} showBalance={false}/></div>
            <IconButton icon={Trash2} label={'Quitar destino '+(i+1)} onClick={()=>setEntries(entries.filter((_,k)=>k!==i))}/></div>
          <div className="grid-2 keep"><Select label="Regla" value={e.type} onChange={ev=>edit(i,{type:ev.target.value as Entry['type']})}>
            <option value="fixed">Fija</option><option value="percent">Porcentaje</option><option value="remainder">Remanente</option>
          </Select>{e.type!=='remainder'&&<Amount label={e.type==='fixed'?'Importe':'Porcentaje'} unit={e.type==='fixed'?'€':'%'} value={e.amount} onChange={ev=>edit(i,{amount:ev.target.value})}/>}</div>
        </div>)}
        <Button icon={Plus} onClick={()=>setEntries([...entries,{walletId:wallet,type:'fixed',amount:''}])}>Añadir asignación</Button>
      </div>}
    </>}
    {error&&<Note tone="error">{error}</Note>}
    {result?.distribution&&<DistributionView value={result.distribution}/>}
    {result&&<div className="inset"><h3>Saldos tras el cambio</h3>{active(preview).map(w=>{
      const before=b.wallets.find(x=>x.id===w.id)?.balance??0
      return before!==w.balance&&<KV key={w.id} label={w.name}><small className="money">{money(before)} → </small><Money cents={w.balance}/></KV>
    })}</div>}
  </Form>
}
