// =====================================================================
// Configuración pública del frontend.
// Aquí SOLO van valores públicos: la URL del proyecto Supabase y su
// "anon key" (clave pública protegida por RLS). Nunca coloque aquí
// contraseñas, la service_role key ni tokens de Meta o TikTok: esos van
// como secretos de Supabase (ver docs/INTEGRACIONES.md).
// Si ambos campos están vacíos, la app funciona en "modo local"
// (datos guardados en este navegador).
// =====================================================================
export const CONFIG = {
  supabaseUrl: 'https://lztpmzdzvumkxqtzxynx.supabase.co',      // ej. 'https://abcd1234.supabase.co'
  supabaseAnonKey: 'sb_publishable_taVCwEv7Z-Rv9WteBP4_DA_lp9BIgS2', // ej. 'eyJhbGciOi...'
  appName: 'UTE Creator Intelligence',
  // Umbrales para emitir conclusiones automáticas
  insights: { minGroupN: 5, minTotalN: 15, minLiftPct: 15 },
};
