@echo off
setlocal
for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSDIR=%%i"
if not defined VSDIR exit /b 1
call "%VSDIR%\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
set "CMAKETOOLS=%VSDIR%\Common7\IDE\CommonExtensions\Microsoft\CMake"
set "PATH=%CMAKETOOLS%\CMake\bin;%CMAKETOOLS%\Ninja;%PATH%"
cmake -S . -B build/release -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_TRY_COMPILE_CONFIGURATION=Release || exit /b 1
cmake --build build/release --parallel 4 || exit /b 1
ctest --test-dir build/release --output-on-failure
