import { cleanUpBrands } from '~~/server/lib/clean-up-brand'

// Scheduled in nuxt.config.ts (`nitro.scheduledTasks`).
export default defineTask({
  meta: {
    name: 'brand:clean-up',
    description: 'Removes what deleted brands left in storage, the CDN and the permissions service',
  },
  async run() {
    const result = await cleanUpBrands()
    if (result.ok || result.failed) console.info('[brand-clean-up]', JSON.stringify(result))
    return { result }
  },
})
