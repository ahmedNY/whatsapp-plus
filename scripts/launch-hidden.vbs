Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
rootDir = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
shell.CurrentDirectory = rootDir

bundledApp = rootDir & "\app\whatsapp-plus.cjs"
bundledNode = rootDir & "\runtime\node.exe"

If fso.FileExists(bundledApp) And fso.FileExists(bundledNode) Then
    shell.Environment("Process")("WHATSAPP_PLUS_ROOT") = rootDir
    shell.Run """" & bundledNode & """ """ & bundledApp & """", 0, False
Else
    shell.Run "node """ & rootDir & "\dist\index.js""", 0, False
End If
