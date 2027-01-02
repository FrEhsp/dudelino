; NSIS hooks for the Windows installer (bundle.windows.nsis.installerHooks).
;
; tauri.windows.conf.json (Dudelino) must name this file as well. Until 0.6.14
; it said null there, so none of this was in the setup.
;
; WebView2: tauri.conf.json sets webviewInstallMode to "skip". Dudelino brings
; WebView2 along and leaves this part out. Tauri's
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
; aside, and never runs the template's check. Windows allows moving a file in
; use, unless the other one forbids it. The old file is deleted at the end; if
; the setup fails in between, it comes back. What happened is written to
; DUDELINO_LOG, with the error numbers of Windows.

!define DUDELINO_ALT "$INSTDIR\Dudelino-alt.exe"
!define DUDELINO_LOG "$TEMP\Dudelino-Update.log"
; 0: no update from inside the app. 1: this setup has moved the old program
; aside. 2: it could not be moved, the new program goes over the old one.
Var DudelinoZurSeite

!macro DudelinoLog text
  Push $R8
  Push $R9
  System::Call 'KERNEL32::GetTickCount() i .R9'
  ClearErrors
  FileOpen $R8 "${DUDELINO_LOG}" a
  ${IfNot} ${Errors}
    FileSeek $R8 0 END
    FileWrite $R8 "$R9 ${text}$\r$\n"
    FileClose $R8
  ${EndIf}
  ClearErrors
  Pop $R9
  Pop $R8
!macroend

!define TONUINO_WEBVIEW2_CLIENT "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define TONUINO_WEBVIEW2_URL "https://go.microsoft.com/fwlink/p/?LinkId=2124703"

!macro NSIS_HOOK_PREINSTALL
  Push $0
  Push $1

  !if "${INSTALLWEBVIEW2MODE}" == "skip"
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
      StrCpy $1 "Für Dudelino fehlt noch ein kostenloser Baustein von Microsoft (WebView2).$\r$\n$\r$\nWir öffnen jetzt die Microsoft-Seite: Lade die Datei dort herunter, installiere sie und starte dieses Setup danach noch einmal."
    ${Else}
      StrCpy $1 "Dudelino still needs a free component from Microsoft (WebView2).$\r$\n$\r$\nWe will now open the Microsoft page: download the file there, install it and then run this setup again."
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
  !endif

  StrCpy $DudelinoZurSeite 0
  Delete "${DUDELINO_LOG}"
  ${If} $UpdateMode = 1
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    Push $2
    Push $3
    Push $4
    !insertmacro DudelinoLog "start"
    StrCpy $DudelinoZurSeite 2
    StrCpy $1 0
    StrCpy $4 ""
    ${Do}
      ; Windows does not open the file of a running program for writing. Asked
      ; with full sharing (7): FileOpen would also fail when somebody only
      ; looks at the file, a virus scanner for example. After 5 seconds the
      ; rest is tried anyway. $2: error of opening, $3: error of moving.
      System::Call 'KERNEL32::CreateFile(t "$INSTDIR\${MAINBINARYNAME}.exe", i 0xC0000000, i 7, p 0, i 3, i 0, p 0) p .r0 ?e'
      Pop $2
      ${If} $0 P<> -1
        System::Call 'KERNEL32::CloseHandle(p r0)'
        StrCpy $2 0
      ${EndIf}
      StrCpy $3 "-"
      ${If} $2 = 0
      ${OrIf} $1 > 25
        Delete "${DUDELINO_ALT}"
        System::Call 'KERNEL32::MoveFileEx(t "$INSTDIR\${MAINBINARYNAME}.exe", t "${DUDELINO_ALT}", i 0) i .r0 ?e'
        Pop $3
        ${If} $0 <> 0
          StrCpy $3 0
          StrCpy $DudelinoZurSeite 1
        ${EndIf}
      ${EndIf}
      ${If} $4 != "$2 $3"
        StrCpy $4 "$2 $3"
        !insertmacro DudelinoLog "try $1: open $2, move $3"
      ${EndIf}
      ${If} $DudelinoZurSeite = 1
        ${ExitDo}
      ${EndIf}
      IntOp $1 $1 + 1
      Sleep 200
    ${LoopUntil} $1 >= 600
    ; Not moved: the new program goes over the old one. If even that fails,
    ; the setup asks whether to try again.
    !insertmacro DudelinoLog "end $1: $DudelinoZurSeite"
    ClearErrors
    Pop $4
    Pop $3
    Pop $2
  ${EndIf}

  Pop $1
  Pop $0
!macroend

; The template's check, left out for an update from inside the app.
!macroundef CheckIfAppIsRunning
!macro CheckIfAppIsRunning executablePath productName
  !define DUDELINO_ID ${__LINE__}
  ${If} $DudelinoZurSeite = 0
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
  ${If} $DudelinoZurSeite <> 0
    !insertmacro DudelinoLog "failed"
  ${EndIf}
  ${If} $DudelinoZurSeite = 1
    ; The new program file may be there in part. MAINBINARYNAME is not known yet
    ; where this file is read.
    Delete "$INSTDIR\Dudelino.exe"
    Rename "${DUDELINO_ALT}" "$INSTDIR\Dudelino.exe"
  ${EndIf}
FunctionEnd

!macro NSIS_HOOK_POSTINSTALL
  ${If} $DudelinoZurSeite <> 0
    !insertmacro DudelinoLog "done"
  ${EndIf}
  Delete "${DUDELINO_ALT}"
  StrCpy $DudelinoZurSeite 0
  ClearErrors
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "${DUDELINO_ALT}"
  ClearErrors
!macroend
