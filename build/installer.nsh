; NSIS additions for the Drey installer (electron-builder `nsis.include`).
;
; Uninstall asks a running Drey Service to end before files are deleted
; (stop-drey-service.ps1), and removes the folder in its home that it runs
; from; the rest of that home is the user's. A service that does not leave
; in time is ended there. Then comes electron-builder's own check for
; programs still running from the install folder, unchanged.
;
; An installation, which may be an update the owner started by hand, tells
; the service first (announce-update.ps1): one that runs from its own folder
; goes on, one that runs from the install folder hands its work over. When
; Drey itself updates, it has said so already; the installer says it again as
; soon as it is there, so that the service knows for whom it waits.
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
; (electron/service-window/app-registration.ts has the same names), and the
; entry for the way back to the last version that worked (electron/own-
; versions/compose.ts): it would start a helper that finds no Drey. All of
; this lies with the user, so it goes for the one who uninstalls: of a Drey
; installed for all users the entries of the others stay behind.
;
; The same goes for the speech program and the voices that Drey fetched on the
; user's word (plugins/voice/main/voice-places.ts names the folder), several
; hundred MB that nothing but Drey uses, and for the Node that New plugin...
; fetched (electron/plugin-projects/).

; electron-builder leaves these two out once `customCheckAppRunning` exists,
; and its own check needs them.
!include "LogicLib.nsh"
!include "getProcessInfo.nsh"
Var pid

!macro dreyAnnounceUpdate OPTIONS
  Push $0
  InitPluginsDir
  File "/oname=$PLUGINSDIR\announce-update.ps1" "${BUILD_RESOURCES_DIR}\announce-update.ps1"
  nsExec::Exec /TIMEOUT=90000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\announce-update.ps1" -InstallDir "$INSTDIR" ${OPTIONS}'
  Pop $0
  Pop $0
!macroend

!macro customInit
  ${if} ${isUpdated}
    !insertmacro dreyAnnounceUpdate "-OwnFolderOnly"
  ${endIf}
!macroend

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
  !else
    !insertmacro dreyAnnounceUpdate ""
  !endif
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
!macroend

; By `rd` and not by `RMDir /r`, which goes into a linked folder and empties
; it: `rd` takes the link alone. The command reads the path from the
; environment itself, so no character of it means anything to the command.
!macro dreyRemoveFetched
  Push $0
  ReadEnvStr $0 LOCALAPPDATA
  ${if} $0 != ""
    nsExec::Exec '"$SYSDIR\cmd.exe" /d /v:off /c rd /s /q "%LOCALAPPDATA%\Drey\voice"'
    Pop $0
    nsExec::Exec '"$SYSDIR\cmd.exe" /d /v:off /c rd /s /q "%LOCALAPPDATA%\Drey\plugin-tools"'
    Pop $0
    ReadEnvStr $0 LOCALAPPDATA
    RMDir "$0\Drey"
  ${endIf}
  Pop $0
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "DreyService"
    DeleteRegKey HKCU "Software\Classes\AppUserModelId\de.lariscus.drey.service"
    DeleteRegKey HKCU "Software\Classes\CLSID\{6025FDB0-E01F-4229-B71D-4F307C2B3DBC}"
    Push $0
    ReadEnvStr $0 APPDATA
    Delete "$0\Microsoft\Windows\Start Menu\Programs\Drey Service.lnk"
    Delete "$0\Microsoft\Windows\Start Menu\Programs\Drey, last version that worked.lnk"
    Pop $0
    !insertmacro dreyRemoveFetched
  ${endIf}
!macroend
