Unicode true
Name "Block Build"
OutFile "${BUILD}\${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Block Build"
RequestExecutionLevel user
SetCompressor zlib
SetDatablockOptimize off
Icon "${BUILD}\Block Build\resources\app\app.ico"
UninstallIcon "${BUILD}\Block Build\resources\app\app.ico"
!include "MUI2.nsh"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Block Build.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
Section
  SetOutPath "$INSTDIR"
  File /r "${BUILD}\Block Build\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\Block Build.lnk" "$INSTDIR\Block Build.exe"
  CreateShortcut "$SMPROGRAMS\Block Build.lnk" "$INSTDIR\Block Build.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BlockBuild" "DisplayName" "Block Build"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BlockBuild" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BlockBuild" "DisplayIcon" "$INSTDIR\Block Build.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BlockBuild" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  !include "${BUILD}\uninstall.nsh"
  Delete "$DESKTOP\Block Build.lnk"
  Delete "$SMPROGRAMS\Block Build.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BlockBuild"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
