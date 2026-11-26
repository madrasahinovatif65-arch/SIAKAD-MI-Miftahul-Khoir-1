@echo off
setlocal
set "PROJECT_DIR=%~dp0"
set "CONFIG_FILE=%PROJECT_DIR%siakad-app\telegram-mcp.config.json"
set "LISTENER_FILE=%PROJECT_DIR%siakad-app\telegram-listener.mjs"

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $config=Get-Content -Raw -LiteralPath '%CONFIG_FILE%' | ConvertFrom-Json; $server=$config.mcpServers.'telegram-bot'; if (!$server.env.TELEGRAM_BOT_TOKEN -or !$server.env.TELEGRAM_ALLOWED_CHAT_IDS) { throw 'Telegram token atau allowlist belum disetel di config.' }; $env:TELEGRAM_BOT_TOKEN=$server.env.TELEGRAM_BOT_TOKEN; $env:TELEGRAM_ALLOWED_CHAT_IDS=$server.env.TELEGRAM_ALLOWED_CHAT_IDS; $env:OPENAI_BASE_URL='http://localhost:20128/v1'; $env:OPENAI_API_KEY='9router'; $env:OPENAI_MODEL='oc/deepseek-v4.1-flash-free'; Set-Location -LiteralPath '%PROJECT_DIR%siakad-app'; node '%LISTENER_FILE%'"

if errorlevel 1 (
  echo.
  echo Telegram listener berhenti dengan error. Lihat pesan di atas.
  pause
)

endlocal