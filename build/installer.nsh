; Diseño del instalador de Peaksafio 1: fondo negro, texto blanco y barra de
; progreso naranja. electron-builder lo incluye solo (nsis.include).
;
; Cada parte va dentro de su propio "macro": si electron-builder no usa uno,
; esa parte simplemente no se aplica y el instalador se compila igual.

; Negro del launcher (#0D0907) para el encabezado, la bienvenida y el final.
!ifdef MUI_BGCOLOR
  !undef MUI_BGCOLOR
!endif
!define MUI_BGCOLOR "0D0907"
!ifdef MUI_TEXTCOLOR
  !undef MUI_TEXTCOLOR
!endif
!define MUI_TEXTCOLOR "FFFFFF"

; Barra de progreso continua (sin bloques).
InstProgressFlags smooth

; Pinta de negro la parte de abajo de la ventana y pone los botones en modo
; oscuro. Se aplica en cada pantalla (no pasa nada si se repite).
!macro peakDarkFrame
  Push $1
  SetCtlColors $HWNDPARENT FFFFFF 0D0907
  GetDlgItem $1 $HWNDPARENT 1028
  SetCtlColors $1 /BRANDING 7A6E66 0D0907
  GetDlgItem $1 $HWNDPARENT 1
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
  GetDlgItem $1 $HWNDPARENT 2
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
  GetDlgItem $1 $HWNDPARENT 3
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
  Pop $1
!macroend

; Instala siempre "solo para mí" (como hasta ahora por defecto), así no sale
; la pantalla de elegir usuario. En las actualizaciones no se toca nada.
!macro customInstallMode
  ${ifNot} ${isUpdated}
    StrCpy $isForceCurrentInstall "1"
  ${endif}
!macroend

; ---------- Bienvenida ----------
!macro customWelcomePage
  !ifndef BUILD_UNINSTALLER
    !define MUI_WELCOMEPAGE_TITLE "Bienvenido a Peaksafio 1"
    !define MUI_WELCOMEPAGE_TEXT "Vamos a instalar el launcher oficial de Peaksafio 1.$\r$\n$\r$\nCon él vas a tener Minecraft, los mods y todo lo del evento listo para jugar.$\r$\n$\r$\nPresiona Siguiente para continuar."
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW peakWelcomeShow
    !insertmacro MUI_PAGE_WELCOME
    Function peakWelcomeShow
      !insertmacro peakDarkFrame
    FunctionEnd
  !endif
!macroend

; ---------- Instalando: fondo negro y barra naranja ----------
!macro customPageAfterChangeDir
  !ifndef BUILD_UNINSTALLER
  !ifndef MUI_PAGE_CUSTOMFUNCTION_SHOW
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW peakInstFilesShow
    Function peakInstFilesShow
      !insertmacro peakDarkFrame
      Push $0
      Push $1
      FindWindow $0 "#32770" "" $HWNDPARENT
      SetCtlColors $0 FFFFFF 0D0907
      ; Texto de lo que se está instalando
      GetDlgItem $1 $0 1006
      SetCtlColors $1 FFFFFF 0D0907
      ; Barra de progreso: sin el estilo de Windows para poder pintarla
      GetDlgItem $1 $0 1004
      System::Call 'uxtheme::SetWindowTheme(p r1, w " ", w " ")'
      SendMessage $1 0x0409 0 0x001F8AFF ; color de la barra: naranja #FF8A1F
      SendMessage $1 0x2001 0 0x001E2226 ; fondo de la barra: #26221E
      ; Lista de detalles (si el jugador la abre)
      GetDlgItem $1 $0 1016
      SendMessage $1 0x1001 0 0x0007090D
      SendMessage $1 0x1026 0 0x0007090D
      SendMessage $1 0x1024 0 0x00DDDDDD
      Pop $1
      Pop $0
    FunctionEnd
  !endif
  !endif
!macroend

; ---------- Final ----------
!macro customFinishPage
  !ifndef BUILD_UNINSTALLER
    !define MUI_FINISHPAGE_TITLE "¡Listo para jugar!"
    !define MUI_FINISHPAGE_TEXT "Peaksafio 1 Launcher quedó instalado.$\r$\n$\r$\nPresiona Terminar para cerrar este asistente."
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_TEXT "Abrir Peaksafio 1 ahora"
    !define MUI_FINISHPAGE_RUN_FUNCTION peakStartApp
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW peakFinishShow
    !insertmacro MUI_PAGE_FINISH

    Function peakStartApp
      Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
    FunctionEnd

    ; La casilla "Abrir" sale con letra negra sobre negro si no se le quita
    ; el estilo de Windows.
    Function peakFinishShow
      !insertmacro peakDarkFrame
      System::Call 'uxtheme::SetWindowTheme(p $mui.FinishPage.Run, w " ", w " ")'
      SetCtlColors $mui.FinishPage.Run FFFFFF 0D0907
    FunctionEnd
  !endif
!macroend
