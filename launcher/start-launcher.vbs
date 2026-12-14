Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
shell.CurrentDirectory = root

Function LauncherReady()
    LauncherReady = False
    On Error Resume Next
    Set http = CreateObject("MSXML2.XMLHTTP")
    http.Open "GET", "http://127.0.0.1:8290/health", False
    http.Send
    If Err.Number = 0 Then
        If http.Status = 200 Then LauncherReady = True
    End If
    Err.Clear
    On Error GoTo 0
End Function

If Not LauncherReady() Then
    shell.Run Chr(34) & root & "\start-local.bat" & Chr(34) & " --no-open", 0, False
    For i = 1 To 60
        WScript.Sleep 500
        If LauncherReady() Then Exit For
    Next
End If

shell.Run "http://127.0.0.1:8290/launcher"
