$ErrorActionPreference = 'Stop'
$dir = 'E:\aiprojects\Zatca_website\backend\src\lib\db'
$files = 'schema.ts','hr_schema.ts','accounting_schema.ts','product_schema.ts','pos_schema.ts','delivery_orders_schema.ts','cloud_schema.ts'
foreach ($f in $files) {
  $p = Join-Path $dir $f
  $c = [IO.File]::ReadAllText($p)
  $c = [regex]::Replace($c, "^import \{[^}]*\} from 'drizzle-orm/sqlite-core';", "import { AnyPgColumn, pgTable, integer, text, doublePrecision, boolean, timestamp, jsonb, unique, check, uniqueIndex, index } from 'drizzle-orm/pg-core';", 'Multiline')
  $c = $c -replace 'AnySQLiteColumn', 'AnyPgColumn'
  $c = $c -replace '\bsqliteTable\(', 'pgTable('
  $c = $c -replace '\breal\(', 'doublePrecision('
  $c = $c -replace "integer\(('[^']+'),\s*\{\s*mode:\s*'boolean'\s*\}\)", 'boolean($1)'
  $c = $c -replace "integer\(('[^']+'),\s*\{\s*mode:\s*'timestamp(_ms)?'\s*\}\)", 'timestamp($1, { withTimezone: true })'
  $c = $c -replace "integer\((""[^""]+""),\s*\{\s*mode:\s*'boolean'\s*\}\)", 'boolean($1)'
  $c = $c -replace "integer\((""[^""]+""),\s*\{\s*mode:\s*'timestamp(_ms)?'\s*\}\)", 'timestamp($1, { withTimezone: true })'
  $c = $c -replace "text\(('[^']+'|""[^""]+""),\s*\{\s*mode:\s*'json'\s*\}\)", 'jsonb($1)'
  $c = $c -replace "(jsonb\([^)]*\)(?:\.\`$type<[^>]*(?:>[^>]*)*?>\(\))?)\.default\('\[\]'\)", '$1.default([])'
  [IO.File]::WriteAllText($p, $c)
}
Select-String -Path ($files | % { Join-Path $dir $_ }) -Pattern "sqlite|mode: '" | Select-Object -First 20 | % { "$($_.Filename):$($_.LineNumber): $($_.Line.Trim())" }
"done"
