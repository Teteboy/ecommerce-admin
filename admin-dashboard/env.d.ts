/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API base path or URL. Defaults to "/api" (same origin, recommended). */
  readonly VITE_API_BASE_URL?: string
  /** Socket.IO origin. Defaults to the page origin. */
  readonly VITE_SOCKET_URL?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
