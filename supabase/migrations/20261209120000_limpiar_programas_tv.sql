DELETE FROM shows
WHERE tv_type IN ('movie', 'reality', 'talk show', 'news', 'game show')
   OR genres ILIKE '%Reality%'
   OR genres ILIKE '%Noticias%'
   OR genres ILIKE '%Entrevistas%';