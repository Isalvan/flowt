import {defineConfig} from '@playwright/test'
const preview=process.env.FLOWT_PREVIEW==='1'
const port=preview?4173:5173
const baseURL='http://127.0.0.1:'+port
export default defineConfig({
 testDir:'e2e',timeout:22000,workers:2,reporter:'line',outputDir:'.local/pruebas',
 use:{baseURL,locale:'es-ES',timezoneId:'Europe/Madrid',viewport:{width:1366,height:850},actionTimeout:5500,trace:'retain-on-failure'},
 webServer:{command:'npm run '+(preview?'preview':'dev')+' -- --port '+port+' --strictPort',url:baseURL,reuseExistingServer:!preview}
})
