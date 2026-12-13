import { createServer } from './server.mjs';
createServer().listen(5173, '127.0.0.1', () =>
  console.log('Urban Morphos: loopback port 5173 (password protected)'),
);
