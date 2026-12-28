# Agent-Anweisung: Android-Debug-App parallel installieren

- Android-Debug-Builds müssen parallel zur Release-App installierbar sein. Dafür in `android/app/build.gradle` ausschließlich für `debug` die Paket-ID mit `applicationIdSuffix ".debug"` erweitern. Die resultierende ID lautet `de.huette.dangstetten.portal.debug`.
- Die Release-Paket-ID `de.huette.dangstetten.portal` darf nicht geändert werden.
- Die Debug-App soll im Launcher als `HüttenPortal (Debug)` erkennbar sein. Paketname und URL-Scheme der Debug-Variante müssen ebenfalls die `.debug`-Kennung verwenden.
- Eine lokale Debug-APK mit `npm run android:debug` erstellen. Sie liegt unter `android/app/build/outputs/apk/debug/app-debug.apk`; die Release-Datei `android/releases/HüttenPortal.apk` nicht überschreiben.
- Vor der Übergabe die Paket-ID der APK mit `apkanalyzer manifest application-id android/app/build/outputs/apk/debug/app-debug.apk` prüfen. Erwartet wird `de.huette.dangstetten.portal.debug`.
- Die vorhandene Firebase-Konfiguration ist nur für die Release-Paket-ID registriert. Debug-only-Builds überspringen deshalb das Google-Services-Plugin; native Firebase-Funktionen wie Push benötigen eine separate Firebase-Appregistrierung für `de.huette.dangstetten.portal.debug`.
- 
- # Infos
Dieses Projekt benutzt neon database, firebase auth und firebase RTDB und eine GIPHY API und das backend bildet ein cloudflare worker. 
