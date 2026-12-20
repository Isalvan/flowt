import {useState} from 'react'
import {closeDialog,commit,useBook} from '../store'
import {Input,Form,Select} from '../ui/kit'
import {StylePicker,WalletSelect} from '../ui/fields'
import {colors} from '../data/catalog'
import {addCategory} from '../domain/activity'
import {uid} from '../domain/common'
import type {Kind,Category} from '../domain/model'
export default function CategoryForm({kind,onSaved}:{kind?:Kind;onSaved?:(id:string)=>void}){
  const [name,setName]=useState(''),[type,setType]=useState<Category['kind']>(kind??'expense'),[icon,setIcon]=useState('ShoppingBag'),[color,setColor]=useState(colors[0]),[wallet,setWallet]=useState('')
  return <Form submit={onSaved?'Crear y aplicar':'Crear categoría'} onSubmit={async()=>{
    const id=uid()
    await commit(b=>addCategory(b,{id,name,kind:type,icon,color,walletId:type==='income'?undefined:wallet||undefined}),'Categoría creada')
    closeDialog();onSaved?.(id)
  }}>
    <Input label="Nombre" data-focus required maxLength={50} placeholder="Ej. Mascotas" value={name} onChange={e=>setName(e.target.value)}/>
    <Select label="Operaciones" value={type} onChange={e=>setType(e.target.value as Category['kind'])}>
      {kind!=='income'&&<option value="expense">Gastos</option>}{kind!=='expense'&&<option value="income">Ingresos</option>}<option value="both">Gastos e ingresos</option>
    </Select>
    {type!=='income'&&<WalletSelect value={wallet} onChange={setWallet} label="Cartera para próximos gastos" blank="Sin asociación" showBalance={false}/>}
    <StylePicker icon={icon} color={color} onIcon={setIcon} onColor={setColor}/>
  </Form>
}
