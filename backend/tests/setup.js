// Se ejecuta al inicio de cada archivo de pruebas.
// DATABASE_URL ya apunta a la base de pruebas (la fija globalSetup.mjs).
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'clave-solo-para-pruebas-0123456789-abcdefghij';
delete process.env.CRON_SECRET;
delete process.env.FRONTEND_URL;
