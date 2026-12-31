import { deleteOldCallCounts, KEEP_MONTHS } from '~~/server/lib/call-counts'
import { countCdnCalls } from '~~/server/lib/cdn-counts'

// Scheduled in nuxt.config.ts (`nitro.scheduledTasks`).
export default defineTask({
  meta: {
    name: 'calls:hourly',
    description: `Counts the calls the CDN answered, and deletes what is older than ${KEEP_MONTHS} months`,
  },
  async run() {
    // First, so a CDN that does not answer cannot keep old days alive.
    const deleted = await deleteOldCallCounts()
    if (deleted) console.info(`[call-counts] ${deleted} old rows deleted`)
    const cdn = await countCdnCalls()
    if (cdn) console.info(`[cdn-counts] read until ${cdn.readUntil.toISOString()}`)
    return { result: { deleted, cdn } }
  },
})
