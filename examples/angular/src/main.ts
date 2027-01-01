import { bootstrapApplication } from '@angular/platform-browser'
import { loadByApiKey } from '@grundtone/saas-client'
import { App } from './app'

loadByApiKey({
  apiKey: 'pk_live_<your-key>',
  cdnBase: 'https://studio.example',
}).catch((err) => console.warn('grundtone init failed', err))

bootstrapApplication(App).catch((err) => console.error(err))
