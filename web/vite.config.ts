import {defineConfig} from 'vitest/config'
import {loadEnv} from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig(({mode})=>{
  // aether-backend en desarrollo: mismo origen a través del proxy, sin CORS y con la cookie de sesión de Sanctum.
  const backend=loadEnv(mode,process.cwd(),'').AETHER_API_URL||'http://localhost:8000'
  const proxied={target:backend,changeOrigin:false,xfwd:true}
  return {
  plugins:[react()],
  server:{proxy:{'/api':proxied,'/sanctum':proxied,'/broadcasting':proxied}},
  build:{
    target:'es2022',assetsInlineLimit:1800,
    rolldownOptions:{output:{codeSplitting:{groups:[
      {name:'react',test:/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/},
      {name:'storage',test:/[\\/]node_modules[\\/]dexie[\\/]/}
    ]}}}
  },
  test:{include:['tests/**/*.test.ts'],exclude:['**/node_modules/**']}
}})
