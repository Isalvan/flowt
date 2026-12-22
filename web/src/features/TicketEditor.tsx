import {useEffect,useRef,useState} from 'react'
import {Camera,Check,ChevronRight,FileImage,ImagePlus,PenLine,Plus,ReceiptText,RefreshCw,Scale,ScanLine,Trash2,Users,X} from 'lucide-react'
import {closeDialog,commit,message,openDialog,useAccount,useBook} from '../store'
import {isOnlineAccount,readTicket} from '../data/service'
import {exampleTicket} from '../data/seed'
import {defaultWallet,ensure,norm,sum,today,toMoney,uid} from '../domain/common'
import {postMovement} from '../domain/ledger'
import {splitTicket,ticketDifference,ticketMatch,ticketText,validateTicket} from '../domain/tickets'
import type {Ticket,Movement} from '../domain/model'
import {createMovement} from '../actions'
import {Amount,Button,Empty,Form,IconButton,Input,KV,LinkButton,Loading,Money,Note,Row,Segmented,ShareButtons,Switch} from '../ui/kit'
import {CategorySelect,WalletSelect,BankSelect} from '../ui/fields'
import {decimal,money,dateLabel} from '../ui/format'
import {Mark} from '../ui/icons'
import {MovementIcon} from './ActivityRows'
import {TicketDetail} from './MovementDetail'
import './ticket.css'

