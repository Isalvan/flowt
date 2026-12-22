import type {CSSProperties,ReactNode} from 'react'
import {bankIdentity} from '../data/bankIdentity'
import './bankWord.css'

// Adaptaciones vectoriales y tipográficas propias para el catálogo local.
function BBVA(){
  const b='M0 5H10.6C19 5 19.2 13.1 15.2 15.45C20.8 17.7 19 27 11.4 27H0ZM4.45 9.02V13.8H10.1C13.75 13.8 13.75 9.02 10.1 9.02ZM4.45 17.7V22.94H10.94C14.87 22.94 14.87 17.7 10.94 17.7Z'
  return <svg viewBox="0 0 94 32" className="bbva-word" fill="currentColor" aria-hidden="true">
    <g fillRule="evenodd"><path d={b}/><path d={b} transform="translate(21 0)"/></g>
    <path d="M39 5H44.2L52.8 21.3L61.3 5H66.5L53.3 30.7Q52.8 31.7 52.3 30.7ZM65 27H59.75L73.1 1.25Q73.62 .25 74.12 1.25L87.5 27H82.2L73.6 10.7Z"/>
  </svg>
}
function Sign({children,viewBox='0 0 40 40',className=''}:{children:ReactNode;viewBox?:string;className?:string}){
  return <svg aria-hidden="true" viewBox={viewBox} className={'bank-sign '+className} fill="currentColor">{children}</svg>
}
function Emblem({identity:k}:{identity:string}){
  switch(k){
    case 'caixa':return <Sign>
      <path d="M4.6 6.8Q6.3 6.7 12.6 9.8L20 12.7L24.7 4.7Q29-1 27.1 6L25 13L36 10.8Q40.6 10.6 35.8 13.6L25 18L31.7 25.2Q36.6 31 30 27.5L21.3 21.6L12 36Q8.4 40 10.7 32.4L16.3 21.2L6.5 20.1Q1.5 19.3 6.8 17.6L15.4 15.2Z" fill="#28c5f6"/>
      <circle cx="7" cy="27.5" r="4.3" fill="#fb553e"/><circle cx="32.5" cy="32.5" r="2.85" fill="#ffd151"/>
    </Sign>
    case 'santander':case 'santanderconsumer':return <Sign><path d="M12.5 20.5C-3 23.8 -1.5 34 15.5 36.1C30.7 38 43.8 29.7 34.6 23.1Q32 21.3 27.4 20.6C27.6 24.9 25.4 27 23.3 28.1C25.9 23.7 20.2 20.3 18.1 15C16.2 10.4 18.9 6.5 20.5 4C19.9 8.5 24.9 12.6 27.1 18.2Q28.9 21 27.4 22.8C34.5 16.8 23.3 10.4 22.9 1.8C14.8 8.4 23.1 15.5 23.45 20.65Q22.2 18.1 19.3 14.6C17.9 12.6 16.1 10.5 16.4 7.3C8.6 16 22.9 22.1 20 29.8C19.6 25.4 13 21.1 13.1 15.3Q11.4 18 12.5 20.5Z"/></Sign>
    case 'ing':return <Sign viewBox="0 0 54 34" className="lion">
      <path d="M6 4L4 0L9 2L12 0L16 2L21 0L19 4ZM5 7L13 5L18 6L22 12L19 17L21 22L17 24L16 19L13 21L11 18L9 22L6 19L5 16L1 14L3 10Z"/>
      <path d="M22 14Q26 12 33 14Q41 16 42 13L42 11Q46 18 40 21Q37 24 40 27L48 28L51 32H41L34 29L32 23L25 23L20 29L19 33H10L11 30L15 29L19 24L23 22Z"/>
      <path d="M37 20Q51 17 45 9Q42 2 50 4L52 7L48 6Q46 6 48 10Q54 20 41 22L43 25L50 26L53 30L50 31L47 28L40 27L37 24ZM11 21L8 27L1 28L0 32H11L15 23Z"/>
      <path d="M7 10L11 11L7 12L6 16L4 12Z" fill="var(--card-start)"/>
    </Sign>
    case 'sabadell':return <Sign><rect x="3" y="3" width="34" height="34" stroke="currentColor" strokeWidth="2" fill="none"/><path d="M29 12C21 6 11 9 11 15C11 23 25 19 25 25C25 28 18 29 12 24L10 28C16 33 29 33 29 25C29 16 15 20 15 15C15 12 22 12 27 16Z"/></Sign>
    case 'openbank':return <Sign><g stroke="currentColor" fill="none" strokeWidth="4.5"><circle cx="14" cy="20" r="11"/><circle cx="26" cy="20" r="11"/></g></Sign>
    case 'unicaja':return <Sign>{[0,1,2,3,4,5,6].map(i=><path key={i} d="M20 20Q21 3 35 13Q23 10 20 24Z" transform={'rotate('+(i*360/7-40)+' 20 20)'}/>)}<circle cx="20" cy="20" r="4" fill="#b3d868"/></Sign>
    case 'myinvestor':return <Sign><path d="M4 35V12L14 3L22 11L31 2L37 8L22 23L14 15L12 17V35Z" fill="#32d2c7"/><path d="M18 35L35 18V35Z"/></Sign>
    case 'trade':return <Sign><path d="M5 5H21V10H10V19H5ZM21 21H26V30H35V35H21ZM31 5H35V19H30V10H21V5ZM5 19H10V30H21V35H5Z"/></Sign>
    case 'rural':return <Sign><path d="M19 38V10L21 3L23 10V38ZM17 32Q3 30 3 18Q15 19 17 32M25 32Q26 19 37 18Q36 30 25 32M17 22Q5 16 7 6Q17 10 17 22M25 22Q24 10 34 6Q35 16 25 22" fill="#ffd956"/></Sign>
    case 'deutsche':return <Sign><g fill="none" stroke="currentColor" strokeWidth="3.6"><rect x="2.5" y="2.5" width="35" height="35"/><path d="M12 30L28 10" strokeWidth="5.6"/></g></Sign>
    case 'wise':return <Sign><path d="M0 4H26L9 36H3L18 9H8L12 16L3 25H0L6 16ZM30 4H37L20 36H13Z"/></Sign>
    case 'hsbc':return <Sign viewBox="0 0 46 28"><path d="M0 14L12 2H34L46 14L34 26H12Z"/><path d="M0 14L12 2V26ZM12 14L23 2L34 14L23 26ZM34 2L46 14L34 26Z" fill="#e32336"/></Sign>
    case 'bunq':return <Sign>{['#70c84f','#188cdf','#a756d5','#ff4e86','#ffa33d'].map((v,i)=><rect x={i*7+3} y={5} width="6" height="30" fill={v} key={v}/>)}</Sign>
    case 'cajamar':return <Sign><path d="M20 0L40 20L20 40L0 20ZM20 7L7 20L20 33L33 20Z" fillRule="evenodd"/><circle cx="20" cy="20" r="7" fill="#ffcc47"/></Sign>
    case 'bnp':return <Sign>{[0,1,2,3].map(i=><path d="M19 1L21 8L29 10L21 12L20 18L17 12L11 11L17 8Z" key={i} transform={'rotate('+(i*90+30)+' 20 20)'}/>)}</Sign>
    case 'orangebank':return <Sign><rect x={1} y={1} width={38} height={38} fill="#ff7c15"/></Sign>
    case 'barclays':return <Sign><path fill="#48dcfb" d="M21 7L18 3L15 6L8 8L14 12L1 8L4 22L9 20L8 26L15 23L12 32L20 37L28 32L25 23L32 26L31 20L36 22L39 8L25 13L29 9Z"/></Sign>
    case 'cajasur':case 'kutxa':return <Sign><path d="M4 4H11V36H4ZM14 20L30 4H38L22 20L38 36H30Z"/></Sign>
    case 'imagin':return <Sign><path d="M32 10A16 16 0 1 0 33 29M12 21Q20 32 29 21" fill="none" stroke="#90ffec" strokeWidth="4.2" strokeLinecap="round"/></Sign>
    default:return null
  }
}
export function bankColors(name:string){
  const {from,to,ink}=bankIdentity(name)
  return {'--card-start':from,'--card-end':to,'--card-ink':ink} as CSSProperties
}
export function BankWord({name,compact=false}:{name:string;compact?:boolean}){
  const {key,label}=bankIdentity(name)
  return <span aria-label={name} role="img" className={'bank-word bw-'+key+(compact?' compact':'')} style={bankColors(name)}>
    {key==='bbva'?<BBVA/>:<>
      <Emblem identity={key}/>
      {key==='custom'&&<span className="bank-letter">{name.slice(0,1).toUpperCase()}</span>}
      <span className="bank-type">{label}</span>
    </>}
  </span>
}
