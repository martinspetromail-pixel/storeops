# StoreOps gas price watch
# Checks GasBuddy for regular gas prices in each town and warns you when
# another station is cheaper than your own. Settings live in settings.json.
#
#   check-gas-prices.ps1          normal hourly run (quiet unless something changed)
#   check-gas-prices.ps1 -Test    show every station it found and send a test alert
#   check-gas-prices.ps1 -FromFile sample.json   use a saved GasBuddy reply (for testing)

param(
    [switch]$Test,
    [string]$FromFile = ""
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$here      = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfg       = Get-Content (Join-Path $here 'settings.json') -Raw | ConvertFrom-Json
$stateFile = Join-Path $here 'last-alerts.json'
$logFile   = Join-Path $here 'gas-watch.log'

function Say([string]$msg) {
    $line = (Get-Date -Format 'yyyy-MM-dd HH:mm') + '  ' + $msg
    Add-Content -Path $logFile -Value $line
    if ($Test) { Write-Host $msg }
}

function Setting($name, $default) {
    if ($cfg.PSObject.Properties.Name -contains $name -and $null -ne $cfg.$name -and "$($cfg.$name)" -ne '') { return $cfg.$name }
    return $default
}

# ---------- notifications ----------

function Send-Alert([string]$title, [string]$body) {
    $shown = $false
    if (Setting 'DesktopPopup' $true) {
        try {
            [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
            [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
            $t = [Security.SecurityElement]::Escape($title)
            $b = [Security.SecurityElement]::Escape($body)
            $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
            $xml.LoadXml("<toast duration=`"long`"><visual><binding template=`"ToastGeneric`"><text>$t</text><text>$b</text></binding></visual><audio src=`"ms-winsoundevent:Notification.Default`"/></toast>")
            $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
            $appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
            [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
            $shown = $true
        } catch {
            Say "Desktop popup failed: $($_.Exception.Message)"
        }
    }
    $topic = Setting 'PhoneTopic' ''
    if ($topic -ne '') {
        try {
            $bytes = [Text.Encoding]::UTF8.GetBytes($body)
            Invoke-RestMethod -Method Post -Uri ("https://ntfy.sh/" + $topic) -Body $bytes `
                -Headers @{ Title = $title; Tags = 'fuelpump' } -UseBasicParsing | Out-Null
            $shown = $true
        } catch {
            Say "Phone alert failed: $($_.Exception.Message)"
        }
    }
    if (-not $shown) { Say "ALERT (not shown anywhere): $title - $body" }
}

# ---------- GasBuddy ----------

$query = @'
query LocationBySearchTerm($brandId: Int, $cursor: String, $fuel: Int, $lat: Float, $lng: Float, $maxAge: Int, $search: String) {
  locationBySearchTerm(lat: $lat, lng: $lng, search: $search) {
    stations(brandId: $brandId, cursor: $cursor, fuel: $fuel, lat: $lat, lng: $lng, maxAge: $maxAge) {
      count
      cursor { next }
      results {
        id
        name
        address { line1 locality region }
        prices {
          fuelProduct
          cash { price postedTime }
          credit { price postedTime }
        }
      }
    }
  }
}
'@

$script:web  = $null
$script:csrf = $null
$ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

function Open-GasBuddy {
    $script:web = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $page = Invoke-WebRequest -Uri 'https://www.gasbuddy.com/home' -WebSession $script:web -UserAgent $ua -UseBasicParsing
    $m = [regex]::Match($page.Content, 'gbcsrf\W{1,6}([0-9]+\.[A-Za-z0-9+/=]+)')
    if ($m.Success) { $script:csrf = $m.Groups[1].Value } else { $script:csrf = '1.+Qw4hH/vdM0Kvscg' }
}

function Get-Stations([string]$search) {
    if ($FromFile -ne '') {
        $raw = Get-Content (Join-Path $here $FromFile) -Raw | ConvertFrom-Json
        return @($raw.data.locationBySearchTerm.stations.results)
    }
    if ($null -eq $script:web) { Open-GasBuddy }
    $all = @()
    $cursor = $null
    for ($page = 0; $page -lt 3; $page++) {
        $vars = @{ fuel = 1; maxAge = 0; search = $search }
        if ($cursor) { $vars.cursor = $cursor }
        $body = @{ operationName = 'LocationBySearchTerm'; variables = $vars; query = $query } | ConvertTo-Json -Depth 5 -Compress
        $resp = Invoke-WebRequest -Uri 'https://www.gasbuddy.com/graphql' -Method Post -WebSession $script:web -UserAgent $ua `
            -ContentType 'application/json' -Body $body -UseBasicParsing `
            -Headers @{ 'apollo-require-preflight' = 'true'; 'gbcsrf' = $script:csrf; 'Referer' = 'https://www.gasbuddy.com/home'; 'Origin' = 'https://www.gasbuddy.com' }
        $json = $resp.Content | ConvertFrom-Json
        $st = $json.data.locationBySearchTerm.stations
        if ($null -eq $st) { throw "GasBuddy gave no stations for '$search'" }
        $all += @($st.results)
        $cursor = $st.cursor.next
        if (-not $cursor -or $all.Count -ge [int]$st.count) { break }
    }
    return $all
}

# Regular-gas price for one station: posted (credit) price, else cash. $null if none or too old.
function Get-RegularPrice($station, [double]$maxAgeHours) {
    foreach ($p in @($station.prices)) {
        if ($p.fuelProduct -ne 'regular_gas') { continue }
        foreach ($kind in @('credit', 'cash')) {
            $x = $p.$kind
            if ($null -eq $x -or $null -eq $x.price -or [double]$x.price -le 0) { continue }
            $age = $null
            if ($x.postedTime) {
                try { $age = ((Get-Date).ToUniversalTime() - ([DateTimeOffset]::Parse($x.postedTime)).UtcDateTime).TotalHours } catch { }
            }
            if ($null -ne $age -and $age -gt $maxAgeHours) { return $null }
            return [pscustomobject]@{ Price = [double]$x.price; AgeHours = $age }
        }
    }
    return $null
}

function Describe($s) {
    $where = ''
    if ($s.address -and $s.address.line1) { $where = ' (' + $s.address.line1 + ')' }
    return $s.name + $where
}

# ---------- main ----------

$state = @{ alerted = @{}; failures = 0; failureAlertSent = $false }
if (Test-Path $stateFile) {
    try {
        $saved = Get-Content $stateFile -Raw | ConvertFrom-Json
        foreach ($p in $saved.alerted.PSObject.Properties) { $state.alerted[$p.Name] = [double]$p.Value }
        $state.failures = [int]$saved.failures
        $state.failureAlertSent = [bool]$saved.failureAlertSent
    } catch { }
}

$startHour = [int](Setting 'StartHour' 6)
$endHour   = [int](Setting 'EndHour' 22)
$hour = (Get-Date).Hour
if (-not $Test -and ($hour -lt $startHour -or $hour -ge $endHour)) { exit 0 }

$maxAge   = [double](Setting 'IgnorePricesOlderThanHours' 24)
$minCents = [double](Setting 'AlertWhenCheaperByAtLeast' 0.1)
$alerts   = @()
$failed   = $false

foreach ($town in @($cfg.Towns)) {
    try {
        $stations = Get-Stations $town.Search
    } catch {
        Say "$($town.Name): could not read GasBuddy - $($_.Exception.Message)"
        $failed = $true
        continue
    }
    $places = @($town.Localities | ForEach-Object { $_.ToLower() })
    $local = @($stations | Where-Object { $_.address -and ($places -contains ("" + $_.address.locality).ToLower()) })

    $mine = @($local | Where-Object { $_.name -match $town.MyStationName })
    if ($town.MyStationAddress) { $mine = @($mine | Where-Object { ("" + $_.address.line1) -match $town.MyStationAddress }) }

    if ($Test) {
        Write-Host ""
        Write-Host "=== $($town.Name): $($local.Count) stations in town ($($stations.Count) found nearby) ==="
        foreach ($s in $local) {
            $pr = Get-RegularPrice $s 100000
            $txt = 'no price'
            if ($pr) { $txt = $pr.Price.ToString('0.0'); if ($null -ne $pr.AgeHours) { $txt += ('  (' + [math]::Round($pr.AgeHours, 1) + ' h old)') } }
            $tag = '   '
            if ($mine -contains $s) { $tag = 'ME ' }
            Write-Host ("  $tag" + (Describe $s) + '  ->  ' + $txt)
        }
    }

    if ($mine.Count -eq 0) { Say "$($town.Name): could not find your station (MyStationName '$($town.MyStationName)')"; continue }
    if ($mine.Count -gt 1) { Say "$($town.Name): more than one station matches yours - set MyStationAddress in settings.json"; continue }

    $myPrice = Get-RegularPrice $mine[0] $maxAge
    if ($null -eq $myPrice) { Say "$($town.Name): your station has no recent regular price on GasBuddy"; continue }

    foreach ($s in $local) {
        if ($s.id -eq $mine[0].id) { continue }
        $key = $town.Name + '|' + $s.id
        $pr = Get-RegularPrice $s $maxAge
        if ($null -ne $pr -and ($myPrice.Price - $pr.Price) -ge ($minCents - 0.001)) {
            if (-not $state.alerted.ContainsKey($key) -or $state.alerted[$key] -ne $pr.Price) {
                $alerts += ("$($town.Name): " + (Describe $s) + ' is ' + $pr.Price.ToString('0.0') + ' - you are ' + $myPrice.Price.ToString('0.0'))
            }
            $state.alerted[$key] = $pr.Price
        } elseif ($null -ne $pr) {
            $state.alerted.Remove($key)   # no longer cheaper; alert again if it drops later
        }
    }
    Say ("$($town.Name): checked, your price " + $myPrice.Price.ToString('0.0'))
}

if ($failed) {
    $state.failures++
    if ($state.failures -ge 3 -and -not $state.failureAlertSent) {
        Send-Alert 'Gas price check not working' 'GasBuddy could not be read 3 times in a row. See gas-watch.log in the gas-watch folder.'
        $state.failureAlertSent = $true
    }
} else {
    $state.failures = 0
    $state.failureAlertSent = $false
}

if ($alerts.Count -gt 0) {
    Send-Alert 'Someone is cheaper than you' ($alerts -join "`n")
    foreach ($a in $alerts) { Say "ALERT $a" }
} elseif ($Test) {
    Send-Alert 'Gas price watch test' 'Alerts are working. No one is cheaper right now.'
}

@{ alerted = $state.alerted; failures = $state.failures; failureAlertSent = $state.failureAlertSent } |
    ConvertTo-Json -Depth 4 | Set-Content -Path $stateFile
