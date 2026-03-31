@echo off
"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p1234 < "%~dp0setup.sql"
if %errorlevel% equ 0 (
    echo SETUP_SUCCESS
) else (
    echo SETUP_FAILED
)
