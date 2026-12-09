// Directorio de cuentas oficiales de la UTE y sus facultades.
// Regla: solo se marca ok:true lo verificado en una fuente pública. Lo demás queda "por confirmar"
// con un enlace de búsqueda, nunca con un handle inventado. Edite este archivo cuando confirme una cuenta.
// Fuentes (dic 2026): instagram.com/ute_oficial, facebook.com/UTE.EC.Oficial, tiktok.com/@ute_oficial,
// instagram.com/utegastronomiaoficial, x.com/UTEsalud, x.com/ArquitecturaUte,
// listado de facultades: ute.edu.ec/wp-content/uploads/2024/11/dominios-acad-05NOV-24.pdf
const search = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;

export const UTE_OFFICIAL = {
  name: 'UTE oficial',
  web: 'https://www.ute.edu.ec/',
  links: [
    { net: 'instagram', label: '@ute_oficial', url: 'https://www.instagram.com/ute_oficial/', ok: true },
    { net: 'facebook', label: 'UTE.EC.Oficial', url: 'https://www.facebook.com/UTE.EC.Oficial/', ok: true },
    { net: 'tiktok', label: '@ute_oficial', url: 'https://www.tiktok.com/@ute_oficial', ok: true },
  ],
};

const fac = (name, short, links = []) => ({
  name, short,
  links: links.length ? links : [{ net: 'search', label: 'Buscar redes', url: search(`UTE ${name} instagram facebook`), ok: false }],
});

export const FACULTIES = [
  fac('Facultad de Ciencias de la Salud "Eugenio Espejo"', 'Salud', [
    { net: 'x', label: '@UTEsalud', url: 'https://x.com/UTEsalud', ok: true },
    { net: 'search', label: 'Buscar IG/FB', url: search('UTE Facultad Ciencias de la Salud Eugenio Espejo instagram'), ok: false }]),
  fac('Facultad de Odontología', 'Odontología'),
  fac('Facultad de Medicina Veterinaria y Agronomía', 'Veterinaria'),
  fac('Facultad de Ciencias de la Ingeniería e Industrias', 'Ingeniería e Industrias'),
  fac('Facultad de Ciencias, Ingeniería y Construcción', 'Ingeniería y Construcción'),
  fac('Facultad de Ciencias Gastronómicas y Turismo', 'Gastronomía y Turismo', [
    { net: 'instagram', label: '@utegastronomiaoficial', url: 'https://www.instagram.com/utegastronomiaoficial/', ok: true }]),
  fac('Facultad de Arquitectura y Urbanismo', 'Arquitectura', [
    { net: 'x', label: '@ArquitecturaUte', url: 'https://x.com/ArquitecturaUte', ok: true },
    { net: 'search', label: 'Buscar IG/FB', url: search('UTE Facultad de Arquitectura y Urbanismo instagram'), ok: false }]),
  fac('Facultad de Derecho, Ciencias Administrativas y Sociales', 'Derecho y Administración'),
];
