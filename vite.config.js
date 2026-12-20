import { defineConfig } from 'vite';

// A plain file server uses the packaged copy. Vite serves the editable source.
export default defineConfig({
  base: './',
  optimizeDeps: { entries: ['js/main.js'] },
  build: {
    target: 'es2019',
    modulePreload: false,
    // The offline edition is intentionally a single JavaScript bundle.
    chunkSizeWarningLimit: 1150,
  },
  plugins: [{
    name: 'campus-entry',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace(/<script id="static-entry">[\s\S]*?<\/script>/,
          '<script type="module" src="./js/main.js"></script>');
      },
    },
  }],
});
