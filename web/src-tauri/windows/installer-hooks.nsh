; NSIS hooks for the Windows installer (bundle.windows.nsis.installerHooks).
;
; WebView2: tauri.conf.json sets webviewInstallMode to "skip". Tauri's
; "downloadBootstrapper" mode would fetch Microsoft's bootstrapper over plain
; HTTP (the NSISdl plugin has no TLS) and start it without checking its
; signature. Instead this hook checks for the WebView2 runtime the way Tauri's
; template does. If it is missing, the installer says what to do, opens
; Microsoft's download page in the default browser (over HTTPS, so the browser
; handles TLS) and stops before anything is installed.
;
; The hook runs at the start of Section Install, after the template's own
; WebView2 step. It only uses $0 and $1 and restores both.
;
; Update from inside the app (/UPDATE, src-tauri/src/update.rs): the old program
; starts this setup and ends right after. The template then asks Windows who
; still uses the program file, and gives up ("Failed to kill Dudelino") when
; that one cannot be closed. This happened every time on Windows on ARM,
; although nobody used the file any more a few seconds later. So an update goes
; another way: it waits until the file is free (at most 2 minutes), moves it
; aside, and skips the template's check. Windows allows moving a file in use,
; unless the other one forbids it. The old file is deleted at the end; if the
; setup fails in between, it comes back.

!define DUDELINO_ALT "$INSTDIR\Dudelino-alt.exe"
; 1: this setup has moved the old program aside.
Var DudelinoZurSeite

!define TONUINO_WEBVIEW2_CLIENT "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define TONUINO_WEBVIEW2_URL "https://go.microsoft.com/fwlink/p/?LinkId=2124703"

!macro NSIS_HOOK_PREINSTALL
  Push $0
  Push $1

  ; Same keys as the template: per machine (32-bit view on 64-bit Windows),
  ; then per user. No value, an empty one or 0.0.0.0 means not installed.
  ${If} ${RunningX64}
    ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\${TONUINO_WEBVIEW2_CLIENT}" "pv"
  ${Else}
    ReadRegStr $0 HKLM "SOFTWARE\${TONUINO_WEBVIEW2_CLIENT}" "pv"
  ${EndIf}
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "SOFTWARE\${TONUINO_WEBVIEW2_CLIENT}" "pv"
  ${EndIf}

  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ${If} $LANGUAGE == ${LANG_GERMAN}
      StrCpy $1 "Für TonUINO Studio fehlt noch ein kostenloser Baustein von Microsoft (WebView2).$\r$\n$\r$\nWir öffnen jetzt die Microsoft-Seite: Lade die Datei dort herunter, installiere sie und starte dieses Setup danach noch einmal."
    ${Else}
      StrCpy $1 "TonUINO Studio still needs a free component from Microsoft (WebView2).$\r$\n$\r$\nWe will now open the Microsoft page: download the file there, install it and then run this setup again."
    ${EndIf}
    ; /SD IDOK: a silent install (/S) skips the box instead of waiting for a click.
    MessageBox MB_OK|MB_ICONINFORMATION "$1" /SD IDOK
    ; Nobody would see the page during a silent install.
    ${IfNot} ${Silent}
      ExecShell "open" "${TONUINO_WEBVIEW2_URL}"
    ${EndIf}

    ${If} $LANGUAGE == ${LANG_GERMAN}
      DetailPrint "WebView2 fehlt, die Installation wurde abgebrochen."
    ${Else}
      DetailPrint "WebView2 is missing, the installation was cancelled."
    ${EndIf}
    ; Section Install has already created $INSTDIR. Leave it and remove it
    ; again if it is empty (RMDir without /r keeps anything with files in it).
    SetOutPath "$TEMP"
    RMDir "$INSTDIR"
    Pop $1
    Pop $0
    ; Ends the installation; the installer exits with code 2.
    Abort
  ${EndIf}

  StrCpy $DudelinoZurSeite 0
  ${If} $UpdateMode = 1
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    StrCpy $1 0
    ${Do}
      ; Windows does not open the file of a running program for writing. After
      ; 5 seconds the rest is tried anyway.
      ClearErrors
      FileOpen $0 "$INSTDIR\${MAINBINARYNAME}.exe" a
      ${If} ${Errors}
        StrCpy $0 ""
      ${Else}
        FileClose $0
        StrCpy $0 "frei"
      ${EndIf}
      ${If} $0 == "frei"
      ${OrIf} $1 > 25
        Delete "${DUDELINO_ALT}"
        ClearErrors
        Rename "$INSTDIR\${MAINBINARYNAME}.exe" "${DUDELINO_ALT}"
        ${IfNot} ${Errors}
          StrCpy $DudelinoZurSeite 1
          ${ExitDo}
        ${EndIf}
      ${EndIf}
      IntOp $1 $1 + 1
      Sleep 200
    ${LoopUntil} $1 >= 600
    ClearErrors
  ${EndIf}

  Pop $1
  Pop $0
!macroend

; The template's check, only left out once the old program lies aside.
!macroundef CheckIfAppIsRunning
!macro CheckIfAppIsRunning executablePath productName
  !define DUDELINO_ID ${__LINE__}
  ${If} $DudelinoZurSeite != 1
    nsis_tauri_utils::StrReplace "$(appRunning)" "{{product_name}}" "${productName}"
    Pop $R1
    nsis_tauri_utils::StrReplace "$(appRunningOkKill)" "{{product_name}}" "${productName}"
    Pop $R2
    nsis_tauri_utils::StrReplace "$(failedToKillApp)" "{{product_name}}" "${productName}"
    Pop $R3
    !insertmacro RestartManager_StartSession $R0
    ${If} $R0 != ""
      !insertmacro RestartManager_RegisterFile $R0 "${executablePath}"
      ${If} $0 = 0
        System::Call 'RSTRTMGR::RmGetList(p R0, *i .r1, *i .r2, p 0, *i .r3) i .r0'
        ; 234 (ERROR_MORE_DATA): there are some.
        ${If} $0 = 234
          IfSilent beenden_${DUDELINO_ID} 0
          ${IfThen} $PassiveMode != 1 ${|} MessageBox MB_OKCANCEL $R2 IDOK beenden_${DUDELINO_ID} IDCANCEL abbrechen_${DUDELINO_ID} ${|}
          beenden_${DUDELINO_ID}:
          System::Call 'RSTRTMGR::RmShutdown(p R0, i ${RmForceShutdown}, p 0) i .r0'
          ${If} $0 <> 0
            !insertmacro RestartManager_EndSession $R0
            Abort $R3
          ${EndIf}
          Goto weiter_${DUDELINO_ID}
          abbrechen_${DUDELINO_ID}:
          !insertmacro RestartManager_EndSession $R0
          Abort $R1
          weiter_${DUDELINO_ID}:
        ${EndIf}
      ${EndIf}
      !insertmacro RestartManager_EndSession $R0
    ${EndIf}
  ${EndIf}
  !undef DUDELINO_ID
!macroend

Function .onInstFailed
  ${If} $DudelinoZurSeite = 1
    ; The new program file may be there in part. MAINBINARYNAME is not known yet
    ; where this file is read.
    Delete "$INSTDIR\Dudelino.exe"
    Rename "${DUDELINO_ALT}" "$INSTDIR\Dudelino.exe"
  ${EndIf}
FunctionEnd

!macro NSIS_HOOK_POSTINSTALL
  Delete "${DUDELINO_ALT}"
  StrCpy $DudelinoZurSeite 0
  ClearErrors
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "${DUDELINO_ALT}"
  ClearErrors
!macroend
