import { createApp } from './app.ts';
import { env } from './config/env.ts';
import { flush, storageMode } from './services/store.ts';
import { googleEnabled } from './services/google.ts';

const server = createApp().listen(env.port, () => {
  console.log(`Seika One API listening on :${env.port} (${env.nodeEnv}) | penyimpanan: ${storageMode}`);
  if (googleEnabled()) console.log(`[google] AKTIF | redirect URI: ${env.google.redirectUri}`);
  else console.warn(`[google] NONAKTIF: ${env.google.clientId ? 'GOOGLE_CLIENT_SECRET' : 'GOOGLE_CLIENT_ID'} kosong. Isi di .env lalu restart backend.`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(async () => { try { await flush(); } catch (e: any) { console.error(e.message); } process.exit(0); }));
}