export default function TicketEditor({file}:{file?:File}){
  const a=useAccount()
  const [ticket,setTicket]=useState<Ticket>()
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [image,setImage]=useState(file)
  const camera=useRef<HTMLInputElement>(null),input=useRef<HTMLInputElement>(null)
  const fallback=!isOnlineAccount(a)||import.meta.env.VITE_FLOWT_READER!=='true'
  const counter=useRef(0)
  async function read(source?:File){
    const run=++counter.current
    setImage(source);setBusy(true);setError('');setTicket(undefined)
    try{
      if(source){
        ensure(source.type.startsWith('image/')&&source.size>0&&source.size<=20971520,'Selecciona una imagen válida de hasta 20 MB.')
        if(source.type!=='image/heic'&&typeof createImageBitmap==='function'){
          try{const img=await createImageBitmap(source);img.close()}catch{throw new Error('No se puede leer esta imagen. Elige otra foto o añade el gasto a mano.')}
        }
      }
      const result=!fallback&&source?await readTicket(a,source):exampleTicket()
      ensure(result&&Array.isArray(result.lines),'No se pudo identificar el ticket.')
      if(run===counter.current)setTicket({...result,people:[],lines:result.lines.map(l=>({...l,people:[]}))})
    }catch(e){if(run===counter.current)setError(message(e))}
    finally{if(run===counter.current)setBusy(false)}
  }
  useEffect(()=>{if(file)void read(file);return ()=>{counter.current++}},[file])
  function onFile(e:React.ChangeEvent<HTMLInputElement>){const image=e.target.files?.[0];e.target.value='';if(image)void read(image)}
  const manual=()=>{closeDialog();createMovement({kind:'expense'})}
  return <>
    <input hidden ref={input} aria-label="Archivo de ticket" type="file" accept="image/*" onChange={onFile}/>
    <input hidden ref={camera} aria-label="Cámara para ticket" type="file" capture="environment" accept="image/*" onChange={onFile}/>
    {busy?<Loading label="Leyendo el ticket…"/>:ticket?<Edit key={counter.current} initial={ticket} demo={fallback||!image} retry={()=>void read(image)} change={()=>input.current?.click()} image={image}/>:<div className="flow">
      {error&&<Note tone="error">{error}</Note>}
      <div className="scan-zone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(e.dataTransfer.files[0])void read(e.dataTransfer.files[0])}}>
        <div className="scan-art"><ReceiptText size={42}/><i/></div><h2>Una foto y revisamos el detalle</h2>
        <p>Encuadra el ticket completo con buena luz o arrastra una imagen aquí.</p>
        <div className="inline wrap"><Button variant="primary" icon={Camera} onClick={()=>camera.current?.click()}>Hacer foto</Button><Button icon={ImagePlus} onClick={()=>input.current?.click()}>Elegir imagen</Button></div>
        {fallback&&<LinkButton onClick={()=>void read()}>Usar ticket de ejemplo</LinkButton>}
      </div>
      {fallback&&<small>La lectura de este entorno usa el ticket de ejemplo de Mercadona. La foto no se envía a ningún servicio.</small>}
      <div className="spread wrap"><LinkButton arrow={false} onClick={manual}><PenLine size={15}/>Registrar gasto manual</LinkButton>{error&&image&&<Button size="sm" icon={RefreshCw} onClick={()=>void read(image)}>Reintentar</Button>}</div>
    </div>}
  </>
}
type DraftLine={id:string;description:string;amount:string;people:string[]}
function Edit({initial,demo,retry,change,image}:{initial:Ticket;demo:boolean;retry:()=>void;change:()=>void;image?:File}){
  const b=useBook()
  const [merchant,setMerchant]=useState(initial.merchant),[date,setDate]=useState(initial.date)
  const [total,setTotal]=useState(decimal(initial.total)),[category,setCategory]=useState(initial.categoryId??'')
  const [lines,setLines]=useState<DraftLine[]>(initial.lines.map(l=>({...l,id:uid(),amount:decimal(l.amount)})))
  const [sharing,setSharing]=useState(false),[people,setPeople]=useState(['Yo']),[name,setName]=useState('')
  const [nameError,setNameError]=useState('')
  const [dismissed,setDismissed]=useState(''),[method,setMethod]=useState<'bank'|'cash'>('bank')
  const [bank,setBank]=useState(b.banks[0]?.name??''),[wallet,setWallet]=useState(defaultWallet(b)?.id??'')
  const [euros,setEuros]=useState('')
  const currency=initial.currency||'EUR',foreign=currency!=='EUR',unit=foreign?currency:'€'
  const cash=(v:number)=>money(v).replace('€',unit)
  const draft:Ticket={merchant:merchant.trim(),categoryId:category||undefined,date,total:toMoney(total),currency,people:sharing?people:[],lines:lines.map(l=>({description:l.description.trim(),amount:toMoney(l.amount),people:sharing?l.people:[]}))}
  const amount=foreign?toMoney(euros):draft.total
  const match=amount>0?ticketMatch(b,{...draft,total:amount}):undefined
  const attach=match&&dismissed!==match.id?match:undefined
  const diff=ticketDifference(draft)
  const shares=sharing&&draft.total>0&&draft.lines.every(l=>l.amount>0)?splitTicket(draft):[]
  const updateLine=(id:string,data:Partial<DraftLine>)=>setLines(lines.map(l=>l.id===id?{...l,...data}:l))
  const addPerson=(raw:string)=>{
    const who=raw.trim()
    if(!who||who.length>40){setNameError('Escribe un nombre de 1 a 40 caracteres.');return}
    if(people.some(x=>norm(x)===norm(who))){setNameError('Esta persona ya está incluida.');return}
    if(people.length>=12){setNameError('Puedes repartir el ticket entre 12 personas como máximo.');return}
    setPeople([...people,who]);setName('');setNameError('')
  }
  const removePerson=(who:string)=>{
    setPeople(people.filter(p=>p!==who))
    setLines(lines.map(l=>({...l,people:l.people.filter(p=>p!==who)})))
  }
  const save=async()=>{
    validateTicket(draft)
    ensure(!sharing||people.length>1,'Añade al menos a otra persona para repartir el ticket.')
    ensure(Number.isSafeInteger(amount)&&amount>0,'Indica un importe válido en euros.')
    const id=attach?.id??uid()
    await commit(book=>{
      if(attach){
        const m=ticketMatch(book,{...draft,total:amount})
        ensure(m&&m.id===id,'El gasto ha cambiado. Revisa la coincidencia antes de guardar.')
        m.ticket=draft
      }else{
        postMovement(book,{id,concept:merchant.trim(),merchant:merchant.trim(),date,categoryId:category||undefined,confirmed:!!category,
          amount,kind:'expense',method,source:'ticket',createdAt:new Date().toISOString(),ticket:draft,
          bank:method==='bank'?bank||undefined:undefined,walletId:method==='bank'?wallet:undefined})
      }
      if(sharing){
        const names=[...people.slice(1),...book.settings.recentNames]
        book.settings.recentNames=names.filter((p,i)=>names.findIndex(n=>norm(n)===norm(p))===i).slice(0,20)
      }
    },attach?'Ticket adjuntado sin repetir el gasto':'Gasto y ticket registrados')
    closeDialog()
    openDialog(sharing?'Reparto guardado':'Ticket guardado',<TicketDetail id={id}/>)
  }
  return <Form submit={attach?'Adjuntar al gasto':'Registrar gasto'} onSubmit={save} className="ticket-form">
    <div className="spread wrap"><small>{demo?'Datos del ticket de ejemplo':image?.name??'Lectura del ticket'}</small><div className="inline"><LinkButton arrow={false} onClick={retry}><RefreshCw size={14}/>Releer</LinkButton><LinkButton arrow={false} onClick={change}>Otra foto</LinkButton></div></div>
    <div className="grid-2"><Input label="Comercio" value={merchant} required maxLength={120} onChange={e=>setMerchant(e.target.value)}/>
      <Input type="date" label="Fecha" max={today()} value={date} required onChange={e=>setDate(e.target.value)}/>
      <Amount label="Total del ticket" unit={unit} value={total} onChange={e=>setTotal(e.target.value)}/>
      <CategorySelect value={category} onChange={setCategory} kind="expense"/>
      {foreign&&<Amount label="Importe cargado en euros" value={euros} onChange={e=>setEuros(e.target.value)}/>}
    </div>
    <Switch label="Repartir entre personas" checked={sharing} onChange={setSharing} hint="Asigna cada producto o comparte el total a partes iguales."/>
    {sharing&&<div className="inset flow">
      <div className="spread"><strong>Participantes</strong><small>{people.length} de 12</small></div>
      <div className="inline wrap">{people.map((p,i)=>i===0?<span key={p} className="person-chip selected">{p}</span>:<button type="button" className="person-chip selected" key={p} onClick={()=>removePerson(p)} aria-label={'Quitar a '+p}>{p}<X size={14}/></button>)}</div>
      {people.length<12&&<><div className="inline"><input aria-label="Nombre del participante" placeholder="Nombre del participante" maxLength={40} value={name} onChange={e=>{setName(e.target.value);setNameError('')}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addPerson(name)}}}/><Button icon={Plus} onClick={()=>addPerson(name)}>Añadir</Button></div>
      <div className="inline wrap">{b.settings.recentNames.filter(n=>!people.some(p=>norm(n)===norm(p))).slice(0,6).map(n=><button type="button" key={n} className="person-chip" onClick={()=>addPerson(n)}><Plus size={13}/>{n}</button>)}</div></>}
      {nameError&&<Note tone="error">{nameError}</Note>}
    </div>}
    <div className="spread"><h3>Detalle de la compra</h3><small>{lines.length} líneas</small></div>
    {sharing&&<small>Si no marcas a nadie, se reparte la línea entre todos.</small>}
    <div className="flow ticket-lines">{lines.map((l,i)=><div key={l.id} className="tight">
      <div className="inline">
        <input aria-label={'Descripción '+(i+1)} required maxLength={120} value={l.description} placeholder="Descripción" onChange={e=>updateLine(l.id,{description:e.target.value})}/>
        <div className="amount-input"><input inputMode="decimal" aria-label={'Importe línea '+(i+1)} value={l.amount} placeholder="0,00" required onChange={e=>updateLine(l.id,{amount:e.target.value})}/><span>{unit}</span></div>
        <IconButton label={'Eliminar línea '+(i+1)} icon={Trash2} size={16} onClick={()=>setLines(lines.filter(x=>x.id!==l.id))}/>
      </div>
      {sharing&&<div className="inline wrap">{people.map(person=><button key={person} type="button" aria-pressed={l.people.includes(person)} className="person-chip" onClick={()=>updateLine(l.id,{people:l.people.includes(person)?l.people.filter(n=>n!==person):[...l.people,person]})}>{person}</button>)}</div>}
    </div>)}</div>
    <div className="spread"><LinkButton arrow={false} onClick={()=>setLines([...lines,{id:uid(),description:'',amount:'',people:[]}])}><Plus size={16}/>Añadir línea</LinkButton><strong>{cash(diff.linesTotal)}</strong></div>
    {diff.warn&&<Note tone="warn">Las líneas difieren del total en {cash(Math.abs(diff.difference))}. {sharing?'La diferencia se reparte proporcionalmente.':'Comprueba el total antes de guardar.'}</Note>}
    {sharing&&!!shares.length&&<div className="inset"><h3>Reparto</h3>{shares.map(p=><KV label={p.name} key={p.name}>{cash(p.amount)}</KV>)}<hr/><KV label="Total">{cash(draft.total)}</KV></div>}
    {attach?<div className="ticket-match flow">
      <div className="inline"><Check size={18}/><strong>Hemos encontrado el gasto</strong></div>
      <Row icon={<MovementIcon movement={attach}/>} title={attach.concept} description={[dateLabel(attach.date,'long'),attach.bank].join(' · ')} tail={<Money cents={attach.amount}/>}/>
      <small>Solo se adjuntará el detalle. El saldo no cambiará.</small>
      <LinkButton arrow={false} onClick={()=>setDismissed(attach.id)}>Es otra compra, registrar un gasto nuevo</LinkButton>
    </div>:<>
      {match&&<LinkButton arrow={false} onClick={()=>setDismissed('')}>Recuperar la coincidencia con {match.concept}</LinkButton>}
      <Segmented<'bank'|'cash'> value={method} label="Pagar con" onChange={setMethod} options={[{key:'bank',name:'Banco'},{key:'cash',name:'Efectivo'}]}/>
      {method==='bank'&&<div className="grid-2"><BankSelect value={bank} onChange={setBank}/><WalletSelect value={wallet} onChange={setWallet}/></div>}
    </>}
  </Form>
}
