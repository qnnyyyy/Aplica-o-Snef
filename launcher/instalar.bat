@echo off
cd /d "%~dp0"
taskkill /IM SnefCount.exe /T /F >nul 2>&1
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /out:SnefCount.exe /win32icon:snef.ico /r:System.Windows.Forms.dll /r:System.Drawing.dll SnefCount.cs
if errorlevel 1 (
    pause
    exit /b 1
)
set "PASTA=%~dp0"
powershell -NoProfile -Command "$a = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'SnefCount.lnk')); $a.TargetPath = Join-Path $env:PASTA 'SnefCount.exe'; $a.WorkingDirectory = $env:PASTA; $a.Save()"
echo SnefCount criado na area de trabalho.
