' run-hidden.vbs - launch the PowerShell news-update wrapper with NO visible window.
' Windows Task Scheduler starts console programs (powershell.exe / node.exe) in a
' visible console even with -WindowStyle Hidden, which makes a black window flash
' or sit on screen for the whole run. wscript.exe is a GUI-subsystem program, so
' running it with window style 0 keeps the whole chain completely invisible.
'
' Usage (task action):
'   wscript.exe //B //Nologo "C:\...\run-hidden.vbs" "C:\...\update-site.ps1"
Option Explicit

Dim shell, ps1, cmd, i, arg
Set shell = CreateObject("WScript.Shell")

If WScript.Arguments.Count < 1 Then WScript.Quit 1

ps1 = WScript.Arguments(0)
cmd = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & ps1 & """"

For i = 1 To WScript.Arguments.Count - 1
  arg = WScript.Arguments(i)
  If InStr(arg, " ") > 0 Then arg = """" & arg & """"
  cmd = cmd & " " & arg
Next

' 0 = hidden window, False = do not wait (task returns immediately; the updater
' lock file already prevents two runs from overlapping).
shell.Run cmd, 0, False
