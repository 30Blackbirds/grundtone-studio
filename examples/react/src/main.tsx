import { createRoot } from 'react-dom/client'
import { loadByApiKey } from '@grundtone/saas-client'
import { App } from './App'

loadByApiKey({
  apiKey: 'pk_live_<your-key>',
  cdnBase: 'https://studio.example',
}).catch((err) => console.warn('grundtone init failed', err))

createRoot(document.getElementById('app')!).render(<App />)
