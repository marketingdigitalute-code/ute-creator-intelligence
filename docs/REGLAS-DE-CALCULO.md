# Reglas de cálculo y calidad de datos

| Indicador | Fórmula | Notas |
|---|---|---|
| Crecimiento neto | Seguidores ganados − Seguidores perdidos | Si falta uno de los dos: No disponible |
| Crecimiento % | (Seguidores finales − iniciales) ÷ iniciales × 100 | Inicial = último registro antes del periodo; final = último registro dentro del periodo |
| Interacciones | Me gusta + Comentarios + Compartidos + Guardados | Las reproducciones nunca se suman. Si falta un componente (p. ej. guardados en Facebook) se marca como parcial |
| Engagement por alcance | Σ interacciones ÷ Σ alcance × 100 | Ponderado; solo publicaciones con ambos datos |
| Engagement por seguidores | Interacciones de cuentas institucionales ÷ seguidores al cierre × 100 | No se compara con el anterior |
| Alcance acumulado | Σ alcance por publicación | No son personas únicas |
| Rendimiento por publicación | Mediana del indicador | No se distorsiona por un viral |
| Variación | (Actual − Anterior) ÷ Anterior × 100 | Periodo anterior de igual duración |

## Datos

- Vacío = "No disponible". 0 = cero real. Nunca se rellena.
- Cada fila guarda su fuente: `demo`, `import`, `api`, `manual`.
- Seguidores: valor acumulado en una fecha de corte; no se suman entre fechas.
- Publicaciones: cada captura es acumulada desde la publicación; se usa la más reciente y se conservan todas.
- Duplicados: publicación = plataforma + ID (o URL); captura = publicación + fecha de corte; seguidores = cuenta + fecha. Si un archivo trae un valor distinto para una fecha ya registrada, se conserva el original y se advierte.
- Cuentas de creadores y cuentas institucionales nunca se suman.
- Las publicaciones guardan la unidad vigente al publicarse; reasignar un creador no altera su histórico.

## Conclusiones automáticas

- Mínimo 15 publicaciones en el periodo, 5 por grupo, diferencia de 15 % o más (configurable en js/config.js).
- Formatos y temáticas se comparan contra la mediana de su misma plataforma.
- Campañas: el cambio antes/después se reporta como "crecimiento observado". Solo leads o follows medidos por publicación se consideran atribuibles.
