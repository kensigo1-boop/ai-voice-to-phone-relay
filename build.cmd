@echo off
setlocal
cd /d "%~dp0"
set "FX=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319"
set "CSC=%FX%\csc.exe"
set OPT=/nologo /codepage:65001 /warnaserror+ /optimize+ /platform:x64 /r:"%FX%\WPF\UIAutomationClient.dll" /r:"%FX%\WPF\UIAutomationTypes.dll" /r:"%FX%\WPF\WindowsBase.dll" /r:System.Drawing.dll /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll
if not exist build mkdir build
if errorlevel 1 exit /b 1
"%CSC%" %OPT% /target:winexe /win32icon:branding\relay.ico /main:Asa.App /out:build\AsaCall.exe companion\*.cs || exit /b 1
copy /y Guide.html build\Guide.html >nul || exit /b 1
copy /y MUSE.md build\MUSE.md >nul || exit /b 1
copy /y DISTRIBUTION.md build\DISTRIBUTION.md >nul || exit /b 1
copy /y AI-REQUEST.md build\AI-REQUEST.md >nul || exit /b 1
if exist Muse-Simulation.html copy /y Muse-Simulation.html build\Muse-Simulation.html >nul || exit /b 1
if not exist build\extension mkdir build\extension
copy /y extension\* build\extension\ >nul || exit /b 1
if /i "%~1"=="test-http" goto http
if /i not "%~1"=="test" exit /b 0
"%CSC%" %OPT% /main:EngineTest /out:build\EngineTest.exe companion\*.cs tests\EngineTest.cs || exit /b 1
build\EngineTest.exe || exit /b 1
"%CSC%" %OPT% /main:PhoneSelection /out:build\PhoneSelection.exe companion\Phone.cs companion\Contact.cs tests\PhoneSelection.cs || exit /b 1
build\PhoneSelection.exe || exit /b 1
"%CSC%" %OPT% /main:PhoneClosure /out:build\PhoneClosure.exe companion\Phone.cs companion\Contact.cs tests\PhoneClosure.cs || exit /b 1
build\PhoneClosure.exe || exit /b 1
"%CSC%" %OPT% /main:DiagnosticTest /out:build\DiagnosticTest.exe companion\*.cs tests\DiagnosticTest.cs || exit /b 1
build\DiagnosticTest.exe || exit /b 1
node tests/build-muse.mjs || exit /b 1
copy /y Muse-Simulation.html build\Muse-Simulation.html >nul || exit /b 1
node --test tests/*.test.mjs || exit /b 1
exit /b 0
:http
"%CSC%" %OPT% /define:HTTP_FIXTURE /main:Asa.HttpTest /out:build\HttpTest.exe companion\*.cs tests\HttpTest.cs || exit /b 1
build\HttpTest.exe || exit /b 1
exit /b 0

