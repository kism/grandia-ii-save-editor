import { defineConfig } from 'cf/config'

// An assets-only Worker: the Cloudflare Vite plugin builds .cloudflare/output/ and decides which files are
// assets, so there's no main module and no bindings.
export default defineConfig({
  worker: {
    // The Worker Cloudflare's builds are connected to; a different name here is overridden with a warning
    name: 'grandia-ii',
    compatibilityDate: '2026-10-16',
    // Deploys replace every custom domain on the Worker with this list, so add domains here, not in the dashboard.
    // The Preview domain must be here too, or a deploy removes it: subdomains of it serve Previews
    // (<branch>.grandia-ii-save-editor-preview.autist.network)
    domains: [
      'grandia-ii.autist.network',
      { hostname: 'grandia-ii-save-editor-preview.autist.network', production: false, previews: true },
    ],
    // Per-version links (<version>-grandia-ii.<subdomain>.workers.dev) for non-production
    // branches; the bare workers.dev URL stays off
    workersDev: false,
    previewUrls: true,
  },
})
