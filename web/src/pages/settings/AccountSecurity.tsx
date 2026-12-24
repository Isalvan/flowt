import {useEffect,useState} from 'react'
import {ArrowRightLeft,Bell,BookOpen,Clock3,Eye,EyeOff,Fingerprint,KeyRound,Keyboard,LockKeyhole,LogOut,Plus,ShieldCheck,Trash2,Undo2,Wallet,type LucideIcon} from 'lucide-react'
import {createMovement,editWallet,openHistory,transferFunds} from '../../actions'
import {configureDevice,hasServerPin,setPin,supportsDevice} from '../../data/security'
import {isOnlineAccount} from '../../data/service'
import {ensure} from '../../domain/common'
import type {Account} from '../../domain/model'
import {closeDialog,commit,getState,go,lock,logout,notify,openDialog,patch,protect,resetDemo,useAccount,useApp,useBook} from '../../store'
import {Mark} from '../../ui/icons'
import {Badge,Button,Field,Form,IconButton,Note,Panel,Row,Switch,confirmDialog,useTask} from '../../ui/kit'

function PinInput({label,value,onChange,autoFocus=false,id}:{label:string;value:string;onChange:(v:string)=>void;autoFocus?:boolean;id:string}){
  const [show,setShow]=useState(false)
  return <Field label={label} htmlFor={id}>
    <div className="settings-pin-field">
      <input
        id={id}
        data-focus={autoFocus||undefined}
        type={show?'text':'password'}
        inputMode="numeric"
        autoComplete="new-password"
        pattern="\d{4}"
        maxLength={4}
        required
        placeholder="····"
        value={value}
        onChange={e=>onChange(e.target.value.replace(/\D/g,'').slice(0,4))}
      />
      <IconButton icon={show?EyeOff:Eye} label={show?'Ocultar PIN':'Mostrar PIN'} onClick={()=>setShow(!show)}/>
    </div>
  </Field>
}

function PinForm({mode,account,hadCredential}:{mode:'create'|'change';account:Account;hadCredential:boolean}){
  const [pin,setPinValue]=useState('')
  const [confirm,setConfirm]=useState('')
  const ready=pin.length===4&&confirm.length===4
  const server=hasServerPin(account)
  return <Form
    submit={mode==='create'?'Guardar PIN':'Actualizar PIN'}
    disabled={!ready}
    onSubmit={async()=>{
      ensure(/^\d{4}$/.test(pin),'El PIN debe tener cuatro cifras.')
      ensure(pin===confirm,'Los dos PIN no coinciden.')
      const next=await setPin(account,pin)
      patch({security:next})
      closeDialog()
      notify(mode==='create'?'PIN de cuatro cifras configurado':'PIN actualizado')
    }}
  >
    <p className="body-copy">
      {mode==='create'
        ?'Este PIN protegerá tus datos al abrir Flowt'+(server?'':' en este dispositivo')+' y antes de realizar cambios de seguridad.'
        :'Introduce y confirma un nuevo PIN de cuatro cifras'+(server?'.':' para este dispositivo.')}
    </p>
    {mode==='change'&&hadCredential&&!server&&(
      <Note tone="warn">Al cambiar el PIN se desactivará la credencial del dispositivo. Podrás volver a activarla después.</Note>
    )}
    <div className="grid-2">
      <PinInput id="settings-pin-1" label={mode==='create'?'PIN de cuatro cifras':'Nuevo PIN'} value={pin} onChange={setPinValue} autoFocus/>
      <PinInput id="settings-pin-2" label="Confirmar PIN" value={confirm} onChange={setConfirm}/>
    </div>
    {confirm.length===4&&pin.length===4&&pin!==confirm&&<Note tone="error">Los dos PIN no coinciden.</Note>}
  </Form>
}

const canRecover=(a:Account)=>a.mode==='google'||!!a.google

const shortcutList:[string,string,(()=>void)|undefined,LucideIcon][]=[
  ['N','Crear una cartera',()=>editWallet(),Wallet],
  ['M','Registrar un movimiento',()=>createMovement(),Plus],
  ['T','Traspasar dinero entre carteras',()=>transferFunds(),ArrowRightLeft],
  ['H','Consultar el historial completo',openHistory,Clock3],
  ['P','Bloquear o desbloquear Flowt',()=>lock(),LockKeyhole],
  ['?','Mostrar los atajos de teclado',undefined,Keyboard],
  ['Ctrl / ⌘ K','Buscar en Flowt',undefined,Keyboard]
]

