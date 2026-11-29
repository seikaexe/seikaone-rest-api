import { createApp } from '../backend/src/app.js';

// Vercel Node runtime memanggil default export sebagai handler(req, res).
// Source: https://vercel.com/docs/frameworks/backend/express#exporting-the-express-application
export default createApp();
