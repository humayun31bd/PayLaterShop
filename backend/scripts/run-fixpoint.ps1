$ErrorActionPreference = 'Continue'
Set-Location 'E:\aiprojects\Zatca_website\backend'
$ff = "$env:TEMP\cm_files.txt"; $nf = "$env:TEMP\async_names.txt"
Get-ChildItem src,scripts -Recurse -Include *.ts,*.tsx | ForEach-Object FullName | Set-Content $ff
for ($i = 0; $i -lt 10; $i++) {
  $before = ((Get-Content $nf) -join ',' -split ',' | Where-Object { $_ } | Sort-Object -Unique)
  $a = (node scripts/codemod-seq.cjs (Get-Content $ff) 2>$null) | Select-Object -Last 1
  $b = (node scripts/codemod-raw.cjs --async-names-file $nf --files-file $ff 2>$null) | Select-Object -Last 1
  $after = (($before + ($a -split ',') + ($b -split ',')) | Where-Object { $_ } | Sort-Object -Unique)
  ($after -join ',') | Set-Content $nf
  node scripts/codemod-fixasync.cjs (Get-Content $ff) | Out-Null
  "pass $i : names=$($after.Count) seq=[$a]"
  if ($after.Count -eq $before.Count -and -not $a) { break }
}
