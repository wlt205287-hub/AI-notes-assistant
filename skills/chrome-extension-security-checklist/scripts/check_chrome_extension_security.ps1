param(
  [string]$ProjectPath = "."
)

$ErrorActionPreference = "Stop"

$resolvedProjectPath = Resolve-Path -LiteralPath $ProjectPath
$patterns = @(
  "secret_[A-Za-z0-9_\-]{10,}",
  "ntn_[A-Za-z0-9_\-]{10,}",
  "sk-[A-Za-z0-9_\-]{10,}",
  "Authorization\s*:\s*Bearer\s+[A-Za-z0-9_\-\.]{10,}",
  "api[_-]?key\s*[:=]\s*['""][A-Za-z0-9_\-]{10,}['""]",
  "notion[_-]?token\s*[:=]\s*['""][A-Za-z0-9_\-]{10,}['""]"
)

$safePlaceholderPatterns = @(
  "secret_xxx",
  "sk-xxx",
  "notionToken:\s*`"`"",
  "aiApiKey:\s*`"`"",
  "Bearer `" \+",
  "Bearer ' \+"
)

$excludedPathFragments = @(
  "\.git\",
  "\node_modules\",
  "\dist\",
  "\build\",
  "\.cache\"
)

function Test-IsExcludedPath {
  param([string]$Path)

  foreach ($fragment in $excludedPathFragments) {
    if ($Path -like "*$fragment*") {
      return $true
    }
  }

  return $false
}

function Test-IsSafePlaceholder {
  param([string]$Line)

  foreach ($pattern in $safePlaceholderPatterns) {
    if ($Line -match $pattern) {
      return $true
    }
  }

  return $false
}

$files = Get-ChildItem -LiteralPath $resolvedProjectPath -Recurse -Force -File |
  Where-Object { -not (Test-IsExcludedPath $_.FullName) }

$findings = @()

foreach ($file in $files) {
  foreach ($pattern in $patterns) {
    $matches = Select-String -LiteralPath $file.FullName -Pattern $pattern -AllMatches -ErrorAction SilentlyContinue

    foreach ($match in $matches) {
      if (-not (Test-IsSafePlaceholder $match.Line)) {
        $findings += [PSCustomObject]@{
          Path = $file.FullName
          Line = $match.LineNumber
          Text = $match.Line.Trim()
        }
      }
    }
  }
}

Write-Host "Chrome Extension Security Scan"
Write-Host "Project: $resolvedProjectPath"
Write-Host ""

if ($findings.Count -eq 0) {
  Write-Host "No high-confidence hardcoded secrets were found." -ForegroundColor Green
} else {
  Write-Host "Potential secrets found:" -ForegroundColor Red
  foreach ($finding in $findings) {
    Write-Host "$($finding.Path):$($finding.Line): $($finding.Text)"
  }
}

Write-Host ""
Write-Host "Manual checks still required:"
Write-Host "- Check screenshots and docs for visible tokens."
Write-Host "- Confirm .gitignore excludes .env, *.pem, *.crx, and packed zip files."
Write-Host "- Confirm manifest permissions are minimal."
Write-Host "- Confirm content scripts do not perform privileged API fetches with user secrets."
