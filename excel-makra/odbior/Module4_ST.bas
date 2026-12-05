Attribute VB_Name = "Module4"
' 05.12.2026: odbiÛr zamÛwieÒ z programu (modu≥ OdbiorProgram) zamiast UiPath; magazyn przeniesiony do programu
Public trybOdbioru As Boolean   ' True = zamÛwienie odbiera Excel z programu: plik zostaje otwarty, bez okienek
Public odbiorNumer As Variant   ' numer zlecenia wpisanego przy odbiorze (potwierdzenie w programie)
Public odbiorBlad As String     ' powÛd odrzucenia / b≥πd przy odbiorze (zamiast okienka)
Private Const MAGAZYN_W_EXCELU As Boolean = False   ' 05.12: stany prowadzi program - Excel nie otwiera magazynu ani historii zuøycia
' ===== ZMIENNE GLOBALNE - CACHE WORKBOOK”W =====
Private wbMagazynCentralny As Workbook
Private wbHistoriaZuzycia As Workbook
Private wbZamowieniaST As Workbook

' ===== USTAWIENIA =====
Private Const HASLO_ARKUSZY As String = ""

' ===== STAN BIEØ•CEGO ZAM”WIENIA =====
Private trybBot As Boolean              ' True = zamÛwienie z BOT-a (bez okienek MsgBox)
Private problemyPobrania As String      ' Lista pozycji, ktÛrych nie uda≥o siÍ úciπgnπÊ z magazynu
Private wskazowkaReklamacji As String   ' Podpowiedü, gdy nie znaleziono zlecenia do reklamacji
Private krokZamowienia As String        ' Ostatni rozpoczÍty krok zamÛwienia - trafia do logu przy b≥Ídzie krytycznym

' Wyúwietla komunikat uøytkownikowi. W trybie BOT zamiast okienka (ktÛre zawiesi≥oby makro) zapisuje log.
Sub pokazKomunikat(tresc, Optional styl As VbMsgBoxStyle = vbOKOnly, Optional tytul As String = "")
    If trybOdbioru Then odbiorBlad = CStr(tresc)
    If trybBot Then
        Call logOstrzezenie("BOT", tresc)
    ElseIf tytul = "" Then
        MsgBox tresc, styl
    Else
        MsgBox tresc, styl, tytul
    End If
End Sub

' ZapamiÍtuje pozycjÍ, ktÛrej nie uda≥o siÍ úciπgnπÊ z magazynu (pokazywane po przetworzeniu zamÛwienia)
Sub dodajProblemPobrania(opis)
    problemyPobrania = problemyPobrania & "- " & opis & vbCrLf
End Sub

' Czyúci filtry we wszystkich tabelach arkusza (arkusz musi byÊ odblokowany)
Sub wyczyscFiltryArkusza(ByVal ws As Worksheet)
    Dim lo As ListObject
    On Error Resume Next
    For Each lo In ws.ListObjects
        If Not lo.AutoFilter Is Nothing Then
            If lo.AutoFilter.FilterMode Then lo.AutoFilter.ShowAllData
        End If
    Next lo
    On Error GoTo 0
End Sub

Function otworzMagazynCentralny() As Workbook
    On Error GoTo ErrorHandler
    
    ' Jeúli juø otwarty - zwrÛÊ go
    If Not wbMagazynCentralny Is Nothing Then
        On Error Resume Next
        Dim test As String
        test = wbMagazynCentralny.Name
        If Err.Number = 0 Then
            Set otworzMagazynCentralny = wbMagazynCentralny
            Exit Function
        End If
        On Error GoTo ErrorHandler
    End If
    
    ' Sprawdü czy plik jest juø otwarty w Workbooks
    Dim wb As Workbook
    For Each wb In Workbooks
        ' Dok≥adnie "G≥Ûwny magazyn.xlsm" - NIE kopie typu "G≥Ûwny magazyn na 30.06.xlsm"
        If LCase(wb.Name) Like "g??wny magazyn.xls*" Then
            Set wbMagazynCentralny = wb
            Set otworzMagazynCentralny = wb
            Exit Function
        End If
    Next wb
    
    ' SprÛbuj otworzyÊ
    Set wbMagazynCentralny = Workbooks.Open("https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/G%C5%82%C3%B3wny%20magazyn.xlsm?web=1")
    Set otworzMagazynCentralny = wbMagazynCentralny
    Exit Function
    
ErrorHandler:
    Call logBlad("otworzMagazynCentralny", "? NIE MOØNA OTWORZY∆: " & Err.Description, "B≥πd#: " & Err.Number)
    pokazKomunikat "Nie moøna otworzyÊ pliku 'G≥Ûwny magazyn.xlsm'" & vbCrLf & vbCrLf & _
           "B≥πd: " & Err.Description & vbCrLf & _
           "Upewnij siÍ øe plik jest zsynchronizowany w OneDrive/SharePoint", vbCritical
    Set otworzMagazynCentralny = Nothing
End Function

Function otworzZamowieniaST() As Workbook
    On Error GoTo ErrorHandler
    
    ' Jeúli juø otwarty - zwrÛÊ go
    If Not wbZamowieniaST Is Nothing Then
        On Error Resume Next
        Dim test As String
        test = wbZamowieniaST.Name
        If Err.Number = 0 Then
            Set otworzZamowieniaST = wbZamowieniaST
            Exit Function
        End If
        On Error GoTo ErrorHandler
    End If
    
    ' Formularz zwykle jest w tym samym pliku co zamÛwienia - wtedy to po prostu ThisWorkbook
    If LCase(ThisWorkbook.Name) Like "zam?wienia st.xls*" Or LCase(ThisWorkbook.Name) Like "test * zam?wienia st.xls*" Then
        Set wbZamowieniaST = ThisWorkbook
        Set otworzZamowieniaST = ThisWorkbook
        Exit Function
    End If

    ' Sprawdü czy plik jest juø otwarty w Workbooks
    Dim wb As Workbook
    For Each wb In Workbooks
        ' Dok≥adnie "ZamÛwienia ST.xlsm" - NIE "ZamÛwienia STA.xlsm" ani inne podobne pliki
        If LCase(wb.Name) Like "zam?wienia st.xls*" Then
            Set wbZamowieniaST = wb
            Set otworzZamowieniaST = wb
            Exit Function
        End If
    Next wb
    
    ' SprÛbuj otworzyÊ
    Set wbZamowieniaST = Workbooks.Open("https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/Zam%C3%B3wienia%20ST.xlsm?web=1")
    Set otworzZamowieniaST = wbZamowieniaST
    Exit Function
    
ErrorHandler:
    Call logBlad("otworzZamowieniaST", "? NIE MOØNA OTWORZY∆: " & Err.Description, "B≥πd#: " & Err.Number)
    pokazKomunikat "Nie moøna otworzyÊ pliku 'ZamÛwienia ST.xlsm'" & vbCrLf & vbCrLf & _
           "B≥πd: " & Err.Description & vbCrLf & _
           "Upewnij siÍ øe plik jest zsynchronizowany w OneDrive/SharePoint", vbCritical
    Set otworzZamowieniaST = Nothing
End Function

Function otworzHistorieZuzycia() As Workbook
    On Error GoTo ErrorHandler
    
    ' Jeúli juø otwarty - zwrÛÊ go
    If Not wbHistoriaZuzycia Is Nothing Then
        On Error Resume Next
        Dim test As String
        test = wbHistoriaZuzycia.Name
        If Err.Number = 0 Then
            Set otworzHistorieZuzycia = wbHistoriaZuzycia
            Exit Function
        End If
        On Error GoTo ErrorHandler
    End If
    
    ' Sprawdü czy plik jest juø otwarty w Workbooks
    Dim wb As Workbook
    For Each wb In Workbooks
        ' Dok≥adnie "Historia zuøycia magazyn.xlsm" - NIE kopie
        If LCase(wb.Name) Like "historia zu?ycia magazyn.xls*" Then
            Set wbHistoriaZuzycia = wb
            Set otworzHistorieZuzycia = wb
            Exit Function
        End If
    Next wb
    
    ' SprÛbuj otworzyÊ
    Set wbHistoriaZuzycia = Workbooks.Open("https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/Historia%20zu%C5%BCycia%20magazyn.xlsm?web=1")
    Set otworzHistorieZuzycia = wbHistoriaZuzycia
    Exit Function
    
ErrorHandler:
    Call logBlad("otworzHistorieZuzycia", "? NIE MOØNA OTWORZY∆: " & Err.Description, "B≥πd#: " & Err.Number)
    pokazKomunikat "Nie moøna otworzyÊ pliku 'Historia zuøycia magazyn.xlsm'" & vbCrLf & vbCrLf & _
           "B≥πd: " & Err.Description & vbCrLf & _
           "Upewnij siÍ øe plik jest zsynchronizowany w OneDrive/SharePoint", vbCritical
    Set otworzHistorieZuzycia = Nothing
End Function

'==============================================================================
' SYSTEM LOGOWANIA
'==============================================================================

' G≥Ûwna funkcja logowania
Sub zapiszLog(funkcja, typ, komunikat, Optional szczegoly, Optional numerZlecenia)
    
    On Error Resume Next ' Jeúli nie ma arkusza Logi - po prostu pomiÒ
    
    Dim ws As Worksheet
    Set ws = ThisWorkbook.Sheets("Logi")
    
    If ws Is Nothing Then Exit Sub ' Brak arkusza - nic nie rÛb
    
    Dim tbl As ListObject
    Set tbl = ws.ListObjects("logi")
    
    If tbl Is Nothing Then Exit Sub ' Brak tabeli - nic nie rÛb
    
    ' Dodaj nowy wiersz
    Dim nowyRzad As ListRow
    Set nowyRzad = tbl.ListRows.Add
    
    With nowyRzad
        .Range(1).Value = Date                    ' Data
        .Range(2).Value = Time                    ' Godzina
        .Range(3).Value = funkcja                 ' Nazwa funkcji
        .Range(4).Value = typ                     ' Typ (INFO/B£•D/etc)
        .Range(5).Value = komunikat               ' Komunikat
        .Range(6).Value = szczegoly               ' SzczegÛ≥y
        If IsNumeric(numerZlecenia) Then
            .Range(7).Value = numerZlecenia       ' Numer zlecenia
        End If
    End With
    
    On Error GoTo 0
End Sub

' SkrÛty dla rÛønych typÛw logÛw
Sub logInfo(funkcja, komunikat, Optional szczegoly)
    Call zapiszLog(funkcja, "INFO", komunikat, szczegoly)
End Sub

Sub logBlad(funkcja, komunikat, Optional szczegoly)
    Call zapiszLog(funkcja, "B£•D", komunikat, szczegoly)
End Sub

Sub logOstrzezenie(funkcja, komunikat, Optional szczegoly)
    Call zapiszLog(funkcja, "OSTRZEØENIE", komunikat, szczegoly)
End Sub

Sub logSukces(funkcja, komunikat, Optional szczegoly, Optional numerZlecenia)
    Call zapiszLog(funkcja, "SUKCES", komunikat, szczegoly, numerZlecenia)
End Sub

' Zamienia wartoúÊ na tekst do webhooka. BEZ kodowania URL - scenariusz w Make (GPT) oczekuje surowego
' tekstu jak dawniej. Null / b≥πd / obiekt -> pusty tekst (wczeúniej Null z BOT-a wywala≥ budowanie
' treúci i makro wysy≥a≥o PUSTY webhook, ktÛry zapÍtla≥ scenariusz w Make).
Function zakodujWartosc(wartosc) As String
    On Error Resume Next
    zakodujWartosc = ""
    If IsObject(wartosc) Then Exit Function
    If IsNull(wartosc) Or IsError(wartosc) Or IsEmpty(wartosc) Then Exit Function
    zakodujWartosc = CStr(wartosc)
End Function

Function wyslijWebhookNoweZamowienie(numerZlecenia, daneZamowienia, typZamowienia)
    If ThisWorkbook.Name Like "TEST *" Then Exit Function   ' 05.12: kopia testowa - bez webhookÛw
    On Error GoTo ErrorHandler

    Dim Url As Variant
    Dim daneZamowieniaString As String
    Dim objHTTP As Object
    Set objHTTP = CreateObject("MSXML2.ServerXMLHTTP")

    Dim nazwaFirmy, dzienProdukcji, ilosc, system, modelDrzwi, kolor, szerokosc, kierunek, otwieranie, wysokosc, szklenie, okucia, pochwyt, wizjer, uwagi, numerZamowienia, progTechnic As Variant

    nazwaFirmy = daneZamowienia("nazwaFirmy")
    dzienProdukcji = daneZamowienia("dzienProdukcji")
    ilosc = daneZamowienia("ilosc")
    system = daneZamowienia("system")
    modelDrzwi = daneZamowienia("modelDrzwi")
    kolor = daneZamowienia("kolor")
    szerokosc = daneZamowienia("szerokosc")
    kierunek = daneZamowienia("kierunek")
    otwieranie = daneZamowienia("otwieranie")
    wysokosc = daneZamowienia("wysokosc")
    szklenie = daneZamowienia("szklenie")
    okucia = daneZamowienia("okucia")
    pochwyt = daneZamowienia("pochwyt")
    wizjer = daneZamowienia("wizjer")
    uwagi = daneZamowienia("uwagi")
    numerZamowienia = daneZamowienia("numerZamowienia")
    progTechnic = daneZamowienia("progTechnic")

    Url = "https://hook.eu2.make.com/10dx8gxqni1et5g6ag98248r9d3c4x76"

    daneZamowieniaString = "Nazwa firmy=" & zakodujWartosc(nazwaFirmy) & _
        "&Produkcja=" & zakodujWartosc(dzienProdukcji) & _
        "&System=" & zakodujWartosc(system) & _
        "&Model=" & zakodujWartosc(modelDrzwi) & _
        "&Kolor=" & zakodujWartosc(kolor) & _
        "&SzerokoúÊ=" & zakodujWartosc(szerokosc) & _
        "&Kierunek=" & zakodujWartosc(kierunek) & _
        "&WysokoúÊ=" & zakodujWartosc(wysokosc) & _
        "&Otwieranie=" & zakodujWartosc(otwieranie) & _
        "&Szklenie=" & zakodujWartosc(szklenie) & _
        "&Wizjer=" & zakodujWartosc(wizjer) & _
        "&Okucia=" & zakodujWartosc(okucia) & _
        "&Pochwyt=" & zakodujWartosc(pochwyt) & _
        "&IloúÊ=" & zakodujWartosc(ilosc) & _
        "&Uwagi=" & zakodujWartosc(uwagi) & _
        "&Numer zamÛwienia=" & zakodujWartosc(numerZamowienia) & _
        "&Numer zlecenia=" & zakodujWartosc(numerZlecenia) & _
        "&Typ=" & zakodujWartosc(typZamowienia)

    ' Nigdy nie wysy≥aj pustej/uciÍtej treúci - pusty webhook zapÍtla scenariusz w Make (13.10.2026)

    If Len(daneZamowieniaString) < 50 Or InStr(daneZamowieniaString, "Nazwa firmy=") <> 1 Then Exit Function

    objHTTP.Open "POST", Url, False
    objHTTP.setRequestHeader "User-Agent", "Mozilla/4.0 (compatible; MSIE 6.0; Windows NT 5.0)"
    objHTTP.send daneZamowieniaString
    Exit Function

ErrorHandler:
    ' ZamÛwienie jest juø zapisane - b≥πd wysy≥ki tylko logujemy, nie przerywamy
    Call logBlad("wyslijWebhookNoweZamowienie", "Nie wys≥ano webhooka: " & Err.Description, _
                 "Nr zlecenia:" & numerZlecenia & " | Typ:" & typZamowienia & " | B≥πd#:" & Err.Number)
End Function

