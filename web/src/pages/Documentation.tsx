import {useState} from 'react'
import {BookOpen, Server, Rocket, SlidersHorizontal} from 'lucide-react'
import {Panel} from '../ui/kit'
import {endpoint} from '../data/service'
import './documentation.css'

function Basics(){
 return <>
 <h2>Cómo leer el resumen</h2>
 <p>El saldo grande representa el dinero que tienes ahora. Pulsa su nombre para consultar una sola cartera. El selector de período cambia los ingresos, gastos, el balance y la actividad de las fechas que elijas.</p>
 <p>En la gráfica puedes mover el dedo o el cursor para ver un saldo concreto. Con el teclado, usa las flechas para recorrer fechas. Pulsa el ojo para ocultar los importes. Bloquea la sesión desde tu perfil si quieres ocultar también tu identidad.</p>
 <h2>¿Qué ocurre al mover dinero?</h2>
 <p>Un gasto se descuenta de una cartera. Los ingresos pueden ir a una sola o repartirse por prioridad. Primero se cubren las cantidades fijas, después los extras de nómina y los porcentajes. El dinero libre pasa al remanente o a la principal.</p>
 <p>Los traspasos entre carteras y las retiradas de efectivo conservan el total. Para registrar una devolución, abre el movimiento y vincula el ingreso con el gasto. En los informes se descuenta el importe compensado.</p>
 <h2>Tickets y cobros compartidos</h2>
 <p>Abre el menú de creación, elige Escanear ticket y revisa comercio, fecha e importes. Si Flowt encuentra un gasto similar, adjunta el ticket para evitar un segundo cargo. Puedes repartir el total entre hasta doce personas, tú incluido.</p>
 <p>En Suscripciones, indica el coste completo y tu parte. La reserva mensual usa tu parte. Programar una baja en Flowt afecta al registro y a la previsión. Para cancelar el servicio debes contactar con el proveedor.</p>
 <h2>Planifica y revisa</h2>
 <p>Bandeja reúne correos y revisiones. Calendario distingue las operaciones registradas de los cobros previstos. Prueba escenarios desde Previsión sin tocar tus carteras. Los supuestos se descartan al salir. En Informes puedes leer resúmenes y exportar el historial filtrado.</p>
 <h2>Prueba sin cuenta</h2>
 <p>La demo usa datos ficticios y conserva tus cambios en este navegador. Para empezar de nuevo, abre Ajustes, elige Cuenta y seguridad y confirma Restablecer demo. Esta acción elimina las modificaciones de la demo. Para conservarlas, elige Salir de la demo.</p>
 </>
}

function Architecture(){
 return <>
 <h2>De la pantalla al registro</h2>
 <p>Flowt usa React y TypeScript. Las páginas consumen el estado compartido de la sesión. Las reglas de reparto, compensación y calendario viven en el dominio, que calcula el dinero en céntimos y usa fechas de calendario locales.</p>
 <ol><li>Al abrir una cuenta, Flowt comprueba el bloqueo y carga los datos de esa identidad.</li>
 <li>Cada operación modifica una versión del libro. Las escrituras se procesan por orden y el servicio comprueba la versión antes de guardarla.</li>
 <li>Si otra sesión ha escrito antes, Flowt recupera el estado actualizado. Revisa los cambios antes de volver a intentarlo.</li>
 <li>Las vistas que requieren el historial completo esperan a que se cargue. Si la petición falla, permiten reintentar.</li></ol>
 <h2>Dos orígenes de datos</h2>
 <p>La demo usa IndexedDB mediante Dexie y sincroniza las pestañas abiertas. La conexión remota usa una sesión del servicio, una API HTTP y eventos del servidor. El servidor debe validar la identidad, los permisos y las operaciones de cada cuenta.</p>
 <h2>Dispositivo y privacidad</h2>
 <p>El PIN y la credencial del dispositivo controlan el acceso a la interfaz. Ocultar importes sustituye las cifras en pantalla. Los archivos que exportas de forma explícita pueden contener importes y detalles de tus movimientos.</p>
 <p>Una aplicación nativa compatible puede proporcionar acceso de Google, notificaciones y recepción de imágenes. En Android también puedes instalar la aplicación web y compartir una imagen hacia Flowt desde el menú del dispositivo si admite esta opción.</p>
 </>
}

