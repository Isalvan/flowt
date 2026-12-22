import {ArrowRightLeft} from 'lucide-react'
import {useBook} from '../store'
import {Mark,ServiceMark} from './icons'
import type {Movement} from '../domain/model'

export function MovementIcon({movement:m,size=40}:{movement:Movement;size?:number}){
  const b=useBook()
  const c=b.categories.find(c=>c.id===m.categoryId)
  return m.internal?<Mark size={size} icon={ArrowRightLeft} color="#7c8f9e" round/>:<ServiceMark size={size} name={m.concept} icon={c?.icon??'Tag'} color={c?.color}/>
}