export function AccountSecurityTab(){
  const account=useAccount()
  const book=useBook()
  const {security,conceal}=useApp()
  const [deviceSupported,setDeviceSupported]=useState<boolean|null>(null)
  const deviceTask=useTask()
  const notifTask=useTask()
  const exitTask=useTask()

  useEffect(()=>{
    let active=true
    void supportsDevice().then(ok=>{if(active)setDeviceSupported(ok)})
    return ()=>{active=false}
  },[])

  const online=isOnlineAccount(account)
  const demo=account.mode==='demo'
  const hasPin=!!security?.digest
  const serverPin=hasServerPin(account)
  const hasCredential=!!security?.credential
  const native=typeof window!=='undefined'&&!!window.FlowtNative
  const canNotify=native&&online
  const initials=account.name.split(/\s+/).map(s=>s[0]).filter(Boolean).slice(0,2).join('').toUpperCase()||'FL'

  const accountBadge=demo
    ?<Badge tone="warn">Modo demo</Badge>
    :online
      ?<Badge tone="info">{account.mode==='google'?'Cuenta de Google':'Usuario y contraseña'}</Badge>
      :<Badge>Cuenta local de prueba</Badge>

  const openPinDialog=(mode:'create'|'change')=>{
    openDialog(mode==='create'?'Configurar PIN':'Cambiar PIN',<PinForm mode={mode} account={account} hadCredential={hasCredential}/>,{width:'narrow'})
  }

  const handleChangePin=()=>protect(()=>openPinDialog('change'),true)

  const handleRemovePin=()=>protect(()=>{
    confirmDialog(
      '¿Eliminar el PIN?',
      <>
        <p>{serverPin?'La próxima vez que abras Flowt te pedirá crear uno nuevo para ver tus datos.':'Flowt dejará de pedir un PIN en este dispositivo.'}</p>
        {hasCredential&&<p>También se desactivará el desbloqueo mediante la credencial del dispositivo.</p>}
      </>,
      async()=>{
        const next=await setPin(account)
        patch({security:next})
        notify('PIN eliminado')
      },
      'Eliminar PIN'
    )
  },true)

  const handleDeviceToggle=(enable:boolean)=>{
    if(!security?.digest)return
    if(enable){
      void deviceTask.run(async()=>{
        try{
          const updated=await configureDevice(security,true)
          patch({security:updated})
          notify('Credencial del dispositivo activada')
        }catch(e){
          if(e instanceof DOMException&&e.name==='NotAllowedError'){
            throw new Error('Se ha cancelado la verificación del dispositivo.')
          }
          throw e
        }
      })
      return
    }
    protect(()=>{
      void deviceTask.run(async()=>{
        const current=getState().security
        if(!current?.digest)return
        const updated=await configureDevice(current,false)
        patch({security:updated})
        notify('Credencial del dispositivo desactivada')
      })
    })
  }

  const handleNotifications=(enable:boolean)=>{
    if(!canNotify||!window.FlowtNative)return
    void notifTask.run(async()=>{
      if(enable){
        await window.FlowtNative!.registerNotifications()
        await commit(b=>{b.settings.notifications=true},'Notificaciones activadas en este dispositivo')
      }else{
        await window.FlowtNative!.unregisterNotifications()
        await commit(b=>{b.settings.notifications=false},'Notificaciones desactivadas en este dispositivo')
      }
    })
  }

  const handleResetDemo=()=>{
    confirmDialog(
      '¿Restablecer la demo?',
      'Se restaurarán los movimientos, carteras y preferencias de ejemplo de este dispositivo. Tus cuentas reales no se ven afectadas.',
      ()=>resetDemo(),
      'Restablecer demo'
    )
  }

  const handleLogout=()=>void exitTask.run(()=>logout())

  const deviceHint=deviceSupported===null
    ?'Comprobando compatibilidad de este dispositivo…'
    :!deviceSupported
      ?'Este navegador o dispositivo no ofrece verificación biométrica ni credencial de plataforma.'
      :!hasPin
        ?'Crea primero un PIN de cuatro cifras para activar este método.'
        :hasCredential
          ?'Activado en este dispositivo. Si falla la verificación, podrás usar tu PIN.'
          :'Usa huella, rostro o la credencial del dispositivo para desbloquear. Si falla, podrás usar tu PIN.'

  const notifHint=demo
    ?'Las notificaciones de movimientos no están disponibles en el modo demo.'
    :!native
      ?'Solo se pueden autorizar desde la aplicación nativa de Flowt. En la web puedes revisar tus avisos en la campana superior o en la Bandeja.'
      :!online
        ?'Requiere un servicio de Flowt configurado para registrar este dispositivo.'
        :'Recibe avisos en este dispositivo cuando lleguen nuevos movimientos. Al cerrar sesión, el dispositivo se desvinculará automáticamente.'

  return <div className="settings-grid">
    <Panel title="Cuenta en uso" action={accountBadge}>
      <div className="flow">
        <div className="settings-identity">
          <span className="settings-avatar" aria-hidden="true">{initials}</span>
          <div className="settings-identity-copy">
            <strong>{account.name}</strong>
            <small>{account.email}</small>
          </div>
        </div>
        <p className="small muted">
          {demo
            ?'Los datos de la demo se guardan únicamente en este dispositivo y están separados de cualquier cuenta real.'
            :'Tus movimientos, carteras y preferencias se conservan de forma independiente para esta cuenta.'}
        </p>
        <div className="list">
          <Row
            icon={<Mark icon={LockKeyhole} color="var(--accent)" size={36}/>}
            title="Bloquear Flowt"
            description="Oculta los importes y la identidad sin cerrar la sesión."
            tail={<kbd>P</kbd>}
            onClick={()=>lock()}
          />
          <Row
            icon={<Mark icon={BookOpen} color="var(--blue)" size={36}/>}
            title="Documentación y ayuda"
            description="Consulta el funcionamiento, la arquitectura y la configuración de Flowt."
            arrow
            onClick={()=>go('documentacion')}
          />
        </div>
        {exitTask.alert}
        <div className="settings-actions">
          {demo&&<Button variant="secondary" icon={Undo2} onClick={handleResetDemo}>Restablecer demo</Button>}
          <Button variant="danger-soft" icon={LogOut} loading={exitTask.loading} onClick={handleLogout}>
            {demo?'Salir de la demo':'Cerrar sesión'}
          </Button>
        </div>
      </div>
    </Panel>

    <Panel
      title="Seguridad y bloqueo"
      action={<Badge tone={hasPin?'info':''}>{hasPin?'Protegida con PIN':'Sin PIN'}</Badge>}
    >
      <div className="flow">
        <div className="list">
          <Row
            icon={<Mark icon={KeyRound} color="var(--accent)" size={36}/>}
            title="PIN de cuatro cifras"
            description={hasPin
              ?'Protege el acceso al abrir Flowt y las acciones sensibles. '+(serverPin?'Tras cinco intentos fallidos se bloquea unos minutos.':'Tras intentos fallidos se aplican esperas crecientes de hasta 30 s.')
              :'Añade un PIN de cuatro cifras para bloquear el acceso en este dispositivo.'}
            tail={hasPin
              ?<div className="inline wrap">
                <Button size="sm" onClick={handleChangePin}>Cambiar</Button>
                <Button size="sm" variant="danger-soft" icon={Trash2} onClick={handleRemovePin}>Eliminar</Button>
              </div>
              :<Button size="sm" variant="primary" onClick={()=>openPinDialog('create')}>Crear PIN</Button>}
          />
          <div className="settings-switch-row">
            <Switch
              checked={hasPin&&hasCredential}
              disabled={!hasPin||!deviceSupported||deviceTask.loading}
              onChange={handleDeviceToggle}
              label={<span className="inline"><Fingerprint size={16} className="accent"/>Desbloqueo con credencial del dispositivo</span>}
              hint={deviceHint}
            />
          </div>
          <div className="settings-switch-row">
            <Switch
              checked={conceal}
              onChange={v=>patch({conceal:v})}
              label={<span className="inline"><ShieldCheck size={16} className="accent"/>Ocultar importes en pantalla</span>}
              hint="Enmascara saldos y cantidades mientras navegas sin bloquear la sesión."
            />
          </div>
        </div>
        {deviceTask.alert}
        <Note tone="neutral">
          {canRecover(account)
            ?'Si olvidas el PIN, podrás recuperar el acceso desde la pantalla de bloqueo verificando de nuevo esta misma cuenta de Google.'
            :demo
              ?'Si olvidas el PIN en la demo, puedes salir o restablecer los datos de ejemplo en este dispositivo.'
              :'La recuperación de PIN con Google solo está disponible para cuentas de Google. Si olvidas el PIN, cierra sesión y vuelve a entrar.'}
        </Note>
      </div>
    </Panel>

    <Panel
      title="Notificaciones"
      action={<Badge tone={canNotify&&book.settings.notifications?'info':''}>{canNotify?(book.settings.notifications?'Activadas':'Desactivadas'):'No disponible aquí'}</Badge>}
    >
      <div className="flow">
        <Switch
          checked={canNotify&&!!book.settings.notifications}
          disabled={!canNotify||notifTask.loading}
          onChange={handleNotifications}
          label={<span className="inline"><Bell size={16} className="accent"/>Avisos de movimientos en la aplicación nativa</span>}
          hint={notifHint}
        />
        {notifTask.alert}
      </div>
    </Panel>

    <Panel
      title="Atajos de teclado"
      subtitle="Se desactivan automáticamente mientras escribes en un campo de texto."
    >
      <div className="list">
        {shortcutList.map(([key,label,action,Icon])=>
          <Row
            key={key}
            icon={<Mark icon={Icon} color="var(--accent)" size={32}/>}
            title={label}
            tail={<kbd>{key}</kbd>}
            onClick={action}
          />
        )}
      </div>
    </Panel>
  </div>
}
