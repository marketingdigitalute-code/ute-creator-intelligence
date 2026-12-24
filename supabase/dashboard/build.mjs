// Genera las versiones de un solo archivo de los conectores de TikTok, de la publicación automática y de los avisos, para pegarlas en el editor de funciones de Supabase.
// Uso: node supabase/dashboard/build.mjs   (repetir después de cambiar algo en supabase/functions)
import { readFileSync, writeFileSync } from 'node:fs';
const F = new URL('../functions/', import.meta.url); const read = (p) => readFileSync(new URL(p, F), 'utf8');
const strip = (s) => s.replace(/^import .*from '\.\.\/_shared\/.*';\n/gm, '');
export const bundle = (fn) => `// ARCHIVO GENERADO por supabase/dashboard/build.mjs: no editar aquí.\n${[read('_shared/common.ts'), read(`_shared/${{ 'auto-publish': 'publish', 'push-notify': 'webpush' }[fn] || 'tiktok'}.ts`), strip(read(`${fn}/index.ts`))].join('\n')}`;
if (process.argv[1]?.endsWith('build.mjs')) for (const fn of ['tiktok-auth', 'tiktok-sync', 'auto-publish', 'push-notify']) writeFileSync(new URL(`${fn}.ts`, import.meta.url), bundle(fn));
