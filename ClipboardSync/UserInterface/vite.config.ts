import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";

// https://vite.dev/config/
export default defineConfig({
    plugins: [react(), svgr()],
    server: {
        host: "127.0.0.1",
        port: 3300,
        strictPort: true,
        // A debug window asks this server for its pictures, and the server forwards them to the local
        // data server the app started on port 3301: one origin in both builds.
        proxy: {
            "/data": "http://127.0.0.1:3301",
        },
    },
    build: {
        outDir: "build",
        emptyOutDir: true,
    },
});
