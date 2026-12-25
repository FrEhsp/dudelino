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
; starts this setup and ends right after. The template's check for a running
; program comes after this hook. It asks Windows who still uses the program
; file and gives up ("Failed to kill Dudelino") when that one cannot be closed:
; the old program while it is ending, or a service of Windows itself (seen on
; ARM, which translates the program and keeps its file open; a virus scanner
; may do the same). So wait here until the file is free. After 5 seconds also
; try to move it aside: Windows allows that for a program in use, unless the
; other one forbids it, and nobody uses the new file. The old one goes at the
; end, or with the next update. At most 2 minutes.

!define DUDELINO_ALT "$INSTDIR\Dudelino-alt.exe"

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

  ${If} $UpdateMode = 1
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    StrCpy $1 0
    ${Do}
      ; Windows does not open the file of a running program for writing.
      ClearErrors
      FileOpen $0 "$INSTDIR\${MAINBINARYNAME}.exe" a
      ${IfNot} ${Errors}
        FileClose $0
        ${ExitDo}
      ${EndIf}
      IntOp $1 $1 + 1
      ${If} $1 > 25
        Delete "${DUDELINO_ALT}"
        ClearErrors
        Rename "$INSTDIR\${MAINBINARYNAME}.exe" "${DUDELINO_ALT}"
        ${IfNot} ${Errors}
          ${ExitDo}
        ${EndIf}
      ${EndIf}
      Sleep 200
    ${LoopUntil} $1 >= 600
    ClearErrors
  ${EndIf}

  Pop $1
  Pop $0
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Delete "${DUDELINO_ALT}"
  ClearErrors
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "${DUDELINO_ALT}"
  ClearErrors
!macroend
