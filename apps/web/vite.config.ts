import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import fs from "node:fs"
import path from "node:path"

const distDir = path.resolve(__dirname, "../../server/web/dist")

function preserveGitkeep() {
  return {
    name: "preserve-dist-gitkeep",
    closeBundle() {
      fs.mkdirSync(distDir, { recursive: true })
      fs.writeFileSync(path.join(distDir, ".gitkeep"), "")
    },
  }
}

export default defineConfig({
  plugins: [react(), preserveGitkeep()],
  build: {
    outDir: distDir,
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8000",
    },
  },
})
