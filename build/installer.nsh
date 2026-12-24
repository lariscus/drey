; NSIS additions for the Drey installer (electron-builder `nsis.include`).
;
; Uninstall asks a running Drey Service to end before files are deleted
; (stop-drey-service.ps1): the service and its tray icon run on Drey's own
; program file. An update is not touched. Then comes electron-builder's own
; check for programs still running from the install folder, unchanged: it
; also covers a service that did not answer.
;
; Uninstall removes Drey Service's start with Windows (req-165, ADR-0092):
; the per-user `Run` value `DreyService` the service writes while
; Settings -> Background service -> Start with Windows is on. Without it an
; uninstalled Drey would leave a log-in entry pointing at a wscript
; launcher whose binary is gone. A missing value is ignored. An update runs
; the old uninstaller too (`--updated`): the entry stays then.
;
; So does what Windows knows of the notifications of Drey Service: its app id,
; the class for the clicks and the shortcut Electron may have made for them
; (electron/service-window/app-registration.ts has the same names). All of
; this lies with the user, so it goes for the one who uninstalls: of a Drey
; installed for all users the entries of the others stay behind.

; electron-builder leaves these two out once `customCheckAppRunning` exists,
; and its own check needs them.
!include "LogicLib.nsh"
!include "getProcessInfo.nsh"
Var pid

!macro dreyStopService
  Push $0
  InitPluginsDir
  File "/oname=$PLUGINSDIR\stop-drey-service.ps1" "${BUILD_RESOURCES_DIR}\stop-drey-service.ps1"
  DetailPrint "Asking Drey Service to end..."
  nsExec::Exec /TIMEOUT=40000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\stop-drey-service.ps1" -InstallDir "$INSTDIR"'
  Pop $0
  Pop $0
!macroend

!macro customCheckAppRunning
  !ifdef BUILD_UNINSTALLER
    ${ifNot} ${isUpdated}
      !insertmacro dreyStopService
    ${endIf}
  !endif
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "DreyService"
    DeleteRegKey HKCU "Software\Classes\AppUserModelId\de.lariscus.drey.service"
    DeleteRegKey HKCU "Software\Classes\CLSID\{6025FDB0-E01F-4229-B71D-4F307C2B3DBC}"
    Push $0
    ReadEnvStr $0 APPDATA
    Delete "$0\Microsoft\Windows\Start Menu\Programs\Drey Service.lnk"
    Pop $0
  ${endIf}
!macroend