function Deployment(){
 return <>
 <h2>Ejecutar en local</h2>
 <p>Con Node.js y npm instalados, abre la carpeta del proyecto y ejecuta estos comandos por orden.</p>
 <pre>{'npm ci\nnpm run dev'}</pre>
 <p>Abre la dirección local que muestra Vite. Con la configuración inicial entrarás en la demostración. Para acceder a la calculadora o probar el acceso sin una cuenta activa, sal de la demo desde el menú de cuenta.</p>
 <h2>Verificar y compilar</h2>
 <pre>{'npm run typecheck\nnpm test\nnpm run build\nnpm run preview'}</pre>
 <p>La carpeta <code>dist</code> contiene la aplicación web estática. Publica su contenido en la raíz de un sitio HTTPS. La navegación usa rutas con almohadilla. Sirve también el manifiesto, los iconos y <code>sw.js</code> desde la misma raíz.</p>
 <p>Comprueba en el entorno de destino el inicio de sesión, la recepción de cambios, la descarga de informes y la recepción de tickets compartidos. El servidor de datos y el contenedor nativo se despliegan por separado.</p>
 </>
}
function Service(){
 return <>
 <h2>Configuración del servicio</h2>
 <p>{endpoint?'Este cliente tiene un servicio remoto configurado.':'Este cliente utiliza el entorno de prueba local.'} Configura las variables antes de compilar. Los valores con prefijo VITE_ llegan al navegador. Mantén las claves privadas en el servidor.</p>
 <dl>
 <dt>VITE_FLOWT_API</dt><dd>URL base de la API. Sin ella, las cuentas de prueba y la demo se guardan en el dispositivo. Para datos reales configura la API y permite las peticiones con credenciales desde el origen de la aplicación.</dd>
 <dt>VITE_FLOWT_CONNECTOR</dt><dd>Dirección del conector para asistentes. Aparece en Ajustes para cuentas reales desbloqueadas cuando se configura el servicio.</dd>
 <dt>VITE_FLOWT_REVIEWS</dt><dd>Usa <code>false</code> para desactivar las revisiones automáticas.</dd>
 </dl>
 <h2>Contrato del cliente</h2>
 <p>El adaptador se encuentra en <code>src/data/service.ts</code>. Gestiona la sesión en <code>/session</code>, la autenticación en <code>/auth</code> y el libro versionado en <code>/book</code>. El historial completo se solicita con <code>?history=all</code>.</p>
 <p>El canal <code>/events</code> avisa de las actualizaciones. El servicio procesa los avisos bancarios y publica los cambios en el libro. Para la lectura de tickets se envía la imagen a <code>/tickets/read</code>. La demo incluye un ticket de ejemplo.</p>
 <p>Las autorizaciones de asistentes se gestionan bajo <code>/connections</code>. La ruta <code>#/autorizar?id=…</code> abre la solicitud. Comprueba la aplicación, la cuenta, el destino y los permisos antes de decidir.</p>
 </>
}
const pages=[
 ['Uso de Flowt',BookOpen,Basics],['Arquitectura',Server,Architecture],['Despliegue',Rocket,Deployment],['Configuración',SlidersHorizontal,Service]
] as const
export default function Documentation(){
 const [tab,select]=useState(0)
 const Section=pages[tab][2]
 return <div className="docs-grid">
  <nav aria-label="Guías de Flowt">{pages.map(([name,Icon],i)=><button type="button" className="nav-item" key={name} onClick={()=>select(i)} aria-current={tab===i?'page':undefined}><Icon size={18}/>{name}</button>)}</nav>
  <Panel className="guide"><article><Section/></article></Panel>
 </div>
}
