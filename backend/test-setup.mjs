// Dimuat sebelum setiap file test (lihat script "test" di package.json): memaksa penyimpanan in-memory.
// Penting karena `import` ESM dieksekusi sebelum baris `process.env.DATA_DIR = 'memory'` di dalam file test,
// sehingga tanpa preload ini test menulis ke backend/data/db.json sungguhan.
process.env.DATA_DIR = 'memory';
