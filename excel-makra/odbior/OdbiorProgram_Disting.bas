Attribute VB_Name = "OdbiorProgram"
' =====================================================================================================
' Odbiór zamówieñ z programu (05.12.2026) - zamiast UiPath.
'
' Gdy plik jest otwarty w Excelu na komputerze, co 45 s pyta program, czy czeka nowe zamówienie z bota.
' Jeœli tak - wpisuje je ISTNIEJ¥CYM makrem dodajZamowienieBotBtn (ta sama walidacja, numer, wiersz co przy UiPath),
' zapisuje plik i potwierdza w programie numer zlecenia (albo powód odrzucenia - wtedy zlecenie trafia do Weryfikacji).
' Plik NIE zamyka siê (Module4.trybOdbioru), pracownik wraca do arkusza, na którym by³.
' Kilka komputerów z otwartym plikiem nie wpisze tego samego zamówienia dwa razy (program wydaje je po jednym).
'
' Start: sam po otwarciu pliku (Auto_Open). Rêcznie: makro OdbiorProgram.startOdbioru / stopOdbioru.
' W pliku "TEST ..." program wydaje tylko zamówienia testowe.
' Wymaga: JsonConverter (jest w skoroszycie) i poprawionego Module4 (trybOdbioru, odbiorNumer, odbiorBlad).
' =====================================================================================================
Option Explicit

Private Const ADRES As String = "https://vwlabgmilckfhtuerzio.supabase.co/functions/v1/excel-odbior"
Private Const KLUCZ As String = "WKLEJ_KLUCZ_TUTAJ"
Private Const KATEGORIA As String = "Disting"
Private Const CO_ILE As String = "00:00:45"

Public odbiorOtwarte As String   ' "|nazwa|nazwa|" plików otwartych przed wpisem - makro ich nie zamyka (ST/STA/Disting)
Private nastepny As Date
Private wTrakcie As Boolean

Public Sub Auto_Open()
    startOdbioru
End Sub

Public Sub Auto_Close()
    stopOdbioru
End Sub

Public Sub startOdbioru()
    stopOdbioru
    zaplanuj
    Application.StatusBar = "Odbiór zamówieñ z programu: w³¹czony"
End Sub

Public Sub stopOdbioru()
    On Error Resume Next
    If nastepny <> 0 Then Application.OnTime nastepny, procedura(), , False
    nastepny = 0
End Sub

Private Function procedura() As String
    procedura = "'" & ThisWorkbook.Name & "'!OdbiorProgram.sprawdz"
End Function

Private Sub zaplanuj()
    On Error Resume Next
    nastepny = Now + TimeValue(CO_ILE)
    Application.OnTime nastepny, procedura()
End Sub

