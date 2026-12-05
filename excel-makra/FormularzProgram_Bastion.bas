Attribute VB_Name = "FormularzProgram"
' =====================================================================================================
' Dodawanie zamówieñ z formularza "Dodawanie zamowienia" PRZEZ PROGRAM (05.12.2026) - Zamówienia Bastion.xlsm
'
' Przycisk zbiera dane z formularza (te same komórki co dotychczas: Module4.zbierzDaneZFormularza),
' pyta o imiê / wartoœæ z konfiguratora / PROMO (jak makro) i wysy³a wszystko do programu.
' Program: sprawdza zamówienie, nadaje numer, wpisuje wiersz do arkusza (Microsoft Graph) i wysy³a
' webhook "nowe zamówienie" (Wobi, szyby, zlecenie w programie) - tak jak robi³o makro.
' Excel NIE zdejmuje stanów magazynowych i NIE wpisuje wiersza sam.
'
' Jak podpi¹æ: prawy klik na przycisk "Dodaj zamówienie KR Center" -> Przypisz makro -> dodajCenterPrzezProgram,
'              przycisk "MR Profil" -> dodajProfilPrzezProgram. Stare makra zostaj¹ (mo¿na wróciæ w ka¿dej chwili).
' W pliku "TEST ..." program pisze tylko do kopii testowej i nie wysy³a webhooka.
' Wymaga modu³u JsonConverter (jest ju¿ w skoroszycie).
' =====================================================================================================
Option Explicit

Private Const ADRES_PROGRAMU As String = "https://vwlabgmilckfhtuerzio.supabase.co/functions/v1/orders-intake"
Private Const KLUCZ_PROGRAMU As String = "WKLEJ_KLUCZ_TUTAJ"
Private Const KATEGORIA As String = "Bastion"

Public Sub dodajCenterPrzezProgram()
    dodajPrzezProgram "KR"
End Sub

Public Sub dodajProfilPrzezProgram()
    dodajPrzezProgram "MR"
End Sub

Private Sub dodajPrzezProgram(typZamowienia As String)
    Dim dane As Collection, json As String, odp As Object, kto As Variant, wartosc As Variant, promo As String

    Set dane = Module4.zbierzDaneZFormularza(typZamowienia)
    json = budujJson(dane, typZamowienia, "", "", "")

    ' 1) szybkie sprawdzenie w programie (nic nie zapisuje) - b³¹d pokazujemy od razu, zanim padn¹ pytania
    Set odp = wyslij(json, True)
    If odp Is Nothing Then Exit Sub
    If Not odp("ok") Then
        MsgBox tekst(odp("blad")), vbExclamation, "Zamówienie nie zosta³o dodane"
        Exit Sub
    End If

    ' 2) pytania jak w makrze
    kto = Application.InputBox("Podaj imie")
    If kto = False Or kto = "" Or IsNumeric(kto) Then
        MsgBox "Prosze uzupelnic imie"
        Exit Sub
    End If
    wartosc = Application.InputBox("Jezeli zamowienie z konfiguratora, podaj WARTOSC NETTO")
    If wartosc = False Then wartosc = ""
    If MsgBox("MODEL PROMO?", vbQuestion + vbYesNo + vbDefaultButton2) = vbYes Then promo = "PROMO" Else promo = ""

    ' 3) zapis przez program
    Application.StatusBar = "Dodajê zamówienie przez program..."
    Set odp = wyslij(budujJson(dane, typZamowienia, CStr(kto), CStr(wartosc), promo), False)
    Application.StatusBar = False
    If odp Is Nothing Then Exit Sub
    If odp("ok") Then
        MsgBox "Pomyslnie dodano zamowienie nr " & tekst(odp("nr")) & IIf(odp("test"), " (KOPIA TESTOWA)", "") & "!" & vbCrLf & _
               "Wiersz pojawi siê w arkuszu za chwilê.", vbInformation
        Module4.clearForm kto
    Else
        MsgBox tekst(odp("blad")), vbExclamation, "Zamówienie nie zosta³o dodane"
    End If
End Sub

' daneZamowienia z formularza -> JSON dla programu
Private Function budujJson(dane As Collection, typZamowienia As String, kto As String, wartosc As String, promo As String) As String
    Dim klucze As Variant, k As Variant, s As String
    klucze = Array("nazwaFirmy", "dzienProdukcji", "system", "modelDrzwi", "kolorSkrzydlaCalk", "kolorSkrzydlaWF", "kolorOscieznicyCalk", _
                   "kolorOscieznicyWF", "oscieznica", "regulacjaOscieznicy", "kolorProgu", "szerokosc", "kierunek", "wysokosc", "otwieranie", _
                   "szklenie", "wizjer", "okucia", "ilosc", "uwagi", "uwagi2", "numerZamowienia")
    s = "{""akcja"":""formularz"",""category"":" & jsonTekst(KATEGORIA) & ",""typ"":" & jsonTekst(typZamowienia) & _
        ",""plik"":" & jsonTekst(ThisWorkbook.Name)
    For Each k In klucze
        s = s & "," & jsonTekst(CStr(k)) & ":" & jsonTekst(wartoscKomorki(dane, CStr(k)))
    Next k
    s = s & ",""kto"":" & jsonTekst(kto) & ",""wartoscKonfigurator"":" & jsonTekst(wartosc) & ",""promo"":" & jsonTekst(promo) & "}"
    budujJson = s
End Function

Private Function wartoscKomorki(dane As Collection, klucz As String) As String
    Dim v As Variant
    On Error Resume Next
    v = dane(klucz)
    On Error GoTo 0
    If IsEmpty(v) Or IsNull(v) Or IsError(v) Then
        wartoscKomorki = ""
    ElseIf VarType(v) = vbBoolean Then
        If v Then wartoscKomorki = "PRAWDA" Else wartoscKomorki = ""
    Else
        wartoscKomorki = CStr(v)
    End If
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

Private Function tekst(v As Variant) As String
    If IsNull(v) Or IsEmpty(v) Then tekst = "" Else tekst = CStr(v)
End Function

' POST do programu; Nothing = b³¹d po³¹czenia (komunikat ju¿ pokazany)
Private Function wyslij(json As String, tylkoSprawdz As Boolean) As Object
    Dim http As Object, body As String
    body = json
    If tylkoSprawdz Then body = Left$(json, Len(json) - 1) & ",""tylkoSprawdz"":true}"
    On Error GoTo bladPolaczenia
    Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
    http.setTimeouts 10000, 10000, 90000, 90000
    http.Open "POST", ADRES_PROGRAMU, False
    http.setRequestHeader "Content-Type", "application/json; charset=utf-8"
    http.setRequestHeader "X-API-Key", KLUCZ_PROGRAMU
    http.send body
    On Error GoTo bladOdpowiedzi
    Set wyslij = JsonConverter.ParseJson(http.responseText)
    Exit Function
bladPolaczenia:
    MsgBox "Brak po³¹czenia z programem: " & Err.Description & vbCrLf & "Zamówienie NIE zosta³o dodane - spróbuj ponownie.", vbCritical
    Set wyslij = Nothing
    Exit Function
bladOdpowiedzi:
    MsgBox "Program odpowiedzia³ nieczytelnie (HTTP " & http.Status & ")." & vbCrLf & "SprawdŸ w arkuszu, czy wiersz siê pojawi³, zanim spróbujesz ponownie.", vbCritical
    Set wyslij = Nothing
End Function
