import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const DRACO_FILES = ['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js'];

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Serves occt-import-js and Draco WASM/JS assets locally in dev and copies
      // them into dist/ during builds so STEP and GLB/Draco loading work 100% offline.
      {
        name: 'offline-cad-wasm-assets',
        configureServer(server) {
          server.middlewares.use('/occt', (req, res, next) => {
            const reqPath = (req.url || '').split('?')[0];
            if (reqPath === '/occt-import-js.wasm' || reqPath === '/occt-import-js.js') {
              const filePath = path.resolve(
                __dirname,
                'node_modules/occt-import-js/dist',
                reqPath.slice(1),
              );
              if (fs.existsSync(filePath)) {
                res.setHeader(
                  'Content-Type',
                  reqPath.endsWith('.wasm')
                    ? 'application/wasm'
                    : 'application/javascript; charset=utf-8',
                );
                res.setHeader('Cache-Control', 'public, max-age=3600');
                fs.createReadStream(filePath).pipe(res);
                return;
              }
            }
            next();
          });

          server.middlewares.use('/draco', (req, res, next) => {
            const reqPath = (req.url || '').split('?')[0].replace(/^\//, '');
            if (DRACO_FILES.includes(reqPath)) {
              const filePath = path.resolve(
                __dirname,
                'node_modules/three/examples/jsm/libs/draco/gltf',
                reqPath,
              );
              if (fs.existsSync(filePath)) {
                res.setHeader(
                  'Content-Type',
                  reqPath.endsWith('.wasm')
                    ? 'application/wasm'
                    : 'application/javascript; charset=utf-8',
                );
                res.setHeader('Cache-Control', 'public, max-age=3600');
                fs.createReadStream(filePath).pipe(res);
                return;
              }
            }
            next();
          });
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;

          const distOcct = path.join(distDir, 'occt');
          const srcOcct = path.resolve(__dirname, 'node_modules/occt-import-js/dist');
          if (fs.existsSync(srcOcct)) {
            fs.mkdirSync(distOcct, {recursive: true});
            for (const file of ['occt-import-js.js', 'occt-import-js.wasm']) {
              const src = path.join(srcOcct, file);
              if (fs.existsSync(src)) {
                fs.copyFileSync(src, path.join(distOcct, file));
              }
            }
          }

          const distDraco = path.join(distDir, 'draco');
          const srcDraco = path.resolve(__dirname, 'node_modules/three/examples/jsm/libs/draco/gltf');
          if (fs.existsSync(srcDraco)) {
            fs.mkdirSync(distDraco, {recursive: true});
            for (const file of DRACO_FILES) {
              const src = path.join(srcDraco, file);
              if (fs.existsSync(src)) {
                fs.copyFileSync(src, path.join(distDraco, file));
              }
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
