import { createApp } from 'vue'
import { grundtone } from '@grundtone/saas-client'
import App from './App.vue'

createApp(App)
  .use(grundtone, {
    apiKey: 'pk_live_<your-key>',
    cdnBase: 'https://studio.example',
  })
  .mount('#app')
