import { saveCallCounts } from '~~/server/lib/call-counts'

// Writes the counted calls once a minute, and what is left when the server stops.
export default defineNitroPlugin((nitro) => {
  setInterval(() => void saveCallCounts(), 60_000).unref()
  nitro.hooks.hook('close', saveCallCounts)
})
