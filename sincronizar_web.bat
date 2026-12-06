@echo off
title Sincronizar web ValidaSPEI hacia Android APK
echo Copiando archivos actualizados de ValidaSPEI a ValidaSPEI_Android\app\src\main\assets\www ...
powershell -NoProfile -Command "$src='g:\Mi unidad\AppsCreadas\ValidaSPEI'; $dst='g:\Mi unidad\AppsCreadas\ValidaSPEI_Android\app\src\main\assets\www'; if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }; New-Item -ItemType Directory -Force -Path $dst | Out-Null; Copy-Item \"$src\index.html\",\"$src\manifest.json\",\"$src\sw.js\" $dst; Copy-Item \"$src\css\",\"$src\js\",\"$src\icons\",\"$src\libs\" $dst -Recurse"
echo.
echo Listo! Assets sincronizados correctamente.
pause
