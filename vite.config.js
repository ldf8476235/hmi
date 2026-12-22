import {defineConfig} from 'vite';
export default defineConfig({
  build:{rollupOptions:{input:{hmi:'index.html',drive:'drive.html'}}}
});