' wo³ane przez Application.OnTime (Excel czeka, a¿ nikt nie edytuje komórki i nie ma otwartego okienka)
Public Sub sprawdz()
    Dim odp As Object
    On Error GoTo koniec
    If wTrakcie Then GoTo koniec
    If ThisWorkbook.ReadOnly Then GoTo koniec   ' tylko do odczytu - nie odbieramy
    Set odp = wyslij("{""akcja"":""odbierz"",""category"":" & jsonTekst(KATEGORIA) & ",""plik"":" & jsonTekst(ThisWorkbook.Name) & _
                     ",""komputer"":" & jsonTekst(Environ$("COMPUTERNAME") & "\" & Environ$("USERNAME")) & "}")
    If odp Is Nothing Then GoTo koniec
    If Not odp("ok") Then GoTo koniec
    If IsNull(odp("id")) Then GoTo koniec
    wTrakcie = True
    wpisz CLng(odp("id")), CStr(odp("payload"))
koniec:
    wTrakcie = False
    zaplanuj
End Sub

Private Sub wpisz(id As Long, payload As String)
    Dim wbUz As Workbook, wsUz As Object, selUz As Object, ok As Boolean, nr As String, blad As String, rec As String

    ' gdzie by³ pracownik - wrócimy tam po wpisaniu
    On Error Resume Next
    Set wbUz = ActiveWorkbook
    Set wsUz = ActiveSheet
    Set selUz = Selection
    rec = CStr(JsonConverter.ParseJson(payload)("recordId"))
    On Error GoTo 0

    ' zabezpieczenie przed dublem: zamówienie z tym recordId ju¿ jest w arkuszu (np. potwierdzenie nie dosz³o do programu)
    nr = juzWpisane(rec)
    If nr <> "" Then
        ok = True
        GoTo potwierdz
    End If

    ' pliki otwarte przed wpisem (np. Zamówienia ST otwarte przez pracownika) - makro tylko je zapisze, nie zamknie
    Dim wb As Workbook
    odbiorOtwarte = "|"
    For Each wb In Workbooks
        odbiorOtwarte = odbiorOtwarte & LCase$(wb.Name) & "|"
    Next wb

    Application.ScreenUpdating = False
    Module4.trybOdbioru = True
    Module4.odbiorNumer = Empty
    Module4.odbiorBlad = ""

    On Error GoTo bladMakra
    ThisWorkbook.Activate
    Module4.dodajZamowienieBotBtn payload
    On Error GoTo 0

    If IsEmpty(Module4.odbiorNumer) Then nr = juzWpisane(rec)   ' makro z³apa³o b³¹d samo, ale wiersz zd¹¿y³ siê dopisaæ
    If IsEmpty(Module4.odbiorNumer) And nr = "" Then
        blad = Module4.odbiorBlad
        If blad = "" Then blad = "Makro nie wpisa³o zamówienia (odrzucone przez walidacjê makra)"
    ElseIf IsEmpty(Module4.odbiorNumer) Then
        ok = True
        On Error Resume Next
        ThisWorkbook.Save
        On Error GoTo 0
    Else
        ok = True
        nr = CStr(Module4.odbiorNumer)
        On Error Resume Next
        ThisWorkbook.Save
        On Error GoTo 0
    End If
    GoTo potwierdz

bladMakra:
    blad = "B³¹d makra " & Err.Number & ": " & Err.Description
    Resume poBledzie
poBledzie:
    On Error Resume Next
    Module4.zablokujZamowienia   ' arkusze z powrotem pod ochron¹, gdyby makro przerwa³o siê w po³owie
    ' jeœli wiersz zd¹¿y³ siê dopisaæ przed b³êdem - potwierdzamy go, ¿eby nie by³o dubla
    nr = juzWpisane(rec)
    If nr <> "" Then ok = True: blad = "": ThisWorkbook.Save

potwierdz:
    On Error Resume Next
    Module4.trybOdbioru = False
    wyslij "{""akcja"":""potwierdz"",""id"":" & id & ",""ok"":" & IIf(ok, "true", "false") & _
           ",""nr"":" & jsonTekst(nr) & ",""blad"":" & jsonTekst(blad) & "}"
    If Not wbUz Is Nothing Then wbUz.Activate
    If Not wsUz Is Nothing Then wsUz.Activate
    If Not selUz Is Nothing Then selUz.Select
    Application.ScreenUpdating = True
    If ok Then
        Application.StatusBar = "Odbiór z programu: dodano zamówienie nr " & nr & " (" & Format(Now, "hh:nn") & ")"
    Else
        Application.StatusBar = "Odbiór z programu: zamówienie NIE dodane - " & Left$(blad, 120)
    End If
End Sub

' numer zlecenia wiersza z tym recordId (Airtable) w tabelach zamówieñ tego pliku; "" = nie ma
Private Function juzWpisane(rec As String) As String
    Dim ws As Worksheet, lo As ListObject, c As Range
    If Len(rec) < 5 Then Exit Function
    On Error Resume Next
    For Each ws In ThisWorkbook.Worksheets
        If LCase$(Left$(ws.Name, 10)) = "zamowienia" Then
            For Each lo In ws.ListObjects
                If Not lo.DataBodyRange Is Nothing Then
                    Set c = lo.DataBodyRange.Find(What:=rec, LookIn:=xlValues, LookAt:=xlWhole, MatchCase:=True)
                    If Not c Is Nothing Then
                        juzWpisane = CStr(ws.Cells(c.Row, lo.Range.Column).Value)
                        If juzWpisane = "" Then juzWpisane = "?"
                        Exit Function
                    End If
                End If
            Next lo
        End If
    Next ws
End Function

' POST do programu; Nothing = brak po³¹czenia (bez komunikatów - spróbujemy za 45 s)
Private Function wyslij(json As String) As Object
    Dim http As Object
    On Error GoTo nie
    Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
    http.setTimeouts 5000, 5000, 15000, 15000
    http.Open "POST", ADRES, False
    http.setRequestHeader "Content-Type", "application/json; charset=utf-8"
    http.setRequestHeader "X-API-Key", KLUCZ
    http.send json
    Set wyslij = JsonConverter.ParseJson(http.responseText)
    Exit Function
nie:
    Set wyslij = Nothing
End Function

Private Function jsonTekst(ByVal s As String) As String
    Dim i As Long, c As String, wynik As String
    For i = 1 To Len(s)
        c = Mid$(s, i, 1)
        Select Case AscW(c)
            Case 34: wynik = wynik & "\"""
            Case 92: wynik = wynik & "\\"
            Case 10: wynik = wynik & "\n"
            Case 13: wynik = wynik & "\r"
            Case 9: wynik = wynik & "\t"
            Case 0 To 31: wynik = wynik & "\u" & Right$("000" & Hex$(AscW(c)), 4)
            Case Else: wynik = wynik & c
        End Select
    Next i
    jsonTekst = """" & wynik & """"
End Function
