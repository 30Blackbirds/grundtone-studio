import { deleteOldCallCounts, KEEP_MONTHS } from '~~/server/lib/call-counts'

// Scheduled in nuxt.config.ts (`nitro.scheduledTasks`).
export default defineTask({
  meta: {
    name: 'calls:hourly',
    description: `Deletes counted calls older than ${KEEP_MONTHS} months`,
  },
  async run() {
    const deleted = await deleteOldCallCounts()
    if (deleted) console.info(`[call-counts] ${deleted} old rows deleted`)
    return { result: { deleted } }
  },
})
