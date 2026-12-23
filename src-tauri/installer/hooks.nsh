; Colours and texts of the installer. Tauri includes this file before it sets up the pages.
; The pictures come from render.mjs.
!define MUI_BGCOLOR "F7F5FC"
!define MUI_TEXTCOLOR "1B0F31"
!define MUI_INSTFILESPAGE_COLORS "1B0F31 F7F5FC"
!define MUI_INSTFILESPAGE_PROGRESSBAR "smooth"
!define MUI_HEADERIMAGE_RIGHT

!define MUI_WELCOMEPAGE_TITLE "Welcome to Jhalak"
!define MUI_WELCOMEPAGE_TEXT "Jhalak opens video, images and PDF. The window shows the controls for the file you opened, and nothing else.$\r$\n$\r$\nIt is installed for your Windows account only, so you do not need administrator rights. Settings from an earlier version stay as they are.$\r$\n$\r$\nClick Next to continue."

!define MUI_FINISHPAGE_TITLE "Jhalak is installed"
!define MUI_FINISHPAGE_TEXT "Right-click a file and choose Open with to use Jhalak once. To use it every time, make it the default app for that file type. The guide shows how."
!define MUI_FINISHPAGE_RUN_TEXT "Open Jhalak"
!define MUI_FINISHPAGE_LINK "Read the guide"
!define MUI_FINISHPAGE_LINK_LOCATION "https://jhalak-teal.vercel.app/docs"
!define MUI_FINISHPAGE_LINK_COLOR "5B3FD1"

!macro NSIS_HOOK_PREINSTALL
  ; Windows draws the bar in its own green unless the theme is off
  ${IfNot} ${Silent}
    Push $0
    FindWindow $0 "#32770" "" $HWNDPARENT
    GetDlgItem $0 $0 1004
    System::Call 'uxtheme::SetWindowTheme(p r0, w " ", w " ")'
    SendMessage $0 ${PBM_SETBARCOLOR} 0 0xD13F5B
    SendMessage $0 ${PBM_SETBKCOLOR} 0 0xEEDDE1
    Pop $0
  ${EndIf}
!macroend

; Offers Jhalak under "Open with" and in Settings > Default apps.
; Windows only lets the user pick a default app, so nothing is taken over here.

!macro JhalakType ID LABEL EXT
  WriteRegStr SHCTX "Software\Classes\Jhalak.${ID}" "" "${LABEL}"
  WriteRegStr SHCTX "Software\Classes\Jhalak.${ID}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\Jhalak.${ID}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "Jhalak.${ID}" ""
  WriteRegStr SHCTX "Software\Jhalak\Capabilities\FileAssociations" ".${EXT}" "Jhalak.${ID}"
!macroend

!macro JhalakForget ID EXT
  DeleteRegKey SHCTX "Software\Classes\Jhalak.${ID}"
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "Jhalak.${ID}"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro JhalakType "mkv" "MKV video" "mkv"
  !insertmacro JhalakType "mp4" "MP4 video" "mp4"
  !insertmacro JhalakType "webm" "WebM video" "webm"
  !insertmacro JhalakType "avi" "AVI video" "avi"
  !insertmacro JhalakType "mov" "MOV video" "mov"
  !insertmacro JhalakType "jpg" "JPEG image" "jpg"
  !insertmacro JhalakType "jpeg" "JPEG image" "jpeg"
  !insertmacro JhalakType "png" "PNG image" "png"
  !insertmacro JhalakType "gif" "GIF image" "gif"
  !insertmacro JhalakType "webp" "WebP image" "webp"
  !insertmacro JhalakType "bmp" "BMP image" "bmp"
  !insertmacro JhalakType "svg" "SVG image" "svg"
  !insertmacro JhalakType "pdf" "PDF document" "pdf"
  WriteRegStr SHCTX "Software\Jhalak\Capabilities" "ApplicationName" "Jhalak"
  WriteRegStr SHCTX "Software\Jhalak\Capabilities" "ApplicationDescription" "Viewer for video, images and PDF"
  WriteRegStr SHCTX "Software\Jhalak\Capabilities" "ApplicationIcon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\RegisteredApplications" "Jhalak" "Software\Jhalak\Capabilities"
  ; SHCNE_ASSOCCHANGED, so Explorer notices without a restart
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro JhalakForget "mkv" "mkv"
  !insertmacro JhalakForget "mp4" "mp4"
  !insertmacro JhalakForget "webm" "webm"
  !insertmacro JhalakForget "avi" "avi"
  !insertmacro JhalakForget "mov" "mov"
  !insertmacro JhalakForget "jpg" "jpg"
  !insertmacro JhalakForget "jpeg" "jpeg"
  !insertmacro JhalakForget "png" "png"
  !insertmacro JhalakForget "gif" "gif"
  !insertmacro JhalakForget "webp" "webp"
  !insertmacro JhalakForget "bmp" "bmp"
  !insertmacro JhalakForget "svg" "svg"
  !insertmacro JhalakForget "pdf" "pdf"
  DeleteRegKey SHCTX "Software\Jhalak\Capabilities"
  DeleteRegKey /ifempty SHCTX "Software\Jhalak"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "Jhalak"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
