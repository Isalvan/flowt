import {useEffect,useLayoutEffect,useMemo,useState} from 'react'
import {EyeOff,ArrowDownToLine,ArrowLeftRight,ArrowRightLeft,Bell,CalendarDays,ChartPie,ChartSpline,Check,ChevronDown,ChevronsUpDown,CircleHelp,FileChartColumn,FlaskConical,Inbox,Keyboard,Landmark,LayoutGrid,LockKeyhole,LogOut,Menu,Moon,PanelLeftClose,PanelLeftOpen,Plus,ReceiptText,RefreshCw,Repeat2,ScanLine,Search,Settings2,Sun,Wallet,WalletCards,X,Zap,type LucideIcon} from 'lucide-react'
import {boot,closeDialog,fail,getState,go,lock,logout,openDialog,patch,refresh,titles,toggleTheme,useApp,useBook,useHistory,type Page} from './store'
import {Brand,Mark} from './ui/icons'
import {Badge,Boundary,Button,DialogStack,Dropdown,Empty,IconButton,Loading,Note,Row,SearchBox,Toast,confirmDialog} from './ui/kit'
import {createMovement,editWallet,openHistory,scanTicket,simulate,transferFunds,viewMovement,viewWallet,editSubscription,viewSubscription} from './actions'
import {active,norm,recentFirst,today} from './domain/common'
import {reviewCount} from './domain/reviews'
import {priceAlerts} from './domain/planning'
import {money,relative} from './ui/format'
import {device,isOnlineAccount} from './data/service'
import {aetherEnabled} from './data/aether/service'
import Overview from './pages/Overview'
import {PublicArea,LockScreen} from './pages/Access'
import './styles/layout.css'
import {DeferredView,lazyView} from './ui/DeferredView'
import {applyTheme} from './ui/tide'

