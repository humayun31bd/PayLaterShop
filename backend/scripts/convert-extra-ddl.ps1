$ErrorActionPreference = 'Stop'
foreach ($p in 'E:\aiprojects\Zatca_website\backend\src\lib\benefits\schema.ts','E:\aiprojects\Zatca_website\backend\src\lib\recruitment\schema.ts') {
  $c = [IO.File]::ReadAllText($p)
  $c = $c -replace "import type Database from 'better-sqlite3';", "import type { Pool } from 'pg';"
  $c = $c -replace '(export )?(async )?function (ensure\w+Schema)\(sqlite: Database\.Database\)', 'export async function $3(sqlite: Pool)'
  $c = $c -replace '(?<!await )sqlite\.exec\(', 'await sqlite.query('
  $c = $c -replace '\bREAL\b', 'DOUBLE PRECISION'
  $c = $c -replace '\bAUTOINCREMENT\b', ''
  # PRAGMA table_info(x) column checks -> ADD COLUMN IF NOT EXISTS
  $c = [regex]::Replace($c, "const (\w+) = new Set\(\(\(await sqlite\.prepare\('PRAGMA table_info\((\w+)\)'\)\.all\(\)\) as \{ name: string \}\[\]\)\.map\(c => c\.name\)\);\r?\n", '')
  $c = [regex]::Replace($c, "if \(!\w+\.has\('\w+'\)\) await sqlite\.query\((['""])ALTER TABLE (\w+) ADD COLUMN ", 'await sqlite.query($1ALTER TABLE $2 ADD COLUMN IF NOT EXISTS ')
  [IO.File]::WriteAllText($p, $c)
}
Select-String -Path 'E:\aiprojects\Zatca_website\backend\src\lib\benefits\schema.ts','E:\aiprojects\Zatca_website\backend\src\lib\recruitment\schema.ts' -Pattern 'sqlite\.|PRAGMA|function ensure|ALTER' | ForEach-Object { $_.Filename + ':' + $_.LineNumber + ': ' + $_.Line.Trim() }
