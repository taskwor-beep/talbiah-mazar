# PowerShell script to configure Supabase Secrets and deploy all Mazar Edge Functions
# Prerequisites: run `supabase login` first

$ProjectRef = "hgytzvhrnbkpfvgodwyn"

Write-Host "1. Linking Supabase project ($ProjectRef)..." -ForegroundColor Cyan
supabase link --project-ref $ProjectRef
if ($LASTEXITCODE -ne 0) {
    Write-Host "Please run 'supabase login' first and re-run this script." -ForegroundColor Red
    exit 1
}

$OneSignalAppId = Read-Host "Enter ONESIGNAL_APP_ID (press Enter for default a6871e60-16a7-424e-a111-f6a2ee2a5f78)"
if ([string]::IsNullOrWhiteSpace($OneSignalAppId)) {
    $OneSignalAppId = "a6871e60-16a7-424e-a111-f6a2ee2a5f78"
}
$OneSignalRestKey = Read-Host "Enter ONESIGNAL_REST_API_KEY (from OneSignal Keys & IDs)"
$ChargilySecretKey = Read-Host "Enter CHARGILY_SECRET_KEY (test_sk_... or live_sk_...)"
$ServiceRoleKey = Read-Host "Enter SUPABASE_SERVICE_ROLE_KEY (from Supabase Project Settings -> API)"

Write-Host "2. Setting Supabase Secrets..." -ForegroundColor Cyan
supabase secrets set `
    "ONESIGNAL_APP_ID=$OneSignalAppId" `
    "ONESIGNAL_REST_API_KEY=$OneSignalRestKey" `
    "CHARGILY_SECRET_KEY=$ChargilySecretKey" `
    "SUPABASE_URL=https://$ProjectRef.supabase.co" `
    "SUPABASE_SERVICE_ROLE_KEY=$ServiceRoleKey"

Write-Host "3. Deploying Edge Functions..." -ForegroundColor Cyan
supabase functions deploy send-push --no-verify-jwt
supabase functions deploy chargily-checkout --no-verify-jwt
supabase functions deploy chargily-webhook --no-verify-jwt
supabase functions deploy whatsapp-notify --no-verify-jwt

Write-Host "All Edge Functions deployed successfully!" -ForegroundColor Green
