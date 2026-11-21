[IO.File]::WriteAllText("$env:TEMP\sap-b5.json",'{}')
$b='http://localhost:8099'; $jar="$env:TEMP\sap-jar.txt"; Remove-Item $jar -ErrorAction SilentlyContinue
function C { param([string]$label,[string[]]$a) $o = & curl.exe -s -o NUL -w "%{http_code}" @a; "{0,-48} {1}" -f $label,$o }
"--- unauthenticated"
C "GET /api/admin/sessions" @("$b/api/admin/sessions")
C "GET /api/admin/files" @("$b/api/admin/files")
C "GET /api/admin/products" @("$b/api/admin/products")
C "GET /api/admin/pricing" @("$b/api/admin/pricing")
C "POST /api/admin/products" @("-X","POST","-H","Content-Type: application/json","-d","@$env:TEMP\sap-b5.json","$b/api/admin/products")
C "POST /api/admin/upload" @("-X","POST","-F","file=@package.json","$b/api/admin/upload")
C "DELETE /api/admin/files/x" @("-X","DELETE","$b/api/admin/files/x")
C "GET /api/admin/payment-links" @("$b/api/admin/payment-links")
C "GET /api/careers/admin/jobs" @("$b/api/careers/admin/jobs")
C "GET /api/careers/admin/applications" @("$b/api/careers/admin/applications")
C "POST /api/careers/admin/analyze-jd" @("-X","POST","$b/api/careers/admin/analyze-jd")
C "GET careers cv" @("$b/api/careers/admin/applications/00000000-0000-4000-8000-000000000000/cv")
C "old POST /api/careers/admin/login" @("-X","POST","-d","@$env:TEMP\sap-b5.json","$b/api/careers/admin/login")
"--- public"
C "GET /api/products" @("$b/api/products")
C "GET /api/pricing" @("$b/api/pricing")
C "GET /api/careers/jobs" @("$b/api/careers/jobs")
C "GET /api/package-info/x (404 expected)" @("$b/api/package-info/x")
C "GET /api/download/x (404 expected)" @("$b/api/download/x")
C "GET /api/payment-link/x (404 expected)" @("$b/api/payment-link/x")
C "GET /api/auth/session" @("$b/api/auth/session")
"session body: " + (curl.exe -s "$b/api/auth/session")
"--- login"
$wrong="@$env:TEMP\sap-b1.json"; [IO.File]::WriteAllText("$env:TEMP\sap-b1.json",'{"email":"test.admin@example.test","password":"nope"}')
C "login wrong password" @("-X","POST","-H","Content-Type: application/json","-d",$wrong,"$b/api/auth/login")
"wrong pw body: " + (curl.exe -s -X POST -H "Content-Type: application/json" -d $wrong "$b/api/auth/login")
$wrongE="@$env:TEMP\sap-b2.json"; [IO.File]::WriteAllText("$env:TEMP\sap-b2.json",'{"email":"x@y.z","password":"throwaway-Pass-123"}')
"wrong email body: " + (curl.exe -s -X POST -H "Content-Type: application/json" -d $wrongE "$b/api/auth/login")
C "login cross-origin Origin (403 expected)" @("-X","POST","-H","Origin: https://evil.test","-H","Content-Type: application/json","-d",$wrong,"$b/api/auth/login")
$good="@$env:TEMP\sap-b3.json"; [IO.File]::WriteAllText("$env:TEMP\sap-b3.json",'{"email":"  Test.Admin@EXAMPLE.test ","password":"throwaway-Pass-123"}')
"login good (headers):"
curl.exe -s -i -c $jar -X POST -H "Content-Type: application/json" -d $good "$b/api/auth/login" | Select-String -Pattern "HTTP/|Set-Cookie" | ForEach-Object { ($_.Line -replace '(sap_admin_session=)[^;]+','$1<redacted>') }
"--- with cookie"
C "GET /api/admin/sessions" @("-b",$jar,"$b/api/admin/sessions")
C "GET /api/admin/files" @("-b",$jar,"$b/api/admin/files")
C "GET /api/admin/products" @("-b",$jar,"$b/api/admin/products")
C "GET /api/careers/admin/jobs" @("-b",$jar,"$b/api/careers/admin/jobs")
C "GET /api/careers/admin/applications" @("-b",$jar,"$b/api/careers/admin/applications")
C "POST admin/products cross-origin (403 expected)" @("-b",$jar,"-X","POST","-H","Origin: https://evil.test","-H","Content-Type: application/json","-d","@$env:TEMP\sap-b5.json","$b/api/admin/products")
C "POST admin/products same-origin (400 expected)" @("-b",$jar,"-X","POST","-H","Origin: $b","-H","Content-Type: application/json","-d","@$env:TEMP\sap-b5.json","$b/api/admin/products")
"session body: " + (curl.exe -s -b $jar "$b/api/auth/session")
"--- SSR"
"/admin no cookie:"; curl.exe -s -i "$b/admin" | Select-String -Pattern "HTTP/|^location" 
"/admin-login no cookie:"; curl.exe -s -i "$b/admin-login" | Select-String -Pattern "HTTP/"
"/admin with cookie:"; curl.exe -s -i -b $jar "$b/admin" | Select-String -Pattern "HTTP/|^location"
"/admin-login with cookie:"; curl.exe -s -i -b $jar "$b/admin-login?redirect=/admin" | Select-String -Pattern "HTTP/|^location"
"/admin-login evil redirect with cookie:"; curl.exe -s -i -b $jar "$b/admin-login?redirect=//evil.test" | Select-String -Pattern "HTTP/|^location"
"--- logout"
curl.exe -s -i -b $jar -c $jar -X POST "$b/api/auth/logout" | Select-String -Pattern "HTTP/|Set-Cookie"
C "after logout, jar GET /api/admin/sessions" @("-b",$jar,"$b/api/admin/sessions")
[IO.File]::WriteAllText("$env:TEMP\sap-b4.json",'{"email":"lock@x.y","password":"bad"}')
"--- lockout (5 bad attempts then 429)"
1..6 | ForEach-Object { C "bad attempt $_" @("-X","POST","-H","Content-Type: application/json","-d","@$env:TEMP\sap-b4.json","$b/api/auth/login") }

