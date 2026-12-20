import {defineConfig} from 'vitest/config'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins:[react()],
  build:{
    target:'es2022',assetsInlineLimit:1800,
    rolldownOptions:{output:{codeSplitting:{groups:[
      {name:'react',test:/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/},
      {name:'storage',test:/[\\/]node_modules[\\/]dexie[\\/]/}
    ]}}}
  },
  test:{include:['tests/**/*.test.ts'],exclude:['**/node_modules/**']}
})
