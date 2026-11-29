$ErrorActionPreference = 'Continue'
Set-Location 'E:\aiprojects\Zatca_website\backend'
# Files that consume benefits/recruitment helpers or rawDb
$files = Get-ChildItem src -Recurse -Include *.ts,*.tsx | Where-Object {
  $_.FullName -match '\\lib\\(benefits|recruitment)\\' -or (Select-String -Path $_.FullName -Pattern "lib/(benefits|recruitment)|rawDb" -Quiet)
} | Where-Object { $_.Name -ne 'schema.ts' -or $_.FullName -notmatch '\\lib\\db\\' } | ForEach-Object FullName
"files: $($files.Count)"
$names = ''
for ($i = 0; $i -lt 8; $i++) {
  $new = (node scripts/codemod-raw.cjs --async-names "$names" @files 2>$null) | Select-Object -Last 1
  $all = (($names -split ',') + ($new -split ',')) | Where-Object { $_ } | Sort-Object -Unique
  $joined = $all -join ','
  "pass $i : $($all.Count) async names"
  if ($joined -eq $names) { break }
  $names = $joined
}
$names
