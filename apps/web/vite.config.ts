import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

/** Im Demo-Build: Start-Hinweis anpassen und eine Kurzbeschreibung für die Vorschau-Suche ergänzen. */
const demoHtml = {
  name: "studio9-demo-html",
  transformIndexHtml(html: string) {
    return html
      .replace(
        "</title>",
        '</title>\n    <meta name="claude:search" content="Klickbare Demo der Studio-9-Buchungsplattform: Studio-Termine im Kalender wählen, Anfragen stellen, Angebote annehmen und als Studio-Team verwalten. Dunkelblaue Seitenleiste, helle Arbeitsfläche, Wochen- und Monatskalender. Ähnlich einem Raum- oder Ressourcen-Buchungssystem." />',
      )
      .replace(/<h1>Studio 9 wurde nicht gestartet<\/h1>[\s\S]*?<\/div>/, "<h1>Studio 9 Demo</h1><p>Die Demo konnte nicht geladen werden. Bitte lade die Seite neu.</p></div>");
  },
};

// "--mode demo": Oberfläche mit simuliertem Backend im Browser (ohne Server/Datenbank), relative Pfade für statisches Hosting.
export default defineConfig(({ mode }) => ({
  ...(mode === "demo" ? { base: "./", define: { "import.meta.env.VITE_DEMO": JSON.stringify("true") } } : {}),
  plugins: [react(), tailwindcss(), ...(mode === "demo" ? [demoHtml] : [])],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  envDir: path.resolve(__dirname, "../.."),
  build: { chunkSizeWarningLimit: 900, ...(mode === "demo" ? { outDir: "dist-demo" } : {}) },
  server: {
    port: 5173,
    host: true,
    proxy: { "/api": { target: process.env.API_PROXY_TARGET ?? "http://localhost:4000", changeOrigin: false } },
  },
  preview: {
    port: 4173,
    host: true,
    proxy: { "/api": { target: process.env.API_PROXY_TARGET ?? "http://localhost:4000", changeOrigin: false } },
  },
}));
