import { defineConfig } from 'vite'
// Relative base: the same build works at a domain root, under GitHub Pages.
export default defineConfig({ base: './', test: { environment: 'node' } } as any)
