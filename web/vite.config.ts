import {defineConfig} from 'vitest/config'
import {loadEnv,type Plugin} from 'vite'
import react from '@vitejs/plugin-react'
import {createHash} from 'node:crypto'
import {backendConnectSources} from '../scripts/backend-csp.mjs'
export default defineConfig(({mode})=>{
  // aether-backend en desarrollo: mismo origen a través del proxy, sin CORS y con la cookie de sesión de Sanctum.
  const backend=loadEnv(mode,process.cwd(),'').AETHER_API_URL||'http://localhost:8000'
  const proxied={target:backend,changeOrigin:false,xfwd:true}
  // Solo en la versión construida: el servidor de desarrollo necesita sus scripts en línea.
  const connect=["'self'",'data:','blob:',...backendConnectSources({...loadEnv(mode,process.cwd(),['VITE_','AETHER_CSP_']),...process.env})].join(' ')
  const csp:Plugin={name:'flowt-csp',apply:'build',transformIndexHtml:{order:'post',handler(html){
    const inline=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>`'sha256-${createHash('sha256').update(m[1].replace(/\r\n/g,'\n')).digest('base64')}'`).join(' ')
    return [{tag:'meta',injectTo:'head-prepend',attrs:{'http-equiv':'Content-Security-Policy',content:`default-src 'self'; script-src 'self' ${inline}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src ${connect}; object-src 'none'; base-uri 'self'; form-action 'self'`}}]
  }}}
  return {
  plugins:[react(),csp],
  // El catálogo de la Renta es el mismo que usa la app actual (tracker-backend/prompts).
  server:{fs:{allow:['..']},proxy:{'/api':proxied,'/sanctum':proxied,'/broadcasting':proxied}},
  build:{
    target:'es2022',assetsInlineLimit:1800,
    rolldownOptions:{output:{codeSplitting:{groups:[
      {name:'react',test:/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/},
      {name:'storage',test:/[\\/]node_modules[\\/]dexie[\\/]/}
    ]}}}
  },
  test:{include:['tests/**/*.test.ts'],exclude:['**/node_modules/**']}
}})