const pages={
  resumen:Overview,movimientos:lazyView(()=>import('./pages/Movements')),carteras:lazyView(()=>import('./pages/Wallets')),
  suscripciones:lazyView(()=>import('./pages/Subscriptions')),calendario:lazyView(()=>import('./pages/Calendar')),bancos:lazyView(()=>import('./pages/Banks')),
  analisis:lazyView(()=>import('./pages/Analysis')),prevision:lazyView(()=>import('./pages/Forecast')),informes:lazyView(()=>import('./pages/Reports')),
  bandeja:lazyView(()=>import('./pages/Inbox')),ajustes:lazyView(()=>import('./pages/Settings')),autorizar:lazyView(()=>import('./pages/Consent')),
  documentacion:PublicArea,calculadora:PublicArea,acceso:PublicArea
}
const sectionOne:Page[]=['resumen','movimientos','carteras','suscripciones','bancos']
const sectionTwo:Page[]=['calendario','analisis','prevision','informes']
const icons:Record<Page,LucideIcon>={resumen:LayoutGrid,movimientos:ArrowLeftRight,carteras:Wallet,suscripciones:Repeat2,bancos:Landmark,calendario:CalendarDays,analisis:ChartPie,prevision:ChartSpline,informes:FileChartColumn,bandeja:Inbox,ajustes:Settings2,acceso:LockKeyhole,autorizar:LockKeyhole,documentacion:CircleHelp,calculadora:Zap}
const links:Page[]=[...sectionOne,...sectionTwo,'bandeja','ajustes']
const shortcuts:[string,string,()=>void][]=[
  ['M','Nuevo movimiento',()=>createMovement()],['N','Nueva cartera',()=>editWallet()],['T','Traspasar dinero',()=>transferFunds()],
  ['D','Cambiar tema',toggleTheme],['H','Historial completo',openHistory],['P','Bloquear o desbloquear',()=>lock()],['?','Atajos de teclado',showKeys]
]
function showKeys(){
  openDialog('Atajos de teclado',<div className="list">{shortcuts.map(([key,label])=><Row key={key} title={label} tail={<kbd>{key}</kbd>}/>)}<Row title="Buscar en Flowt" tail={<kbd>Ctrl / ⌘ K</kbd>}/></div>,{width:'narrow'})
}
function useShortcuts(){
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||e.repeat||e.isComposing||e.altKey)return
      const {status,panels,verification}=getState()
      if(!['locked','ready'].includes(status)||verification||document.querySelector('[role=menu][data-state=open]'))return
      if(e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable=true],[role=textbox]'))return
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){
        e.preventDefault()
        if(status==='locked')lock(showSearch)
        else showSearch()
        return
      }
      if(e.metaKey||e.ctrlKey)return
      const action=shortcuts.find(a=>a[0]===e.key.toUpperCase())
      if(!action)return
      if(panels.length&&action[0]!=='P')return
      e.preventDefault()
      if(status==='locked')lock(action[0]==='P'?undefined:action[2])
      else action[2]()
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
}
function showSearch(){openDialog('Buscar en Flowt',<QuickSearch/>,{width:'wide'})}
function QuickSearch(){
  const [q,setQ]=useState('')
  const b=useBook()
  useHistory(!!q)
  const match=(s:string)=>norm(s).includes(norm(q))
  const results=[
    ...shortcuts.filter(a=>a[0]!=='P').map(([key,title,action])=>({title,action,key,icon:key==='M'?Plus:key==='T'?ArrowRightLeft:key==='N'?Wallet:Keyboard})),
    ...links.map(page=>({title:titles[page],action:()=>go(page),key:'',icon:icons[page]}))
  ].filter(x=>match(x.title))
  const wallets=q?active(b).filter(w=>match(w.name)):[]
  const subs=q?b.subscriptions.filter(s=>match(s.name)):[]
  const movements=q?b.movements.filter(m=>match(m.concept)||match(money(m.amount))).sort(recentFirst).slice(0,12):[]
  const all=[...results.map(r=>r.action),...wallets.map(w=>()=>viewWallet(w)),...subs.map(s=>()=>viewSubscription(s)),...movements.map(m=>()=>viewMovement(m))]
  const pick=(fn:()=>void)=>{closeDialog(true);fn()}
  return <div className="flow" onKeyDown={e=>{if(e.key==='Enter'&&e.target instanceof HTMLInputElement&&all[0])pick(all[0])}}>
    <SearchBox value={q} onChange={setQ} placeholder="Buscar en Flowt" autoFocus/>
    <div className="list">{results.map(r=><Row key={r.title} icon={<r.icon size={18}/>} title={r.title} tail={r.key&&<kbd>{r.key}</kbd>} onClick={()=>pick(r.action)}/>)}
    {wallets.map(w=><Row key={w.id} title={w.name} description="Cartera" icon={<Mark icon={w.icon} color={w.color}/>} onClick={()=>pick(()=>viewWallet(w))}/>)}
    {subs.map(s=><Row key={s.id} title={s.name} description="Suscripción" icon={<Repeat2 size={18}/>} onClick={()=>pick(()=>viewSubscription(s))}/>)}
    {movements.map(m=><Row key={m.id} title={m.concept} description={relative(m.date)} tail={<span className="money">{money(m.amount)}</span>} onClick={()=>pick(()=>viewMovement(m))}/>)}</div>
    {!all.length&&<Empty title="Sin coincidencias" hint="Prueba con otro concepto o importe."/>}
  </div>
}
function accountMenu(){
  const {account:a}=getState()
  const demo=a?.mode==='demo'
  return [
    {label:'Mi cuenta',icon:Settings2,onSelect:()=>go('ajustes')},
    demo&&{label:'Simular operación',icon:FlaskConical,onSelect:simulate},
    {label:'Bloquear Flowt',icon:LockKeyhole,shortcut:'P',onSelect:()=>lock()},
    {label:'Atajos de teclado',icon:Keyboard,shortcut:'?',onSelect:showKeys},
    {label:'Ayuda y documentación',icon:CircleHelp,onSelect:()=>go('documentacion')},
    {label:demo?'Salir de la demo':'Cerrar sesión',icon:LogOut,divider:true,onSelect:()=>{void logout().catch(fail)}}
  ]
}
function Profile({mini=false}:{mini?:boolean}){
  const a=useApp().account!
  return <Dropdown items={accountMenu()} label="Menú de cuenta" className={'profile '+(mini?'mini':'')} align="start">
    <span className="avatar">{a.name.split(' ').map(s=>s[0]).slice(0,2).join('')}</span>
    {!mini&&<><span className="profile-info"><strong>{a.name}</strong><small>{a.mode==='demo'?'Modo demo':isOnlineAccount(a)?a.email:'Cuenta de prueba'}</small></span><ChevronsUpDown size={16}/></>}
  </Dropdown>
}
function NavItem({page:p,count}:{page:Page;count?:number}){
  const current=useApp().page===p,Icon=icons[p]
  return <a className="nav-item" href={'#/'+p} aria-current={current?'page':undefined} title={titles[p]} onClick={e=>{if(!e.metaKey&&!e.ctrlKey){e.preventDefault();go(p)}}}><Icon size={20}/><span>{titles[p]}</span>{count? <b>{count}</b>:null}</a>
}
function Sidebar({collapsed,setCollapsed,count}:{collapsed:boolean;setCollapsed:(v:boolean)=>void;count:number}){
  return <aside className="sidebar">
    <div className="brand-line"><a href="#/resumen" aria-label="Flowt, ir al resumen"><Brand/></a>
    <IconButton icon={collapsed?PanelLeftOpen:PanelLeftClose} size={17} label={collapsed?'Expandir barra lateral':'Contraer barra lateral'} onClick={()=>setCollapsed(!collapsed)}/></div>
    <nav aria-label="Navegación principal" className="side-nav">
      <div>{sectionOne.map(p=><NavItem key={p} page={p}/>)}</div>
      <div><h2>Planificación</h2>{sectionTwo.map(p=><NavItem key={p} page={p}/>)}</div>

    </nav>
    <div className="side-foot">
      <NavItem page="bandeja" count={count}/>
      <NavItem page="ajustes"/>
      <div className="user-slot"><Profile/></div>
    </div>
  </aside>
}
function newOptions(){
  return [
    {label:'Nuevo movimiento',icon:Plus,shortcut:'M',onSelect:()=>createMovement()},
    {label:'Escanear ticket',icon:ScanLine,onSelect:()=>scanTicket()},
    {label:'Retirar efectivo',icon:ArrowDownToLine,onSelect:()=>createMovement({withdrawal:true})},
    {label:'Traspasar dinero',icon:ArrowRightLeft,onSelect:()=>transferFunds(),shortcut:'T'},
    {label:'Nueva cartera',icon:Wallet,shortcut:'N',onSelect:()=>editWallet()},
    {label:'Nueva suscripción',icon:Repeat2,onSelect:()=>editSubscription()},
    ...(getState().account?.mode==='demo'?[{label:'Simular operación',icon:FlaskConical,onSelect:simulate,divider:true}]:[])
  ]
}
function mobileMenu(){
  openDialog('Más opciones',<div className="mobile-menu">
    {links.filter(p=>!['resumen','movimientos','carteras'].includes(p)).map(p=><NavItem page={p} key={p}/>)}
  </div>)
}
function BottomNav(){
  const {page}=useApp()
  return <nav className="bottom-nav" aria-label="Secciones">
    <NavItem page="resumen"/><NavItem page="movimientos"/>
    <Dropdown label="Añadir" items={newOptions()} align="center" className="quick-add"><Plus size={27}/></Dropdown>
    <NavItem page="carteras"/>
    <button className="nav-item" aria-current={!['resumen','movimientos','carteras'].includes(page)?'page':undefined} onClick={mobileMenu}><Menu size={21}/><span>Más</span></button>
  </nav>
}
function showNotifications(){
  const b=getState().data!.book
  const mails=b.mail.filter(m=>m.status==='pending').length
  const count=reviewCount(b),prices=priceAlerts(b)
  const issues=b.revisions.filter(r=>r.issue&&!r.answer).length
  openDialog('Notificaciones',<div className="list">
    {mails>0&&<Row title="Correos bancarios" description="Confirma los datos antes de guardar." icon={<Mark icon={Inbox}/>} tail={<Badge tone="info">{mails}</Badge>} onClick={()=>go('bandeja',{tab:'correos'})}/>}
    {count>0&&<Row title="Movimientos por revisar" description="Categorías, devoluciones y duplicados" icon={<Mark icon={ArrowRightLeft} color="#e48040"/>} tail={<Badge tone="warn">{count}</Badge>} onClick={()=>go('bandeja',{tab:'revisar'})}/>}
    {prices.map(p=><Row key={p.sub.id} icon={<Mark icon={Repeat2} color="#9674d8"/>} title={p.sub.name+' ha subido de precio'} description={'La cuota cambia de '+money(p.sub.amount)+' a '+money(p.movement.amount)} onClick={()=>go('suscripciones',{tab:'avisos'})} arrow/>)}
    {issues>0&&<Row title="Preguntas pendientes" icon={<Mark icon={CircleHelp} color="#487ccc"/>} tail={<Badge>{issues}</Badge>} onClick={()=>go('bandeja',{tab:'automaticas'})}/>}
    {mails+prices.length+count+issues===0&&<Empty title="Estás al día" icon={Check} hint="Aquí verás tus próximos avisos."/>}
  </div>)
}
function Header({hasNotices}:{hasNotices:boolean}){
  const {theme,page,conceal}=useApp()
  return <header className="app-header">
    <div className="page-title"><h1>{titles[page]}</h1><div id="header-context"/></div>
    <div className="mobile-brand"><a href="#/resumen" aria-label="Flowt"><Brand/></a></div>
    <div className="header-controls">
      {conceal&&page!=='resumen'&&<IconButton icon={EyeOff} label="Mostrar importes" onClick={()=>patch({conceal:false})}/>}
      <IconButton icon={Search} label="Buscar en Flowt (Ctrl+K)" onClick={showSearch} size={20}/>
      <button type="button" className="theme-switch icon-btn" aria-label={theme==='light'?'Modo oscuro':'Modo claro'} title={theme==='light'?'Modo oscuro (D)':'Modo claro (D)'} onClick={toggleTheme}><Sun size={21}/><Moon size={20}/></button>
      <IconButton label="Notificaciones" onClick={showNotifications}><Bell size={20}/>{hasNotices&&<i className="notification-dot"/>}</IconButton>
      <span className="head-profile"><Profile mini/></span>
      <div className="header-create"><Button icon={Plus} variant="primary" onClick={()=>createMovement()}>Nuevo movimiento</Button><Dropdown items={newOptions().slice(1)} label="Más acciones" className="create-drop"><ChevronDown size={16}/></Dropdown></div>
    </div>
  </header>
}
function Workspace(){
  const {page,query,syncError,conceal,account}=useApp(),book=useBook()
  const readOnly=aetherEnabled&&!!account&&isOnlineAccount(account)
  const [collapsed,setCollapsed]=useState(()=>localStorage.getItem('flowt.nav')==='compact')
  const mailCount=book.mail.filter(m=>m.status==='pending').length
  const notices=useMemo(()=>!!(mailCount||book.revisions.some(r=>r.issue&&!r.answer)||priceAlerts(book).length||reviewCount(book)),[book,mailCount])
  const PageComponent=pages[page]
  const view=<PageComponent key={['movimientos','analisis','autorizar'].includes(page)?query.toString():page}/>
  const standalone=page==='autorizar'
  useHistory()
  return <div className={'workspace'+(collapsed?' collapsed':'')+(conceal?' conceal':'')+(standalone?' solo':'')}>
    <a className="skip" href="#content" onClick={e=>{e.preventDefault();document.getElementById('content')?.focus()}}>Saltar al contenido</a>
    {!standalone&&<Sidebar count={mailCount} collapsed={collapsed} setCollapsed={v=>{localStorage.setItem('flowt.nav',v?'compact':'full');setCollapsed(v)}}/>}
    <div className="workspace-body">
      {!standalone&&<Header hasNotices={notices}/>}
      <main id="content" tabIndex={-1}>
        {!standalone&&<div className="mobile-title"><h1>{titles[page]}</h1><div id="mobile-context"/></div>}
        {readOnly&&<Note tone="neutral">Conectado a tus datos reales en modo consulta. Los cambios todavía se hacen desde la app actual o el asistente.</Note>}
        {syncError&&<Note tone="error" action={<Button onClick={()=>void refresh()} size="sm">Reintentar</Button>}>{syncError}</Note>}
        <Boundary key={page}><DeferredView source={view} fallback={<div className="page-pending"><Loading/></div>}><div className="view">{view}</div></DeferredView></Boundary>
      </main>
    </div>
    {!standalone&&<BottomNav/>}
  </div>
}
export function App(){
  const {status,theme,page,account,error,conceal,panels,query}=useApp()
  useShortcuts()
  useLayoutEffect(()=>{
    applyTheme(theme,[status,page,account?.id,conceal,query.toString()].join('|'),status==='ready'&&!panels.length)
    document.querySelector('meta[name=theme-color]')?.setAttribute('content',theme==='dark'?'#090f1d':'#f4f7fc')
    document.title='Flowt · '+(status==='locked'?'Bloqueado':status==='public'&&!['calculadora','documentacion'].includes(page)?'Acceso':titles[page])
  },[theme,status,page,account?.id,conceal,panels.length,query])
  useEffect(()=>{
    if(status!=='ready')return
    let cancelled=false
    device.shared().then(file=>{
      if(!cancelled&&file){scanTicket(file);void device.clearShare()}
    }).catch(fail)
    return ()=>{cancelled=true}
  },[status,account?.id])
  return <Boundary>
    {status==='loading'?<div className="splash"><Brand/><Loading label="Preparando Flowt…"/></div>:
     status==='error'?<div className="splash"><Brand/><Empty title="No se ha podido abrir Flowt" hint={error}><Button variant="primary" icon={RefreshCw} onClick={()=>void boot()}>Reintentar</Button></Empty></div>:
     status==='locked'?<LockScreen/>:
     status==='public'?<PublicArea/>:<Workspace key={account?.id}/>}
    {status!=='locked'&&<DialogStack/>}<Toast/>
  </Boundary>
}
