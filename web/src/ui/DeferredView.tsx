import {isValidElement,lazy,Suspense,useDeferredValue,type ReactNode} from 'react'

const pending=new WeakSet<object>()

export const lazyView:typeof lazy=load=>{
  const View=lazy(async()=>{
    const module=await load()
    pending.delete(View)
    return module
  })
  pending.add(View)
  return View
}

// Solo la primera descarga se prepara en segundo plano. La vista puede entrar
// en cuanto esté lista, sin que Suspense prolongue un indicador de carga breve.
export function DeferredView({children,source=children,fallback}:{source?:ReactNode;children:ReactNode;fallback:ReactNode}){
  const initialLoad=isValidElement(source)&&typeof source.type==='object'&&pending.has(source.type)
  const ready=useDeferredValue(true,!initialLoad)
  return <Suspense fallback={fallback}>{ready?children:fallback}</Suspense>
}
