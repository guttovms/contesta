export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { getServer } = await import('./server.ts');
  getServer();
}
