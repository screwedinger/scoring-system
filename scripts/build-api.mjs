import { build } from 'vite'

// Keep Vercel's function entry point native ESM. Bundle the shared scoring rules
// from the same sources used by the local preview and the offline console.
await build({
  configFile: false,
  publicDir: false,
  build: {
    ssr: 'server/api.ts',
    outDir: 'server/generated',
    rollupOptions: { output: { entryFileNames: 'rooms.mjs' } }
  }
})
