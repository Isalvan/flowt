import type {CSSProperties,ReactNode} from 'react'
import './glyphs.css'

// Retícula de 32, área óptica de 26, contornos redondeados y dos tintas.
// Las líneas de luz dejan respirar las formas también a 24 px.
const light={className:'second-ink'}
const line={fill:'none',strokeWidth:2.7}
const cut={...line,className:'paper-ink'}
const dot={className:'paper-ink',stroke:'none'}
export const glyphs:Record<string,ReactNode>={
  Wallet:<>
    <path {...light} d="M4.5 13V10Q4.5 7.5 7 7L21 3.8Q24 3 24 6V12Z"/>
    <rect x="3.7" y="9.5" width="23.5" height="18" rx="4.3"/>
    <path {...dot} d="M28.5 14H22a4.5 4.5 0 0 0 0 9h6.5Z"/>
    <rect {...light} x="20" y="16.5" width="9" height="4" rx="2"/>
    <circle {...dot} cx="22.6" cy="18.5" r="1.25"/>
  </>,
  House:<>
    <path {...light} d="M6 13L16 5L26 13V24Q26 28 22 28H10Q6 28 6 24Z"/>
    <path d="M3.3 14.5L13.8 4.7Q16 2.8 18.2 4.7L28.7 14.5Q29.4 15.3 28.5 16.3Q27.9 17 26.8 16.2L16 6.9L5.2 16.2Q4.1 17 3.5 16.3Q2.6 15.3 3.3 14.5Z"/>
    <path d="M13 28V21Q13 18 16 18T19 21V28Z"/>
  </>,
  Plane:<>
    <path {...line} {...light} d="M3.8 27.8Q6.4 27.8 9.3 25.8M3.3 22.1L5.2 21.3"/>
    <path d="M5.2 10.5Q6 9.8 7.8 10L16 11L23 4.4C26 1.6 30.4 4.2 27.6 7.8L21 15L22 23.8Q22.3 25.8 20.8 27.2Q20 28 19.3 26.9L15 19.8L12 21.9Q10.6 23 9.1 21.3L8.7 20.8Q7.8 19.9 8.7 18.7L11.4 15.6L4.6 12.5Q3.5 11.9 5.2 10.5Z"/>
    <path {...cut} strokeWidth="2" d="M20 12.1L23.1 8.8"/>
  </>,
  ShieldCheck:<>
    <path {...light} d="M14.4 3.5Q16 2.8 17.6 3.5L25 6.2Q28 7.2 27.7 11.6Q27.3 22.5 17.3 28.3Q16 29.1 14.7 28.3Q4.7 22.5 4.3 11.6Q4 7.2 7 6.2Z"/>
    <path d="M4.3 11.6C11.3 12.5 20.8 10.8 27.4 8.5Q27.8 9.3 27.7 11.6Q27.3 22.5 17.3 28.3Q16 29.1 14.7 28.3Q4.7 22.5 4.3 11.6Z"/>
    <path {...cut} strokeWidth="3" d="M10.8 16.7L14.4 20.1L21.5 13.1"/>
  </>,
  Repeat:<>
    <path {...line} {...light} strokeWidth="4" d="M5 13A11.7 11.7 0 0 1 25 8"/>
    <path {...light} d="M19.2 11.4L26.8 4.3V10Q26.8 11.4 25.4 11.4Z"/>
    <path {...line} strokeWidth="4" d="M27 19A11.7 11.7 0 0 1 7 24"/>
    <path d="M12.8 20.6L5.2 27.7V22Q5.2 20.6 6.6 20.6Z"/>
  </>,
  Banknote:<>
    <rect {...light} x="5" y="6" width="22" height="20" rx="3" transform="rotate(-16 16 16)"/>
    <rect x="3" y="9" width="26" height="15" rx="3"/>
    <circle {...dot} cx="16" cy="16.5" r="4.2"/>
    <path {...cut} strokeWidth="2.1" d="M7.5 15.4V17.6M24.5 15.4V17.6"/>
  </>,
  ShoppingBag:<>
    <path {...light} {...line} d="M10 12V9A6 6 0 0 1 22 9V12"/>
    <path d="M6.5 12Q6.8 10 9 10H23Q25.2 10 25.5 12L27.5 23Q28.3 28 23 28H9Q3.7 28 4.5 23Z"/>
    <path {...cut} d="M11 14.5Q11.4 19 16 19T21 14.5"/>
  </>,
  Car:<>
    <path {...light} d="M5 15L8 7Q9 5 12 5H20Q23 5 24 7L27 15Z"/>
    <path d="M3 18Q3 14 7 14H25Q29 14 29 18V25A2 2 0 0 1 25 25V24H7V25A2 2 0 0 1 3 25Z"/>
    <path {...cut} d="M7 18.5L10 19.2M22 19.2L25 18.5"/>
  </>,
  Palmtree:<>
    <path {...line} {...light} strokeWidth="3.5" d="M16 11Q20 21 15 26"/>
    <path {...light} d="M6 28Q16 24 26 28Z"/>
    <path d="M16 10Q14 2 7 4L12 9Q5 8 3 15L12.5 12Q9 14 9 19L16 12L23 19Q23 14 20 12L29 15Q27 8 20 9L25 4Q18 2 16 10Z"/>
  </>,
  GraduationCap:<>
    <path {...light} d="M7 14L16 18L25 14V22Q16 28 7 22Z"/>
    <path {...line} d="M28 12V21"/>
    <path d="M3 11.8L14.6 6Q16 5.3 17.4 6L29 11.8L17 17.7Q16 18.3 15 17.7Z"/>
  </>,
  Heart:<>
    <path {...light} d="M16 28C12 24 3 19 3 12C3 5.2 11 2.9 16 8.7C21 2.9 29 5.2 29 12C29 19 20 24 16 28Z"/>
    <path d="M16 28C12 24 3 19 3 12C3 9.4 4.1 7.6 6.1 6.3C6.5 14.8 17.4 17.7 29 11.1C30 19 20 24 16 28Z"/>
  </>,
  Baby:<>
    <path {...light} d="M4.6 12.6Q5 3.8 14 3.8V12.6Z"/>
    <path d="M4.3 16H24.5Q24 22.1 17.5 22.1H11.4Q5.5 22.1 4.3 16Z"/>
    <path {...line} d="M23 18.5L26 10.5H29"/>
    <circle {...light} cx="10" cy="27.3" r="1.75"/><circle {...light} cx="20" cy="27.3" r="1.75"/>
  </>,
  Bike:<>
    <g {...line} {...light} strokeWidth="3.1"><circle cx="7.5" cy="21" r="5.1"/><circle cx="24.5" cy="21" r="5.1"/></g>
    <path {...line} strokeWidth="2.55" d="M8 7H12M10 7L15.3 21H7.5L11.8 12H21L15.3 21M24.5 21L19 5.5H24"/>
  </>,
  BriefcaseBusiness:<>
    <rect {...light} x="4" y="12" width="24" height="15" rx="4"/>
    <path {...line} {...light} d="M11 10V7Q11 4 14 4H18Q21 4 21 7V10"/>
    <path d="M3 13Q3 9 7 9H25Q29 9 29 13V16Q16 20 3 16Z"/>
    <path {...cut} strokeWidth="3.2" d="M16 16.7V19.3"/>
  </>,
  PiggyBank:<>
    <circle {...light} cx="11" cy="5.1" r="2.45"/>
    <path d="M4 17Q5.5 10.6 14 10.6H17L20.8 7.9Q22 7 22 8.7V12Q25 13 26 16H27.4Q29 16 29 17.7V19.3Q29 21 27.4 21H26L22.5 24V26.5Q22.5 28 21 28H20Q19 28 18 25.8H12Q11 28 10 28H9Q7 28 7 26.5V24Q2.7 21.5 4 17Z"/>
    <path {...cut} strokeWidth="2" d="M9.6 14.8H14.6"/>
    <circle {...dot} cx="21.4" cy="16.5" r="1.4"/>
  </>,
  Utensils:<>
    <path {...light} d="M24.5 3.4Q18 7 19 17H22.2V27.5Q23.8 29 25 27.5V4Z"/>
    <path {...line} d="M5 4V10C5 17 15 17 15 10V4M10 4V13M10 14V27.5" strokeWidth="2.9"/>
    <path d="M6.5 11H13.5L10 15Z"/>
  </>,
  Music:<>
    <path {...line} {...light} strokeWidth="3.3" d="M11 24V9L26 5V20"/>
    <path d="M11 8L26 4V8L11 12Z"/>
    <ellipse cx="7.7" cy="24" rx="4.1" ry="3.8"/><ellipse cx="22.7" cy="20" rx="4.1" ry="3.8"/>
  </>,
  Gamepad2:<>
    <path {...light} d="M4 13Q5.6 7 11 7H21Q26.4 7 28 13L29.5 22C30 26 26 28 23 25L19.6 21H12.4L9 25C6 28 2 26 2.5 22Z"/>
    <path {...line} strokeWidth="2.9" d="M7.5 14.4H13.5M10.5 11.4V17.4"/>
    <circle cx="20.2" cy="15.7" r=".75"/><circle cx="23.6" cy="12.3" r=".75"/>
  </>,
  Gift:<>
    <rect {...light} x="5" y="13" width="22" height="15" rx="2.5"/>
    <path {...line} d="M16 11C-1 8 10 -4 16 11C22 -4 33 8 16 11Z"/>
    <rect x="3.3" y="11" width="25.4" height="4.7" rx="1.5"/>
    <path {...line} d="M16 12V28" strokeWidth="3.8"/>
  </>,
  Coffee:<>
    <path {...light} {...line} d="M9.5 8Q8 5.7 10 3.5M15.5 8Q14 5.7 16 3.5M4 27H24"/>
    <path d="M4 13.3Q4 12 5.3 12H20.7Q22 12 22 13.3V15Q22 23 14 23H12Q4 23 4 15Z"/>
    <path {...line} d="M22 12H24.5C30.4 12 30.1 20 24 20H20.8"/>
  </>,
  ShoppingBasket:<>
    <path {...light} {...line} strokeWidth="3.3" d="M7.5 13L13 5M24.5 13L19 5"/>
    <path d="M4.6 14H27.4L25 24Q24.3 27 21.3 27H10.7Q7.7 27 7 24Z"/>
    <path {...line} strokeWidth="4" d="M3.3 13H28.7"/>
    <path {...cut} d="M12.5 17.5V22.3M19.5 17.5V22.3"/>
  </>,
  TrainFront:<>
    <path {...light} {...line} strokeWidth="3.2" d="M11 22L6.5 28.5M21 22L25.5 28.5M9 26.5H23"/>
    <rect x="5.6" y="3" width="20.8" height="20" rx="5.2"/>
    <rect {...light} x="10" y="8" width="12" height="5" rx="1.25"/>
    <circle {...dot} cx="11" cy="18.5" r="1.55"/><circle {...dot} cx="21" cy="18.5" r="1.55"/>
  </>,
  Stethoscope:<>
    <path {...light} {...line} strokeWidth="3.1" d="M10.8 12V6.8Q10.8 4 14 4H18Q21.2 4 21.2 6.8V12"/>
    <rect x="3" y="9" width="26" height="18" rx="4.3"/>
    <path {...cut} strokeWidth="3.5" d="M16 13.7V22.3M11.7 18H20.3"/>
  </>,
  TreePalm:<>
    <path {...line} {...light} strokeWidth="3.2" d="M12 9V5.5Q12 3 14.5 3H17.5Q20 3 20 5.5V9M10 26V28.5M22 26V28.5"/>
    <rect x="6" y="8" width="20" height="18" rx="4.2"/>
    <path {...cut} strokeWidth="2.4" d="M12.4 13V21M19.6 13V21"/>
  </>,
  Camera:<>
    <path d="M3 14Q3 10 7 10H9L11.2 6.8Q12 5.6 13.6 5.6H18.4Q20 5.6 20.8 6.8L23 10H25Q29 10 29 14V22Q29 26 25 26H7Q3 26 3 22Z"/>
    <circle {...dot} cx="16" cy="17.4" r="6.8"/>
    <circle {...light} cx="16" cy="17.4" r="3.4"/>
    <circle {...dot} cx="24.8" cy="13.8" r="1.2"/>
  </>,
  Dog:<>
    <g {...light}>
      <ellipse cx="5" cy="13" rx="2.15" ry="3" transform="rotate(-23 5 13)"/>
      <ellipse cx="11.6" cy="7.5" rx="2.35" ry="3.3" transform="rotate(-9 11.6 7.5)"/>
      <ellipse cx="20.4" cy="7.5" rx="2.35" ry="3.3" transform="rotate(9 20.4 7.5)"/>
      <ellipse cx="27" cy="13" rx="2.15" ry="3" transform="rotate(23 27 13)"/>
    </g>
    <path d="M16 14Q19 14 23 19C29 27 21 29 18 27Q16 26 14 27C11 29 3 27 9 19Q13 14 16 14Z"/>
  </>,
  Monitor:<>
    <path {...line} strokeWidth="3.5" d="M16 21V27M10.5 27H21.5"/>
    <rect {...light} x="3" y="5" width="26" height="16.5" rx="3.7"/>
    <path d="M3 18H29Q29 22 25 22H7Q3 22 3 18Z"/>
  </>,
  Dumbbell:<>
    <g transform="rotate(-40 16 16)">
      <path {...line} {...light} strokeWidth="4.4" d="M1 16H31"/>
      <rect x="4" y="8" width="5.4" height="16" rx="2.2"/>
      <rect x="22.6" y="8" width="5.4" height="16" rx="2.2"/>
    </g>
  </>,
  Landmark:<>
    <path {...line} {...light} strokeWidth="4" d="M7 12V24M16 12V24M25 12V24"/>
    <path d="M3.7 10.1L14.2 4.1Q16 3 17.8 4.1L28.3 10.1Q30 12 27.1 12H4.9Q2 12 3.7 10.1Z"/>
    <path {...line} strokeWidth="4" d="M4 26.1H28"/>
  </>,
  ReceiptText:<>
    <path {...light} d="M6 7Q6 3.7 9.5 3.7H22.5Q26 3.7 26 7V28L21 25.2L16 28L11 25.2L6 28Z"/>
    <path {...line} d="M11.5 10.5H20.5M11.5 15.5H20.5M11.5 20.5H15.5"/>
  </>
}
export function Glyph({icon,color,size}:{icon:string;color?:string;size:number}){
 return <span aria-hidden="true" className="mark drawn" style={{'--hue':color??'#4267ea',width:size,height:size} as CSSProperties}>
    <svg viewBox="0 0 32 32" focusable="false" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" fill="currentColor">{glyphs[icon]??glyphs.Wallet}</svg>
 </span>
}
