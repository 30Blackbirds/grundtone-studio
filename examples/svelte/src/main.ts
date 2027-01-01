import { mount } from 'svelte'
import { loadByApiKey } from '@grundtone/saas-client'
import App from './App.svelte'

loadByApiKey({
  apiKey: 'pk_live_<your-key>',
  cdnBase: 'https://studio.example',
}).catch((err) => console.warn('grundtone init failed', err))

mount(App, { target: document.getElementById('app')! })
