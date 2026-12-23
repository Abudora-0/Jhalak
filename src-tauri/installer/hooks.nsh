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

!macro JhalakTypes ACTION
  !insertmacro ${ACTION} "mkv" "MKV video"
  !insertmacro ${ACTION} "mp4" "MP4 video"
  !insertmacro ${ACTION} "m4v" "M4V video"
  !insertmacro ${ACTION} "webm" "WebM video"
  !insertmacro ${ACTION} "avi" "AVI video"
  !insertmacro ${ACTION} "mov" "MOV video"
  !insertmacro ${ACTION} "wmv" "WMV video"
  !insertmacro ${ACTION} "flv" "FLV video"
  !insertmacro ${ACTION} "mpg" "MPEG video"
  !insertmacro ${ACTION} "mpeg" "MPEG video"
  !insertmacro ${ACTION} "ts" "TS video"
  !insertmacro ${ACTION} "mts" "AVCHD video"
  !insertmacro ${ACTION} "m2ts" "AVCHD video"
  !insertmacro ${ACTION} "3gp" "3GP video"
  !insertmacro ${ACTION} "ogv" "OGG video"
  !insertmacro ${ACTION} "jpg" "JPEG image"
  !insertmacro ${ACTION} "jpeg" "JPEG image"
  !insertmacro ${ACTION} "jfif" "JPEG image"
  !insertmacro ${ACTION} "png" "PNG image"
  !insertmacro ${ACTION} "gif" "GIF image"
  !insertmacro ${ACTION} "webp" "WebP image"
  !insertmacro ${ACTION} "avif" "AVIF image"
  !insertmacro ${ACTION} "heic" "HEIC image"
  !insertmacro ${ACTION} "heif" "HEIF image"
  !insertmacro ${ACTION} "tif" "TIFF image"
  !insertmacro ${ACTION} "tiff" "TIFF image"
  !insertmacro ${ACTION} "bmp" "BMP image"
  !insertmacro ${ACTION} "ico" "Icon"
  !insertmacro ${ACTION} "svg" "SVG image"
  !insertmacro ${ACTION} "pdf" "PDF document"
!macroend

!macro JhalakType EXT LABEL
  WriteRegStr SHCTX "Software\Classes\Jhalak.${EXT}" "" "${LABEL}"
  WriteRegStr SHCTX "Software\Classes\Jhalak.${EXT}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\Jhalak.${EXT}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "Jhalak.${EXT}" ""
  WriteRegStr SHCTX "Software\Jhalak\Capabilities\FileAssociations" ".${EXT}" "Jhalak.${EXT}"
!macroend

!macro JhalakForget EXT LABEL
  DeleteRegKey SHCTX "Software\Classes\Jhalak.${EXT}"
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "Jhalak.${EXT}"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro JhalakTypes JhalakType
  WriteRegStr SHCTX "Software\Jhalak\Capabilities" "ApplicationName" "Jhalak"
  WriteRegStr SHCTX "Software\Jhalak\Capabilities" "ApplicationDescription" "Viewer for video, images and PDF"
  WriteRegStr SHCTX "Software\Jhalak\Capabilities" "ApplicationIcon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\RegisteredApplications" "Jhalak" "Software\Jhalak\Capabilities"
  ; SHCNE_ASSOCCHANGED, so Explorer notices without a restart
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro JhalakTypes JhalakForget
  DeleteRegKey SHCTX "Software\Jhalak\Capabilities"
  DeleteRegKey /ifempty SHCTX "Software\Jhalak"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "Jhalak"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
