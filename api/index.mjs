import { createApp } from '../backend/dist/app.js';

// Memakai hasil build TypeScript backend (backend/dist, dibuat oleh `npm run build`).
// Vercel Node runtime memanggil default export sebagai handler(req, res).
// Source: https://vercel.com/docs/frameworks/backend/express#exporting-the-express-application
export default createApp();