Public Function wyslijNumerZleceniaDoAirtable(numerZlecenia, typZamowienia, recordId)
    If ThisWorkbook.Name Like "TEST *" Then Exit Function   ' 05.12: kopia testowa - bez webhookÛw
    On Error GoTo ErrorHandler

    Dim Url As String
    Dim daneZlecenia As String
    Dim objHTTP As Object

    Url = "https://hook.eu2.make.com/wriesforrswjsg11g629o2wdnedorfoj"
    
    ' Przygotowanie danych w formacie JSON
    daneZlecenia = "{" & _
        """numerZlecenia"":""" & numerZlecenia & """," & _
        """typZamowienia"":""" & typZamowienia & """," & _
        """recordId"":""" & recordId & """" & _
    "}"

    Set objHTTP = CreateObject("MSXML2.ServerXMLHTTP")
    
    objHTTP.Open "POST", Url, False
    objHTTP.setRequestHeader "Content-Type", "application/json"
    objHTTP.setRequestHeader "User-Agent", "Mozilla/4.0 (compatible; MSIE 6.0; Windows NT 5.0)"
    objHTTP.send daneZlecenia
    Exit Function

ErrorHandler:
    Call logBlad("wyslijNumerZleceniaDoAirtable", "Nie wys≥ano numeru do Airtable: " & Err.Description, _
                 "Nr zlecenia:" & numerZlecenia & " | RecordId:" & recordId & " | B≥πd#:" & Err.Number)
End Function

    Function IsInArray(valToBeFound As Variant, arr As Variant) As Boolean
        Dim element As Variant
        On Error GoTo ErrorHandler
        For Each element In arr
            If element = valToBeFound Then
                IsInArray = True
                Exit Function
            End If
        Next element
ErrorHandler:
            IsInArray = False
        End Function
    Function IsInCollection(col As Collection, val As Variant) As Boolean
        Dim element As Variant
        On Error GoTo ErrorHandler

        For Each element In col
            If element = val Then
                IsInCollection = True
                Exit Function
            End If
        Next element
        Exit Function
        
ErrorHandler:
            IsInCollection = False
        End Function

    Function ArrayToCollection(arr As Variant) As Collection
        Dim col As New Collection
        Dim element As Variant
        
        For Each element In arr
            col.Add element
        Next element
        
        Set ArrayToCollection = col
        End Function


    'Funkcja pobierajace dane zamowienia z formularzy dodawania zamowien i zwracajaca je w formie kolekcji.
    Function zbierzDaneZFormularza(typZamowienia, Optional zamowienieRobot)

        Dim daneZamowienia As New Collection
        Dim rodzajSzklenia As Variant

        If typZamowienia = "KR" Then

            ' Pobieranie danych z okreçlonych kom—rek arkusza
            daneZamowienia.Add ActiveSheet.Range("R12").Value, "nazwaFirmy" 'nazwaFirmy
            daneZamowienia.Add ActiveSheet.Range("R16").Value, "dzienProdukcji"  ' dzienProdukcji
            daneZamowienia.Add ActiveSheet.Range("R20").Value, "system"  ' system
            daneZamowienia.Add ActiveSheet.Range("R24").Value, "modelDrzwi"  ' modelDrzwi
            daneZamowienia.Add ActiveSheet.Range("R28").Value, "kolor"  ' kolor
            daneZamowienia.Add ActiveSheet.Range("R32").Value, "szerokosc"  ' szerokosc
            daneZamowienia.Add ActiveSheet.Range("R36").Value, "kierunek"  ' kierunek
            daneZamowienia.Add ActiveSheet.Range("R40").Value, "wysokosc"  ' wysokosc
            daneZamowienia.Add ActiveSheet.Range("R44").Value, "otwieranie"  ' otwieranie
            daneZamowienia.Add ActiveSheet.Range("R48").Value, "szklenie"  ' szklenie
            daneZamowienia.Add ActiveSheet.Range("R52").Value, "wizjer"  ' wizjer
            daneZamowienia.Add ActiveSheet.Range("R56").Value, "okucia"  ' okucia
            daneZamowienia.Add ActiveSheet.Range("R60").Value, "progTechnic"  ' progTechnic
            daneZamowienia.Add ActiveSheet.Range("R64").Value, "pochwyt"  ' pochwyt
            daneZamowienia.Add ActiveSheet.Range("R68").Value, "ilosc"  ' ilosc
            daneZamowienia.Add ActiveSheet.Range("R72").Value, "uwagi"  ' uwagi
            daneZamowienia.Add ActiveSheet.Range("R76").Value, "numerZamowienia"  ' numerZamowienia
            daneZamowienia.Add "", "recordId"

        ElseIf typZamowienia = "WZ" Then

            daneZamowienia.Add ActiveSheet.Range("AC12").Value, "nazwaFirmy" 'nazwaFirmy
            daneZamowienia.Add ActiveSheet.Range("AC16").Value, "dzienProdukcji"  ' dzienProdukcji
            daneZamowienia.Add ActiveSheet.Range("AC20").Value, "system"  ' system
            daneZamowienia.Add ActiveSheet.Range("AC24").Value, "modelDrzwi"  ' modelDrzwi
            daneZamowienia.Add ActiveSheet.Range("AC28").Value, "kolor"  ' kolor
            daneZamowienia.Add ActiveSheet.Range("AC32").Value, "szerokosc"  ' szerokosc
            daneZamowienia.Add ActiveSheet.Range("AC36").Value, "kierunek"  ' kierunek
            daneZamowienia.Add ActiveSheet.Range("AC40").Value, "wysokosc"  ' wysokosc
            daneZamowienia.Add ActiveSheet.Range("AC44").Value, "otwieranie"  ' otwieranie
            daneZamowienia.Add ActiveSheet.Range("AC48").Value, "szklenie"  ' szklenie
            daneZamowienia.Add ActiveSheet.Range("AC52").Value, "wizjer"  ' wizjer
            daneZamowienia.Add ActiveSheet.Range("AC56").Value, "okucia"  ' okucia
            daneZamowienia.Add ActiveSheet.Range("AC60").Value, "progTechnic"  ' progTechnic
            daneZamowienia.Add ActiveSheet.Range("AC64").Value, "pochwyt"  ' pochwyt
            daneZamowienia.Add ActiveSheet.Range("AC68").Value, "ilosc"  ' ilosc
            daneZamowienia.Add ActiveSheet.Range("AC72").Value, "uwagi"  ' uwagi
            daneZamowienia.Add ActiveSheet.Range("AC76").Value, "numerZamowienia"  ' numerZamowienia
            daneZamowienia.Add "", "recordId"

        ElseIf typZamowienia = "BOT" Then

        daneZamowienia.Add zamowienieRobot("nazwaFirmy"), "nazwaFirmy"  ' nazwaFirmy
            daneZamowienia.Add zamowienieRobot("dzienProdukcji"), "dzienProdukcji"  ' dzienProdukcji
            daneZamowienia.Add zamowienieRobot("system"), "system"  ' system
            daneZamowienia.Add zamowienieRobot("modelDrzwi"), "modelDrzwi"  ' modelDrzwi
            daneZamowienia.Add zamowienieRobot("kolorSkrzydla"), "kolor"  ' kolorSkrzydla
            daneZamowienia.Add zamowienieRobot("kolorOscieznicy"), "kolorOscieznicy"  ' kolorOscieznicy
            daneZamowienia.Add zamowienieRobot("kolorProgu"), "kolorProgu"  ' kolorProgu
            daneZamowienia.Add zamowienieRobot("szerokosc"), "szerokosc"  ' szerokosc
            daneZamowienia.Add zamowienieRobot("kierunek"), "kierunek"  ' kierunek
            daneZamowienia.Add zamowienieRobot("wysokosc"), "wysokosc"  ' wysokosc
            daneZamowienia.Add zamowienieRobot("otwieranie"), "otwieranie"  ' otwieranie
            daneZamowienia.Add zamowienieRobot("szklenie"), "szklenie"  ' szklenie
            daneZamowienia.Add zamowienieRobot("wizjer"), "wizjer"  ' wizjer
            daneZamowienia.Add zamowienieRobot("okucia"), "okucia"  ' okucia
            daneZamowienia.Add "", "progTechnic"  ' progTechnic
            daneZamowienia.Add zamowienieRobot("pochwyt"), "pochwyt"  ' pochwyt
            daneZamowienia.Add zamowienieRobot("oslonki"), "oslonki"  ' oslonki
            daneZamowienia.Add zamowienieRobot("elektrozaczep"), "elektrozaczep"  ' elektrozaczep
            daneZamowienia.Add zamowienieRobot("podwalina"), "podwalina"  ' podwalina
            daneZamowienia.Add zamowienieRobot("ilosc"), "ilosc"  ' ilosc
            daneZamowienia.Add zamowienieRobot("uwagi"), "uwagi"  ' uwagi
            daneZamowienia.Add zamowienieRobot("numerZamowienia"), "numerZamowienia"  ' numerZamowienia
            daneZamowienia.Add zamowienieRobot("firmaRealizujaca"), "firmaRealizujaca"  ' numerZamowienia
            daneZamowienia.Add zamowienieRobot("recordId"), "recordId"  ' numerZamowienia
            daneZamowienia.Add zamowienieRobot("wartoscKonfigurtor"), "wartoscKonfigurator"

        End If

        rodzajSzklenia = sprawdzRodzajSzklenia(daneZamowienia)

        daneZamowienia.Add rodzajSzklenia, "rodzajSzklenia"

        Set zbierzDaneZFormularza = daneZamowienia

        End Function

    'Funkcja sprawdzajaca czy wybrany model jest dostepny w wybranym rozmiarze.
   Function sprawdzPoprawnoscRozmiaru(daneZamowienia) As Boolean
    On Error GoTo ErrorHandler
    
    Dim system, modelDrzwi, szerokosc, kolor, wysokosc As Variant
    
    system = daneZamowienia("system")
    modelDrzwi = daneZamowienia("modelDrzwi")
    szerokosc = daneZamowienia("szerokosc")
    kolor = daneZamowienia("kolor")
    wysokosc = daneZamowienia("wysokosc")
    
    ' 1. Sprawdü czy model dostÍpny w systemie
    If Not sprawdzCzyModelDostepnyWSystemie(modelDrzwi, system) Then
        pokazKomunikat "Model " & modelDrzwi & " nie wystÍpuje w systemie " & system
        sprawdzPoprawnoscRozmiaru = False
        Exit Function
    End If
    
    ' 2. Sprawdü ograniczenia TECHNIC
    If (system = "TECHNIC" Or system = "TECHNIC PLUS") And wysokosc <> "STD" Then
        pokazKomunikat "System " & system & " nie wystÍpuje w skrÛcie!"
        sprawdzPoprawnoscRozmiaru = False
        Exit Function
    End If
    
    ' 3. Sprawdü ograniczenia kolorÛw Winchester/Dπb Turner (oba zapisy: "D•B TURNER" i "DAB TURNER")
    Dim kolorWinTur As Boolean
    kolorWinTur = (normalizujKolor(kolor) = "WINCHESTER" Or normalizujKolor(kolor) = "DAB TURNER")

    If kolorWinTur And (CStr(szerokosc) = "100" Or CStr(szerokosc) = "80") Then
        pokazKomunikat "Kolor " & kolor & " nie wystÍpuje w szerokoúci " & szerokosc
        sprawdzPoprawnoscRozmiaru = False
        Exit Function
    End If

    If kolorWinTur And _
       (modelDrzwi = "GRAND 15" Or modelDrzwi = "GRAND 23" Or modelDrzwi = "GRAND 23B" Or _
        modelDrzwi = "GRAND 49" Or modelDrzwi = "INOX 04") Then
        pokazKomunikat "Kolor " & kolor & " nie wystÍpuje w modelu " & modelDrzwi
        sprawdzPoprawnoscRozmiaru = False
        Exit Function
    End If
    
    ' 4. Sprawdü dostÍpnoúÊ szerokoúci z tabeli
    If Not sprawdzCzySzerokoscDostepna(modelDrzwi, system, szerokosc) Then
        pokazKomunikat "Model " & modelDrzwi & " nie wystÍpuje w rozmiarze " & szerokosc
        sprawdzPoprawnoscRozmiaru = False
        Exit Function
    End If
    
    ' 5. Sprawdü ograniczenia wysokoúci (skrÛt)
    If wysokosc <> "STD" Then
        If Not sprawdzCzySkrotDostepny(modelDrzwi, wysokosc) Then
            pokazKomunikat "Model " & modelDrzwi & " nie wystÍpuje w skrÛcie " & wysokosc
            sprawdzPoprawnoscRozmiaru = False
            Exit Function
        End If
    End If
    
    sprawdzPoprawnoscRozmiaru = True
    Exit Function
    
ErrorHandler:
    Call logBlad("sprawdzPoprawnoscRozmiaru", "B≥πd: " & Err.Description, _
                 "Model:" & modelDrzwi & " | System:" & system & " | B≥πd#:" & Err.Number)
    sprawdzPoprawnoscRozmiaru = False
End Function

    'Funkcja sprawdzajaca czy formularz jest poprawnie wypelniony ze wzgledu na wykluczenia np. brak winchestera w 100E lub bialego w Disting Plus

        Function sprawdzCzyModelDostepnyWSystemie(model, system) As Boolean
    On Error GoTo ErrorHandler
    
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Modele_Systemy").ListObjects("konfig_modele_systemy")
    
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        Dim systemTab, modelTab As Variant
        systemTab = tbl.DataBodyRange.Cells(i, 1).Value
        modelTab = tbl.DataBodyRange.Cells(i, 2).Value
        
        If systemTab = system And modelTab = model Then
            sprawdzCzyModelDostepnyWSystemie = True
            Exit Function
        End If
    Next i
    
    sprawdzCzyModelDostepnyWSystemie = False
    Exit Function
    
ErrorHandler:
    Call logBlad("sprawdzCzyModelDostepnyWSystemie", "B≥πd: " & Err.Description, "System:" & system & " | Model:" & model)
    sprawdzCzyModelDostepnyWSystemie = False
End Function

Function sprawdzPoprawnoscKoloru(daneZamowienia) As Boolean
    On Error GoTo ErrorHandler
    
    Dim kolor As String, system As String, model As String
    kolor = daneZamowienia("kolor")
    system = daneZamowienia("system")
    model = daneZamowienia("modelDrzwi")
    
    ' Odwo≥anie do TABELI zamiast arkusza
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Kolory").ListObjects("konfig_kolory")
    
    Dim znalezionoKonkretny As Boolean
    Dim znalezionoOgolny As Boolean
    Dim wynikKonkretny As String
    Dim wynikOgolny As String
    
    znalezionoKonkretny = False
    znalezionoOgolny = False
    
    ' Szukaj w tabeli
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        Dim systemKol As String
        Dim modelKol As String
        Dim kolorKol As String
        Dim dostepnyKol As String
        
        systemKol = tbl.DataBodyRange.Cells(i, 1).Value
        modelKol = tbl.DataBodyRange.Cells(i, 2).Value
        kolorKol = tbl.DataBodyRange.Cells(i, 3).Value
        dostepnyKol = tbl.DataBodyRange.Cells(i, 4).Value
        
        If systemKol = system And normalizujKolor(kolorKol) = normalizujKolor(kolor) Then
            If modelKol = model Then
                znalezionoKonkretny = True
                wynikKonkretny = dostepnyKol
            End If
            
            If modelKol = "*" Then
                znalezionoOgolny = True
                wynikOgolny = dostepnyKol
            End If
        End If
    Next i
    
    ' PRIORYTET: konkretny model > ogÛlna regu≥a
    If znalezionoKonkretny Then
        If wynikKonkretny = "TAK" Then
            sprawdzPoprawnoscKoloru = True
        Else
            ' Tylko MsgBox - BEZ logu (to normalna walidacja)
            pokazKomunikat "Model " & model & " nie wystÍpuje w kolorze " & kolor, vbExclamation, "NiedostÍpny kolor"
            sprawdzPoprawnoscKoloru = False
        End If
        Exit Function
    End If
    
    ' OgÛlna regu≥a
    If znalezionoOgolny Then
        If wynikOgolny = "TAK" Then
            sprawdzPoprawnoscKoloru = True
        Else
            ' Tylko MsgBox - BEZ logu
            pokazKomunikat "System " & system & " nie wystÍpuje w kolorze " & kolor, vbExclamation, "NiedostÍpny kolor"
            sprawdzPoprawnoscKoloru = False
        End If
        Exit Function
    End If
    
    ' Nie znaleziono w ogÛle
    ' Tylko MsgBox - BEZ logu
    pokazKomunikat "System " & system & " nie wystÍpuje w kolorze " & kolor, vbExclamation, "NiedostÍpny kolor"
    sprawdzPoprawnoscKoloru = False
    Exit Function

ErrorHandler:
    ' LOG tylko B£•D TECHNICZNY (np. brak tabeli, b≥πd VBA)
    Call logBlad("sprawdzPoprawnoscKoloru", "? B£•D TECHNICZNY: " & Err.Description, _
                 "System:" & system & " | Model:" & model & " | Kolor:" & kolor & " | B≥πd#:" & Err.Number)
    pokazKomunikat "B≥πd w sprawdzaniu koloru: " & Err.Description, vbCritical, "B≥πd"
    sprawdzPoprawnoscKoloru = False
End Function

    'Funkcja sprawdzajaca czy dany rodzaj szyby wystepuje w wybranym kolorze szklenia np. szyba 5 w czarnym antisolu
    Function sprawdzPoprawnoscSzklenia(daneZamowienia)

        Dim rodzajSzklenia, szklenie, modelDrzwi As Variant

        rodzajSzklenia = daneZamowienia("rodzajSzklenia")
        szklenie = daneZamowienia("szklenie")
        modelDrzwi = daneZamowienia("modelDrzwi")

        Dim rodzajBlachy As Variant
        Dim poprawneSzklenie, poprawnaBlacha As Boolean
        rodzajBlachy = sprawdzRodzajBlachy(daneZamowienia)

        Dim validRodzajSzklenia() As Variant
        Dim validRodzajBlachy() As Variant

        validRodzajSzklenia = Array("12 LUSTRO", "12 LUSTRO P4", "12 SATYNA", "12 SATYNA-PASKI OTELLO", "12 SATYNA-PASKI NICOLO", "12 CZARNY ANTISOL", "5 LUSTRO", "5 LUSTRO P4", "5 SATYNA", "5 SATYNA-PASKI OTELLO", "5 SATYNA-PASKI NICOLO", "5 CZARNY ANTISOL", "5 LOFT 01", "11 LUSTRO", "11 LUSTRO P4", "11 SATYNA", "11 SATYNA-PASKI OTELLO", "11 SATYNA-PASKI NICOLO", "17 LUSTRO", "2 LUSTRO", "4 LUSTRO", "49 LUSTRO", "49 SATYNA", "49 SATYNA-PASKI", "23 LUSTRO", "23 SATYNA", "23 SATYNA-PASKI", "32 LUSTRO", "33 LUSTRO", "OLIVIO 01 LUSTRO ONZ", "OLIVIO 01 LUSTRO ODW", "OLIVIO 02 LUSTRO ONZ", "OLIVIO 02 LUSTRO ODW", "OLIVIO 03 LUSTRO ONZ", "OLIVIO 03 LUSTRO ODW", "BRAK")

        validRodzajBlachy = Array("2", "3", "11", "14", "12", "16", "15", "13", "35", "17", "31", "32", "33", "34", "1 CZARNA", "2 CZARNA", "11 CZARNA", "31 CZARNA", "32 CZARNA", "33 CZARNA", "34 CZARNA", "1 CZARNA PROSZEK", "2 CZARNA PROSZEK", "11 CZARNA PROSZEK", "31 CZARNA PROSZEK", "32 CZARNA PROSZEK", "33 CZARNA PROSZEK", "34 CZARNA PROSZEK", "30 CZARNA PROSZEK", "25 CZARNA PROSZEK", "1 PATINA", "2 PATINA", "5", "23 PCV", "49 PCV", "BRAK")

        poprawneSzklenie = IsInArray(rodzajSzklenia, validRodzajSzklenia)
        poprawnaBlacha = IsInArray(rodzajBlachy, validRodzajBlachy)

        If poprawneSzklenie = False Then
            If szklenie = "" Then
                pokazKomunikat "Prosze uzupelnic szklenie!"
                sprawdzPoprawnoscSzklenia = False
                Exit Function
            End If
                pokazKomunikat "Model " & modelDrzwi & " nie wystepuje w szkleniu " & szklenie
                sprawdzPoprawnoscSzklenia = False
                Exit Function
        End If

        If poprawnaBlacha = False Then
                pokazKomunikat "Model " & modelDrzwi & " nie jest dodany do systemu"
                sprawdzPoprawnoscSzklenia = False
                Exit Function
        End If

        sprawdzPoprawnoscSzklenia = True
        End Function

    Function sprawdzPoprawnoscZamowienia(daneZamowienia)

    Dim flagSzerokosc, flagKolor, flagSzklenie As Boolean

    ' Kolejne sprawdzenia tylko gdy poprzednie przesz≥o - jeden komunikat zamiast kilku
    sprawdzPoprawnoscZamowienia = False

    flagSzerokosc = sprawdzPoprawnoscRozmiaru(daneZamowienia)
    If flagSzerokosc <> True Then Exit Function

    flagKolor = sprawdzPoprawnoscKoloru(daneZamowienia)
    If flagKolor <> True Then Exit Function

    flagSzklenie = sprawdzPoprawnoscSzklenia(daneZamowienia)
    If flagSzklenie <> True Then Exit Function

    sprawdzPoprawnoscZamowienia = True

    End Function

    'Funkcja sprawdzajaca czy formularz zostal wypelniony niezbednymi informacjami
    Function formZamowieniaValidation(daneZamowienia)

        Dim nazwaFirmy, dzienProdukcji, system, modelDrzwi, kolor, szerokosc, kierunek, wysokosc, otwieranie, szklenie, wizjer, okucia, pochwyt, ilosc, uwagi, numerZamowienia As Variant

        nazwaFirmy = daneZamowienia("nazwaFirmy")
        dzienProdukcji = daneZamowienia("dzienProdukcji")
        system = daneZamowienia("system")
        modelDrzwi = daneZamowienia("modelDrzwi")
        kolor = daneZamowienia("kolor")
        szerokosc = daneZamowienia("szerokosc")
        kierunek = daneZamowienia("kierunek")
        wysokosc = daneZamowienia("wysokosc")
        otwieranie = daneZamowienia("otwieranie")
        szklenie = daneZamowienia("szklenie")
        okucia = daneZamowienia("okucia")
        ilosc = daneZamowienia("ilosc")
        uwagi = daneZamowienia("uwagi")
        numerZamowienia = daneZamowienia("numerZamowienia")

        Dim fields As Variant
            Dim messages As Variant
            Dim i As Integer

            fields = Array(nazwaFirmy, dzienProdukcji, modelDrzwi, kolor, szerokosc, kierunek, wysokosc, otwieranie, okucia, ilosc, system)
            messages = Array("nazwe firmy", "dzien produkcji", "model drzwi", "kolor", "szerokosc", "kierunek", "wysokosc", "otwieranie", "okucia", "ilosc", "system")

            If (modelDrzwi = "ORBITAL 15" Or modelDrzwi = "LOGOS 01" Or modelDrzwi = "GRAND 15" Or modelDrzwi = "TECHNIC 01" Or modelDrzwi = "TECHNIC PLUS 01") And szklenie <> "" And szklenie <> "BRAK" Then
                pokazKomunikat "Model " & modelDrzwi & " nie ma szklenia!"
                formZamowieniaValidation = False
                Exit Function
            End If

            For i = LBound(fields) To UBound(fields)
                If IsEmpty(fields(i)) Or fields(i) = False Then
                    pokazKomunikat "Prosze uzupelnic " & messages(i) & "!"
                    formZamowieniaValidation = False
                    Exit Function
                Else
                    formZamowieniaValidation = True
                End If
            Next i

        End Function

    'Funkcja uruchamiajca walidacje sprawdzajce poprawnoçË wype_nionego formularza i danych zam—wienia.a.
    Function walidujZamowienie(daneZamowienia)

        Dim danePoprawne As Boolean
        danePoprawne = True

        danePoprawne = formZamowieniaValidation(daneZamowienia)
        If danePoprawne = False Then
        Application.ScreenUpdating = True
        Exit Function
        End If

        danePoprawne = sprawdzPoprawnoscZamowienia(daneZamowienia)
        If danePoprawne = False Then
        Application.ScreenUpdating = True
        Exit Function
        End If

        walidujZamowienie = danePoprawne

        End Function
    'Funkcja wywolujaca poszczegolne etapy produkcji i dodajaca zamowienie do arkusza produkcyjnego.
Function procesujZamowienie(daneZamowienia, typZamowienia)
    On Error GoTo ErrorHandler

    Application.ScreenUpdating = False
    Application.Calculation = xlCalculationManual
    
    Dim kto As Variant
    Dim numerZamowienia As String
    krokZamowienia = "start"

    On Error Resume Next
    numerZamowienia = daneZamowienia("numerZamowienia")
    If numerZamowienia = "" Then numerZamowienia = "BRAK"
    On Error GoTo ErrorHandler
    
    If typZamowienia <> "BOT" Then
        kto = Application.InputBox("Podaj imie")

        If kto = False Or kto = "" Or IsNumeric(kto) Then
            pokazKomunikat "Prosze uzupelnic imie"
            Application.Calculation = xlCalculationAutomatic
            Application.ScreenUpdating = True
            Exit Function
        End If
    Else
        kto = "BOT"
        typZamowienia = daneZamowienia("firmaRealizujaca")

        ' ZamÛwienia na system TECHNIC idπ do arkusza zamÛwieÒ technicznych
        If daneZamowienia("system") = "TECHNIC" Or daneZamowienia("system") = "TECHNIC PLUS" Then
            typZamowienia = "TECHNIC"
        End If
    End If

    ' Sprawdü typ PRZED úciπganiem z magazynu - inaczej stany zejdπ, a zlecenie siÍ nie zapisze
    If typZamowienia <> "KR" And typZamowienia <> "WZ" And typZamowienia <> "TECHNIC" Then
        Call logBlad("procesujZamowienie", "Nieobs≥ugiwany typ zamÛwienia - nic nie úciπgniÍto z magazynu", _
                     "Typ:" & typZamowienia & " | Nr zam:" & numerZamowienia)
        pokazKomunikat "Nieobs≥ugiwany typ zamÛwienia: '" & typZamowienia & "'." & vbCrLf & _
                  "Nic nie zosta≥o úciπgniÍte z magazynu.", vbExclamation
        Application.Calculation = xlCalculationAutomatic
        Application.ScreenUpdating = True
        Exit Function
    End If

    ' OtwÛrz pliki na poczπtku
    Dim wbMag As Workbook
    Dim wbHist As Workbook
    If MAGAZYN_W_EXCELU Then
    Set wbMag = otworzMagazynCentralny()
    If wbMag Is Nothing Then GoTo Przerwij
    Set wbHist = otworzHistorieZuzycia()
    If wbHist Is Nothing Then GoTo Przerwij
    End If

    ' Sprawdü plik zamÛwieÒ PRZED úciπganiem z magazynu - inaczej po b≥Ídzie stany schodzi≥y,
    ' a zlecenie siÍ nie zapisywa≥o (i przy ponownej prÛbie schodzi≥y drugi raz)
    Dim wbZam As Workbook
    Set wbZam = otworzZamowieniaST()
    If wbZam Is Nothing Then GoTo Przerwij
    Call sprawdzArkusze(wbZam, arkuszeZamowien())

    problemyPobrania = ""

    If MAGAZYN_W_EXCELU Then
    krokZamowienia = "odblokowanie magazynu"
    Call odblokujMagazyn

    krokZamowienia = "úciπganie oúcieønicy"
    Call etapPierwszy(daneZamowienia)
    krokZamowienia = "úciπganie skrzyd≥a/pochwytu/szyby"
    Call etapDrugi(daneZamowienia)

    krokZamowienia = "blokowanie magazynu"
    Call zablokujMagazyn

    ' Zamknij pliki pomocnicze dla BOT
    krokZamowienia = "po úciπgniÍciu stanÛw (zamykanie plikÛw BOT / komunikat brakÛw)"
    If kto = "BOT" Then
        wbMag.Close SaveChanges:=True
        wbHist.Close SaveChanges:=True

        ' WyczyúÊ zmienne globalne øeby nastÍpnym razem otworzyÊ na nowo
        Set wbMagazynCentralny = Nothing
        Set wbHistoriaZuzycia = Nothing
    End If
    End If   ' MAGAZYN_W_EXCELU

    ' Pokaø pozycje, ktÛrych nie uda≥o siÍ úciπgnπÊ (zamÛwienie i tak jest dodawane)
    If problemyPobrania <> "" Then
        Call logOstrzezenie("procesujZamowienie", "Nie wszystkie pozycje úciπgniÍto z magazynu", _
                            "Nr zam:" & numerZamowienia & " | " & Replace(problemyPobrania, vbCrLf, " "))
        Application.ScreenUpdating = True
        pokazKomunikat "UWAGA! Te pozycje NIE zosta≥y úciπgniÍte z magazynu:" & vbCrLf & vbCrLf & _
                  problemyPobrania & vbCrLf & _
                  "ZamÛwienie zostanie dodane - popraw stany rÍcznie.", vbExclamation, "Braki w pobraniu"
    End If

    krokZamowienia = "dopisywanie do arkusza"
    Call dodajZamowienieDoArkusza(daneZamowienia, typZamowienia, kto)

    Application.Calculation = xlCalculationAutomatic
    Application.ScreenUpdating = True

    Exit Function

Przerwij:
    ' Nie uda≥o siÍ otworzyÊ pliku - komunikat juø pokazany przez funkcjÍ otwierajπcπ
    Application.Calculation = xlCalculationAutomatic
    Application.ScreenUpdating = True
    Exit Function

ErrorHandler:
    Dim opisBledu As String, nrBledu As Long
    opisBledu = Err.Description
    nrBledu = Err.Number

    ' Nie zostawiaj arkuszy odblokowanych po b≥Ídzie
    On Error GoTo -1   ' wyczyúÊ stan b≥Ídu, øeby Resume Next poniøej dzia≥a≥o
    On Error Resume Next
    If Not wbMagazynCentralny Is Nothing Then Call zablokujMagazyn
    If Not wbZamowieniaST Is Nothing Then Call zablokujZamowienia
    On Error GoTo 0

    Application.Calculation = xlCalculationAutomatic
    Application.ScreenUpdating = True
    Call logBlad("procesujZamowienie", "? B£•D KRYTYCZNY: " & opisBledu, _
                 "Typ:" & typZamowienia & " | Nr zam:" & numerZamowienia & " | B≥πd#:" & nrBledu & " | Krok:" & krokZamowienia)
    ' Ponowne dodanie zamÛwienia po takim b≥Ídzie zdejmowa≥o stany DRUGI raz (widaÊ w logach od lutego)
    Dim ostrzezenieStany As String
    If InStr(krokZamowienia, "JUØ ZAPISANE") > 0 Then
        ostrzezenieStany = "Zlecenie ZOSTA£O zapisane - NIE dodawaj go ponownie."
    ElseIf krokZamowienia = "start" Or krokZamowienia = "odblokowanie magazynu" Or Not MAGAZYN_W_EXCELU Then
        ostrzezenieStany = "Nic nie zosta≥o úciπgniÍte z magazynu - moøesz sprÛbowaÊ ponownie."
    Else
        ostrzezenieStany = "UWAGA: stany magazynowe JUØ ZESZ£Y, a zlecenie NIE zosta≥o zapisane." & vbCrLf & _
                           "Przy ponownym dodaniu zejdπ drugi raz - popraw stany rÍcznie albo zg≥oú to."
    End If
    pokazKomunikat "Krytyczny b≥πd podczas przetwarzania zamÛwienia:" & vbCrLf & vbCrLf & _
           opisBledu & vbCrLf & "Krok: " & krokZamowienia & vbCrLf & vbCrLf & _
           ostrzezenieStany, vbCritical, "B≥πd"
End Function
    

    ' MR Profil nie jest obs≥ugiwany w ST - przycisk zostawiony tylko po to, øeby nie by≥o b≥Ídu "nie znaleziono makra"
    Sub dodajZamowienieProfilBtn()
        trybBot = False
        pokazKomunikat "ZamÛwienia MR Profil nie sπ obs≥ugiwane w tym pliku.", vbInformation
        End Sub
    'Funkcja obslugujaca event BtnPress KR Center pobierajaca dane z pol formularza i przekazujaca do kolejnych funkcji. Odbywa sie tu walidacja modeli, sprawdzanie blach i szklenia danego modelu oraz uruchamiane sa funkcje pobierajace stany magazynowe
    Sub dodajZamowienieCenterBtn()

        Dim formularzPoprawny As Boolean
        Dim rodzajSzklenia, kto, typZamowienia As Variant
        Dim daneZamowienia As New Collection

        trybBot = False
        typZamowienia = "KR"
        Set daneZamowienia = zbierzDaneZFormularza(typZamowienia)

        If (daneZamowienia("system") = "TECHNIC" Or daneZamowienia("system") = "TECHNIC PLUS") Then
        typZamowienia = "TECHNIC"
        End If

        formularzPoprawny = walidujZamowienie(daneZamowienia)

        If Not formularzPoprawny Then
        Exit Sub
        End If

        Call procesujZamowienie(daneZamowienia, typZamowienia)

        End Sub
    'Funkcja obslugujaca event BtnPress WZ pobierajaca dane z pol formularza i przekazujaca do kolejnych funkcji. Odbywa sie tu walidacja modeli, sprawdzanie blach i szklenia danego modelu oraz uruchamiane sa funkcje pobierajace stany magazynowe
    Sub dodajZamowienieWzBtn()

        Dim formularzPoprawny As Boolean
        Dim rodzajSzklenia, kto, typZamowienia As Variant
        Dim daneZamowienia As New Collection

        trybBot = False
        typZamowienia = "WZ"
        Set daneZamowienia = zbierzDaneZFormularza(typZamowienia)

        If (daneZamowienia("system") = "TECHNIC" Or daneZamowienia("system") = "TECHNIC PLUS") Then
        typZamowienia = "TECHNIC"
        End If

        formularzPoprawny = walidujZamowienie(daneZamowienia)

        If Not formularzPoprawny Then
        Exit Sub
        End If

        Call procesujZamowienie(daneZamowienia, typZamowienia)

        End Sub

    Sub dodajZamowienieBotBtn(daneZamowieniaJson)

    Dim zamowienieJson As Object
    Dim podwalinaJson As Object
    Set zamowienieJson = JsonConverter.ParseJson(daneZamowieniaJson)

        Dim formularzPoprawny As Boolean
        Dim typZamowienia As Variant
        Dim daneZamowienia As New Collection

        trybBot = True
        typZamowienia = "BOT"
        Set daneZamowienia = zbierzDaneZFormularza(typZamowienia, zamowienieJson)

        formularzPoprawny = walidujZamowienie(daneZamowienia)

        If Not formularzPoprawny Then
        Call logBlad("dodajZamowienieBotBtn", "ZamÛwienie z BOT-a odrzucone przez walidacjÍ - szczegÛ≥y w ostrzeøeniu wyøej", _
                     "Nr zam:" & daneZamowienia("numerZamowienia") & " | RecordId:" & daneZamowienia("recordId"))
        trybBot = False
        Exit Sub
        End If

        Call procesujZamowienie(daneZamowienia, typZamowienia)
        trybBot = False

        'If zamowienieJson("podwalina") <> "NIE" Then

        '   Call sciagnijPodwaline(zamowienieJson("podwalina"))

        'End If

    End Sub

    'Funkcja Etap Pierwszy zajmuje sie weryfikacja i pobraniem pozycji w magazynie oscieznic w zaleznosci od zlecenia TODO
    Public Function etapPierwszy(daneZamowienia)

        Dim ilosc, kolor, system, kierunek, szerokosc, progTechnic As Variant
        ilosc = daneZamowienia("ilosc")
        kolor = daneZamowienia("kolor")
        system = daneZamowienia("system")
        kierunek = daneZamowienia("kierunek")
        szerokosc = daneZamowienia("szerokosc")
        progTechnic = daneZamowienia("progTechnic")

        Call sciagnijOscieznice(ilosc, kolor, system, kierunek, szerokosc, progTechnic) 'pobranie oscieznicy

        End Function


Function sciagnijOscieznice(ilosc, kolor, system, kierunek, szerokosc, progTechnic)
    On Error GoTo ErrorHandler
    
    ' Pobierz IDMagazyn z tabeli
    Dim idMagazyn As Variant
    idMagazyn = znajdzOscieznice(system, kierunek, szerokosc, kolor)

    ' "BRAK" w IDMagazyn = úwiadomie nie úciπgamy (np. TECHNIC UNIWERSALNE - oúcieønica w komplecie ze skrzyd≥em)
    If UCase(Trim(CStr(idMagazyn))) = "BRAK" Then Exit Function

    If idMagazyn = "" Then
        Call logBlad("sciagnijOscieznice", "Nie znaleziono oúcieønicy w konfiguracji", _
                     "System:" & system & " | Kierunek:" & kierunek & " | Szerokosc:" & szerokosc & " | Kolor:" & kolor)
        Call dodajProblemPobrania("Oúcieønica " & system & " " & szerokosc & " " & kierunek & " " & kolor & " (brak w Konfig_Oscieznice albo puste IDMagazyn)")
        Exit Function
    End If

    ' åciπgnij komponent
    Call sciagnijKomponent(idMagazyn, ilosc, 1, "oscieznice", "BUKOWA")

    Exit Function

ErrorHandler:
    Call logBlad("sciagnijOscieznice", "B≥πd: " & Err.Description, _
                 "System:" & system & " | B≥πd#:" & Err.Number)
    Call dodajProblemPobrania("Oúcieønica - b≥πd: " & Err.Description)
End Function

    Function sciagnijKomponentOscieznicyZaleznyOdKoloru(kolor, ilosc)

        'TU UZUPELNIC KOMPOENNTY ZALEZNE OD WYBRANEGO KOLORU OSCIEZNICY DO POBRANIA

        End Function

    Function sciagnijOkuciaOscieznicy(daneZamowienia)

        'TU UZUPELNIC POBIERANIE OKUC OSCIEZNICY I UZUPELNIC FUNKCJE POMOCNICZNE ZALEZNE OD WYBRANEGO SYSTEMU I POBRANIE PROGU!

        End Function

    'Funkcja Etap Drugi zajmuje sie weryfikacja i pobraniem pozycji w magazynie skrzydel w zaleznosci od zlecenia

    Function etapDrugi(daneZamowienia)

        Dim tloczenie, pochwyt, ilosc, system, wizjer As Variant

        pochwyt = daneZamowienia("pochwyt")
        ilosc = daneZamowienia("ilosc")
        system = daneZamowienia("system")
        wizjer = daneZamowienia("wizjer")

        If wizjer = "INOX" Then
            Call sciagnijKomponent(5, ilosc, 1, "okucia", "BUKOWA")
        ElseIf wizjer = "CZARNY" Then
            Call sciagnijKomponent(6, ilosc, 1, "okucia", "BUKOWA")
        End If


        Call sciagnijSkrzydlo(daneZamowienia)
        Call sciagnijPochwyt(daneZamowienia)
        Call pobierzSzklenieBlache(daneZamowienia)
        Call pobierzOkuciaSkrzydlaZalezneOdSystemu(daneZamowienia)

    End Function

    Function pobierzOkuciaSkrzydlaZalezneOdSystemu(daneZamowienia)

    End Function

    Function sprawdzRodzajTloczenia(model, szerokosc, system)

    Dim tloczenie As Variant

    Dim modele_gladkie As New Collection
    Dim modele_gladkie_Array As Variant

    Dim modele_T49 As New Collection
    Dim modele_T49_Array As Variant

    Dim modele_W16 As New Collection
    Dim modele_W16_Array As Variant

    modele_gladkie_Array = Array("ORBITAL 15", "ORBITAL 02", "ORBITAL 03", "ORBITAL 04", "ORBITAL 05", "ORBITAL 05B", "ORBITAL 11", "ORBITAL 11B", "ORBITAL 12", "ORBITAL 12B", "ORBITAL 17B", "ORBITAL 23", "ORBITAL 23B", "ORBITAL 31", "ORBITAL 31B", "ORBITAL 32", "ORBITAL 32B", "ORBITAL 33", "ORBITAL 33B", "ORBITAL 34", "ORBITAL 34B", "ORBITAL 35", _
    "ORBITAL 35B", "ORBITAL 49", "ECUS 01", "ECUS 02", "ECUS 02B", "ECUS 11", "ECUS 11B", "ECUS 12", "ECUS 12B", "ECUS 13", "ECUS 13B", "ECUS 31", "ECUS 31B", "ECUS 32", "ECUS 32B", "ECUS 33", "ECUS 33B", "ECUS 34", "ECUS 34B", "GINES 11", "GINES 11B", "GINES 12", "GINES 12B", "GENUA 11", "GENUA 11B", "GENUA 12", "GENUA 12B", "GENUA 31", "GENUA 31B", _
    "HERMOS 12", "HERMOS 12B", "HERMOS 13", "HERMOS 13B")

    modele_T49_Array = Array("LOGOS 01", "LOGOS 04", "LOGOS 05", "LOGOS 05B", "LOGOS 11", "LOGOS 12", "LOGOS 12B", "LOGOS 17B", "LOGOS 31", "LOGOS 32", "LOGOS 32B", "LOGOS 33", "LOGOS 33B", "LOGOS 34", "LOGOS 35", "LOGOS 35B", "LUPUS 01", "LUPUS 02", "LUPUS 02B", "LUPUS 11", _
    "LUPUS 12", "LUPUS 12B", "LUPUS 13", "LUPUS 13B", "LUPUS 31", "LUPUS 32", "LUPUS 32B", "LUPUS 33", "LUPUS 33B", "LUPUS 34", "LIBERTO 34", "LOGIC 13B", _
    "ARGOS 12", "ARGOS 12B", "ARGOS 13", "ARGOS 13B")

    modele_W16_Array = Array("INOX 02", "INOX 03", "INOX 04", "INOX 04B", "GRAND 15", "GRAND 01", "GRAND 23", "GRAND 23B", "GRAND 49")


        Set modele_gladkie = ArrayToCollection(modele_gladkie_Array)
        Set modele_T49 = ArrayToCollection(modele_T49_Array)
        Set modele_W16 = ArrayToCollection(modele_W16_Array)

        If IsInCollection(modele_gladkie, model) Then
        tloczenie = "gladkie"
        ElseIf IsInCollection(modele_T49, model) Then
        tloczenie = "T49"
        Else
        tloczenie = "W16"
        End If

        sprawdzRodzajTloczenia = tloczenie

    End Function

Function sciagnijSkrzydlo(daneZamowienia)
    On Error GoTo ErrorHandler
    
    Dim system, ilosc, modelDrzwi, szerokosc, tloczenie, kierunek, kolor As Variant
    
    system = daneZamowienia("system")
    ilosc = daneZamowienia("ilosc")
    modelDrzwi = daneZamowienia("modelDrzwi")
    szerokosc = daneZamowienia("szerokosc")
    kierunek = daneZamowienia("kierunek")
    kolor = daneZamowienia("kolor")
    
    ' Sprawdü tloczenie
    tloczenie = sprawdzRodzajTloczenia(modelDrzwi, szerokosc, system)
    
    ' Pobierz IDMagazyn z tabeli
    Dim idMagazyn As Variant
    idMagazyn = znajdzSkrzydloWTabeli(system, kierunek, szerokosc, tloczenie, kolor)

    ' "BRAK" w IDMagazyn = úwiadomie nie úciπgamy
    If UCase(Trim(CStr(idMagazyn))) = "BRAK" Then Exit Function

    If idMagazyn = "" Then
        Call logBlad("sciagnijSkrzydlo", "Nie znaleziono skrzyd≥a w konfiguracji", _
                     "System:" & system & " | Kierunek:" & kierunek & " | Szerokosc:" & szerokosc & _
                     " | Tloczenie:" & tloczenie & " | Kolor:" & kolor)
        Call dodajProblemPobrania("Skrzyd≥o " & system & " " & szerokosc & " " & kierunek & " " & tloczenie & " " & kolor & " (brak w Konfig_Skrzydla)")
        Exit Function
    End If

    ' åciπgnij komponent
    Call sciagnijKomponent(idMagazyn, ilosc, 1, "skrzydla", "BUKOWA")

    Exit Function

ErrorHandler:
    Call logBlad("sciagnijSkrzydlo", "B≥πd: " & Err.Description, _
                 "System:" & system & " | B≥πd#:" & Err.Number)
    Call dodajProblemPobrania("Skrzyd≥o - b≥πd: " & Err.Description)
End Function

Function sciagnijPochwyt(daneZamowienia)
    On Error GoTo ErrorHandler
    
    Dim pochwyt, ilosc, magazyn As Variant
    
    pochwyt = daneZamowienia("pochwyt")
    ilosc = daneZamowienia("ilosc")
    magazyn = "BUKOWA"

    ' Jeúli brak pochwytu - wyjdü (rÛøne zapisy "braku" spotykane w starych zleceniach)
    If VarType(pochwyt) = vbBoolean Then Exit Function
    Select Case UCase(Trim(CStr(pochwyt)))
        Case "", "NIE", "BRAK", "-", "0", "FALSE", "FA£SZ"
            Exit Function
    End Select
    
    ' Pobierz IDMagazyn z tabeli
    Dim idMagazyn As Variant
    idMagazyn = znajdzPochwyt(pochwyt)

    ' "BRAK" w IDMagazyn = úwiadomie nie úciπgamy
    If UCase(Trim(CStr(idMagazyn))) = "BRAK" Then Exit Function

    If idMagazyn = "" Then
        ' WartoúÊ w nawiasach [ ] - widaÊ spacje i literÛwki, przez ktÛre nie pasuje do tabeli
        Call logBlad("sciagnijPochwyt", "Nie znaleziono pochwytu w konfiguracji", "Pochwyt:[" & pochwyt & "]")
        Call dodajProblemPobrania("Pochwyt [" & pochwyt & "] (brak w Konfig_Pochwyty albo puste IDMagazyn)")
        Exit Function
    End If

    ' åciπgnij komponent
    Call sciagnijKomponent(idMagazyn, ilosc, 1, "pochwyty", magazyn)

    Exit Function

ErrorHandler:
    Call logBlad("sciagnijPochwyt", "B≥πd: " & Err.Description, "B≥πd#:" & Err.Number)
    Call dodajProblemPobrania("Pochwyt - b≥πd: " & Err.Description)

End Function

    Function pobierzSzklenieBlache(daneZamowienia)
    On Error GoTo ErrorHandler
    
    Dim rodzajBlachy, ilosc, rodzajSzklenia, system, magazyn As Variant
    
    rodzajBlachy = sprawdzRodzajBlachy(daneZamowienia)
    rodzajSzklenia = daneZamowienia("rodzajSzklenia")
    ilosc = daneZamowienia("ilosc")
    system = daneZamowienia("system")
    
    magazyn = "BUKOWA"
    
    ' Pobierz blachÍ
    If rodzajBlachy <> "BRAK" Then
        Call pobierzBlache(rodzajBlachy, ilosc, magazyn, daneZamowienia)
    End If
    
    ' Pobierz szklenie (z wyjπtkiem ST55/ST55E)
    If system = "ST55" Or system = "ST55E" Then
        ' Specjalna logika dla ST55/ST55E
        If rodzajSzklenia = "12 LUSTRO" Then
            Call sciagnijKomponent(45, ilosc, 1, "szklenie", magazyn)
        ElseIf rodzajSzklenia = "5 LUSTRO" Then
            Call sciagnijKomponent(43, ilosc, 1, "szklenie", magazyn)
        ElseIf rodzajSzklenia = "11 LUSTRO" Then
            Call sciagnijKomponent(44, ilosc, 1, "szklenie", magazyn)
        End If
    Else
        ' Normalna logika dla innych systemÛw
        If rodzajSzklenia <> "BRAK" Then
            Call pobierzSzklenie(rodzajSzklenia, ilosc, magazyn)
        End If
    End If
    
    Exit Function
    
ErrorHandler:
    Call logBlad("pobierzSzklenieBlache", "B≥πd: " & Err.Description, "B≥πd#:" & Err.Number)
    Call dodajProblemPobrania("Szklenie/blacha - b≥πd: " & Err.Description)
End Function

Function pobierzBlache(rodzajBlachy, ilosc, magazyn, daneZamowienia)
    On Error GoTo ErrorHandler
    
    ' Pobierz kolor dla blach PCV
    Dim kolor As Variant
    kolor = daneZamowienia("kolor")
    
    ' Specjalna logika dla blach PCV (zaleønych od koloru)
    If rodzajBlachy = "23 PCV" Or rodzajBlachy = "49 PCV" Then
        Call pobierzBlachePCV(rodzajBlachy, kolor, ilosc, magazyn)
        Exit Function
    End If
    
    ' Normalna logika - pobierz z tabeli
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Blachy").ListObjects("konfig_blachy")

    Dim znaleziono As Boolean
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        Dim rodzajTab As Variant
        rodzajTab = tbl.DataBodyRange.Cells(i, 1).Value

        If rodzajTab = rodzajBlachy Then
            Dim idMagazyn, iloscNaKomplet As Variant
            idMagazyn = tbl.DataBodyRange.Cells(i, 2).Value
            iloscNaKomplet = tbl.DataBodyRange.Cells(i, 3).Value

            Call sciagnijKomponent(idMagazyn, ilosc, iloscNaKomplet, "blachy", magazyn)
            znaleziono = True
        End If
    Next i

    If Not znaleziono Then
        Call logBlad("pobierzBlache", "Nie znaleziono blachy w konfiguracji", "Rodzaj:" & rodzajBlachy)
        Call dodajProblemPobrania("Blacha " & rodzajBlachy & " (brak w Konfig_Blachy)")
    End If

    Exit Function
    
ErrorHandler:
    Call logBlad("pobierzBlache", "B≥πd: " & Err.Description, "Rodzaj:" & rodzajBlachy)
    Call dodajProblemPobrania("Blacha " & rodzajBlachy & " - b≥πd: " & Err.Description)
End Function

Function pobierzBlachePCV(rodzajBlachy, kolor, ilosc, magazyn)
    ' Ramki PCV zaleøne od koloru (kolor porÛwnywany bez polskich znakÛw: "D•B Z£OTY" = "DAB ZLOTY")
    Dim idA As Long, idB As Long
    Dim k As String
    k = normalizujKolor(kolor)

    If rodzajBlachy = "23 PCV" Then
        Select Case k
            Case "ANTRACYT":  idA = 54: idB = 55
            Case "DAB ZLOTY": idA = 56: idB = 57
            Case "ORZECH":    idA = 58: idB = 59
        End Select
    ElseIf rodzajBlachy = "49 PCV" Then
        Select Case k
            Case "ANTRACYT":  idA = 60: idB = 61
            Case "DAB ZLOTY": idA = 62: idB = 63
            Case "ORZECH":    idA = 64: idB = 65
        End Select
    End If

    If idA = 0 Then
        ' Np. WINCHESTER - w magazynie nie ma ramki PCV w tym kolorze
        Call logBlad("pobierzBlachePCV", "Brak ramki PCV dla koloru", "Rodzaj:" & rodzajBlachy & " | Kolor:" & kolor)
        Call dodajProblemPobrania("Ramka " & rodzajBlachy & " w kolorze " & kolor & " (brak takiej ramki w magazynie)")
        Exit Function
    End If

    Call sciagnijKomponent(idA, ilosc, 1, "blachy", magazyn)
    Call sciagnijKomponent(idB, ilosc, 1, "blachy", magazyn)
End Function

Function pobierzSzklenie(rodzajSzklenia, ilosc, magazyn)
    On Error GoTo ErrorHandler
    
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Szklenie").ListObjects("konfig_szklenie")

    Dim znaleziono As Boolean
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        Dim rodzajTab As Variant
        rodzajTab = tbl.DataBodyRange.Cells(i, 1).Value

        If rodzajTab = rodzajSzklenia Then
            Dim idMagazyn, iloscNaKomplet As Variant
            idMagazyn = tbl.DataBodyRange.Cells(i, 2).Value
            iloscNaKomplet = tbl.DataBodyRange.Cells(i, 3).Value

            Call sciagnijKomponent(idMagazyn, ilosc, iloscNaKomplet, "szklenie", magazyn)
            znaleziono = True
        End If
    Next i

    If Not znaleziono Then
        Call logBlad("pobierzSzklenie", "Nie znaleziono szyby w konfiguracji", "Rodzaj:" & rodzajSzklenia)
        Call dodajProblemPobrania("Szyba " & rodzajSzklenia & " (brak w Konfig_Szklenie)")
    End If

    Exit Function
    
ErrorHandler:
    Call logBlad("pobierzSzklenie", "B≥πd: " & Err.Description, "Rodzaj:" & rodzajSzklenia)
    Call dodajProblemPobrania("Szyba " & rodzajSzklenia & " - b≥πd: " & Err.Description)
End Function

    Function sprawdzRodzajBlachy(daneZamowienia) As String
    On Error GoTo ErrorHandler
    
    Dim model As String
    model = daneZamowienia("modelDrzwi")
    
    ' Pobierz tabelÍ
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Blachy_Modele").ListObjects("konfig_blachy_modele")
    
    ' Szukaj modelu
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        If tbl.DataBodyRange.Cells(i, 1).Value = model Then
            sprawdzRodzajBlachy = tbl.DataBodyRange.Cells(i, 2).Value
            Exit Function
        End If
    Next i
    
    ' Nie znaleziono
    sprawdzRodzajBlachy = "Nieznany model"
    Exit Function
    
ErrorHandler:
    Call logBlad("sprawdzRodzajBlachy", "B≥πd: " & Err.Description, "Model:" & model)
    sprawdzRodzajBlachy = "Nieznany model"
End Function

    'Funkcja sprawdzajaca jaka szyba oraz kolor szyby np. czarny antisol nalezy pobrac z magazynu do dodawanego zamowienia. Aby dodac nowa szybe nalezy utworzyc nowa kolekcje i dopisac do niej wszystkie wystepujace modele. Aby dodac nowy model do istniejacej juz szyby dopisz model do tablicy. Wazne aby nazwy generowane w tej funkcji pokrywaly sie z nazwami w funkcji pobierajacej szybe z magazynu function etapCzwarty lub etapDrugi.

    Function sprawdzRodzajSzklenia(daneZamowienia) As String
    On Error GoTo ErrorHandler
    
    Dim modelDrzwi, szklenie, otwieranie As Variant
    
    modelDrzwi = daneZamowienia("modelDrzwi")
    szklenie = daneZamowienia("szklenie")
    otwieranie = daneZamowienia("otwieranie")
    
    ' Pobierz tabelÍ
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Szklenie_Modele").ListObjects("konfig_szklenie_modele")
    
    ' Szukaj modelu
    Dim rodzajSzklenia As String
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        If tbl.DataBodyRange.Cells(i, 1).Value = modelDrzwi Then
            rodzajSzklenia = tbl.DataBodyRange.Cells(i, 2).Value
            Exit For
        End If
    Next i
    
    ' Jeúli BRAK szklenia
    If rodzajSzklenia = "BRAK" Then
        sprawdzRodzajSzklenia = "BRAK"
        Exit Function
    End If
    
    ' Po≥πcz z wybranym typem szklenia
    If rodzajSzklenia = "OLIVIO 01" Or rodzajSzklenia = "OLIVIO 02" Or rodzajSzklenia = "OLIVIO 03" Then
        sprawdzRodzajSzklenia = rodzajSzklenia & " " & szklenie & " " & otwieranie
    Else
        sprawdzRodzajSzklenia = rodzajSzklenia & " " & szklenie
    End If
    
    Exit Function
    
ErrorHandler:
    Call logBlad("sprawdzRodzajSzklenia", "B≥πd: " & Err.Description, "Model:" & modelDrzwi)
    sprawdzRodzajSzklenia = "BRAK"
End Function

    Function formatujWymiar(szerokosc, wysokosc, obnizkaSzerokosc, obnizkaWysokosc)

    If szerokosc > 1 And wysokosc > 1 Then
        formatujWymiar = szerokosc - obnizkaSzerokosc & " mm" & " x " & wysokosc - obnizkaWysokosc & " mm"
    Else
        formatujWymiar = "NIE"
    End If

    End Function

Function dodajZamowienieDoArkusza(daneZamowienia, typZamowienia, kto)

    Dim wb As Workbook
    Set wb = otworzZamowieniaST()

    Dim data As Date
    Dim arkuszZamowien As Worksheet
    Dim nowyRzad As ListRow
    Dim wierszeTabeli As ListObjects

    Dim wartoscKonfigurator, nazwaFirmy, dzienProdukcji, ilosc, system, modelDrzwi, kolor, szerokosc, kierunek, otwieranie, wysokosc, szklenie, okucia, pochwyt, wizjer, uwagi, numerZamowienia, numerZlecenia, progTechnic, rodzajOkuc, recordId As Variant

    nazwaFirmy = daneZamowienia("nazwaFirmy")
    dzienProdukcji = daneZamowienia("dzienProdukcji")
    system = daneZamowienia("system")
    modelDrzwi = daneZamowienia("modelDrzwi")
    kolor = daneZamowienia("kolor")
    szerokosc = daneZamowienia("szerokosc")
    kierunek = daneZamowienia("kierunek")
    wysokosc = daneZamowienia("wysokosc")
    otwieranie = daneZamowienia("otwieranie")
    szklenie = daneZamowienia("szklenie")
    wizjer = daneZamowienia("wizjer")
    progTechnic = daneZamowienia("progTechnic")
    okucia = daneZamowienia("okucia")
    pochwyt = daneZamowienia("pochwyt")
    ilosc = daneZamowienia("ilosc")
    uwagi = daneZamowienia("uwagi")
    numerZamowienia = daneZamowienia("numerZamowienia")
    recordId = daneZamowienia("recordId")

    rodzajOkuc = sprawdzRodzajOkuc(okucia)

    krokZamowienia = "dopisywanie do arkusza - wartoúÊ z konfiguratora"
    If kto <> "BOT" Then
        wartoscKonfigurator = Application.InputBox("Jezeli zamowienie z konfiguratora, podaj WARTOSC NETTO")
        If VarType(wartoscKonfigurator) = vbBoolean Then wartoscKonfigurator = "" ' Anuluj = brak wartoúci
    Else
        wartoscKonfigurator = daneZamowienia("wartoscKonfigurator")
    End If

    If wizjer = "" Or wizjer = False Then wizjer = "NIE"
    If pochwyt = "" Or pochwyt = False Then pochwyt = "NIE"
    If szklenie = "" Or szklenie = False Then szklenie = "BRAK"

    data = Date

    krokZamowienia = "dopisywanie do arkusza - odblokowanie arkuszy zamÛwieÒ"
    Call odblokujZamowienia

    krokZamowienia = "dopisywanie do arkusza - nowy wiersz w tabeli (" & typZamowienia & ")"
    Select Case typZamowienia
    Case "KR"
        Set arkuszZamowien = wb.Worksheets("Zamowienia Center")
        numerZlecenia = arkuszZamowien.Range("A2").Value + 1
        Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_center").ListRows.Add(1)

    Case "WZ"
        Set arkuszZamowien = wb.Worksheets("Zamowienia WZ")
        numerZlecenia = arkuszZamowien.Range("A2").Value + 1
        Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_wz").ListRows.Add(1)

    Case "TECHNIC"
        If progTechnic = "" Or progTechnic = False Then progTechnic = "NIE"
        Set arkuszZamowien = wb.Worksheets("Zamowienia techniczne")
        numerZlecenia = arkuszZamowien.Range("A2").Value + 1
        Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_techniczne").ListRows.Add(1)

    Case Else
        Call zablokujZamowienia
        Err.Raise vbObjectError + 1, "dodajZamowienieDoArkusza", "Nieobs≥ugiwany typ zamÛwienia: " & typZamowienia
    End Select

    krokZamowienia = "dopisywanie do arkusza - wpisywanie danych (zlecenie " & numerZlecenia & ")"
    If typZamowienia <> "TECHNIC" Then
        With nowyRzad
            .Range(1) = numerZlecenia
            .Range(2) = nazwaFirmy
            .Range(3) = data
            .Range(4) = dzienProdukcji
            .Range(5) = ilosc
            .Range(7) = system
            .Range(8) = modelDrzwi
            .Range(9) = kolor
            .Range(10) = szerokosc
            .Range(11) = kierunek
            .Range(12) = otwieranie
            .Range(13) = wysokosc
            .Range(14) = szklenie
            .Range(15) = rodzajOkuc
            .Range(16) = pochwyt
            .Range(17) = wizjer
            .Range(25) = uwagi
            .Range(26) = numerZamowienia
            .Range(27) = UCase(kto)
            .Range(28) = wartoscKonfigurator
            .Range(29) = recordId
        End With
    Else
        With nowyRzad
            .Range(1) = numerZlecenia
            .Range(2) = nazwaFirmy
            .Range(3) = data
            .Range(4) = dzienProdukcji
            .Range(5) = ilosc
            .Range(7) = system
            .Range(8) = modelDrzwi
            .Range(9) = kolor
            .Range(10) = szerokosc
            .Range(11) = kierunek
            .Range(12) = otwieranie
            .Range(13) = wysokosc
            .Range(14) = szklenie
            .Range(15) = rodzajOkuc
            .Range(16) = pochwyt
            .Range(17) = wizjer
            .Range(18) = progTechnic
            .Range(26) = uwagi
            .Range(27) = numerZamowienia
            .Range(28) = UCase(kto)
        End With
    End If

    arkuszZamowien.Range("Z2:AF1048576").Locked = False

    ' Najpierw zablokuj arkusze, dopiero potem zamykaj plik (inaczej plik otwiera≥ siÍ ponownie)
    krokZamowienia = "dopisywanie do arkusza - blokowanie (zlecenie " & numerZlecenia & " JUØ ZAPISANE)"
    Call zablokujZamowienia

    krokZamowienia = "po zapisie - formularz/Airtable (zlecenie " & numerZlecenia & " JUØ ZAPISANE)"
    If kto = "BOT" And trybOdbioru Then
        ' 05.12: odbiÛr z programu - plik zostaje otwarty (zapisuje go OdbiorProgram); bez webhooka jak przy UiPath
        odbiorNumer = numerZlecenia
        Call wyslijNumerZleceniaDoAirtable(numerZlecenia, typZamowienia, recordId)
        Exit Function
    ElseIf kto = "BOT" Then
        Call wyslijNumerZleceniaDoAirtable(numerZlecenia, typZamowienia, recordId)
        wb.Close SaveChanges:=True
        Set wbZamowieniaST = Nothing
    Else
        ThisWorkbook.Worksheets("Dodawanie zamowienia").Activate
        Call clearForm
        pokazKomunikat "Pomyslnie dodano zamowienie! Numer zlecenia: " & numerZlecenia
    End If

Call wyslijWebhookNoweZamowienie(numerZlecenia, daneZamowienia, typZamowienia)

End Function

    Function clearForm()
    Dim akceptacja As Variant
    
    akceptacja = MsgBox("Wyczyscic formularz?", vbQuestion + vbYesNo + vbDefaultButton2)
    
    If akceptacja = vbNo Then Exit Function
    
    Dim ws As Worksheet
    Set ws = ThisWorkbook.Worksheets("Dodawanie zamowienia")
    
    'KR
    ws.Range("R12") = ""
    ws.Range("R20") = ""
    ws.Range("R24") = ""
    ws.Range("R28") = ""
    ws.Range("R32") = ""
    ws.Range("R36") = ""
    ws.Range("R40") = ""
    ws.Range("R44") = ""
    ws.Range("R48") = ""
    ws.Range("R52") = ""
    ws.Range("R56") = ""
    ws.Range("R60") = ""
    ws.Range("R64") = ""
    ws.Range("R68") = ""
    ws.Range("R72") = ""
    ws.Range("R76") = ""
    
    'WZ
    ws.Range("AC12") = ""
    ws.Range("AC20") = ""
    ws.Range("AC24") = ""
    ws.Range("AC28") = ""
    ws.Range("AC32") = ""
    ws.Range("AC36") = ""
    ws.Range("AC40") = ""
    ws.Range("AC44") = ""
    ws.Range("AC48") = ""
    ws.Range("AC52") = ""
    ws.Range("AC56") = ""
    ws.Range("AC60") = ""
    ws.Range("AC64") = ""
    ws.Range("AC68") = ""
    ws.Range("AC72") = ""
    ws.Range("AC76") = ""
    
    'REK
    ws.Range("AN12") = ""
    ws.Range("AN16") = ""
    ws.Range("AN20") = ""
    ws.Range("AN28") = ""
    ws.Range("AN40") = ""
End Function

' Arkusze magazynu, ktÛre makro odblokowuje i blokuje (te same listy w obie strony!)
Function arkuszeMagazynu()
    arkuszeMagazynu = Array("Zapas magazynowy oscieznice", "Zapas magazynowy skrzydla", "Zapas magazynowy szklenie", _
                            "Zapas magazynowy blachy", "Zapas magazynowy uszczelki", "Zapas magazynowy okucia", _
                            "Zapas magazynowy pochwyty", "Zapas magazynowy pozostale")
End Function

Function arkuszeZamowien()
    arkuszeZamowien = Array("Zamowienia Center", "Zamowienia WZ", "Zamowienia techniczne", "Reklamacje")
End Function

' Sprawdza, czy w pliku sπ wszystkie wymagane arkusze. Jeúli nie - zg≥asza czytelny b≥πd
' z nazwπ pliku, brakujπcymi arkuszami i listπ arkuszy, ktÛre w pliku faktycznie sπ.
Sub sprawdzArkusze(wb As Workbook, nazwy)
    Dim brakujace As String, nazwa As Variant, ws As Worksheet

    For Each nazwa In nazwy
        Set ws = Nothing
        On Error Resume Next
        Set ws = wb.Worksheets(CStr(nazwa))
        On Error GoTo 0
        If ws Is Nothing Then brakujace = brakujace & "'" & nazwa & "' "
    Next nazwa

    If brakujace = "" Then Exit Sub

    Dim istniejace As String
    For Each ws In wb.Worksheets
        istniejace = istniejace & "'" & ws.Name & "' "
    Next ws

    Call logBlad("sprawdzArkusze", "Brak arkuszy w pliku " & wb.Name, "Brakuje: " & brakujace & "| Sπ: " & istniejace)
    Err.Raise vbObjectError + 2, "sprawdzArkusze", _
        "W pliku '" & wb.Name & "' brakuje arkuszy: " & brakujace & vbCrLf & vbCrLf & _
        "Arkusze w tym pliku: " & istniejace
End Sub

' Blokuje podane arkusze. Brakujπcy arkusz jest pomijany i logowany - ta procedura
' jest wo≥ana takøe z obs≥ugi b≥ÍdÛw, wiÍc sama nie moøe siÍ wywaliÊ.
Sub zablokujArkusze(wb As Workbook, nazwy)
    Dim nazwa As Variant
    On Error Resume Next
    For Each nazwa In nazwy
        Err.Clear
        wb.Worksheets(CStr(nazwa)).Protect Password:=HASLO_ARKUSZY, AllowFiltering:=True
        If Err.Number <> 0 Then
            Call logBlad("zablokujArkusze", "Nie zablokowano arkusza: " & Err.Description, _
                         "Plik:" & wb.Name & " | Arkusz:" & nazwa)
        End If
    Next nazwa
    On Error GoTo 0
End Sub

' Blokuje magazyn oraz historiÍ zuøycia (nie wywala siÍ na brakujπcym arkuszu - wo≥a to teø obs≥uga b≥ÍdÛw)
Public Sub zablokujMagazyn()
    Dim wb As Workbook
    Set wb = otworzMagazynCentralny()
    If Not wb Is Nothing Then Call zablokujArkusze(wb, arkuszeMagazynu())

    Call zablokujHistorieMagazyn
End Sub

' Odblokowuje magazyn oraz historiÍ zuøycia i czyúci w nich filtry (raz na ca≥e zamÛwienie)
Public Sub odblokujMagazyn()
    Dim wb As Workbook
    Set wb = otworzMagazynCentralny()
    Call sprawdzArkusze(wb, arkuszeMagazynu())

    Dim nazwa As Variant
    For Each nazwa In arkuszeMagazynu()
        wb.Sheets(nazwa).Unprotect Password:=HASLO_ARKUSZY
        Call wyczyscFiltryArkusza(wb.Sheets(nazwa))
    Next nazwa

    Call odblokujHistorieMagazyn
    Call usunFiltryHistorii
End Sub

' Blokuje arkusze zamÛwieÒ (nie wywala siÍ na brakujπcym arkuszu - wo≥a to teø obs≥uga b≥ÍdÛw)
Public Sub zablokujZamowienia()
    Dim wb As Workbook
    Set wb = otworzZamowieniaST()
    If Not wb Is Nothing Then Call zablokujArkusze(wb, arkuszeZamowien())
End Sub

' Odblokowuje arkusze zamÛwieÒ i czyúci filtry (filtr w tabeli potrafi zablokowaÊ dodanie wiersza)
Public Sub odblokujZamowienia()
    Dim wb As Workbook
    Set wb = otworzZamowieniaST()
    Call sprawdzArkusze(wb, arkuszeZamowien())

    Dim nazwa As Variant
    For Each nazwa In arkuszeZamowien()
        wb.Sheets(nazwa).Unprotect Password:=HASLO_ARKUSZY
        Call wyczyscFiltryArkusza(wb.Sheets(nazwa))
    Next nazwa
End Sub

Public Sub sciagnijKomponent(idKomponentu, ilosc, iloscNaKomplet, magazyn, typMagazynu)
    On Error GoTo ErrorHandler
    
    Dim komorka As Range
    Dim adresKomorkiIlosc
    
    ' Pobierz workbook
    Dim wb As Workbook
    Set wb = otworzMagazynCentralny()
    
    ' Pobierz w≥aúciwy arkusz (BEZ .Activate!)
    Dim ws As Worksheet
    Select Case magazyn
    Case "oscieznice"
        Set ws = wb.Worksheets("Zapas magazynowy oscieznice")
    Case "skrzydla"
        Set ws = wb.Worksheets("Zapas magazynowy skrzydla")
    Case "szklenie"
        Set ws = wb.Worksheets("Zapas magazynowy szklenie")
    Case "blachy"
        Set ws = wb.Worksheets("Zapas magazynowy blachy")
    Case "pochwyty"
        Set ws = wb.Worksheets("Zapas magazynowy pochwyty")
    Case "uszczelki"
        Set ws = wb.Worksheets("Zapas magazynowy uszczelki")
    Case "okucia"
        Set ws = wb.Worksheets("Zapas magazynowy okucia")
    Case "pozostale"
        Set ws = wb.Worksheets("Zapas magazynowy pozostale")
    End Select
    
    ' Znajdü komponent (BEZPOåREDNIO z ws!)
    Set komorka = ws.Range("M4:M5000").Find(idKomponentu, LookIn:=xlValues, LookAt:=xlWhole, MatchCase:=True)
    
    If komorka Is Nothing Then
        Call logBlad("sciagnijKomponent", "Nie znaleziono komponentu w bazie", _
                     "ID:" & idKomponentu & " | Magazyn:" & magazyn & " | Typ:" & typMagazynu)
        Call dodajProblemPobrania("ID " & idKomponentu & " (" & magazyn & ") - brak w kolumnie M magazynu")
        Exit Sub
    End If

    Dim adresMagazynu As String
    Dim sumarycznaIlosc As Variant

    sumarycznaIlosc = (ilosc * iloscNaKomplet)

    If typMagazynu = "BUKOWA" Then
        adresMagazynu = "F"
    ElseIf typMagazynu = "MARKLOWICKA" Then
        adresMagazynu = "G"
    Else
        Call logBlad("sciagnijKomponent", "Nieznany magazyn", "Typ:" & typMagazynu & " | ID:" & idKomponentu)
        Call dodajProblemPobrania("ID " & idKomponentu & " (" & magazyn & ") - nieznany magazyn " & typMagazynu)
        Exit Sub
    End If

    ' Pobierz komÛrkÍ ze stanem - ten sam wiersz co znalezione ID, kolumna magazynu
    Dim komorkaStan As Range
    Set komorkaStan = ws.Cells(komorka.Row, adresMagazynu)
    
    Dim dostepnaIlosc As Variant
    Dim stanPoPobraniu As Variant
    dostepnaIlosc = komorkaStan.Value
    stanPoPobraniu = dostepnaIlosc - sumarycznaIlosc
    
    ' Zapisz nowy stan (BEZPOåREDNIO!)
    komorkaStan.Value = stanPoPobraniu
    
    Call stworzHistorieZuzycia(magazyn, idKomponentu, sumarycznaIlosc)
    
    If stanPoPobraniu < 0 Then
        Call logOstrzezenie("sciagnijKomponent", "?? STAN UJEMNY - brak komponentu!", _
                           "ID:" & idKomponentu & " | Magazyn:" & magazyn & " | Stan przed:" & dostepnaIlosc & " | Potrzebne:" & sumarycznaIlosc & " | Stan po:" & stanPoPobraniu)
    End If
    
    Exit Sub
    
ErrorHandler:
    Call logBlad("sciagnijKomponent", "? B£•D KRYTYCZNY: " & Err.Description, _
                 "ID:" & idKomponentu & " | Magazyn:" & magazyn & " | B≥πd#:" & Err.Number)
    Call dodajProblemPobrania("ID " & idKomponentu & " (" & magazyn & ") - b≥πd: " & Err.Description)
End Sub

    Sub dodajReklamacjeBtn()

    Dim typZamowienia, nrZlecenia, coReklamowane, ilosc, powodReklamacji As Variant
    Dim daneReklamacji As Collection
    Dim wsForm As Worksheet

    trybBot = False
    Set wsForm = ThisWorkbook.Worksheets("Dodawanie zamowienia")

    typZamowienia = wsForm.Range("AN12").Value
    nrZlecenia = wsForm.Range("AN16").Value
    coReklamowane = wsForm.Range("AN20").Value
    ilosc = wsForm.Range("AN28").Value
    powodReklamacji = wsForm.Range("AN40").Value

    ' Walidacja formularza reklamacji
    If Trim(CStr(typZamowienia)) = "" Then
        pokazKomunikat "Prosze wybrac typ zamowienia!", vbExclamation
        Exit Sub
    End If
    If Trim(CStr(nrZlecenia)) = "" Then
        pokazKomunikat "Prosze podac numer zlecenia!", vbExclamation
        Exit Sub
    End If
    If Trim(CStr(coReklamowane)) = "" Then
        pokazKomunikat "Prosze wybrac co jest reklamowane!", vbExclamation
        Exit Sub
    End If
    If Not IsNumeric(ilosc) Or Trim(CStr(ilosc)) = "" Then
        pokazKomunikat "Prosze podac poprawna ilosc!", vbExclamation
        Exit Sub
    End If
    If ilosc <= 0 Then
        pokazKomunikat "Prosze podac poprawna ilosc!", vbExclamation
        Exit Sub
    End If

    Set daneReklamacji = pobierzDaneZamowieniaDoReklamacji(nrZlecenia, typZamowienia)

    If daneReklamacji Is Nothing Then
        pokazKomunikat "Nie znaleziono zlecenia nr " & nrZlecenia & " (typ: " & typZamowienia & ")." & vbCrLf & _
                  wskazowkaReklamacji & vbCrLf & _
                  "Sprawdz numer i typ zamowienia.", vbExclamation
        Exit Sub
    End If

    daneReklamacji.Add powodReklamacji, "powodReklamacji"
    daneReklamacji.Add ilosc, "ilosc"
    daneReklamacji.Add coReklamowane, "coReklamowane"

    Call procesujReklamacje(daneReklamacji)

    End Sub

    ' Szuka numeru zlecenia w kolumnie A arkusza. Zwraca numer wiersza albo 0.
    ' KomÛrki z b≥Ídem (#N/D, #ADR! itp.) sπ pomijane - wczeúniej przerywa≥y ca≥e szukanie.
    Function znajdzWierszZlecenia(ws As Worksheet, numerZlecenia) As Long
        znajdzWierszZlecenia = 0
        If ws Is Nothing Then Exit Function

        Dim szukany As String
        szukany = Trim(CStr(numerZlecenia))

        Dim ostatniWiersz As Long
        ostatniWiersz = ws.Cells(ws.Rows.Count, 1).End(xlUp).Row

        Dim wartosci As Variant
        If ostatniWiersz < 2 Then Exit Function
        wartosci = ws.Range(ws.Cells(1, 1), ws.Cells(ostatniWiersz, 1)).Value

        Dim i As Long
        For i = 2 To ostatniWiersz
            If Not IsError(wartosci(i, 1)) Then
                If Trim(CStr(wartosci(i, 1))) = szukany Then
                    znajdzWierszZlecenia = i
                    Exit Function
                End If
            End If
        Next i
    End Function

    ' Zwraca arkusz o podanej nazwie albo Nothing, gdy go nie ma
    Function arkuszLubNic(wb As Workbook, nazwa As String) As Worksheet
        On Error Resume Next
        Set arkuszLubNic = wb.Worksheets(nazwa)
        On Error GoTo 0
    End Function

    ' Szuka zlecenia w pliku ZamÛwienia ST (a awaryjnie w starym arkuszu w tym pliku).
    ' Zwraca Nothing, gdy nie znaleziono - wtedy wskazowkaReklamacji mÛwi, gdzie zlecenie jest.
    Function pobierzDaneZamowieniaDoReklamacji(numerZlecenia, typZamowienia) As Collection
        On Error GoTo ErrorHandler

        Set pobierzDaneZamowieniaDoReklamacji = Nothing
        wskazowkaReklamacji = ""

        Dim wb As Workbook
        Set wb = otworzZamowieniaST()
        If wb Is Nothing Then Exit Function

        Dim nazwaArkusza As String
        Select Case typZamowienia
            Case "CENTER", "KR"
                nazwaArkusza = "Zamowienia Center"
            Case "WZ"
                nazwaArkusza = "Zamowienia WZ"
            Case "TECHNIC"
                nazwaArkusza = "Zamowienia techniczne"
            Case Else
                Call logBlad("pobierzDaneZamowieniaDoReklamacji", "Nieznany typ zamowienia", "Typ:" & typZamowienia)
                wskazowkaReklamacji = "Nieznany typ zamowienia."
                Exit Function
        End Select

        Dim ws As Worksheet
        Dim wiersz As Long

        ' 1. Plik ZamÛwienia ST
        Set ws = arkuszLubNic(wb, nazwaArkusza)
        wiersz = znajdzWierszZlecenia(ws, numerZlecenia)

        ' 2. Awaryjnie stary arkusz w pliku z formularzem (tam szuka≥a poprzednia wersja makra)
        If wiersz = 0 Then
            Set ws = arkuszLubNic(ThisWorkbook, nazwaArkusza)
            wiersz = znajdzWierszZlecenia(ws, numerZlecenia)
            If wiersz > 0 Then
                Call logOstrzezenie("pobierzDaneZamowieniaDoReklamacji", "Zlecenie znalezione tylko w starym arkuszu w pliku formularza", _
                                    "Nr zlecenia:" & numerZlecenia & " | Arkusz:" & nazwaArkusza)
            End If
        End If

        If wiersz = 0 Then
            ' Podpowiedü: moøe zlecenie jest pod innym typem
            Dim nazwa As Variant
            For Each nazwa In Array("Zamowienia Center", "Zamowienia WZ", "Zamowienia techniczne")
                If nazwa <> nazwaArkusza Then
                    If znajdzWierszZlecenia(arkuszLubNic(wb, CStr(nazwa)), numerZlecenia) > 0 Then
                        wskazowkaReklamacji = "To zlecenie jest w arkuszu '" & nazwa & "' - wybierz inny typ zamowienia."
                    End If
                End If
            Next nazwa
            Call logOstrzezenie("pobierzDaneZamowieniaDoReklamacji", "Nie znaleziono zlecenia", _
                                "Nr zlecenia:[" & numerZlecenia & "] | Arkusz:" & nazwaArkusza & " | Plik:" & wb.Name)
            Exit Function
        End If

        Dim dane As New Collection
        dane.Add ws.Cells(wiersz, 1).Value, "numerZlecenia"
        dane.Add ws.Cells(wiersz, 2).Value, "nazwaFirmy"
        dane.Add ws.Cells(wiersz, 3).Value, "dataZamowienia"
        dane.Add ws.Cells(wiersz, 4).Value, "dzienProdukcji"
        dane.Add ws.Cells(wiersz, 7).Value, "system"
        dane.Add ws.Cells(wiersz, 8).Value, "modelDrzwi"
        dane.Add ws.Cells(wiersz, 9).Value, "kolor"
        dane.Add ws.Cells(wiersz, 10).Value, "szerokosc"
        dane.Add ws.Cells(wiersz, 11).Value, "kierunek"
        dane.Add ws.Cells(wiersz, 12).Value, "otwieranie"
        dane.Add ws.Cells(wiersz, 13).Value, "wysokosc"
        dane.Add ws.Cells(wiersz, 14).Value, "szklenie"
        dane.Add ws.Cells(wiersz, 15).Value, "okucia"
        dane.Add ws.Cells(wiersz, 16).Value, "pochwyt"
        dane.Add ws.Cells(wiersz, 17).Value, "wizjer"
        dane.Add typZamowienia, "typZamowienia"

        ' ZamÛwienia techniczne majπ dodatkowπ kolumnÍ z progiem, wiÍc uwagi sπ o jednπ dalej
        If typZamowienia = "TECHNIC" Then
            dane.Add ws.Cells(wiersz, 18).Value, "progTechnic"
            dane.Add ws.Cells(wiersz, 26).Value, "uwagi"
        Else
            dane.Add "", "progTechnic"
            dane.Add ws.Cells(wiersz, 25).Value, "uwagi"
        End If

        Set pobierzDaneZamowieniaDoReklamacji = dane
        Exit Function

ErrorHandler:
        wskazowkaReklamacji = "Blad podczas szukania: " & Err.Description
        Call logBlad("pobierzDaneZamowieniaDoReklamacji", "B≥πd: " & Err.Description, _
                     "Nr zlecenia:" & numerZlecenia & " | Typ:" & typZamowienia & " | B≥πd#:" & Err.Number)
        Set pobierzDaneZamowieniaDoReklamacji = Nothing
    End Function

    Function procesujReklamacje(daneReklamacji)
        On Error GoTo ErrorHandler

        Dim kto, coReklamowane, rodzajSzklenia As Variant

        kto = Application.InputBox("Podaj imie")

        If kto = False Or kto = "" Or IsNumeric(kto) Then
        pokazKomunikat "Prosze uzupelnic imie"
        Exit Function
        End If

        Application.ScreenUpdating = False
        Application.Calculation = xlCalculationManual

        coReklamowane = daneReklamacji("coReklamowane")

        rodzajSzklenia = sprawdzRodzajSzklenia(daneReklamacji)

        daneReklamacji.Add rodzajSzklenia, "rodzajSzklenia"

        If MAGAZYN_W_EXCELU Then   ' 05.12: reklamacje teø bez magazynu
        If otworzMagazynCentralny() Is Nothing Then GoTo Przerwij
        If otworzHistorieZuzycia() Is Nothing Then GoTo Przerwij
        End If

        ' Sprawdü plik zamÛwieÒ PRZED úciπganiem z magazynu (patrz procesujZamowienie)
        Dim wbZam As Workbook
        Set wbZam = otworzZamowieniaST()
        If wbZam Is Nothing Then GoTo Przerwij
        Call sprawdzArkusze(wbZam, arkuszeZamowien())

        problemyPobrania = ""

        If MAGAZYN_W_EXCELU Then
        Call odblokujMagazyn

        If coReklamowane = "KOMPLET" Then

        Call etapPierwszy(daneReklamacji)
        Call etapDrugi(daneReklamacji)

        ElseIf coReklamowane = "OSCIEZNICA" Then

        Call etapPierwszy(daneReklamacji)

        Else

        Call etapDrugi(daneReklamacji)

        End If

        Call zablokujMagazyn
        End If

        If problemyPobrania <> "" Then
            Call logOstrzezenie("procesujReklamacje", "Nie wszystkie pozycje úciπgniÍto z magazynu", _
                                "Nr zlecenia:" & daneReklamacji("numerZlecenia") & " | " & Replace(problemyPobrania, vbCrLf, " "))
            Application.ScreenUpdating = True
            pokazKomunikat "UWAGA! Te pozycje NIE zosta≥y úciπgniÍte z magazynu:" & vbCrLf & vbCrLf & _
                      problemyPobrania & vbCrLf & _
                      "Reklamacja zostanie dodana - popraw stany rÍcznie.", vbExclamation, "Braki w pobraniu"
        End If

        Call dodajReklamacjeDoArkusza(daneReklamacji, kto)

        Application.Calculation = xlCalculationAutomatic
        Application.ScreenUpdating = True
        Exit Function

Przerwij:
        Application.Calculation = xlCalculationAutomatic
        Application.ScreenUpdating = True
        Exit Function

ErrorHandler:
        Dim opisBledu As String, nrBledu As Long
        opisBledu = Err.Description
        nrBledu = Err.Number

        On Error GoTo -1   ' wyczyúÊ stan b≥Ídu, øeby Resume Next poniøej dzia≥a≥o
        On Error Resume Next
        If Not wbMagazynCentralny Is Nothing Then Call zablokujMagazyn
        If Not wbZamowieniaST Is Nothing Then Call zablokujZamowienia
        On Error GoTo 0

        Application.Calculation = xlCalculationAutomatic
        Application.ScreenUpdating = True
        Call logBlad("procesujReklamacje", "? B£•D KRYTYCZNY: " & opisBledu, _
                     "Nr zlecenia:" & daneReklamacji("numerZlecenia") & " | B≥πd#:" & nrBledu)
        pokazKomunikat "Krytyczny b≥πd podczas dodawania reklamacji:" & vbCrLf & vbCrLf & _
                  opisBledu & vbCrLf & vbCrLf & _
                  "Sprawdü logi aby zobaczyÊ szczegÛ≥y.", vbCritical, "B≥πd"
    End Function

    Public Function dodajReklamacjeDoArkusza(daneReklamacji, kto)

    Dim wb As Workbook
    Set wb = otworzZamowieniaST()

    Call odblokujZamowienia

    Dim data As Date
    Dim arkuszReklamacji As Worksheet
    Dim nowyRzad As ListRow
    Dim numerReklamacji As Long

    Dim modelDrzwi, szklenie, system, otwieranie, typZamowienia, numerZlecenia, nazwaFirmy, dataZamowienia, dzienProdukcji, ilosc, coReklamowane, kolor, szerokosc, kierunek, wysokosc, okucia, pochwyt, wizjer, powodReklamacji, progTechnic As Variant

    modelDrzwi = daneReklamacji("modelDrzwi")
    szklenie = daneReklamacji("szklenie")
    system = daneReklamacji("system")
    otwieranie = daneReklamacji("otwieranie")
    typZamowienia = daneReklamacji("typZamowienia")
    numerZlecenia = daneReklamacji("numerZlecenia")
    nazwaFirmy = daneReklamacji("nazwaFirmy")
    dataZamowienia = daneReklamacji("dataZamowienia")
    dzienProdukcji = daneReklamacji("dzienProdukcji")
    ilosc = daneReklamacji("ilosc")
    coReklamowane = daneReklamacji("coReklamowane")
    kolor = daneReklamacji("kolor")
    szerokosc = daneReklamacji("szerokosc")
    kierunek = daneReklamacji("kierunek")
    wysokosc = daneReklamacji("wysokosc")
    okucia = daneReklamacji("okucia")
    pochwyt = daneReklamacji("pochwyt")
    wizjer = daneReklamacji("wizjer")
    powodReklamacji = daneReklamacji("powodReklamacji")
    progTechnic = daneReklamacji("progTechnic")

    data = Date

    If progTechnic = "" Or progTechnic = False Then

        progTechnic = "NIE"

    End If

    Set arkuszReklamacji = wb.Worksheets("Reklamacje")

    ' Numer odczytany PRZED dodaniem wiersza (po dodaniu A2 jest nowym, pustym wierszem)
    numerReklamacji = val(arkuszReklamacji.Range("A2").Value) + 1

    Set nowyRzad = arkuszReklamacji.ListObjects("reklamacje").ListRows.Add(1)

    With nowyRzad
    .Range(1) = numerReklamacji
    .Range(2) = data
    .Range(3) = typZamowienia
    .Range(4) = numerZlecenia
    .Range(5) = nazwaFirmy
    .Range(6) = dataZamowienia
    .Range(7) = dzienProdukcji
    .Range(8) = ilosc
    .Range(9) = coReklamowane
    .Range(10) = system
    .Range(11) = modelDrzwi
    .Range(12) = kolor
    .Range(13) = szerokosc
    .Range(14) = kierunek
    .Range(15) = otwieranie
    .Range(16) = wysokosc
    .Range(17) = szklenie
    .Range(18) = okucia
    .Range(19) = pochwyt
    .Range(20) = wizjer
    .Range(21) = progTechnic
    .Range(29) = powodReklamacji
    .Range(30) = UCase(kto)
    End With

    Call zablokujZamowienia

    If kto <> "BOT" Then

        Application.ScreenUpdating = True
        ThisWorkbook.Worksheets("Dodawanie zamowienia").Activate
        Call clearForm
        pokazKomunikat "Pomyslnie dodano reklamacje! Numer reklamacji: " & numerReklamacji

    End If

    End Function
    
Function ZnajdzLubUtworzKolumneWTabeliHistorii(magazyn, wb, ws) As String
    Dim tbl As ListObject
    On Error Resume Next
    Set tbl = ws.ListObjects("zapas_" & magazyn)
    On Error GoTo 0

    If tbl Is Nothing Then
        Call logBlad("ZnajdzLubUtworzKolumneWTabeliHistorii", "Nie znaleziono tabeli", "zapas_" & magazyn)
        Exit Function
    End If

    Dim aktualnyMiesiac As String
    aktualnyMiesiac = Format(Date, "mmmm.yyyy")

    Dim i As Long
    Dim colName As String

    For i = 1 To tbl.ListColumns.Count
        colName = Replace(tbl.ListColumns(i).Name, vbLf, "")
        colName = LCase(Trim(colName))
        If colName = LCase(aktualnyMiesiac) Then
            ZnajdzLubUtworzKolumneWTabeliHistorii = tbl.ListColumns(i).Range.Address
            Exit Function
        End If
    Next i

    Dim pozycjaJednostka As Long
    pozycjaJednostka = 0
    For i = 1 To tbl.ListColumns.Count
        If LCase(Trim(tbl.ListColumns(i).Name)) = "jednostka" Then
            pozycjaJednostka = i
            Exit For
        End If
    Next i

    If pozycjaJednostka = 0 Then
        Call logBlad("ZnajdzLubUtworzKolumneWTabeliHistorii", "Nie znaleziono kolumny JEDNOSTKA", magazyn)
        Exit Function
    End If

    tbl.ListColumns.Add Position:=pozycjaJednostka + 1
    tbl.ListColumns(pozycjaJednostka + 1).Name = aktualnyMiesiac

    ZnajdzLubUtworzKolumneWTabeliHistorii = tbl.ListColumns(pozycjaJednostka + 1).Range.Address
End Function

    ' G≥Ûwna funkcja - tworzy historiÍ zuøycia produktu w tabeli
Function stworzHistorieZuzycia(magazyn, ID, ilosc)
    On Error GoTo ErrorHandler
    
    Dim wb As Workbook
    Dim ws As Worksheet
    
    ' Pobierz workbook Historii
    Set wb = otworzHistorieZuzycia()

    ' Odblokowanie i czyszczenie filtrÛw robi odblokujMagazyn (raz na ca≥e zamÛwienie)

    ' Pobierz w≥aúciwy arkusz z Historii
    Select Case magazyn
    Case "oscieznice"
        Set ws = wb.Worksheets("oscieznice")
    Case "skrzydla"
        Set ws = wb.Worksheets("skrzydla")
    Case "szklenie"
        Set ws = wb.Worksheets("szklenie")
    Case "blachy"
        Set ws = wb.Worksheets("blachy")
    Case "pochwyty"
        Set ws = wb.Worksheets("pochwyty")
    Case "uszczelki"
        Set ws = wb.Worksheets("uszczelki")
    Case "okucia"
        Set ws = wb.Worksheets("okucia")
    Case "pozostale"
        Set ws = wb.Worksheets("pozostale")
    End Select
    
    ' ? POPRAWIONE WYWO£ANIE - z trzema parametrami!
    Dim adresKolumny As String
    adresKolumny = ZnajdzLubUtworzKolumneWTabeliHistorii(magazyn, wb, ws)
    
    If adresKolumny = "" Then
        Call logBlad("stworzHistorieZuzycia", "Nie znaleziono kolumny", "Magazyn:" & magazyn)
        Exit Function
    End If
    
    adresKolumny = Replace(adresKolumny, "$", "")
    adresKolumny = Split(adresKolumny, ":")(0)
    adresKolumny = ExtractColumnLetter(adresKolumny)
    
    Dim adresProduktu As String
    adresProduktu = znajdzAdresProduktu(ID, magazyn, wb)
    
    If adresProduktu = "" Then
        Call logBlad("stworzHistorieZuzycia", "Nie znaleziono produktu", "ID:" & ID & " | Magazyn:" & magazyn)
        Exit Function
    End If
    
    adresProduktu = Replace(adresProduktu, "$", "")
    adresProduktu = Replace(adresProduktu, "B", "")
    
    Dim adresKomorki As String
    adresKomorki = adresKolumny & adresProduktu
    
    ' Zapisz do w≥aúciwego arkusza w Historii
    If adresKomorki <> "" Then
        ws.Range(adresKomorki).Value = ws.Range(adresKomorki).Value + ilosc
    Else
        Call logBlad("stworzHistorieZuzycia", "Pusty adres komÛrki", "ID:" & ID)
        pokazKomunikat "Nie znaleziono adresu dla produktu ID: " & ID, vbExclamation
    End If

    Exit Function
    
ErrorHandler:
    Call logBlad("stworzHistorieZuzycia", "? B£•D: " & Err.Description, _
                 "Magazyn:" & magazyn & " | ID:" & ID & " | B≥πd#:" & Err.Number)
End Function
    

' Funkcja dodajπca nowπ kolumnÍ miesiÍcznπ lub znajdujπca istniejπcπ

' Funkcja wyciπga literÍ/litery kolumny z adresu (np. "AB2" -> "AB")
Function ExtractColumnLetter(adres) As String
    Dim i As Long
    For i = 1 To Len(adres)
        If IsNumeric(Mid(adres, i, 1)) Then
            ExtractColumnLetter = Left(adres, i - 1)
            Exit Function
        End If
    Next i
    ExtractColumnLetter = adres ' fallback
End Function


   Function znajdzAdresProduktu(ID, magazyn, wb As Workbook) As String
    Dim ws As Worksheet
    
    ' Wybierz w≥aúciwy arkusz z Historii
    Select Case magazyn
    Case "oscieznice"
        Set ws = wb.Worksheets("oscieznice")
    Case "skrzydla"
        Set ws = wb.Worksheets("skrzydla")
    Case "szklenie"
        Set ws = wb.Worksheets("szklenie")
    Case "blachy"
        Set ws = wb.Worksheets("blachy")
    Case "pochwyty"
        Set ws = wb.Worksheets("pochwyty")
    Case "uszczelki"
        Set ws = wb.Worksheets("uszczelki")
    Case "okucia"
        Set ws = wb.Worksheets("okucia")
    Case "pozostale"
        Set ws = wb.Worksheets("pozostale")
    End Select
    
    Dim komorka As Range
    Set komorka = ws.Range("B4:B5000").Find(ID, LookIn:=xlValues, LookAt:=xlWhole, MatchCase:=True)
    
    If Not komorka Is Nothing Then
        znajdzAdresProduktu = komorka.Address
    Else
        znajdzAdresProduktu = ""
    End If
End Function

    Public Function sprawdzRodzajOkuc(okucia)

    Dim rodzajOkuc

    If InStr(okucia, "THEO") <> 0 Then
        rodzajOkuc = "THEO"

    ElseIf InStr(okucia, "LOGO") <> 0 Then
        rodzajOkuc = "LOGO"

    ElseIf InStr(okucia, "PROMO") <> 0 Then
        rodzajOkuc = "LOGO"

    ElseIf InStr(okucia, "HAGA") <> 0 Then
        rodzajOkuc = "HAGA"

    ElseIf InStr(okucia, "TRUST") <> 0 Then
        rodzajOkuc = "TRUST"

    ElseIf InStr(okucia, "SOLO") <> 0 Then
        rodzajOkuc = "SOLO"

    ElseIf InStr(okucia, "TECHNIC") <> 0 Then
        rodzajOkuc = "TECHNIC"

    ElseIf InStr(okucia, "CERES") <> 0 Then
        rodzajOkuc = "CERES"
        
    Else
        rodzajOkuc = "NIE"

    End If

    sprawdzRodzajOkuc = rodzajOkuc

    End Function

    Function sciagnijPodwaline(JsonString As String)

        Dim json As Object
        Dim item As Object
        Dim i As Long
        
        ' Parsowanie JSON
        Set json = JsonConverter.ParseJson(JsonString)
        
        ' Przejúcie przez wszystkie elementy
        For i = 1 To json.Count
            Set item = json(i)
            
            ' Pobierz nazwÍ i iloúÊ z aktualnego elementu
            Dim nazwaPodwaliny As String
            Dim iloscDoPobrania As Long
            
            nazwaPodwaliny = item("Nazwa")
            iloscDoPobrania = CLng(item("IloúÊ"))
            
            ' Wybierz odpowiedni komponent na podstawie nazwy
            Select Case nazwaPodwaliny
                Case "Podwalina 35 mm"
                    Call sciagnijKomponent(35, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 40 mm"
                    Call sciagnijKomponent(43, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 50 mm"
                    Call sciagnijKomponent(36, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 60 mm"
                    Call sciagnijKomponent(44, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 70 mm"
                    Call sciagnijKomponent(37, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 80 mm"
                    Call sciagnijKomponent(45, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 90 mm"
                    Call sciagnijKomponent(46, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 100 mm"
                    Call sciagnijKomponent(38, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 110 mm"
                    Call sciagnijKomponent(47, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 120 mm"
                    Call sciagnijKomponent(48, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 130 mm"
                    Call sciagnijKomponent(49, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 140 mm"
                    Call sciagnijKomponent(50, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 150 mm"
                    Call sciagnijKomponent(51, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 160 mm"
                    Call sciagnijKomponent(52, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 170 mm"
                    Call sciagnijKomponent(53, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 180 mm"
                    Call sciagnijKomponent(54, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 190 mm"
                    Call sciagnijKomponent(39, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 200 mm"
                    Call sciagnijKomponent(55, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 210 mm"
                    Call sciagnijKomponent(40, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 220 mm"
                    Call sciagnijKomponent(56, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 230 mm"
                    Call sciagnijKomponent(41, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 240 mm"
                    Call sciagnijKomponent(57, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                Case "Podwalina 250 mm"
                    Call sciagnijKomponent(42, iloscDoPobrania, 1, "pozostale", "BUKOWA")
                ' Moøesz dodaÊ wiÍcej przypadkÛw wed≥ug potrzeb
            End Select
        Next i
    End Function

' Arkusze historii, ktÛre makro odblokowuje i blokuje (te same listy w obie strony!)
Function arkuszeHistorii()
    arkuszeHistorii = Array("oscieznice", "skrzydla", "szklenie", "blachy", "uszczelki", "okucia", "pochwyty", "pozostale")
End Function

Function usunFiltryHistorii()
    Dim wb As Workbook
    Set wb = otworzHistorieZuzycia()

    Dim nazwa As Variant
    On Error Resume Next  ' NiektÛre arkusze mogπ nie istnieÊ
    For Each nazwa In Array("oscieznice", "skrzydla", "szklenie", "blachy", "uszczelki", "okucia", "pochwyty", "klamki", "pozostale", "wkladki")
        Call wyczyscFiltryArkusza(wb.Worksheets(nazwa))
    Next nazwa
    On Error GoTo 0
End Function

Public Sub odblokujHistorieMagazyn()
    Dim wb As Workbook
    Set wb = otworzHistorieZuzycia()
    Call sprawdzArkusze(wb, arkuszeHistorii())

    Dim nazwa As Variant
    For Each nazwa In arkuszeHistorii()
        wb.Sheets(nazwa).Unprotect Password:=HASLO_ARKUSZY
    Next nazwa
End Sub

' Nie wywala siÍ na brakujπcym arkuszu - wo≥a to teø obs≥uga b≥ÍdÛw
Public Sub zablokujHistorieMagazyn()
    Dim wb As Workbook
    Set wb = otworzHistorieZuzycia()
    If Not wb Is Nothing Then Call zablokujArkusze(wb, arkuszeHistorii())
End Sub

Function znajdzSkrzydloWTabeli(system, kierunek, szerokosc, tloczenie, kolor) As Variant
    On Error GoTo ErrorHandler
    
    ' Pobierz tabelÍ
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Skrzydla").ListObjects("konfig_skrzydla")
    
    ' Przeszukaj tabelÍ
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        Dim systemTab, kierunekTab, szerokoscTab, tloczenieTab, kolorTab As Variant
        
        systemTab = tbl.DataBodyRange.Cells(i, 1).Value
        kierunekTab = tbl.DataBodyRange.Cells(i, 2).Value
        szerokoscTab = tbl.DataBodyRange.Cells(i, 3).Value
        tloczenieTab = tbl.DataBodyRange.Cells(i, 4).Value
        kolorTab = tbl.DataBodyRange.Cells(i, 5).Value
        
        ' Dopasowanie z wildcard "*"
        Dim matchSystem, matchKierunek, matchSzerokosc, matchTloczenie, matchKolor As Boolean
        
        matchSystem = (systemTab = system)
        matchKierunek = (kierunekTab = kierunek)
        matchSzerokosc = (CStr(szerokoscTab) = CStr(szerokosc))
        matchTloczenie = (tloczenieTab = "*" Or tloczenieTab = tloczenie)
        matchKolor = (kolorTab = "*" Or normalizujKolor(kolorTab) = normalizujKolor(kolor))

        If matchSystem And matchKierunek And matchSzerokosc And matchTloczenie And matchKolor Then
            znajdzSkrzydloWTabeli = tbl.DataBodyRange.Cells(i, 6).Value
            Exit Function
        End If
    Next i
    
    ' Nie znaleziono
    znajdzSkrzydloWTabeli = ""
    Exit Function
    
ErrorHandler:
    Call logBlad("znajdzSkrzydloWTabeli", "B≥πd: " & Err.Description, "B≥πd#:" & Err.Number)
    znajdzSkrzydloWTabeli = ""
End Function

Function znajdzOscieznice(system, kierunek, szerokosc, kolor) As Variant
    On Error GoTo ErrorHandler
    
    ' Pobierz tabelÍ
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Oscieznice").ListObjects("konfig_oscieznice")
    
    ' Przeszukaj tabelÍ
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        Dim systemTab, kierunekTab, szerokoscTab, kolorTab As Variant
        
        systemTab = tbl.DataBodyRange.Cells(i, 1).Value
        kierunekTab = tbl.DataBodyRange.Cells(i, 2).Value
        szerokoscTab = tbl.DataBodyRange.Cells(i, 3).Value
        kolorTab = tbl.DataBodyRange.Cells(i, 4).Value
        
        ' Dopasowanie z wildcard "*"
        Dim matchSystem, matchKierunek, matchSzerokosc, matchKolor As Boolean
        
        matchSystem = (systemTab = system)
        matchKierunek = (kierunekTab = kierunek)
        matchSzerokosc = (CStr(szerokoscTab) = CStr(szerokosc))
        matchKolor = (kolorTab = "*" Or normalizujKolor(kolorTab) = normalizujKolor(kolor))

        If matchSystem And matchKierunek And matchSzerokosc And matchKolor Then
            znajdzOscieznice = tbl.DataBodyRange.Cells(i, 5).Value
            Exit Function
        End If
    Next i
    
    ' Nie znaleziono
    znajdzOscieznice = ""
    Exit Function
    
ErrorHandler:
    Call logBlad("znajdzOscieznice", "B≥πd: " & Err.Description, "B≥πd#:" & Err.Number)
    znajdzOscieznice = ""
End Function

' Ujednolica kolor do porÛwnaÒ: jak normalizujNazwe + bez polskich znakÛw,
' czyli "D•B Z£OTY" = "DAB ZLOTY" i "D•B TURNER" = "DAB TURNER" (w zamÛwieniach wystÍpujπ oba zapisy)
Function normalizujKolor(wartosc) As String
    Dim s As String
    s = normalizujNazwe(wartosc)
    s = Replace(s, ChrW(260), "A")   ' •
    s = Replace(s, ChrW(262), "C")   ' ∆
    s = Replace(s, ChrW(280), "E")   '  
    s = Replace(s, ChrW(321), "L")   ' £
    s = Replace(s, ChrW(323), "N")   ' —
    s = Replace(s, ChrW(211), "O")   ' ”
    s = Replace(s, ChrW(346), "S")   ' å
    s = Replace(s, ChrW(377), "Z")   ' è
    s = Replace(s, ChrW(379), "Z")   ' Ø
    normalizujKolor = s
End Function

' Ujednolica nazwÍ do porÛwnaÒ: wielkie litery, twarde spacje -> zwyk≥e, bez podwÛjnych spacji
Function normalizujNazwe(wartosc) As String
    Dim s As String
    If IsError(wartosc) Then Exit Function
    s = Replace(CStr(wartosc), Chr(160), " ")
    s = Replace(s, vbTab, " ")
    Do While InStr(s, "  ") > 0
        s = Replace(s, "  ", " ")
    Loop
    normalizujNazwe = UCase(Trim(s))
End Function

Function znajdzPochwyt(nazwaPochwyt) As Variant
    On Error GoTo ErrorHandler
    
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Pochwyty").ListObjects("konfig_pochwyty")
    
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        Dim nazwaTab As Variant
        nazwaTab = tbl.DataBodyRange.Cells(i, 1).Value
        
        ' Bez wzglÍdu na wielkoúÊ liter, twarde spacje i podwÛjne spacje
        If normalizujNazwe(nazwaTab) = normalizujNazwe(nazwaPochwyt) Then
            znajdzPochwyt = tbl.DataBodyRange.Cells(i, 2).Value
            Exit Function
        End If
    Next i
    
    ' Nie znaleziono
    znajdzPochwyt = ""
    Exit Function
    
ErrorHandler:
    Call logBlad("znajdzPochwyt", "B≥πd: " & Err.Description, "B≥πd#:" & Err.Number)
    znajdzPochwyt = ""
End Function

Function sprawdzCzySzerokoscDostepna(model, system, szerokosc) As Boolean
    On Error GoTo ErrorHandler
    
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Modele_Szerokosci").ListObjects("konfig_modele_szerokosci")
    
    ' Normalizuj szerokoúÊ (usuÒ literki N, E)
    Dim szerokoscNormalna As String
    szerokoscNormalna = szerokosc
    If Right(szerokoscNormalna, 1) = "N" Or Right(szerokoscNormalna, 1) = "E" Then
        szerokoscNormalna = Left(szerokoscNormalna, Len(szerokoscNormalna) - 1)
    End If
    
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        Dim modelTab, systemTab, szerokoscTab As Variant
        
        modelTab = tbl.DataBodyRange.Cells(i, 1).Value
        systemTab = tbl.DataBodyRange.Cells(i, 2).Value
        szerokoscTab = tbl.DataBodyRange.Cells(i, 3).Value
        
        If modelTab = model And systemTab = system Then
            ' Wildcard "*" = wszystkie szerokoúci OK
            If szerokoscTab = "*" Or CStr(szerokoscTab) = szerokoscNormalna Then
                sprawdzCzySzerokoscDostepna = True
                Exit Function
            End If
        End If
    Next i
    
    sprawdzCzySzerokoscDostepna = False
    Exit Function
    
ErrorHandler:
    Call logBlad("sprawdzCzySzerokoscDostepna", "B≥πd: " & Err.Description, _
                 "Model:" & model & " | B≥πd#:" & Err.Number)
    sprawdzCzySzerokoscDostepna = False
End Function

Function sprawdzCzySkrotDostepny(model, wysokosc) As Boolean
    On Error GoTo ErrorHandler
    
    ' Parsuj wysokoúÊ
    Dim wysokoscInt As Integer
    Dim wysokoscDoFormatu As String
    wysokoscDoFormatu = wysokosc
    wysokoscDoFormatu = Left(wysokoscDoFormatu, Len(wysokoscDoFormatu) - 3) ' UsuÒ " mm"
    wysokoscInt = CInt(wysokoscDoFormatu)
    
    ' Jeúli wysokoúÊ >= 1900, kaødy model OK
    If wysokoscInt >= 1900 Then
        sprawdzCzySkrotDostepny = True
        Exit Function
    End If
    
    ' Jeúli < 1900, sprawdü w tabeli
    Dim tbl As ListObject
    Set tbl = ThisWorkbook.Sheets("Konfig_Modele_Skrot").ListObjects("konfig_modele_skrot")
    
    Dim i As Long
    For i = 1 To tbl.ListRows.Count
        Dim modelTab As Variant
        Dim skrotMax As Integer
        
        modelTab = tbl.DataBodyRange.Cells(i, 1).Value
        skrotMax = tbl.DataBodyRange.Cells(i, 2).Value
        
        If modelTab = model Then
            If wysokoscInt <= skrotMax Then
                sprawdzCzySkrotDostepny = True
            Else
                sprawdzCzySkrotDostepny = False
            End If
            Exit Function
        End If
    Next i
    
    ' Nie znaleziono w tabeli = model NIE moøe byÊ w skrÛcie
    sprawdzCzySkrotDostepny = False
    Exit Function
    
ErrorHandler:
    Call logBlad("sprawdzCzySkrotDostepny", "B≥πd: " & Err.Description, _
                 "Model:" & model & " | B≥πd#:" & Err.Number)
    sprawdzCzySkrotDostepny = False
End Function



