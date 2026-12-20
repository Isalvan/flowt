import {WalletMoment} from './WalletMoment'
import {createPortal} from 'react-dom'
import {DeferredView} from './DeferredView'
import {Component,useLayoutEffect,useState,useRef,useId,useEffect, type ReactNode, type FormEvent, type ButtonHTMLAttributes,type InputHTMLAttributes,type SelectHTMLAttributes} from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import * as Menu from '@radix-ui/react-dropdown-menu'
import {ArrowRight,ArrowLeft,Check,ChevronDown,ChevronRight,Copy,CircleCheck,CircleAlert,Info,LoaderCircle,Plus,RefreshCw,Search,Share2,TriangleAlert,X,Inbox,MoreHorizontal,type LucideIcon} from 'lucide-react'
import {useApp,closeDialog,openDialog,notify,fail,message,patch,loadHistory,getState} from '../store'
import {copyText,money} from './format'
import {Mark} from './icons'

type Children={children:ReactNode}
export function HeaderContext({children}:Children){
  const [slots,setSlots]=useState<HTMLElement[]>([])
  useLayoutEffect(()=>{setSlots(['header-context','mobile-context'].map(id=>document.getElementById(id)!).filter(Boolean))},[])
  return <>{slots.map(slot=>createPortal(children,slot,slot.id))}</>
}
export type ButtonProps=ButtonHTMLAttributes<HTMLButtonElement>&{variant?:'primary'|'secondary'|'soft'|'ghost'|'danger'|'danger-soft'|'ink';size?:'sm'|'md'|'lg';icon?:LucideIcon;loading?:boolean}
export function Button({children,variant='secondary',size='md',icon:Icon,loading=false,className='',disabled,type='button',...props}:ButtonProps){
  return <button type={type} className={['btn',variant,size,className].join(' ')} disabled={disabled||loading} aria-busy={loading||undefined} {...props}>
    {loading?<LoaderCircle className="spin" size={17}/>:Icon?<Icon size={size==='sm'?15:18} />:null}{children}
  </button>
}
export function IconButton({label,icon:Icon,size=19,children,className='',...rest}:ButtonHTMLAttributes<HTMLButtonElement>&{label:string;icon?:LucideIcon;size?:number}){
  return <button type="button" className={'icon-btn '+className} aria-label={label} title={label} {...rest}>{Icon?<Icon size={size}/>:children}</button>
}
export function LinkButton({children,onClick,arrow=true,className='',...rest}:ButtonHTMLAttributes<HTMLButtonElement>&{arrow?:boolean}){
  return <button type="button" className={'text-link '+className} onClick={onClick} {...rest}>{children}{arrow&&<ArrowRight size={15}/>}</button>
}
export function Panel({title,action,subtitle,children,className='',as:Comp='section'}:{title?:ReactNode;subtitle?:ReactNode;action?:ReactNode;className?:string;as?:'section'|'div'}&Children){
  return <Comp className={'panel '+className}>{(title||action)&&<div className="panel-head"><div>{title&&<h2>{title}</h2>}{subtitle&&<p className="muted small">{subtitle}</p>}</div>{action}</div>}{children}</Comp>
}
export function Field({label,hint,children,className='',...rest}:{label:ReactNode;hint?:ReactNode;className?:string;htmlFor?:string}&Children){
  return <label className={'field '+className} {...rest}><span className="field-label">{label}</span>{children}{hint&&<span className="hint">{hint}</span>}</label>
}
export function Input({label,hint,className='',...props}:InputHTMLAttributes<HTMLInputElement>&{label:ReactNode;hint?:ReactNode}){
  return <Field label={label} hint={hint} className={className}><input aria-label={typeof label==='string'?label:undefined} {...props}/></Field>
}
export function Amount({label='Importe',hint,unit='€',big,required=true,className='',...props}:InputHTMLAttributes<HTMLInputElement>&{label?:ReactNode;hint?:ReactNode;unit?:string;big?:boolean}){
  return <Field label={label} hint={hint} className={className}><span className={'amount-input'+(big?' big':'')}><input aria-label={typeof label==='string'?label:undefined} placeholder="0,00" inputMode="decimal" autoComplete="off" required={required} {...props}/><span aria-hidden>{unit}</span></span></Field>
}
export function Select({label,hint,children,className='',...props}:SelectHTMLAttributes<HTMLSelectElement>&{label:ReactNode;hint?:ReactNode}){
  return <Field label={label} hint={hint} className={className}><span className="select-box"><select aria-label={typeof label==='string'?label:undefined} {...props}>{children}</select><ChevronDown size={16}/></span></Field>
}
export function SmallSelect({label,icon:Icon,children,className='',...props}:SelectHTMLAttributes<HTMLSelectElement>&{label:string;icon?:LucideIcon}){
  return <span className={'select-box small-select '+className}>{Icon&&<Icon size={16}/>}<select aria-label={label} {...props}>{children}</select><ChevronDown size={14}/></span>
}
export type Choice<T extends string>={key:T;name:ReactNode;icon?:LucideIcon;disabled?:boolean}
export function Segmented<T extends string>({value,options,onChange,label,className=''}:{value:T;options:readonly Choice<T>[];onChange:(value:T)=>void;label:string;className?:string}){
  return <div role="group" aria-label={label} className={'segmented '+className}>{options.map(({key,name,icon:Icon,disabled})=>
    <button type="button" disabled={disabled} key={key} aria-pressed={key===value} onClick={()=>onChange(key)}>{Icon&&<Icon size={16}/>}{name}</button>)}</div>
}
export function Switch({checked,onChange,label,hint,disabled=false}:{checked:boolean;onChange:(v:boolean)=>void;label:ReactNode;hint?:ReactNode;disabled?:boolean}){
  const id=useId()
  return <label className="switch-line" htmlFor={id}><span className="flex-1"><strong>{label}</strong>{hint&&<small>{hint}</small>}</span><button type="button" role="switch" aria-checked={checked} className="switch" id={id} disabled={disabled} onClick={()=>onChange(!checked)}><span/></button></label>
}
export function SearchBox({value,onChange,placeholder='Buscar',autoFocus=false,className=''}:{value:string;onChange:(v:string)=>void;placeholder?:string;autoFocus?:boolean;className?:string}){
  const input=useRef<HTMLInputElement>(null)
  return <div className={'search-box '+className}><Search size={18}/><input ref={input} aria-label={placeholder} placeholder={placeholder} type="search" value={value} data-focus={autoFocus||undefined} autoFocus={autoFocus} onChange={e=>onChange(e.target.value)}/>{value&&<IconButton label="Borrar búsqueda" icon={X} size={16} onClick={()=>{onChange('');input.current?.focus()}}/>}</div>
}
export function Badge({children,tone='',className=''}:Children&{tone?:'positive'|'warn'|'negative'|'info'|'';className?:string}){return <span className={'badge '+tone+' '+className}>{children}</span>}
export function Note({children,tone='info',icon:Icon,action}:{children:ReactNode;tone?:'positive'|'warn'|'error'|'info'|'neutral';icon?:LucideIcon;action?:ReactNode}){
  const Glyph=Icon??(tone==='error'||tone==='warn'?TriangleAlert:tone==='positive'?CircleCheck:Info)
  return <div role={tone==='error'?'alert':undefined} className={'note '+tone}><Glyph size={17}/><div className="flex-1">{children}</div>{action}</div>
}
export function Empty({title,hint,children,icon=Inbox}:{title:string;hint?:ReactNode;children?:ReactNode;icon?:LucideIcon}){
  return <div className="empty"><Mark icon={icon} size={48}/><div><h3>{title}</h3>{hint&&<p>{hint}</p>}</div>{children}</div>
}
export function Loading({label='Cargando…'}:{label?:string}){return <div className="loading" role="status"><LoaderCircle className="spin" size={20}/>{label}</div>}
export function HistoryGate({children}:{children:ReactNode}){
  const {history}=useApp()
  return history==='ready'?children:history==='error'?<HistoryError/>:<Loading label="Recuperando todo el historial…"/>
}
export function HistoryError({partial=false}:{partial?:boolean}){return <Note tone="error" action={<Button size="sm" icon={RefreshCw} onClick={()=>void loadHistory()}>Reintentar</Button>}>{partial?'Faltan resultados antiguos. Mostramos solo las coincidencias disponibles.':'No se pudo recuperar el historial completo. Esperaremos a tener todos los datos.'}</Note>}
export function Metric({label,value,detail,className=''}:{label:ReactNode;value:ReactNode;detail?:ReactNode;className?:string}){
  return <div className={'metric '+className}><span>{label}</span><strong>{value}</strong>{detail&&<small>{detail}</small>}</div>
}
export function Money({cents,sign=false,paint=false,className='',digits=2}:{cents:number;sign?:boolean;paint?:boolean;className?:string;digits?:number}){
  const hidden=useApp().conceal
  if(hidden)return <span className="money" aria-label="Importe oculto">{money(0)}</span>
  return <span className={'money '+className+(paint?(cents>0?' up':cents<0?' down':''):'')}>{money(cents,sign,digits)}</span>
}
export function KV({label,children}:{label:ReactNode}&Children){return <div className="kv"><span>{label}</span><strong>{children}</strong></div>}
export function Row({title,description,icon,tail,onClick,className='',arrow=false,disabled=false}:{title:ReactNode;description?:ReactNode;icon?:ReactNode;tail?:ReactNode;onClick?:()=>void;className?:string;arrow?:boolean;disabled?:boolean}){
  const body=<>{icon}<span className="row-label"><strong>{title}</strong>{description&&<small>{description}</small>}</span>{tail&&<span className="tail">{tail}</span>}{arrow&&<ChevronRight className="muted" size={17}/>}</>
  return onClick?<button type="button" disabled={disabled} className={'row '+className} onClick={onClick}>{body}</button>:<div className={'row '+className}>{body}</div>
}
export type MenuItem={label:string;icon?:LucideIcon;onSelect:()=>void;danger?:boolean;disabled?:boolean;shortcut?:string;selected?:boolean;divider?:boolean}
export function Dropdown({label='Más opciones',items,children,align='end',className=''}:{label?:string;items:(MenuItem|false|null|undefined)[];children?:ReactNode;align?:'start'|'center'|'end';className?:string}){
  return <Menu.Root modal={false}><Menu.Trigger aria-label={children&&/^(period-menu|balance-select|profile)/.test(className)?undefined:label} aria-description={label} title={label} className={className||(children?'menu-trigger':'icon-btn')}>{children??<MoreHorizontal size={19}/>}</Menu.Trigger>
    <Menu.Portal><Menu.Content className="menu" align={align} sideOffset={7} collisionPadding={12} onCloseAutoFocus={e=>{if(getState().panels.length)e.preventDefault()}}>
      {items.map((it,i)=>it?<Menu.Group key={i}>{it.divider&&<Menu.Separator className="menu-divider"/>}<Menu.Item className={'menu-item'+(it.danger?' down':'')} disabled={it.disabled} onSelect={it.onSelect}>{it.icon&&<it.icon size={17}/>}<span>{it.label}</span>{it.selected&&<Check size={16} className="up"/>}{it.shortcut&&<kbd>{it.shortcut}</kbd>}</Menu.Item></Menu.Group>:null)}
    </Menu.Content></Menu.Portal></Menu.Root>
}
export function useTask(){
  const [loading,setLoading]=useState(false),[error,setError]=useState('')
  const reentrant=useRef(false)
  const run=async(action:()=>Promise<unknown>|unknown)=>{
    if(reentrant.current)return
    reentrant.current=true;setLoading(true);setError('')
    try{await action()}catch(e){setError(message(e))}finally{setLoading(false);reentrant.current=false}
  }
  return {loading,error,run,setError,alert:error?<Note tone="error">{error}</Note>:null}
}
export function Form({children,onSubmit,submit='Guardar',cancel='Cancelar',icon,variant='primary',disabled=false,extra,className='',hideCancel=false}:{children:ReactNode;onSubmit:()=>unknown;submit?:ReactNode;cancel?:string;icon?:LucideIcon;variant?:ButtonProps['variant'];disabled?:boolean;extra?:ReactNode;className?:string;hideCancel?:boolean}){
  const t=useTask(),ref=useRef<HTMLFormElement>(null)
  useEffect(()=>{if(t.error)ref.current?.querySelector('[role=alert]')?.scrollIntoView({block:'nearest'})},[t.error])
  return <form ref={ref} className={'form '+className} onSubmit={(e:FormEvent)=>{e.preventDefault();e.stopPropagation();if(!disabled)void t.run(onSubmit)}}>
    {children}{t.alert}<div className="form-actions">{extra}{!hideCancel&&<Button disabled={t.loading} onClick={()=>closeDialog()}>{cancel}</Button>}<Button type="submit" disabled={disabled} variant={variant} loading={t.loading} icon={icon}>{submit}</Button></div>
  </form>
}
export function confirmDialog(title:string,description:ReactNode,action:()=>unknown,button='Eliminar',danger=true){
  openDialog(title,<Form onSubmit={async()=>{await action();closeDialog()}} submit={button} variant={danger?'danger':'primary'}><div className="body-copy">{description}</div></Form>,{width:'narrow'})
}
export function ShareButtons({title,text}:{title:string;text:string}){
  const copy=()=>copyText(text).then(()=>notify('Texto copiado')).catch(fail)
  return <div className="inline wrap"><Button icon={Copy} onClick={copy}>Copiar</Button>{typeof navigator.share==='function'&&<Button variant="primary" icon={Share2} onClick={()=>void navigator.share({title,text}).catch(e=>{if(e.name!=='AbortError')fail(e)})}>Compartir</Button>}</div>
}
export class Boundary extends Component<Children&{fallback?:ReactNode},{error:boolean}>{
  state={error:false}
  static getDerivedStateFromError(){return {error:true}}
  render(){return this.state.error?this.props.fallback??<Empty title="No se pudo mostrar esta vista" hint="Tus datos guardados se conservan. Vuelve a cargar la página para continuar."><Button onClick={()=>location.reload()} icon={RefreshCw}>Recargar</Button></Empty>:this.props.children}
}
export function DialogStack(){
  const {panels}=useApp()
  // Cada nivel mantiene su fondo y su origen de foco al sustituir el contenido.
  return <>{panels.map((p,i)=><DialogLayer key={i} panel={p} depth={i}/>)}</>
}
type DialogPanel=ReturnType<typeof getState>['panels'][number]
function DialogLayer({panel:p,depth:i}:{panel:DialogPanel;depth:number}){
  const origin=useRef(p.returnFocus)
  const restoreFocus=(e:Event)=>{
    e.preventDefault()
    const previous=origin.current
    if(!previous?.isConnected||previous.closest('[inert]')||getState().panels.length!==i)return
    if(document.activeElement===document.body||document.activeElement?.closest('.dialog'))previous.focus({preventScroll:true})
  }
  return <Dialog.Root open onOpenChange={v=>{if(!v&&getState().panels.at(-1)?.id===p.id)closeDialog()}}>
    <Dialog.Portal><Dialog.Overlay className={'scrim'+(i?' stacked':'')}/>
    <DeferredView key={p.id} source={p.content} fallback={<Dialog.Content key="pending" className="dialog-pending" aria-describedby={undefined} onCloseAutoFocus={restoreFocus}>
      <Dialog.Title className="sr-only">{p.title}</Dialog.Title><Loading/>
      <Dialog.Close className="icon-btn" aria-label="Cancelar carga"><X size={18}/></Dialog.Close>
    </Dialog.Content>}>
    <Dialog.Content className={'dialog '+(p.width??'')} aria-describedby={p.description?'desc-'+p.id:undefined}
      onCloseAutoFocus={restoreFocus}
      onOpenAutoFocus={e=>{e.preventDefault();const root=e.target as HTMLElement;const field=root.querySelector<HTMLElement>('[autofocus],[data-focus]');(field??root).focus({preventScroll:true})}}>
      <div className="dialog-head">{i>0&&p.back!==false&&<IconButton label="Volver" icon={ArrowLeft} onClick={()=>closeDialog()}/>}<Dialog.Title>{p.title}</Dialog.Title><Dialog.Close className="icon-btn" aria-label="Cerrar"><X size={20}/></Dialog.Close></div>
      <div className="dialog-body">{p.description&&<Dialog.Description id={'desc-'+p.id}>{p.description}</Dialog.Description>}<Boundary fallback={<Note tone="error">No se pudo mostrar este panel. Puedes cerrarlo y seguir en la pantalla anterior. Si el problema continúa, guarda tus cambios y recarga Flowt.</Note>}>{p.content}</Boundary></div>
    </Dialog.Content></DeferredView></Dialog.Portal>
  </Dialog.Root>
}
export function Toast(){
  const {toast}=useApp()
  if(!toast)return null
  if(toast.moment&&getState().status==='ready'&&!getState().conceal)return <WalletMoment key={toast.id} moment={toast.moment} message={toast.message}/>
  return <div key={toast.id} className={'toast'+(toast.error?' error':'')} role={toast.error?'alert':'status'}>{toast.error?<CircleAlert size={20}/>:<CircleCheck size={20}/>}<span>{toast.message}</span><IconButton label="Ocultar mensaje" icon={X} size={17} onClick={()=>patch({toast:undefined})}/></div>
}
export function AddButton({children,onClick}:{children:ReactNode;onClick:()=>void}){return <Button icon={Plus} variant="primary" onClick={onClick}>{children}</Button>}
