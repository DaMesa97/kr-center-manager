Attribute VB_Name = "Module4"
' 05.12.2026: odbiÛr zamÛwieÒ z programu (modu≥ OdbiorProgram) zamiast UiPath; magazyn przeniesiony do programu
Public trybOdbioru As Boolean   ' True = zamÛwienie odbiera Excel z programu: plik zostaje otwarty, bez okienek
Public odbiorNumer As Variant   ' numer zlecenia wpisanego przy odbiorze (potwierdzenie w programie)
Public odbiorBlad As String     ' powÛd odrzucenia / b≥πd przy odbiorze (zamiast okienka)
Private Const MAGAZYN_W_EXCELU As Boolean = False   ' 05.12: stany prowadzi program - Excel nie otwiera magazynu ani historii zuøycia
'Funkcje pomocnicze do sprawdzania tablic

' ===== STAN BIEØ•CEGO ZAM”WIENIA =====
Private trybBot As Boolean              ' True = zamÛwienie z BOT-a (bez okienek MsgBox, ktÛre zawiesi≥yby makro)
Private problemyPobrania As String      ' Lista pozycji, ktÛrych nie uda≥o siÍ úciπgnπÊ z magazynu

' Zapisuje wpis do arkusza "Logi" w tym pliku (dziennik jak w ZamÛwienia ST).
' Jeúli arkusza nie ma - zak≥ada go z tabelπ "logi". Nigdy nie przerywa makra.
Sub zapiszLog(funkcja, typ, komunikat)
    On Error Resume Next

    Dim ws As Worksheet
    Set ws = ThisWorkbook.Worksheets("Logi")

    If ws Is Nothing Then
        ' ZapamiÍtaj aktywny plik i arkusz - stary kod STA mocno polega na ActiveSheet/ActiveWorkbook
        Dim aktywny As Workbook, aktywnyArkusz As Object
        Set aktywny = ActiveWorkbook
        Set aktywnyArkusz = ThisWorkbook.ActiveSheet
        Set ws = ThisWorkbook.Worksheets.Add(After:=ThisWorkbook.Worksheets(ThisWorkbook.Worksheets.Count))
        ws.Name = "Logi"
        ws.Range("A1:E1").Value = Array("Data", "Godzina", "Funkcja", "Typ", "Komunikat")
        ws.ListObjects.Add(xlSrcRange, ws.Range("A1:E1"), , xlYes).Name = "logi"
        ws.Columns("A:B").ColumnWidth = 11
        ws.Columns("C:D").ColumnWidth = 18
        ws.Columns("E").ColumnWidth = 120
        If Not aktywnyArkusz Is Nothing Then aktywnyArkusz.Activate
        If Not aktywny Is Nothing Then aktywny.Activate
    End If

    Dim lr As ListRow
    Set lr = ws.ListObjects(1).ListRows.Add
    If Not lr Is Nothing Then
        lr.Range(1).Value = Date
        lr.Range(2).Value = Time
        lr.Range(3).Value = funkcja
        lr.Range(4).Value = typ
        lr.Range(5).Value = Replace(CStr(komunikat), vbCrLf, " | ")
    End If

    On Error GoTo 0
End Sub

' Wyúwietla komunikat. W trybie BOT zamiast okienka (ktÛre zawiesi≥oby makro) zapisuje go do "Logi".
Sub pokazKomunikat(tresc, Optional styl As VbMsgBoxStyle = vbOKOnly, Optional tytul As String = "")
    If trybOdbioru Then odbiorBlad = CStr(tresc)
    If trybBot Then
        Call zapiszLog("BOT", "OSTRZEØENIE", tresc)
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

' Czyúci filtry we wszystkich tabelach arkusza; nie wywala siÍ, gdy tabela nie ma filtra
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

Public Function otworzMagazynCentralny()
    Workbooks.Open "https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/G%C5%82%C3%B3wny%20magazyn.xlsm?web=1"
End Function

Public Function otworzZamowieniaDisting()
    otworzPlik "Zam" & ChrW(243) & "wienia Disting.xlsm"   ' 05.12: przez otworzPlik (kopia TEST -> pliki TEST)
End Function

Public Function otworzZamowieniaSTA()
    otworzPlik "Zam" & ChrW(243) & "wienia STA.xlsm"   ' 05.12: przez otworzPlik (kopia TEST -> pliki TEST)
End Function

Function otworzZamowieniaST()
    otworzPlik "Zam" & ChrW(243) & "wienia ST.xlsm"   ' 05.12: przez otworzPlik (kopia TEST -> pliki TEST)
End Function

Public Function otworzHistorieZuzycia()
    Workbooks.Open "https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/Historia%20zu%C5%BCycia%20magazyn.xlsm?web=1"
End Function

Public Function wyslijNumerZleceniaDoAirtable(numerZlecenia, typZamowienia, recordId)
    If ThisWorkbook.Name Like "TEST *" Then Exit Function   ' 05.12: kopia testowa - bez webhookÛw
    ' B≥πd sieci nie moøe przerwaÊ makra - zamÛwienie jest juø zapisane
    On Error Resume Next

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

End Function

Function wyslijWebhookNoweZamowienie(numerZlecenia, daneZamowienia, typZamowienia)
    If ThisWorkbook.Name Like "TEST *" Then Exit Function   ' 05.12: kopia testowa - bez webhookÛw
    ' B≥πd sieci nie moøe przerwaÊ makra - zamÛwienie jest juø zapisane
    On Error Resume Next

    Dim Url As Variant
    Dim daneZamowieniaString As String
    Dim objHTTP As Object
    Set objHTTP = CreateObject("MSXML2.ServerXMLHTTP")

    Dim nazwaFirmy, dzienProdukcji, ilosc, system, modelDrzwi, kolorSkrzydla, kolorOscieznicy, kolorProgu, szerokosc, kierunek, otwieranie, wysokosc, szklenie, okucia, pochwyt, elektrozaczep, wizjer, szerokoscNaswietlaGornego, wysokoscNaswietlaGornego, szklenieNaswietlaGornego, szerokoscDostawkiBocznejA, szerokoscDostawkiBocznejB, wysokoscDostawkiBocznej, szklenieDostawkiBocznej, uwagi, numerZamowienia, urlNoweZamowienie, panelDekoracyjny As Variant

    nazwaFirmy = daneZamowienia("nazwaFirmy")
    dzienProdukcji = daneZamowienia("dzienProdukcji")
    system = daneZamowienia("system")
    modelDrzwi = daneZamowienia("modelDrzwi")
    kolorSkrzydla = daneZamowienia("kolorSkrzydla")
    kolorOscieznicy = daneZamowienia("kolorOscieznicy")
    rodzajProgu = daneZamowienia("rodzajProgu")
    kolorProgu = daneZamowienia("kolorProgu")
    szerokosc = daneZamowienia("szerokosc")
    kierunek = daneZamowienia("kierunek")
    wysokosc = daneZamowienia("wysokosc")
    otwieranie = daneZamowienia("otwieranie")
    szklenie = daneZamowienia("szklenie")
    szerokoscNaswietlaGornego = daneZamowienia("szerokoscNaswietlaGornego")
    wysokoscNaswietlaGornego = daneZamowienia("wysokoscNaswietlaGornego")
    szklenieNaswietlaGornego = daneZamowienia("szklenieNaswietlaGornego")
    szerokoscDostawkiBocznejA = daneZamowienia("szerokoscDostawkiBocznejA")
    szerokoscDostawkiBocznejB = daneZamowienia("szerokoscDostawkiBocznejB")
    wysokoscDostawkiBocznej = daneZamowienia("wysokoscDostawkiBocznej")
    szklenieDostawkiBocznej = daneZamowienia("szklenieDostawkiBocznej")
    wymiarPoszerzenia = daneZamowienia("wymiarPoszerzenia")
    wizjer = daneZamowienia("wizjer")
    okucia = daneZamowienia("okucia")
    pochwyt = daneZamowienia("pochwyt")
    oslonki = daneZamowienia("oslonki")
    elektrozaczep = daneZamowienia("elektrozaczep")
    ilosc = daneZamowienia("ilosc")
    uwagi = daneZamowienia("uwagi")
    numerZamowienia = daneZamowienia("numerZamowienia")
    panelDekoracyjny = daneZamowienia("panelDekoracyjny")

    Url = "https://hook.eu2.make.com/10dx8gxqni1et5g6ag98248r9d3c4x76"

    daneZamowieniaString = "Nazwa firmy=" & zakodujWartosc(nazwaFirmy) & "&Produkcja=" & zakodujWartosc(dzienProdukcji) & "&System=" & zakodujWartosc(system) & "&Model=" & zakodujWartosc(modelDrzwi) & _
        "&Kolor skrzyd≥a=" & zakodujWartosc(kolorSkrzydla) & "&Kolor oúcieønicy=" & zakodujWartosc(kolorOscieznicy) & "&Kolor progu=" & zakodujWartosc(kolorProgu) & _
        "&SzerokoúÊ=" & zakodujWartosc(szerokosc) & "&Kierunek=" & zakodujWartosc(kierunek) & "&WysokoúÊ=" & zakodujWartosc(wysokosc) & "&Otwieranie=" & zakodujWartosc(otwieranie) & _
        "&Szklenie=" & zakodujWartosc(szklenie) & "&Panel dekoracyjny=" & zakodujWartosc(panelDekoracyjny) & _
        "&SzerokoúÊ naúwietla=" & zakodujWartosc(szerokoscNaswietlaGornego) & "&WysokoúÊ naúwietla=" & zakodujWartosc(wysokoscNaswietlaGornego) & "&Szklenie naúwietla=" & zakodujWartosc(szklenieNaswietlaGornego) & _
        "&SzerokoúÊ dostawki bocznej A=" & zakodujWartosc(szerokoscDostawkiBocznejA) & "&SzerokoúÊ dostawki bocznej B=" & zakodujWartosc(szerokoscDostawkiBocznejB) & "&WysokoúÊ dostawki=" & zakodujWartosc(wysokoscDostawkiBocznej) & _
        "&Szklenie dostawki=" & zakodujWartosc(szklenieDostawkiBocznej) & "&Poszerzenie=" & zakodujWartosc(wymiarPoszerzenia) & "&Wizjer=" & zakodujWartosc(wizjer) & _
        "&Okucia=" & zakodujWartosc(okucia) & "&Pochwyt=" & zakodujWartosc(pochwyt) & "&Elektrozaczep=" & zakodujWartosc(elektrozaczep) & "&Oslonki=" & zakodujWartosc(oslonki) & _
        "&IloúÊ=" & zakodujWartosc(ilosc) & "&Uwagi=" & zakodujWartosc(uwagi) & "&Numer zamÛwienia=" & zakodujWartosc(numerZamowienia) & _
        "&Numer zlecenia=" & zakodujWartosc(numerZlecenia) & "&Typ=" & zakodujWartosc(typZamowienia)

    ' Nigdy nie wysy≥aj pustej/uciÍtej treúci - pusty webhook zapÍtla scenariusz w Make (13.10.2026)

    If Len(daneZamowieniaString) < 50 Or InStr(daneZamowieniaString, "Nazwa firmy=") <> 1 Then Exit Function

    objHTTP.Open "POST", Url, False
    objHTTP.setRequestHeader "User-Agent", "Mozilla/4.0 (compatible; MSIE 6.0; Windows NT 5.0)"
    objHTTP.send daneZamowieniaString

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

    If typZamowienia = "PA" Then

        ' Pobieranie danych z okreçlonych kom—rek arkusza
        daneZamowienia.Add ActiveSheet.Range("Q12").Value, "nazwaFirmy" 'nazwaFirmy
        daneZamowienia.Add ActiveSheet.Range("Q16").Value, "dzienProdukcji"  ' dzienProdukcji
        daneZamowienia.Add ActiveSheet.Range("Q20").Value, "system"  ' system
        daneZamowienia.Add ActiveSheet.Range("Q24").Value, "modelDrzwi"  ' modelDrzwi
        daneZamowienia.Add ActiveSheet.Range("Q28").Value, "kolorSkrzydla"  ' kolorSkrzydla
        daneZamowienia.Add ActiveSheet.Range("Q32").Value, "kolorOscieznicy"  ' kolorOscieznicy
        daneZamowienia.Add ActiveSheet.Range("Q36").Value, "rodzajProgu"  ' rodzajProgu
        daneZamowienia.Add ActiveSheet.Range("Q40").Value, "kolorProgu"  ' kolorProgu
        daneZamowienia.Add ActiveSheet.Range("Q44").Value, "szerokosc"  ' szerokosc
        daneZamowienia.Add ActiveSheet.Range("Q48").Value, "kierunek"  ' kierunek
        daneZamowienia.Add ActiveSheet.Range("Q52").Value, "wysokosc"  ' wysokosc
        daneZamowienia.Add ActiveSheet.Range("Q56").Value, "otwieranie"  ' otwieranie
        daneZamowienia.Add ActiveSheet.Range("Q60").Value, "szklenie"  ' szklenie
        daneZamowienia.Add ActiveSheet.Range("Q64").Value, "panelDekoracyjny"  ' panelDekoracyjny
        daneZamowienia.Add ActiveSheet.Range("O68").Value, "szerokoscNaswietlaGornego"  ' szerokoscNaswietlaGornego
        daneZamowienia.Add ActiveSheet.Range("Q68").Value, "wysokoscNaswietlaGornego"  ' wysokoscNaswietlaGornego
        daneZamowienia.Add ActiveSheet.Range("S69").Value, "szerokoscDostawkiBocznejA"  ' szerokoscDostawkiBocznejA
        daneZamowienia.Add ActiveSheet.Range("T69").Value, "szerokoscDostawkiBocznejB"  ' szerokoscDostawkiBocznejB
        daneZamowienia.Add ActiveSheet.Range("U68").Value, "wysokoscDostawkiBocznej"  ' wysokoscDostawkiBocznej
        daneZamowienia.Add ActiveSheet.Range("O72").Value, "szklenieNaswietlaGornego"  ' szklenieNaswietlaGornego
        daneZamowienia.Add ActiveSheet.Range("S72").Value, "szklenieDostawkiBocznej"  ' szklenieDostawkiBocznej
        daneZamowienia.Add ActiveSheet.Range("Q76").Value, "wymiarPoszerzenia"  ' wymiarPoszerzenia
        daneZamowienia.Add ActiveSheet.Range("Q80").Value, "wizjer"  ' wizjer
        daneZamowienia.Add ActiveSheet.Range("Q84").Value, "okucia"  ' okucia
        daneZamowienia.Add ActiveSheet.Range("Q88").Value, "pochwyt"  ' pochwyt
        daneZamowienia.Add ActiveSheet.Range("Q92").Value, "oslonki"  ' oslonki
        daneZamowienia.Add ActiveSheet.Range("Q96").Value, "elektrozaczep"  ' elektrozaczep
        daneZamowienia.Add ActiveSheet.Range("Q104").Value, "ilosc"  ' ilosc
        daneZamowienia.Add ActiveSheet.Range("Q108").Value, "uwagi"  ' uwagi
        daneZamowienia.Add ActiveSheet.Range("Q112").Value, "numerZamowienia"  ' numerZamowienia
        daneZamowienia.Add "", "recordId"  ' recordId
        daneZamowienia.Add "", "wzorDwustronny"  ' wzorDwustronny

    ElseIf typZamowienia = "CA" Then

        ' Pobieranie danych z okreçlonych kom—rek arkusza
        daneZamowienia.Add ActiveSheet.Range("AB12").Value, "nazwaFirmy"  ' nazwaFirmy
        daneZamowienia.Add ActiveSheet.Range("AB16").Value, "dzienProdukcji"  ' dzienProdukcji
        daneZamowienia.Add ActiveSheet.Range("AB20").Value, "system"  ' system
        daneZamowienia.Add ActiveSheet.Range("AB24").Value, "modelDrzwi"  ' modelDrzwi
        daneZamowienia.Add ActiveSheet.Range("AB28").Value, "kolorSkrzydla"  ' kolorSkrzydla
        daneZamowienia.Add ActiveSheet.Range("AB32").Value, "kolorOscieznicy"  ' kolorOscieznicy
        daneZamowienia.Add ActiveSheet.Range("AB36").Value, "rodzajProgu"  ' rodzajProgu
        daneZamowienia.Add ActiveSheet.Range("AB40").Value, "kolorProgu"  ' kolorProgu
        daneZamowienia.Add ActiveSheet.Range("AB44").Value, "szerokosc"  ' szerokosc
        daneZamowienia.Add ActiveSheet.Range("AB48").Value, "kierunek"  ' kierunek
        daneZamowienia.Add ActiveSheet.Range("AB52").Value, "wysokosc"  ' wysokosc
        daneZamowienia.Add ActiveSheet.Range("AB56").Value, "otwieranie"  ' otwieranie
        daneZamowienia.Add ActiveSheet.Range("AB60").Value, "szklenie"  ' szklenie
        daneZamowienia.Add ActiveSheet.Range("AB64").Value, "panelDekoracyjny"  ' panelDekoracyjny
        daneZamowienia.Add ActiveSheet.Range("Z68").Value, "szerokoscNaswietlaGornego"  ' szerokoscNaswietlaGornego
        daneZamowienia.Add ActiveSheet.Range("AB68").Value, "wysokoscNaswietlaGornego"  ' wysokoscNaswietlaGornego
        daneZamowienia.Add ActiveSheet.Range("AD69").Value, "szerokoscDostawkiBocznejA"  ' szerokoscDostawkiBocznejA
        daneZamowienia.Add ActiveSheet.Range("AE69").Value, "szerokoscDostawkiBocznejB"  ' szerokoscDostawkiBocznejB
        daneZamowienia.Add ActiveSheet.Range("AF68").Value, "wysokoscDostawkiBocznej"  ' wysokoscDostawkiBocznej
        daneZamowienia.Add ActiveSheet.Range("Z72").Value, "szklenieNaswietlaGornego"  ' szklenieNaswietlaGornego
        daneZamowienia.Add ActiveSheet.Range("AD72").Value, "szklenieDostawkiBocznej"  ' szklenieDostawkiBocznej
        daneZamowienia.Add ActiveSheet.Range("AB76").Value, "wymiarPoszerzenia"  ' wymiarPoszerzenia
        daneZamowienia.Add ActiveSheet.Range("AB80").Value, "wizjer"  ' wizjer
        daneZamowienia.Add ActiveSheet.Range("AB84").Value, "okucia"  ' okucia
        daneZamowienia.Add ActiveSheet.Range("AB88").Value, "pochwyt"  ' pochwyt
        daneZamowienia.Add ActiveSheet.Range("AB92").Value, "oslonki"  ' oslonki
        daneZamowienia.Add ActiveSheet.Range("AB96").Value, "elektrozaczep"  ' elektrozaczep
        daneZamowienia.Add ActiveSheet.Range("AB104").Value, "ilosc"  ' ilosc
        daneZamowienia.Add ActiveSheet.Range("AB108").Value, "uwagi"  ' uwagi
        daneZamowienia.Add ActiveSheet.Range("AB112").Value, "numerZamowienia"  ' numerZamowienia
        daneZamowienia.Add "", "recordId"  ' recordId
        daneZamowienia.Add "", "wzorDwustronny"  ' wzorDwustronny

    ElseIf typZamowienia = "WZ" Then

        ' Pobieranie danych z okreçlonych kom—rek arkusza
        daneZamowienia.Add ActiveSheet.Range("AM12").Value, "nazwaFirmy"  ' nazwaFirmy
        daneZamowienia.Add ActiveSheet.Range("AM16").Value, "dzienProdukcji"  ' dzienProdukcji
        daneZamowienia.Add ActiveSheet.Range("AM20").Value, "system"  ' system
        daneZamowienia.Add ActiveSheet.Range("AM24").Value, "modelDrzwi"  ' modelDrzwi
        daneZamowienia.Add ActiveSheet.Range("AM28").Value, "kolorSkrzydla"  ' kolorSkrzydla
        daneZamowienia.Add ActiveSheet.Range("AM32").Value, "kolorOscieznicy"  ' kolorOscieznicy
        daneZamowienia.Add ActiveSheet.Range("AM36").Value, "rodzajProgu"  ' rodzajProgu
        daneZamowienia.Add ActiveSheet.Range("AM40").Value, "kolorProgu"  ' kolorProgu
        daneZamowienia.Add ActiveSheet.Range("AM44").Value, "szerokosc"  ' szerokosc
        daneZamowienia.Add ActiveSheet.Range("AM48").Value, "kierunek"  ' kierunek
        daneZamowienia.Add ActiveSheet.Range("AM52").Value, "wysokosc"  ' wysokosc
        daneZamowienia.Add ActiveSheet.Range("AM56").Value, "otwieranie"  ' otwieranie
        daneZamowienia.Add ActiveSheet.Range("AM60").Value, "szklenie"  ' szklenie
        daneZamowienia.Add ActiveSheet.Range("AM64").Value, "panelDekoracyjny"  ' panelDekoracyjny
        daneZamowienia.Add ActiveSheet.Range("AK68").Value, "szerokoscNaswietlaGornego"  ' szerokoscNaswietlaGornego
        daneZamowienia.Add ActiveSheet.Range("AM68").Value, "wysokoscNaswietlaGornego"  ' wysokoscNaswietlaGornego
        daneZamowienia.Add ActiveSheet.Range("AO69").Value, "szerokoscDostawkiBocznejA"  ' szerokoscDostawkiBocznejA
        daneZamowienia.Add ActiveSheet.Range("AP69").Value, "szerokoscDostawkiBocznejB"  ' szerokoscDostawkiBocznejB
        daneZamowienia.Add ActiveSheet.Range("AQ68").Value, "wysokoscDostawkiBocznej"  ' wysokoscDostawkiBocznej
        daneZamowienia.Add ActiveSheet.Range("AK72").Value, "szklenieNaswietlaGornego"  ' szklenieNaswietlaGornego
        daneZamowienia.Add ActiveSheet.Range("AO72").Value, "szklenieDostawkiBocznej"  ' szklenieDostawkiBocznej
        daneZamowienia.Add ActiveSheet.Range("AM76").Value, "wymiarPoszerzenia"  ' wymiarPoszerzenia
        daneZamowienia.Add ActiveSheet.Range("AM80").Value, "wizjer"  ' wizjer
        daneZamowienia.Add ActiveSheet.Range("AM84").Value, "okucia"  ' okucia
        daneZamowienia.Add ActiveSheet.Range("AM88").Value, "pochwyt"  ' pochwyt
        daneZamowienia.Add ActiveSheet.Range("AM92").Value, "oslonki"  ' oslonki
        daneZamowienia.Add ActiveSheet.Range("AM96").Value, "elektrozaczep"  ' elektrozaczep
        daneZamowienia.Add ActiveSheet.Range("AM104").Value, "ilosc"  ' ilosc
        daneZamowienia.Add ActiveSheet.Range("AM108").Value, "uwagi"  ' uwagi
        daneZamowienia.Add ActiveSheet.Range("AM112").Value, "numerZamowienia"  ' numerZamowienia
        daneZamowienia.Add "", "recordId"  ' recordId
        daneZamowienia.Add "", "wzorDwustronny"  ' wzorDwustronny

    ElseIf typZamowienia = "BOT" Then

        daneZamowienia.Add zamowienieRobot("nazwaFirmy"), "nazwaFirmy"  ' nazwaFirmy
        daneZamowienia.Add zamowienieRobot("dzienProdukcji"), "dzienProdukcji"  ' dzienProdukcji
        daneZamowienia.Add zamowienieRobot("system"), "system"  ' system
        daneZamowienia.Add zamowienieRobot("modelDrzwi"), "modelDrzwi"  ' modelDrzwi
        daneZamowienia.Add zamowienieRobot("kolorSkrzydla"), "kolorSkrzydla"  ' kolorSkrzydla
        daneZamowienia.Add zamowienieRobot("kolorOscieznicy"), "kolorOscieznicy"  ' kolorOscieznicy
        daneZamowienia.Add zamowienieRobot("rodzajProgu"), "rodzajProgu"  ' rodzajProgu
        daneZamowienia.Add zamowienieRobot("kolorProgu"), "kolorProgu"  ' kolorProgu
        daneZamowienia.Add zamowienieRobot("szerokosc"), "szerokosc"  ' szerokosc
        daneZamowienia.Add zamowienieRobot("kierunek"), "kierunek"  ' kierunek
        daneZamowienia.Add zamowienieRobot("wysokosc"), "wysokosc"  ' wysokosc
        daneZamowienia.Add zamowienieRobot("otwieranie"), "otwieranie"  ' otwieranie
        daneZamowienia.Add zamowienieRobot("szklenie"), "szklenie"  ' szklenie
        daneZamowienia.Add zamowienieRobot("panelDekoracyjny"), "panelDekoracyjny"  ' szklenie
        daneZamowienia.Add zamowienieRobot("szerokoscNaswietlaGornego"), "szerokoscNaswietlaGornego"  ' szerokoscNaswietlaGornego
        daneZamowienia.Add zamowienieRobot("wysokoscNaswietlaGornego"), "wysokoscNaswietlaGornego"  ' wysokoscNaswietlaGornego
        daneZamowienia.Add zamowienieRobot("szerokoscDostawkiBocznejA"), "szerokoscDostawkiBocznejA"  ' szerokoscDostawkiBocznejA
        daneZamowienia.Add zamowienieRobot("szerokoscDostawkiBocznejB"), "szerokoscDostawkiBocznejB"  ' szerokoscDostawkiBocznejB
        daneZamowienia.Add zamowienieRobot("wysokoscDostawkiBocznej"), "wysokoscDostawkiBocznej"  ' wysokoscDostawkiBocznej
        daneZamowienia.Add zamowienieRobot("szklenieNaswietlaGornego"), "szklenieNaswietlaGornego"  ' szklenieNaswietlaGornego
        daneZamowienia.Add zamowienieRobot("szklenieDostawkiBocznej"), "szklenieDostawkiBocznej"  ' szklenieDostawkiBocznej
        daneZamowienia.Add zamowienieRobot("wymiarPoszerzenia"), "wymiarPoszerzenia"  ' wymiarPoszerzenia
        daneZamowienia.Add zamowienieRobot("wizjer"), "wizjer"  ' wizjer
        daneZamowienia.Add zamowienieRobot("okucia"), "okucia"  ' okucia
        daneZamowienia.Add zamowienieRobot("pochwyt"), "pochwyt"  ' pochwyt
        daneZamowienia.Add zamowienieRobot("oslonki"), "oslonki"  ' oslonki
        daneZamowienia.Add zamowienieRobot("elektrozaczep"), "elektrozaczep"  ' elektrozaczep
        daneZamowienia.Add zamowienieRobot("podwalina"), "podwalina"  ' podwalina
        daneZamowienia.Add zamowienieRobot("ilosc"), "ilosc"  ' ilosc
        daneZamowienia.Add zamowienieRobot("uwagi"), "uwagi"  ' uwagi
        daneZamowienia.Add zamowienieRobot("numerZamowienia"), "numerZamowienia"  ' numerZamowienia
        daneZamowienia.Add zamowienieRobot("firmaRealizujaca"), "firmaRealizujaca"  ' firmaRealizujaca
        daneZamowienia.Add zamowienieRobot("recordId"), "recordId"  ' recordId
        daneZamowienia.Add zamowienieRobot("wartoscKonfigurator"), "wartoscKonfigurator"
        daneZamowienia.Add zamowienieRobot("wzorDwustronny"), "wzorDwustronny"  ' wzorDwustronny

    End If

    rodzajSzklenia = sprawdzRodzajSzklenia(daneZamowienia)

    daneZamowienia.Add rodzajSzklenia, "rodzajSzklenia"



    Set zbierzDaneZFormularza = daneZamowienia

    End Function
'Funkcja sprawdzajaca czy wybrany prog niski lub wysoki jest dostepny dla zamowienia.
Function sprawdzPoprawnoscProgu(daneZamowienia)

    Dim rodzajProgu, wysokosc, szerokoscDostawkiBocznejA, szerokoscDostawkiBocznejB, szerokosc, progPoprawny As Variant

    rodzajProgu = daneZamowienia("rodzajProgu")
    wysokosc = daneZamowienia("wysokosc")
    szerokoscDostawkiBocznejA = daneZamowienia("szerokoscDostawkiBocznejA")
    szerokoscDostawkiBocznejB = daneZamowienia("szerokoscDostawkiBocznejB")
    szerokosc = daneZamowienia("szerokosc")

    progPoprawny = True

    If rodzajProgu = "NISKI" Then
        If wysokosc <> "STD" Then
            pokazKomunikat "Niski prog nie jest dostepny ze skrotem!"
            progPoprawny = False
            Exit Function
        ElseIf szerokoscDostawkiBocznejA > 0 Or szerokoscDostawkiBocznejB > 0 Then
            pokazKomunikat "Niski prog nie jest dostepny z dostawka boczna!"
            progPoprawny = False
            Exit Function
        ElseIf szerokosc = "80N" Then
        pokazKomunikat "Niski prog nie jest dostepny w rozmiarze " & szerokosc
            progPoprawny = False
            Exit Function
        End If
    End If

    sprawdzPoprawnoscProgu = progPoprawny

    End Function

'Funkcja sprawdzajaca czy wybrany model jest dostepny w wybranym rozmiarze.
Function sprawdzPoprawnoscRozmiaru(daneZamowienia)

    Dim system, modelDrzwi, szerokosc, otwieranie, wysokosc, okucia, rodzajOkuc As Variant
    Dim modelDostepny As Boolean

    system = daneZamowienia("system")
    modelDrzwi = daneZamowienia("modelDrzwi")
    szerokosc = daneZamowienia("szerokosc")
    kolorSkrzydla = daneZamowienia("kolorSkrzydla")
    otwieranie = daneZamowienia("otwieranie")
    wysokosc = daneZamowienia("wysokosc")
    okucia = daneZamowienia("okucia")

    rodzajOkuc = sprawdzRodzajOkuc(okucia)

    Dim modele_80N As New Collection
    Dim modele_80N_Array As Variant

    Dim modele_80E As New Collection
    Dim modele_80E_Array As Variant

    Dim modele_90N As New Collection
    Dim modele_90N_Array As Variant

    Dim modele_90T As New Collection
    Dim modele_90T_Array As Variant

    Dim modele_90E As New Collection
    Dim modele_90E_Array As Variant

    Dim modele_100T As New Collection
    Dim modele_100T_Array As Variant

    Dim modele_100E As New Collection
    Dim modele_100E_Array As Variant

    Dim niedostepneWSkrocie As Collection

    Set niedostepneWSkrocie = New Collection

    With niedostepneWSkrocie
        .Add "OTELLO 32"
        .Add "OTELLO 32B"
        .Add "OTELLO 33"
        .Add "OTELLO 33B"
        .Add "NICOLO 32"
        .Add "NICOLO 32B"
        .Add "NICOLO 33"
        .Add "NICOLO 33B"
        .Add "EZIO 32"
        .Add "EZIO 32B"
        .Add "EZIO 33"
        .Add "EZIO 33B"
        .Add "LIBERTO 32"
        .Add "LIBERTO 32B"
        .Add "LIBERTO 33"
        .Add "LIBERTO 33B"
        .Add "TORINO 32"
        .Add "TORINO 32B"
        .Add "TORINO 33"
        .Add "TORINO 33B"
        .Add "VENTO 32"
        .Add "VENTO 32B"
        .Add "VENTO 33"
        .Add "VENTO 33B"
    End With

    If wysokosc <> "STD" And IsInCollection(niedostepneWSkrocie, modelDrzwi) Then
    pokazKomunikat "Model " & modelDrzwi & " nie wystepuje w skrocie"
    sprawdzPoprawnoscRozmiaru = False
    Exit Function
    End If

    If wysokosc <> "STD" And system = "NORMAL PLUS RC2" Then
    pokazKomunikat "System " & system & " nie wystepuje w skrocie"
    sprawdzPoprawnoscRozmiaru = False
    Exit Function
    End If

    If system = "BASIC" And (szerokosc = "80E" Or szerokosc = "90N") Then
    pokazKomunikat "System " & system & " nie wystepuje w szerokosci " & szerokosc
    sprawdzPoprawnoscRozmiaru = False
    Exit Function
    End If

    If (system = "NORMAL" Or system = "NORMAL PLUS" Or system = "NORMAL PLUS RC2") And (szerokosc = "80N") Then
    pokazKomunikat "System " & system & " nie wystepuje w szerokosci " & szerokosc
    sprawdzPoprawnoscRozmiaru = False
    Exit Function
    End If

    If system = "NORMAL PLUS RC2" And rodzajOkuc <> "TRUST" Then
    pokazKomunikat "System " & system & " nie wystepuje z okuciami " & okucia
    sprawdzPoprawnoscRozmiaru = False
    Exit Function
    End If

    If system = "DISTING PLUS" And (szerokosc = "80N") Then
    pokazKomunikat "System " & system & " nie wystepuje w szerokosci " & szerokosc
    sprawdzPoprawnoscRozmiaru = False
    Exit Function
    End If

    If kolorSkrzydla = "BIALY" And (szerokosc = "80N" Or szerokosc = "100E") Then
    pokazKomunikat "Kolor " & kolorSkrzydla & " nie wystepuje w szerokosci " & szerokosc
    sprawdzPoprawnoscRozmiaru = False
    Exit Function
    End If

    If (kolorSkrzydla = "WINCHESTER" Or kolorSkrzydla = "BIALY") And (modelDrzwi = "MARIO 01" Or modelDrzwi = "MARIO 04" Or modelDrzwi = "MARIO 04B" Or modelDrzwi = "MARIO 09" Or modelDrzwi = "FIGARO 02" Or modelDrzwi = "FIGARO 03" Or modelDrzwi = "FIGARO 04" Or modelDrzwi = "FIGARO 04B") Then
    pokazKomunikat "Kolor " & kolorSkrzydla & " nie wystepuje w modelu " & modelDrzwi
    sprawdzPoprawnoscRozmiaru = False
    Exit Function
    End If

    If otwieranie <> "ONZ" And (modelDrzwi = "TORINO 01" Or modelDrzwi = "VENTO 01") Then
    pokazKomunikat "Model " & modelDrzwi & " nie wystepuje w otwieraniu " & otwieranie
    sprawdzPoprawnoscRozmiaru = False
    Exit Function
    End If
    

    'Tablice przechowujace dostepne rozmiary dla danych modeli i systemow, jezeli pojawi sie nowa dostepnosc lub model nalezy tu zaaktualizowac.

    If system = "BASIC" Then

    modele_80N_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", "OTELLO 31B", "OTELLO 34", "OTELLO 34B", _
    "OTELLO 35", "OTELLO 35B", "OTELLO 49", "NICOLO 01", "NICOLO 04", "NICOLO 05", "NICOLO 05B", "NICOLO 11", "NICOLO 12", "NICOLO 12B", "NICOLO 17B", "NICOLO 31", "NICOLO 34", "NICOLO 35", "NICOLO 35B", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 34", "EZIO 34B", "LIBERTO 11", "LIBERTO 12", "LIBERTO 12B", "LIBERTO 13", "LIBERTO 13B", "LIBERTO 31", "LIBERTO 34", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "ASTRE 12", "ASTRE 12B", "ASTRE 13", "ASTRE 13B", _
    "TORINO 01", "TORINO 02", "TORINO 02B", "TORINO 11", "TORINO 11B", "TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", "TORINO 31B", "TORINO 34", "TORINO 34B", "VENTO 01", "VENTO 02", "VENTO 02B", "VENTO 11", "VENTO 12", "VENTO 12B", "VENTO 13", "VENTO 13B", "VENTO 31", "VENTO 34")

    modele_80E_Array = Array()

    modele_90E_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", _
    "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", "OTELLO 31B", "OTELLO 32", "OTELLO 32B", "OTELLO 33", "OTELLO 33B", "OTELLO 34", "OTELLO 34B", "OTELLO 35", "OTELLO 35B", "OTELLO 49", "NICOLO 01", "NICOLO 04", "NICOLO 05", "NICOLO 05B", "NICOLO 11", "NICOLO 12", "NICOLO 12B", _
    "NICOLO 17B", "NICOLO 31", "NICOLO 32", "NICOLO 32B", "NICOLO 33", "NICOLO 33B", "NICOLO 34", "NICOLO 35", "NICOLO 35B", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 32", "EZIO 32B", "EZIO 33", "EZIO 33B", "EZIO 34", "EZIO 34B", "LIBERTO 11", "LIBERTO 12", "LIBERTO 12B", "LIBERTO 13", "LIBERTO 13B", "LIBERTO 31", "LIBERTO 32", _
    "LIBERTO 32B", "LIBERTO 33", "LIBERTO 33B", "LIBERTO 34", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "ASTRE 12", "ASTRE 12B", "ASTRE 13", "ASTRE 13B", "OLIVIO GLASS 01", "OLIVIO GLASS 01B", "OLIVIO GLASS 02", "OLIVIO GLASS 03", _
    "FIGARO 02", "FIGARO 03", "FIGARO 04", "FIGARO 04B", "MARIO 01", "MARIO 04", "MARIO 04B", "MARIO 09", "TORINO 01", "TORINO 02", "TORINO 02B", _
    "TORINO 11", "TORINO 11B", "TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", "TORINO 31B", "TORINO 32", "TORINO 32B", "TORINO 33", "TORINO 33B", "TORINO 34", "TORINO 34B", "VENTO 01", "VENTO 02", "VENTO 02B", "VENTO 11", "VENTO 12", "VENTO 12B", "VENTO 13", "VENTO 13B", "VENTO 31", "VENTO 32", "VENTO 32B", "VENTO 33", "VENTO 33B", "VENTO 34B", "VENTO 34")

    modele_90T_Array = Array()

    modele_90N_Array = Array()

    modele_100E_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", "OTELLO 31B", "OTELLO 32", "OTELLO 32B", "OTELLO 33", "OTELLO 33B", "OTELLO 34", "OTELLO 34B", "OTELLO 35", _
    "OTELLO 35B", "OTELLO 49", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 32", "EZIO 32B", "EZIO 33", "EZIO 33B", "EZIO 34", _
    "EZIO 34B", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "ASTRE 12", "OLIVIO GLASS 01", "OLIVIO GLASS 01B", "OLIVIO GLASS 02", "OLIVIO GLASS 03", "TORINO 01", "TORINO 02", "TORINO 02B", "TORINO 11", "TORINO 11B", "TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", "TORINO 31B", "TORINO 32", "TORINO 32B", "TORINO 33", "TORINO 33B", "TORINO 34", "TORINO 34B")

    ElseIf system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then

    modele_80N_Array = Array("G-01 PROMO", "G-02 PROMO", "G-03 PROMO", "G-04 PROMO", "G-05 PROMO", "G-06 PROMO", "G-07 PROMO", "G-08 PROMO", "G-09 PROMO", "G-01", "G-02", "G-03", "G-04", "G-05", "G-06", "G-07", "G-08", "G-09")

    modele_80E_Array = Array()

    modele_90E_Array = Array("G-01 PROMO", "G-02 PROMO", "G-03 PROMO", "G-04 PROMO", "G-05 PROMO", "G-06 PROMO", "G-07 PROMO", "G-08 PROMO", "G-09 PROMO", "G-01", "G-02", "G-03", "G-04", "G-05", "G-06", "G-07", "G-08", "G-09")

    modele_90T_Array = Array()

    modele_90N_Array = Array()

    modele_100E_Array = Array()

    Else

    modele_80N_Array = Array()

    modele_80E_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", _
    "OTELLO 31B", "OTELLO 32", "OTELLO 32B", "OTELLO 33", "OTELLO 33B", "OTELLO 34", "OTELLO 34B", "OTELLO 35", "OTELLO 35B", "OTELLO 49", "NICOLO 01", "NICOLO 04", "NICOLO 05", "NICOLO 05B", "NICOLO 11", "NICOLO 12", "NICOLO 12B", "NICOLO 17B", "NICOLO 31", "NICOLO 32", "NICOLO 32B", _
    "NICOLO 33", "NICOLO 33B", "NICOLO 34", "NICOLO 35", "NICOLO 35B", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 32", "EZIO 32B", "EZIO 33", "EZIO 33B", "EZIO 34", _
    "EZIO 34B", "LIBERTO 11", "LIBERTO 12", "LIBERTO 12B", "LIBERTO 13", "LIBERTO 13B", "LIBERTO 31", "LIBERTO 32", "LIBERTO 32B", "LIBERTO 33", "LIBERTO 33B", "LIBERTO 34", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "ASTRE 12", "ASTRE 12B", "ASTRE 13", "ASTRE 13B", _
    "OLIVIO GLASS 01", "OLIVIO GLASS 01B", "OLIVIO GLASS 02", "OLIVIO GLASS 03", "TORINO 01", "TORINO 02", "TORINO 02B", "TORINO 11", "TORINO 11B", "TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", _
    "TORINO 31B", "TORINO 32", "TORINO 32B", "TORINO 33", "TORINO 33B", "TORINO 34", "TORINO 34B", "VENTO 01", "VENTO 02", "VENTO 02B", "VENTO 11", "VENTO 12", "VENTO 12B", "VENTO 13", "VENTO 13B", "VENTO 31", "VENTO 32", "VENTO 32B", "VENTO 33", "VENTO 33B", "VENTO 34")

    modele_90N_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", _
    "OTELLO 31B", "OTELLO 32", "OTELLO 32B", "OTELLO 33", "OTELLO 33B", "OTELLO 34", "OTELLO 34B", "OTELLO 35", "OTELLO 35B", "OTELLO 49", "NICOLO 01", "NICOLO 04", "NICOLO 05", "NICOLO 05B", "NICOLO 11", "NICOLO 12", "NICOLO 12B", "NICOLO 17B", "NICOLO 31", "NICOLO 32", "NICOLO 32B", _
    "NICOLO 33", "NICOLO 33B", "NICOLO 34", "NICOLO 35", "NICOLO 35B", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 32", "EZIO 32B", "EZIO 33", "EZIO 33B", "EZIO 34", _
    "EZIO 34B", "LIBERTO 11", "LIBERTO 12", "LIBERTO 12B", "LIBERTO 13", "LIBERTO 13B", "LIBERTO 31", "LIBERTO 32", "LIBERTO 32B", "LIBERTO 33", "LIBERTO 33B", "LIBERTO 34", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "ASTRE 12", "ASTRE 12B", "ASTRE 13", "ASTRE 13B", _
    "TORINO 01", "TORINO 02", "TORINO 02B", "TORINO 11", "TORINO 11B", "TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", _
    "TORINO 31B", "TORINO 32", "TORINO 32B", "TORINO 33", "TORINO 33B", "TORINO 34", "TORINO 34B", "VENTO 01", "VENTO 02", "VENTO 02B", "VENTO 11", "VENTO 12", "VENTO 12B", "VENTO 13", "VENTO 13B", "VENTO 31", "VENTO 32", "VENTO 32B", "VENTO 33", "VENTO 33B", "VENTO 34B", "VENTO 34")

    modele_90T_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", _
    "OTELLO 31B", "OTELLO 32", "OTELLO 32B", "OTELLO 33", "OTELLO 33B", "OTELLO 34", "OTELLO 34B", "OTELLO 35", "OTELLO 35B", "OTELLO 49", "NICOLO 01", "NICOLO 04", "NICOLO 05", "NICOLO 05B", "NICOLO 11", "NICOLO 12", "NICOLO 12B", "NICOLO 17B", "NICOLO 31", "NICOLO 32", "NICOLO 32B", _
    "NICOLO 33", "NICOLO 33B", "NICOLO 34", "NICOLO 35", "NICOLO 35B", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 32", "EZIO 32B", "EZIO 33", "EZIO 33B", "EZIO 34", _
    "EZIO 34B", "LIBERTO 11", "LIBERTO 12", "LIBERTO 12B", "LIBERTO 13", "LIBERTO 13B", "LIBERTO 31", "LIBERTO 32", "LIBERTO 32B", "LIBERTO 33", "LIBERTO 33B", "LIBERTO 34", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "ASTRE 12", "ASTRE 12B", "ASTRE 13", "ASTRE 13B", _
    "OLIVIO GLASS 01", "OLIVIO GLASS 01B", "OLIVIO GLASS 02", "OLIVIO GLASS 03", "TORINO 01", "TORINO 02", "TORINO 02B", "TORINO 11", "TORINO 11B", "TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", _
    "TORINO 31B", "TORINO 32", "TORINO 32B", "TORINO 33", "TORINO 33B", "TORINO 34", "TORINO 34B", "VENTO 01", "VENTO 02", "VENTO 02B", "VENTO 11", "VENTO 12", "VENTO 12B", "VENTO 13", "VENTO 13B", "VENTO 31", "VENTO 32", "VENTO 32B", "VENTO 33", "VENTO 33B", "VENTO 34B", "VENTO 34")

    modele_90E_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", _
    "OTELLO 31B", "OTELLO 32", "OTELLO 32B", "OTELLO 33", "OTELLO 33B", "OTELLO 34", "OTELLO 34B", "OTELLO 35", "OTELLO 35B", "OTELLO 49", "NICOLO 01", "NICOLO 04", "NICOLO 05", "NICOLO 05B", "NICOLO 11", "NICOLO 12", "NICOLO 12B", "NICOLO 17B", "NICOLO 31", "NICOLO 32", "NICOLO 32B", _
    "NICOLO 33", "NICOLO 33B", "NICOLO 34", "NICOLO 35", "NICOLO 35B", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 32", "EZIO 32B", "EZIO 33", "EZIO 33B", "EZIO 34", _
    "EZIO 34B", "LIBERTO 11", "LIBERTO 12", "LIBERTO 12B", "LIBERTO 13", "LIBERTO 13B", "LIBERTO 31", "LIBERTO 32", "LIBERTO 32B", "LIBERTO 33", "LIBERTO 33B", "LIBERTO 34", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "ASTRE 12", "ASTRE 12B", "ASTRE 13", "ASTRE 13B", _
    "OLIVIO GLASS 01", "OLIVIO GLASS 01B", "OLIVIO GLASS 02", "OLIVIO GLASS 03", "TORINO 01", "TORINO 02", "TORINO 02B", "TORINO 11", "TORINO 11B", "TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", _
    "TORINO 31B", "TORINO 32", "TORINO 32B", "TORINO 33", "TORINO 33B", "TORINO 34", "TORINO 34B", "VENTO 01", "VENTO 02", "VENTO 02B", "VENTO 11", "VENTO 12", "VENTO 12B", "VENTO 13", "VENTO 13B", "VENTO 31", "VENTO 32", "VENTO 32B", "VENTO 33", "VENTO 33B", "VENTO 34B", "VENTO 34")

    modele_100T_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", _
    "OTELLO 31B", "OTELLO 32", "OTELLO 32B", "OTELLO 33", "OTELLO 33B", "OTELLO 34", "OTELLO 34B", "OTELLO 35", "OTELLO 35B", "OTELLO 49", "NICOLO 01", "NICOLO 04", "NICOLO 05", "NICOLO 05B", "NICOLO 11", "NICOLO 12", "NICOLO 12B", "NICOLO 17B", "NICOLO 31", "NICOLO 32", "NICOLO 32B", _
    "NICOLO 33", "NICOLO 33B", "NICOLO 34", "NICOLO 35", "NICOLO 35B", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 32", "EZIO 32B", "EZIO 33", "EZIO 33B", "EZIO 34", _
    "EZIO 34B", "LIBERTO 11", "LIBERTO 12", "LIBERTO 12B", "LIBERTO 13", "LIBERTO 13B", "LIBERTO 31", "LIBERTO 32", "LIBERTO 32B", "LIBERTO 33", "LIBERTO 33B", "LIBERTO 34", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "ASTRE 12", "ASTRE 12B", "ASTRE 13", "ASTRE 13B", _
    "OLIVIO GLASS 01", "OLIVIO GLASS 01B", "OLIVIO GLASS 02", "OLIVIO GLASS 03", "TORINO 01", "TORINO 02", "TORINO 02B", "TORINO 11", "TORINO 11B", "TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", _
    "TORINO 31B", "TORINO 32", "TORINO 32B", "TORINO 33", "TORINO 33B", "TORINO 34", "TORINO 34B", "VENTO 01", "VENTO 02", "VENTO 02B", "VENTO 11", "VENTO 12", "VENTO 12B", "VENTO 13", "VENTO 13B", "VENTO 31", "VENTO 32", "VENTO 32B", "VENTO 33", "VENTO 33B", "VENTO 34B", "VENTO 34")

    modele_100E_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", _
    "OTELLO 31B", "OTELLO 32", "OTELLO 32B", "OTELLO 33", "OTELLO 33B", "OTELLO 34", "OTELLO 34B", "OTELLO 35", "OTELLO 35B", "OTELLO 49", "NICOLO 01", "NICOLO 04", "NICOLO 05", "NICOLO 05B", "NICOLO 11", "NICOLO 12", "NICOLO 12B", "NICOLO 17B", "NICOLO 31", "NICOLO 32", "NICOLO 32B", _
    "NICOLO 33", "NICOLO 33B", "NICOLO 34", "NICOLO 35", "NICOLO 35B", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 32", "EZIO 32B", "EZIO 33", "EZIO 33B", "EZIO 34", _
    "EZIO 34B", "LIBERTO 11", "LIBERTO 12", "LIBERTO 12B", "LIBERTO 13", "LIBERTO 13B", "LIBERTO 31", "LIBERTO 32", "LIBERTO 32B", "LIBERTO 33", "LIBERTO 33B", "LIBERTO 34", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "ASTRE 12", "ASTRE 12B", "ASTRE 13", "ASTRE 13B", _
    "OLIVIO GLASS 01", "OLIVIO GLASS 01B", "OLIVIO GLASS 02", "OLIVIO GLASS 03", "TORINO 01", "TORINO 02", "TORINO 02B", "TORINO 11", "TORINO 11B", "TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", _
    "TORINO 31B", "TORINO 32", "TORINO 32B", "TORINO 33", "TORINO 33B", "TORINO 34", "TORINO 34B", "VENTO 01", "VENTO 02", "VENTO 02B", "VENTO 11", "VENTO 12", "VENTO 12B", "VENTO 13", "VENTO 13B", "VENTO 31", "VENTO 32", "VENTO 32B", "VENTO 33", "VENTO 33B", "VENTO 34B", "VENTO 34")

    End If

    Select Case szerokosc
    Case "80N"
        Set modele_80N = ArrayToCollection(modele_80N_Array)
        modelDostepny = IsInCollection(modele_80N, modelDrzwi)
    Case "80E"
        Set modele_80E = ArrayToCollection(modele_80E_Array)
        modelDostepny = IsInCollection(modele_80E, modelDrzwi)
    Case "90N"
        Set modele_90N = ArrayToCollection(modele_90N_Array)
        modelDostepny = IsInCollection(modele_90N, modelDrzwi)
    Case "90T"
        Set modele_90T = ArrayToCollection(modele_90T_Array)
        modelDostepny = IsInCollection(modele_90T, modelDrzwi)
    Case "90E"
        Set modele_90E = ArrayToCollection(modele_90E_Array)
        modelDostepny = IsInCollection(modele_90E, modelDrzwi)
    Case "100T"
        Set modele_100T = ArrayToCollection(modele_100T_Array)
        modelDostepny = IsInCollection(modele_100T, modelDrzwi)
    Case "100E"
        Set modele_100E = ArrayToCollection(modele_100E_Array)
        modelDostepny = IsInCollection(modele_100E, modelDrzwi)
    End Select

    If modelDostepny = False Then
    pokazKomunikat "Model " & modelDrzwi & " nie wystepuje w rozmiarze " & szerokosc
    sprawdzPoprawnoscRozmiaru = modelDostepny
    Exit Function
    End If

    sprawdzPoprawnoscRozmiaru = modelDostepny

    End Function

'Funkcja sprawdzajaca czy dany rozmiar wystepuje w danym tloczeniu.
Function sprawdzPoprawnoscTloczeniaIRozmiaru(daneZamowienia)

    Dim system, modelDrzwi, szerokosc As Variant

    system = daneZamowienia("system")
    modelDrzwi = daneZamowienia("modelDrzwi")
    szerokosc = daneZamowienia("szerokosc")

    Dim tloczenie As Variant
        tloczenie = sprawdzRodzajTloczenia(modelDrzwi, szerokosc, system)

        ' (wczeúniej literÛwka "sytem" - warunek nigdy nie dzia≥a≥)
        If szerokosc = "100E" And (tloczenie = "T49" Or tloczenie = "W16") And (system = "BASIC") Then
            pokazKomunikat "Model " & modelDrzwi & " (tloczenie " & tloczenie & ") nie wystepuje w systemie BASIC w szerokosci 100E"
            sprawdzPoprawnoscTloczeniaIRozmiaru = False
            Exit Function
            Else
            sprawdzPoprawnoscTloczeniaIRozmiaru = True
            End If

    Worksheets("Dodawanie zamowienia").Activate

    End Function

'Funkcja sprawdzajaca czy formularz jest poprawnie wypelniony ze wzgledu na wykluczenia np. brak winchestera w 100E lub bialego w Disting Plus
Function sprawdzPoprawnoscSystemuIKoloru(daneZamowienia)
    Dim system, szerokosc, kolorSkrzydla As Variant

    If system = "DISTING PLUS" And (kolorSkrzydla = "BIALY") Then
        pokazKomunikat "System " & system & " nie wystepuje w kolorze " & kolorSkrzydla
        Exit Function
    End If

    If system <> "CORE" And system <> "GUARD RC2" And system <> "GUARD RC3" Then
        pokazKomunikat "System " & system & " nie wystepuje w kolorze " & kolorSkrzydla
        Exit Function
    End If

    End Function
'Funkcja sprawdza czy wybrany kolor jest dostepny w wybranym zamowieniu.
Function sprawdzPoprawnoscKoloru(daneZamowienia)

    Dim kolorSkrzydla, kolorOscieznicy, system, szerokoscDostawkiBocznejA, szerokoscDostawkiBocznejB, wysokoscNaswietlaGornego As Variant

    kolorSkrzydla = daneZamowienia("kolorSkrzydla")
    kolorOscieznicy = daneZamowienia("kolorOscieznicy")
    system = daneZamowienia("system")
    szerokoscDostawkiBocznejA = daneZamowienia("szerokoscDostawkiBocznejA")
    szerokoscDostawkiBocznejB = daneZamowienia("szerokoscDostawkiBocznejB")
    wysokoscNaswietlaGornego = daneZamowienia("wysokoscNaswietlaGornego")

    'Kolor bialy nie jest dostepny dla drzwi w systemie Disting Plus
    If (kolorSkrzydla = "BIALY") And system = "DISTING PLUS" Then
        pokazKomunikat "Kolor " & kolorSkrzydla & " nie wystepuje w systemie " & system
        sprawdzPoprawnoscKoloru = False
        Exit Function
    End If
    'Dostawki i naswietla nie sa dostepne dla drzwi z oscieznica w kolorze bialym lub czarnym.
    If (szerokoscDostawkiBocznejA > 1 Or szerokoscDostawkiBocznejB > 1 Or wysokoscNaswietlaGornego > 1) And (kolorOscieznicy = "BIALY" Or kolorOscieznicy = "CZARNY") Then
        pokazKomunikat "Kolor " & kolorOscieznicy & " nie jest dost_pny dla dostawek i naswietli"
        sprawdzPoprawnoscKoloru = False
        Exit Function
    End If

    If (kolorSkrzydla = "DAB TURNER" Or kolorSkrzydla = "ANTRACYT STRUKTURA") And system = "BASIC" Then
        pokazKomunikat "Kolor " & kolorSkrzydla & " nie wystepuje w systemie " & system
        sprawdzPoprawnoscKoloru = False
        Exit Function
    End If

    sprawdzPoprawnoscKoloru = True

    End Function
'Funkcja sprawdzajaca czy dany rodzaj szyby wystepuje w wybranym kolorze szklenia np. szyba 5 w czarnym antisolu
Function sprawdzPoprawnoscSzklenia(daneZamowienia)

    Dim rodzajSzklenia, szklenie, modelDrzwi, system As Variant

    rodzajSzklenia = daneZamowienia("rodzajSzklenia")
    szklenie = daneZamowienia("szklenie")
    modelDrzwi = daneZamowienia("modelDrzwi")
    system = daneZamowienia("system")

    If szklenie = "" Or szklenie = Null Then
        szklenie = "BRAK"
    End If

    Dim rodzajBlachy As Variant
    Dim poprawneSzklenie, poprawnaBlacha As Boolean
    rodzajBlachy = sprawdzRodzajBlachy(daneZamowienia)

    Dim validRodzajSzklenia() As Variant
    Dim validRodzajBlachy() As Variant

    If system = "NORMAL PLUS RC2" And (szklenie <> "LUSTRO" And szklenie <> "BRAK") Then
    pokazKomunikat "System " & system & " nie wystepuje ze szkleniem " & szklenie
    sprawdzPoprawnoscSzklenia = False
    Exit Function
    End If

    validRodzajSzklenia = Array("12 LUSTRO", "12 LUSTRO P4", "12 SATYNA", "12 SATYNA-PASKI OTELLO", "12 SATYNA-PASKI NICOLO", "12 CZARNY ANTISOL", "5 LUSTRO", "5 LUSTRO P4", "5 SATYNA", "5 SATYNA-PASKI OTELLO", "5 SATYNA-PASKI NICOLO", "5 CZARNY ANTISOL", "5 LOFT 01", "11 LUSTRO", "11 LUSTRO P4", "11 SATYNA", "11 SATYNA-PASKI OTELLO", "11 SATYNA-PASKI NICOLO", "17 LUSTRO", "2 LUSTRO", "4 LUSTRO", "49 LUSTRO", "49 SATYNA", "49 SATYNA-PASKI", "23 LUSTRO", "23 SATYNA", "23 SATYNA-PASKI", "32 LUSTRO", "33 LUSTRO", "OLIVIO 01 LUSTRO ONZ", "OLIVIO 01 LUSTRO ODW", "OLIVIO 02 LUSTRO ONZ", "OLIVIO 02 LUSTRO ODW", "OLIVIO 03 LUSTRO ONZ", "OLIVIO 03 LUSTRO ODW", "BRAK", _
        "12 PRZEZROCZYSTE", "5 PRZEZROCZYSTE", "11 PRZEZROCZYSTE", "23 PRZEZROCZYSTE", "49 PRZEZROCZYSTE")

    validRodzajBlachy = Array("2", "3", "11", "14", "12", "16", "15", "13", "35", "17", "31", "32", "33", "34", "1 CZARNA", "2 CZARNA", "11 CZARNA", "31 CZARNA", "32 CZARNA", "33 CZARNA", "34 CZARNA", "1 CZARNA PROSZEK", "2 CZARNA PROSZEK", "11 CZARNA PROSZEK", "31 CZARNA PROSZEK", "32 CZARNA PROSZEK", "33 CZARNA PROSZEK", "34 CZARNA PROSZEK", "30 CZARNA PROSZEK", "25 CZARNA PROSZEK", "1 PATINA", "2 PATINA", "5", "23 PCV", "49 PCV", "G-02 TITAN", "G-03 TITAN", "G-04 TITAN", "G-05 TITAN", "G-06 TITAN", "G-07 TITAN", "G-08 TITAN", "G-09 TITAN", "BRAK")

    poprawneSzklenie = IsInArray(rodzajSzklenia, validRodzajSzklenia)
    poprawnaBlacha = IsInArray(rodzajBlachy, validRodzajBlachy)

    If poprawneSzklenie = False Then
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

Dim flagSzerokosc, flagProg, flagKolor, flagTloczenie, flagSzklenie, flagPanel As Boolean

flagSzerokosc = sprawdzPoprawnoscRozmiaru(daneZamowienia)
flagKolor = sprawdzPoprawnoscKoloru(daneZamowienia)
flagProg = sprawdzPoprawnoscProgu(daneZamowienia)
flagTloczenie = sprawdzPoprawnoscTloczeniaIRozmiaru(daneZamowienia)
flagSzklenie = sprawdzPoprawnoscSzklenia(daneZamowienia)
flagPanel = sprawdzPoprawnoscPaneluDekoracyjnego(daneZamowienia)

If flagSzerokosc = True And flagKolor = True And flagProg = True And flagTloczenie = True And flagSzklenie = True And flagPanel = True Then
sprawdzPoprawnoscZamowienia = True
Else
sprawdzPoprawnoscZamowienia = False
End If

End Function

'Funkcja sprawdzajaca czy formularz zostal wypelniony niezbednymi informacjami
Function formZamowieniaValidation(daneZamowienia)

    Dim nazwaFirmy, dzienProdukcji, system, modelDrzwi, kolorSkrzydla, kolorOscieznicy, rodzajProgu, kolorProgu, szerokosc, kierunek, wysokosc, otwieranie, szklenie, szerokoscNaswietlaGornego, wysokoscNaswietlaGornego, szerokoscDostawkiBocznejA, szerokoscDostawkiBocznejB, wysokoscDostawkiBocznej, szklenieNaswietlaGornego, szklenieDostawkiBocznej, wymiarPoszerzenia, wizjer, okucia, pochwyt, elektrozaczep, ilosc, uwagi, numerZamowienia, panelDekoracyjny As Variant

    nazwaFirmy = daneZamowienia("nazwaFirmy")
    dzienProdukcji = daneZamowienia("dzienProdukcji")
    system = daneZamowienia("system")
    modelDrzwi = daneZamowienia("modelDrzwi")
    kolorSkrzydla = daneZamowienia("kolorSkrzydla")
    kolorOscieznicy = daneZamowienia("kolorOscieznicy")
    rodzajProgu = daneZamowienia("rodzajProgu")
    kolorProgu = daneZamowienia("kolorProgu")
    szerokosc = daneZamowienia("szerokosc")
    kierunek = daneZamowienia("kierunek")
    wysokosc = daneZamowienia("wysokosc")
    otwieranie = daneZamowienia("otwieranie")
    szklenie = daneZamowienia("szklenie")
    panelDekoracyjny = daneZamowienia("panelDekoracyjny")
    szerokoscNaswietlaGornego = daneZamowienia("szerokoscNaswietlaGornego")
    wysokoscNaswietlaGornego = daneZamowienia("wysokoscNaswietlaGornego")
    szerokoscDostawkiBocznejA = daneZamowienia("szerokoscDostawkiBocznejA")
    szerokoscDostawkiBocznejB = daneZamowienia("szerokoscDostawkiBocznejB")
    wysokoscDostawkiBocznej = daneZamowienia("wysokoscDostawkiBocznej")
    szklenieNaswietlaGornego = daneZamowienia("szklenieNaswietlaGornego")
    szklenieDostawkiBocznej = daneZamowienia("szklenieDostawkiBocznej")
    wymiarPoszerzenia = daneZamowienia("wymiarPoszerzenia")
    wizjer = daneZamowienia("wizjer")
    okucia = daneZamowienia("okucia")
    pochwyt = daneZamowienia("pochwyt")
    elektrozaczep = daneZamowienia("elektrozaczep")
    ilosc = daneZamowienia("ilosc")
    uwagi = daneZamowienia("uwagi")
    numerZamowienia = daneZamowienia("numerZamowienia")

    Dim fields As Variant
        Dim messages As Variant
        Dim i As Integer

        fields = Array(nazwaFirmy, dzienProdukcji, modelDrzwi, kolorSkrzydla, kolorOscieznicy, szerokosc, kierunek, wysokosc, otwieranie, okucia, ilosc, system, kolorProgu, panelDekoracyjny)
        messages = Array("nazwe firmy", "dzien produkcji", "model drzwi", "kolor skrzydla", "kolor oscieznicy", "szerokosc", "kierunek", "wysokosc", "otwieranie", "okucia", "ilosc", "system", "kolor progu", "panel dekoracyjny")

        For i = LBound(fields) To UBound(fields)
            If IsEmpty(fields(i)) Or fields(i) = False Then
                pokazKomunikat "Prosze uzupelnic " & messages(i) & "!"
                formZamowieniaValidation = False
                Exit Function
            End If
        Next i

        If wysokoscNaswietlaGornego > 1 And (szklenieNaswietlaGornego = "" Or szklenieNaswietlaGornego = False) Then
            pokazKomunikat "Prosze uzupelnic szklenie naswietla gornego"
            formZamowieniaValidation = False
            Exit Function
        ElseIf (szerokoscDostawkiBocznejA > 1 Or szerokoscDostawkiBocznejB > 1) And (szklenieDostawkiBocznej = "" Or szklenieDostawkiBocznej = False) Then
            pokazKomunikat "Prosze uzupelnic szklenie dostawki bocznej"
            formZamowieniaValidation = False
            Exit Function
        ElseIf Not IsEmpty(szklenieNaswietlaGornego) And (wysokoscNaswietlaGornego = "" Or wysokoscNaswietlaGornego = False) Then
            pokazKomunikat "Prosze uzupelnic wymiar naswietla gornego"
            formZamowieniaValidation = False
            Exit Function
        'ElseIf Not IsEmpty(szklenieDostawkiBocznej) And (szerokoscDostawkiBocznejA = "" Or szerokoscDostawkiBocznejA = False) Or (szerokoscDostawkiBocznejB = "" Or szerokoscDosotawkiBocznejB = False) Then
          '  MsgBox "Prosze uzupelnic wymiar dostawki bocznej"
          '  formZamowieniaValidation = False
            'Exit Function
        Else
            formZamowieniaValidation = True
        End If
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

    Dim kto, system, wzorDwustronny As Variant

    system = daneZamowienia("system")

    If typZamowienia <> "BOT" Then

        kto = Application.InputBox("Podaj imie")

        If kto = False Or kto = "" Or IsNumeric(kto) Then
        pokazKomunikat "Prosze uzupelnic imie"
        Exit Function
        End If

        If system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then

            wzorDwustronny = MsgBox("Czy wzÛr jednostronny?", vbYesNo + vbQuestion, "Potwierdü")

            If wzorDwustronny = vbYes Then
                On Error Resume Next
                daneZamowienia.Remove "wzorDwustronny" ' usuÒ istniejπcπ wartoúÊ
                On Error GoTo 0
                daneZamowienia.Add "NIE", "wzorDwustronny" ' dodaj nowπ wartoúÊ
            Else
                On Error Resume Next
                daneZamowienia.Remove "wzorDwustronny" ' usuÒ istniejπcπ wartoúÊ
                On Error GoTo 0
                daneZamowienia.Add "TAK", "wzorDwustronny" ' dodaj nowπ wartoúÊ
            End If

        End If

        Else

        kto = "BOT"

        typZamowienia = daneZamowienia("firmaRealizujaca")

        If typZamowienia = "MR" Then
            typZamowienia = "PA"
        ElseIf typZamowienia = "KR" Then
            typZamowienia = "CA"
        End If

    End If

    ' Sprawdü typ PRZED úciπganiem z magazynu - inaczej stany zejdπ, a zlecenie siÍ nie zapisze
    If typZamowienia <> "PA" And typZamowienia <> "CA" And typZamowienia <> "WZ" Then
        pokazKomunikat "Nieobs≥ugiwany typ zamÛwienia: '" & typZamowienia & "'." & vbCrLf & _
                       "Nic nie zosta≥o úciπgniÍte z magazynu.", vbExclamation
        Exit Function
    End If

    On Error GoTo ErrorHandler

        Application.ScreenUpdating = False
        problemyPobrania = ""
        If MAGAZYN_W_EXCELU Then
        Call odblokujMagazyn

        Call etapPierwszy(daneZamowienia) ' odjecie komponentow pierwszego etapu
        Call etapDrugi(daneZamowienia)

        Call zablokujMagazyn
        End If

    ' Pokaø pozycje, ktÛrych nie uda≥o siÍ úciπgnπÊ (zamÛwienie i tak jest dodawane)
    If problemyPobrania <> "" Then
        Call zapiszLog("procesujZamowienie", "BRAKI W POBRANIU", "Firma: " & daneZamowienia("nazwaFirmy") & " | Nr zam: " & daneZamowienia("numerZamowienia") & " | " & problemyPobrania)
        Application.ScreenUpdating = True
        If Not trybBot Then
            pokazKomunikat "UWAGA! Te pozycje NIE zosta≥y úciπgniÍte z magazynu:" & vbCrLf & vbCrLf & _
                           problemyPobrania & vbCrLf & _
                           "ZamÛwienie zostanie dodane - popraw stany rÍcznie.", vbExclamation, "Braki w pobraniu"
        End If
    End If

    ' BOT: zapisz i zamknij magazyn oraz historiÍ PRZED zapisem zlecenia - dodajZamowienieDoArkusza
    ' zamyka na koÒcu plik STA, wiÍc kod po nim juø siÍ nie wykona (wczeúniej magazyn zostawa≥ niezapisany)
        If kto = "BOT" And MAGAZYN_W_EXCELU Then

        Call otworzMagazynCentralny
        ActiveWorkbook.Close SaveChanges:=True
        Call otworzHistorieZuzycia
        ActiveWorkbook.Close SaveChanges:=True

        End If

    Call dodajZamowienieDoArkusza(daneZamowienia, typZamowienia, kto)

    Application.ScreenUpdating = True
    Exit Function

ErrorHandler:
    Dim opisBledu As String
    opisBledu = Err.Description & " (b≥πd " & Err.Number & ")"
    If trybOdbioru Then odbiorBlad = "B≥πd makra: " & opisBledu
    ' Nie zostawiaj arkuszy odblokowanych po b≥Ídzie
    On Error GoTo -1   ' wyczyúÊ stan b≥Ídu, øeby Resume Next poniøej dzia≥a≥o
    On Error Resume Next
    If MAGAZYN_W_EXCELU Then
    Call zablokujMagazyn
    Call zablokujHistorieMagazyn
    End If
    On Error GoTo 0
    Application.ScreenUpdating = True
    Call zapiszLog("procesujZamowienie", "B£•D KRYTYCZNY", opisBledu & " | Typ: " & typZamowienia & " | Kto: " & kto & " | Braki do tej chwili: " & problemyPobrania)
    If Not trybBot Then
        pokazKomunikat "Krytyczny b≥πd podczas przetwarzania zamÛwienia:" & vbCrLf & vbCrLf & opisBledu & vbCrLf & vbCrLf & _
                       "CzÍúÊ pozycji mog≥a juø zostaÊ úciπgniÍta z magazynu - sprawdü stany przed ponownπ prÛbπ.", vbCritical, "B≥πd"
    End If

    End Function
'Funkcja obslugujaca event BtnPress MR Profil pobierajaca dane z pol formularza i przekazujaca do kolejnych funkcji. Odbywa sie tu walidacja modeli, sprawdzanie blach i szklenia danego modelu oraz uruchamiane sa funkcje pobierajace stany magazynowe
Sub dodajZamowienieProfilBtn()

    Dim formularzPoprawny As Boolean
    Dim rodzajSzklenia, kto, typZamowienia As Variant
    Dim daneZamowienia As New Collection

    trybBot = False
    typZamowienia = "PA"
    Set daneZamowienia = zbierzDaneZFormularza(typZamowienia)

    Application.ScreenUpdating = False

    Call usunFiltry

    formularzPoprawny = walidujZamowienie(daneZamowienia)

    If Not formularzPoprawny Then
    Exit Sub
    End If

    Call procesujZamowienie(daneZamowienia, typZamowienia)

    Application.ScreenUpdating = True
    End Sub
'Funkcja obslugujaca event BtnPress KR Center pobierajaca dane z pol formularza i przekazujaca do kolejnych funkcji. Odbywa sie tu walidacja modeli, sprawdzanie blach i szklenia danego modelu oraz uruchamiane sa funkcje pobierajace stany magazynowe
Sub dodajZamowienieCenterBtn()

    Dim formularzPoprawny As Boolean
    Dim rodzajSzklenia, kto, typZamowienia As Variant
    Dim daneZamowienia As New Collection

    trybBot = False
    typZamowienia = "CA"
    Set daneZamowienia = zbierzDaneZFormularza(typZamowienia)

    Application.ScreenUpdating = False

    Call usunFiltry

    formularzPoprawny = walidujZamowienie(daneZamowienia)

    If Not formularzPoprawny Then
    Exit Sub
    End If

    Call procesujZamowienie(daneZamowienia, typZamowienia)

    Application.ScreenUpdating = True

    End Sub
'Funkcja obslugujaca event BtnPress WZ pobierajaca dane z pol formularza i przekazujaca do kolejnych funkcji. Odbywa sie tu walidacja modeli, sprawdzanie blach i szklenia danego modelu oraz uruchamiane sa funkcje pobierajace stany magazynowe
Sub dodajZamowienieWzBtn()

    Dim formularzPoprawny As Boolean
    Dim rodzajSzklenia, kto, typZamowienia As Variant
    Dim daneZamowienia As New Collection

    trybBot = False
    typZamowienia = "WZ"
    Set daneZamowienia = zbierzDaneZFormularza(typZamowienia)

    Application.ScreenUpdating = False

    Call usunFiltry

    formularzPoprawny = walidujZamowienie(daneZamowienia)

    If Not formularzPoprawny Then
    Exit Sub
    End If

    Call procesujZamowienie(daneZamowienia, typZamowienia)

    Application.ScreenUpdating = True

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

    Application.ScreenUpdating = False

    Call usunFiltry

    formularzPoprawny = walidujZamowienie(daneZamowienia)

    If Not formularzPoprawny Then
    ' PowÛd odrzucenia jest juø w "Logi" (z walidacji) - dopisz podsumowanie i zapisz plik, øeby wpis nie przepad≥
    Call zapiszLog("dodajZamowienieBotBtn", "ODRZUCONE", "ZamÛwienie BOT odrzucone przez walidacjÍ | Firma: " & daneZamowienia("nazwaFirmy") & _
                   " | Nr zam: " & daneZamowienia("numerZamowienia") & " | RecordId: " & daneZamowienia("recordId"))
    On Error Resume Next
    ThisWorkbook.Save
    On Error GoTo 0
    trybBot = False
    Application.ScreenUpdating = True
    Exit Sub
    End If

    Call procesujZamowienie(daneZamowienia, typZamowienia)
    trybBot = False

    'If zamowienieJson("podwalina") <> "NIE" Then

     '   Call sciagnijPodwaline(zamowienieJson("podwalina"))

    'End If

    Application.ScreenUpdating = True

End Sub

'Funkcja Etap Pierwszy zajmuje sie weryfikacja i pobraniem pozycji w magazynie oscieznic w zaleznosci od zlecenia TODO
Public Function etapPierwszy(daneZamowienia, Optional reklamacja As Boolean)

    Dim ilosc, kolorOscieznicy, dlugoscProfiluNaswietla, system, rozmiar, kierunek, wymiarPoszerzenia As Variant
    ilosc = daneZamowienia("ilosc")
    kolorOscieznicy = daneZamowienia("kolorOscieznicy")
    system = daneZamowienia("system")
    rozmiar = daneZamowienia("szerokosc")
    kierunek = daneZamowienia("kierunek")

    ' (wczeúniej zmienna nie by≥a przypisana - profil poszerzenia nigdy nie schodzi≥ z magazynu)
    wymiarPoszerzenia = 0
    On Error Resume Next
    If IsNumeric(daneZamowienia("wymiarPoszerzenia")) Then wymiarPoszerzenia = CDbl(daneZamowienia("wymiarPoszerzenia"))
    On Error GoTo 0

    Call sciagnijPodstawoweKomponentyOscieznicy(ilosc, system) 'pobranie stalych elementow oscieznicy np. wkrety itp
    Call sciagnijKomponentOscieznicyZaleznyOdKoloru(kolorOscieznicy, ilosc, system, rozmiar, kierunek) 'pobranie elementow oscieznicy zaleznych od jej koloru
    Call sciagnijOkuciaOscieznicy(daneZamowienia) 'pobranie wszystkich okuc typu zawiasy, blachy, elektrozaczep itp. w tym tych zaleznych od systemow

    If reklamacja <> True Then

        dlugoscProfiluNaswietla = obliczDlugoscProfiluNaswietla(daneZamowienia)

        If dlugoscProfiluNaswietla > 0 Then
            Call sciagnijPodstawoweKomponentyNaswietla(ilosc, dlugoscProfiluNaswietla) 'pobranie stalych elementow naswietla
            Call sciagnijProfilNaswietlaZaleznyOdKoloru(ilosc, kolorOscieznicy, dlugoscProfiluNaswietla) 'pobranie elementow naswietla zaleznych od jego koloru
            Call sciagnijKomponentyZalezneOdRodzajuNaswietla(daneZamowienia)
        End If

        If wymiarPoszerzenia > 0 Then
            ' Wymiar = d≥ugoúÊ profilu w mm na 1 sztukÍ - mnoøymy przez iloúÊ drzwi w zamÛwieniu
            Call sciagnijProfilPoszerzenia(wymiarPoszerzenia * ilosc, kolorOscieznicy)
        End If

    End If

    End Function


'Funkcje pomocnicze do funkcji Etap Pierwszy
Function sciagnijPodstawoweKomponentyOscieznicy(ilosc, system)

    If system <> "CORE" And system <> "GUARD RC2" And system <> "GUARD RC3" Then

        Call sciagnijKomponent(55, ilosc, 2, "oscieznice", "MARKLOWICKA") 'wklad drewniany oscieznica
        Call sciagnijKomponent(56, ilosc, 2, "oscieznice", "MARKLOWICKA") 'klocek drewniany do montazu progu
        'OKUCIA
        Call sciagnijKomponent(25, ilosc, 6, "pozostale", "MARKLOWICKA") 'blachowkrety
        Call sciagnijKomponent(10, ilosc, (53 / 10), "uszczelki", "MARKLOWICKA") 'uszczelka oscieznicy
        Call sciagnijKomponent(9, ilosc, (9 / 10), "uszczelki", "MARKLOWICKA") 'uszczelka progu
        Call sciagnijKomponent(43, ilosc, 4, "oscieznice", "MARKLOWICKA") 'lacznik aluminiowy KORNER
        Call sciagnijKomponent(45, ilosc, 2, "oscieznice", "MARKLOWICKA") 'lacznik aluminiowy MALY
        Call sciagnijKomponent(26, ilosc, 2, "pozostale", "MARKLOWICKA") 'wkret metryczny 4x10 kostka
        Call sciagnijKomponent(47, ilosc, 8, "oscieznice", "MARKLOWICKA") 'zaslepka otworu monta_owego
        Call sciagnijKomponent(34, ilosc, 4, "pozostale", "MARKLOWICKA") 'wkret ciesielski do montazu progu
        Call sciagnijKomponent(24, ilosc, 4, "pozostale", "MARKLOWICKA") 'karton naroznikowy
        Call sciagnijKomponent(9, ilosc, 1, "pozostale", "MARKLOWICKA") 'woreczki strunowe

    End If

    End Function

Function sciagnijPodstawoweKomponentyNaswietla(ilosc, dlugoscProfiluNaswietla)

    Call sciagnijKomponent(4, ilosc, dlugoscProfiluNaswietla / 2, "uszczelki", "MARKLOWICKA") 'uszczelka SV 3D
    Call sciagnijKomponent(5, ilosc, dlugoscProfiluNaswietla, "uszczelki", "MARKLOWICKA") 'uszczelka SP 6942
    Call sciagnijKomponent(7, ilosc, dlugoscProfiluNaswietla, "uszczelki", "MARKLOWICKA") 'tasma SAD
    Call sciagnijKomponent(29, ilosc, 5, "pozostale", "MARKLOWICKA") 'nakretka ericssona
    Call sciagnijKomponent(31, ilosc, 5, "pozostale", "MARKLOWICKA") 'wkret metryczny
    Call sciagnijKomponent(25, ilosc, 13, "pozostale", "MARKLOWICKA") 'blachowrket do progu
    Call sciagnijKomponent(48, ilosc, 4, "oscieznice", "MARKLOWICKA") 'zaslepka otworu montazowego
    Call sciagnijKomponent(44, ilosc, 8, "oscieznice", "MARKLOWICKA") 'katownik laczacy naswietle

    End Function

Function sciagnijKomponentOscieznicyZaleznyOdKoloru(kolorOscieznicy, ilosc, system, rozmiar, kierunek)

    If system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then

Select Case kierunek
    Case "LEWE"
        Select Case rozmiar
            Case "80N"
                Select Case kolorOscieznicy
                    Case "ANTRACYT"
                        Call sciagnijKomponent(158, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "DAB ZLOTY"
                        Call sciagnijKomponent(160, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "DAB TURNER"
                        Call sciagnijKomponent(162, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "SONOMA"
                        Call sciagnijKomponent(164, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "SZARY JASNY"
                        Call sciagnijKomponent(178, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "D•B AMBER"
                        Call sciagnijKomponent(180, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "ORZECH MODERN"
                        Call sciagnijKomponent(182, ilosc, 1, "oscieznice", "BUKOWA")
                End Select
            Case "90E"
                Select Case kolorOscieznicy
                    Case "ANTRACYT"
                        Call sciagnijKomponent(166, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "DAB ZLOTY"
                        Call sciagnijKomponent(168, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "DAB TURNER"
                        Call sciagnijKomponent(170, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "SONOMA"
                        Call sciagnijKomponent(172, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "SZARY JASNY"
                        Call sciagnijKomponent(184, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "D•B AMBER"
                        Call sciagnijKomponent(186, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "ORZECH MODERN"
                        Call sciagnijKomponent(188, ilosc, 1, "oscieznice", "BUKOWA")
                End Select
        End Select
    Case "PRAWE"
        Select Case rozmiar
            Case "80N"
                Select Case kolorOscieznicy
                    Case "ANTRACYT"
                        Call sciagnijKomponent(159, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "DAB ZLOTY"
                        Call sciagnijKomponent(161, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "DAB TURNER"
                        Call sciagnijKomponent(163, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "SONOMA"
                        Call sciagnijKomponent(165, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "SZARY JASNY"
                        Call sciagnijKomponent(179, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "D•B AMBER"
                        Call sciagnijKomponent(181, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "ORZECH MODERN"
                        Call sciagnijKomponent(183, ilosc, 1, "oscieznice", "BUKOWA")
                End Select
            Case "90E"
                Select Case kolorOscieznicy
                    Case "ANTRACYT"
                        Call sciagnijKomponent(167, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "DAB ZLOTY"
                        Call sciagnijKomponent(169, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "DAB TURNER"
                        Call sciagnijKomponent(171, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "SONOMA"
                        Call sciagnijKomponent(173, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "SZARY JASNY"
                        Call sciagnijKomponent(185, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "D•B AMBER"
                        Call sciagnijKomponent(187, ilosc, 1, "oscieznice", "BUKOWA")
                    Case "ORZECH MODERN"
                        Call sciagnijKomponent(189, ilosc, 1, "oscieznice", "BUKOWA")
                End Select
        End Select
End Select

    Else

        Select Case kolorOscieznicy
        Case "ANTRACYT"

        Call sciagnijKomponent(2, ilosc, 1, "oscieznice", "MARKLOWICKA") 'profil Antracyt

        Case "DAB ZLOTY"

        Call sciagnijKomponent(3, ilosc, 1, "oscieznice", "MARKLOWICKA") 'profil Dab Zloty

        Case "ORZECH"

        Call sciagnijKomponent(4, ilosc, 1, "oscieznice", "MARKLOWICKA") 'profil Orzech

        Case "WINCHESTER"

        Call sciagnijKomponent(5, ilosc, 1, "oscieznice", "MARKLOWICKA") 'profil Winchester

        Case "CZARNY"

        Call sciagnijKomponent(6, ilosc, 1, "oscieznice", "MARKLOWICKA") 'profil Czarny

        Case "ANTRACYT STRUKTURA"

        Call sciagnijKomponent(130, ilosc, 1, "oscieznice", "MARKLOWICKA") 'profil ANTRACYT STRUKTURA

        Case "DAB TURNER"

        Call sciagnijKomponent(131, ilosc, 1, "oscieznice", "MARKLOWICKA") 'profil DAB TURNER

        Case "BIALY"

        'pobranie bia_ego koloru oscieznicy

        End Select
    
    End If

    End Function

Function sciagnijProfilNaswietlaZaleznyOdKoloru(ilosc, kolorOscieznicy, dlugoscProfiluNaswietla)

    Select Case kolorOscieznicy
    Case "ANTRACYT"
    Call sciagnijKomponent(11, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'profil Antracyt
    Call sciagnijKomponent(19, ilosc, 1, "oscieznice", "MARKLOWICKA") 'zaslepka odplywu
    Call sciagnijKomponent(15, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'ramka przyszybowa

    Case "DAB ZLOTY"
    Call sciagnijKomponent(12, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'profil Dab Zloty
    Call sciagnijKomponent(20, ilosc, 1, "oscieznice", "MARKLOWICKA") 'zaslepka odplywu
    Call sciagnijKomponent(16, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'ramka przyszybowa

    Case "ORZECH"
    Call sciagnijKomponent(13, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'profil Orzech
    Call sciagnijKomponent(21, ilosc, 1, "oscieznice", "MARKLOWICKA") 'zaslepka odplywu
    Call sciagnijKomponent(17, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'ramka przyszybowa

    Case "WINCHESTER"
    Call sciagnijKomponent(14, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'profil Winchester
    Call sciagnijKomponent(20, ilosc, 1, "oscieznice", "MARKLOWICKA") 'zaslepka odplywu
    Call sciagnijKomponent(18, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'ramka przyszybowa

    Case "DAB TURNER"
    Call sciagnijKomponent(138, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'profil Dab Turner
    Call sciagnijKomponent(20, ilosc, 1, "oscieznice", "MARKLOWICKA") 'zaslepka odplywu Dab zloty/Winchester (wczeúniej ID 14 = profil Winchester naúwietla - b≥πd)
    Call sciagnijKomponent(153, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'ramka przyszybowa

    Case "ANTRACYT STRUKTURA"
    Call sciagnijKomponent(139, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'profil Antracyt struktura
    Call sciagnijKomponent(19, ilosc, 1, "oscieznice", "MARKLOWICKA") 'zaslepka odplywu
    Call sciagnijKomponent(154, ilosc, dlugoscProfiluNaswietla, "oscieznice", "MARKLOWICKA") 'ramka przyszybowa
    End Select

    End Function


Function obliczDlugoscProfiluNaswietla(daneZamowienia)

    Dim calkowitaDlugoscProfiluNaswietla, szerokoscNaswietlaGornego, wysokoscNaswietlaGornego, szerokoscDostawkiBocznejA, szerokoscDostawkiBocznejB, wysokoscDostawkiBocznej As Integer

    If IsNull(daneZamowienia("szerokoscNaswietlaGornego")) Or daneZamowienia("szerokoscNaswietlaGornego") = "" Then
        szerokoscNaswietlaGornego = 0
    Else
        szerokoscNaswietlaGornego = daneZamowienia("szerokoscNaswietlaGornego")
    End If

    If IsNull(daneZamowienia("wysokoscNaswietlaGornego")) Or daneZamowienia("wysokoscNaswietlaGornego") = "" Then
        wysokoscNaswietlaGornego = 0
    Else
        wysokoscNaswietlaGornego = daneZamowienia("wysokoscNaswietlaGornego")
    End If

    If IsNull(daneZamowienia("szerokoscDostawkiBocznejA")) Or daneZamowienia("szerokoscDostawkiBocznejA") = "" Then
        szerokoscDostawkiBocznejA = 0
    Else
        szerokoscDostawkiBocznejA = daneZamowienia("szerokoscDostawkiBocznejA")
    End If

    If IsNull(daneZamowienia("szerokoscDostawkiBocznejB")) Or daneZamowienia("szerokoscDostawkiBocznejB") = "" Then
        szerokoscDostawkiBocznejB = 0
    Else
        szerokoscDostawkiBocznejB = daneZamowienia("szerokoscDostawkiBocznejB")
    End If

    If IsNull(daneZamowienia("wysokoscDostawkiBocznej")) Or daneZamowienia("wysokoscDostawkiBocznej") = "" Then
        wysokoscDostawkiBocznej = 0
    Else
        wysokoscDostawkiBocznej = daneZamowienia("wysokoscDostawkiBocznej")
    End If


    calkowitaDlugoscProfiluNaswietla = (((szerokoscNaswietlaGornego * 2) + (wysokoscNaswietlaGornego * 2)) + ((szerokoscDostawkiBocznejA * 2) + (wysokoscDostawkiBocznej * 2)) + ((szerokoscDostawkiBocznejB * 2) + (wysokoscDostawkiBocznej * 2))) / 1000

    obliczDlugoscProfiluNaswietla = calkowitaDlugoscProfiluNaswietla

    End Function

Function sciagnijProfilPoszerzenia(wymiarPoszerzenia, kolorOscieznicy)

    Dim dlugoscProfiluPoszerzenia

    dlugoscProfiluPoszerzenia = wymiarPoszerzenia / 1000

    Select Case kolorOscieznicy
    Case "ANTRACYT"
    Call sciagnijKomponent(7, dlugoscProfiluPoszerzenia, 1, "oscieznice", "MARKLOWICKA")
    Case "DAB ZLOTY"
    Call sciagnijKomponent(8, dlugoscProfiluPoszerzenia, 1, "oscieznice", "MARKLOWICKA")
    Case "ORZECH"
    Call sciagnijKomponent(9, dlugoscProfiluPoszerzenia, 1, "oscieznice", "MARKLOWICKA")
    Case "WINCHESTER"
    Call sciagnijKomponent(10, dlugoscProfiluPoszerzenia, 1, "oscieznice", "MARKLOWICKA")
    Case "DAB TURNER"
    Call sciagnijKomponent(141, dlugoscProfiluPoszerzenia, 1, "oscieznice", "MARKLOWICKA")
    Case "ANTRACYT STRUKTURA"
    Call sciagnijKomponent(142, dlugoscProfiluPoszerzenia, 1, "oscieznice", "MARKLOWICKA")
    End Select

    End Function

Function sciagnijKomponentyZalezneOdRodzajuNaswietla(daneZamowienia)

    Dim szerokoscDostawkiBocznejA, szerokoscDostawkiBocznejB, wysokoscDostawkiBocznej, szeroscNaswietlaGornego, wysokoscNaswietlaGornego, ilosc, kolorProgu, iloscWariantow As Variant
    
    ilosc = daneZamowienia("ilosc")
    szerokoscDostawkiBocznejA = daneZamowienia("szerokoscDostawkiBocznejA")
    szerokoscDostawkiBocznejB = daneZamowienia("szerokoscDostawkiBocznejB")
    wysokoscDostawkiBocznej = daneZamowienia("wysokoscDostawkiBocznej")
    szerokoscNaswietlaGornego = daneZamowienia("szerokoscNaswietlaGornego")
    wysokoscNaswietlaGornego = daneZamowienia("wysokoscNaswietlaGornego")
    kolorProgu = daneZamowienia("kolorProgu")

     If szerokoscDostawkiBocznejA > 1 Or szerokoscDostawkiBocznejB > 1 Then

        Call sciagnijKomponent(8, ilosc, (wysokoscDostawkiBocznej * 2) / 1000, "uszczelki", "MARKLOWICKA") 'uszczelka 7456

        If kolorProgu = "INOX" Then
            Call sciagnijKomponent(40, ilosc, szerokoscDostawkiBocznejA / 1000, "oscieznice", "MARKLOWICKA") 'prog inox
            Call sciagnijKomponent(40, ilosc, szerokoscDostawkiBocznejB / 1000, "oscieznice", "MARKLOWICKA") 'prog inox
        ElseIf kolorProgu = "CZARNY" Then
            Call sciagnijKomponent(41, ilosc, szerokoscDostawkiBocznejA / 1000, "oscieznice", "MARKLOWICKA") 'prog czarny
            Call sciagnijKomponent(41, ilosc, szerokoscDostawkiBocznejB / 1000, "oscieznice", "MARKLOWICKA") 'prog czarny
        Else
            Call sciagnijKomponent(42, ilosc, szerokoscDostawkiBocznejA / 1000, "oscieznice", "MARKLOWICKA") 'prog patina
            Call sciagnijKomponent(42, ilosc, szerokoscDostawkiBocznejB / 1000, "oscieznice", "MARKLOWICKA") 'prog patina
        End If

        iloscWariantow = 1

        If szerokoscDostawkiBocznejA > 1 And szerokoscDostawkiBocznejB > 1 Then

        iloscWariantow = 2

        End If

        Call sciagnijKomponent(6, wysokoscDostawkiBocznej / 1000, iloscWariantow, "uszczelki", "MARKLOWICKA") 'pianka rozprezna dostawki

    End If

    If wysokoscNaswietlaGornego > 1 Then
    
        Call sciagnijKomponent(8, ilosc, (szerokoscNaswietlaGornego * 2) / 1000, "uszczelki", "MARKLOWICKA") 'uszczelka 7456 (poprawiona literÛwka - wczeúniej zawsze 0)
        Call sciagnijKomponent(6, szerokoscNaswietlaGornego / 1000, 1, "uszczelki", "MARKLOWICKA") 'pianka rozprezna naswietla

    End If

    End Function
Function sciagnijOkuciaOscieznicy(daneZamowienia)

    Dim system, kierunek, ilosc, elektrozaczep, kolorProgu As Variant

    system = daneZamowienia("system")
    kierunek = daneZamowienia("kierunek")
    ilosc = daneZamowienia("ilosc")
    elektrozaczep = daneZamowienia("elektrozaczep")
    kolorProgu = daneZamowienia("kolorProgu")

    Call sciagnijOkuciaOscieznicyZalezneOdSystemu(system, kierunek, ilosc, elektrozaczep)
    Call sciagnijProgi(ilosc, kolorProgu)

    If elektrozaczep = "MECHANICZNY" Then
    Call sciagnijKomponent(35, ilosc, 1, "oscieznice", "MARKLOWICKA") 'elektrozaczep
    Call sciagnijKomponent(17, ilosc, 1, "okucia", "MARKLOWICKA") 'przelacznik trybu zasuwnicy
    ElseIf elektrozaczep = "ELEKTROZACZEP" Then
    Call sciagnijKomponent(36, ilosc, 1, "oscieznice", "MARKLOWICKA") 'elektrozaczep
    Call sciagnijKomponent(17, ilosc, 1, "okucia", "MARKLOWICKA") 'przelacznik trybu zasuwnicy
    Else
        Call sciagnijKomponent(157, ilosc, 1, "oscieznice", "MARKLOWICKA") ' zaczep TUR
    End If

    End Function

Function sciagnijOkuciaOscieznicyZalezneOdSystemu(system, kierunek, ilosc, elektrozaczep)

    If system = "BASIC" Or system = "NORMAL" Then
        Call sciagnijKomponent(22, ilosc, 1, "oscieznice", "MARKLOWICKA") 'blacha gorna Basic
        Select Case kierunek
            Case "LEWE"
            Call sciagnijKomponent(23, ilosc, 1, "oscieznice", "MARKLOWICKA") 'blacha dolna lewa Basic/NP
            Case "PRAWE"
            Call sciagnijKomponent(24, ilosc, 1, "oscieznice", "MARKLOWICKA") 'blacha dolna prawa Basic
        End Select

        Call sciagnijKomponent(49, ilosc, 2, "oscieznice", "MARKLOWICKA") 'zaslepka oslony rygla duza
        Call sciagnijKomponent(71, ilosc, 4, "pozostale", "MARKLOWICKA") 'wkrety inox do blachy zaczepowej
        Call sciagnijKomponent(46, ilosc, 3, "oscieznice", "MARKLOWICKA") 'zaslepka otworu na bolec


    ElseIf system = "NORMAL PLUS" Or system = "NORMAL PLUS RC2" Then
        Select Case kierunek
            Case "LEWE"
                Call sciagnijKomponent(147, ilosc, 1, "oscieznice", "MARKLOWICKA") 'listwa zaczepowa Maco lewa
            Case "PRAWE"
                Call sciagnijKomponent(148, ilosc, 1, "oscieznice", "MARKLOWICKA") 'listwa zaczepowa Maco prawa
        End Select

        Call sciagnijKomponent(149, ilosc, 2, "oscieznice", "MARKLOWICKA") 'zaslepka otworÛw listwy zaczepowej
        Call sciagnijKomponent(46, ilosc, 4, "oscieznice", "MARKLOWICKA") 'zaslepka otworu na bolec
        Call sciagnijKomponent(71, ilosc, 13, "pozostale", "MARKLOWICKA") 'wkret do listwy zaczepowej
    End If

    If system = "NORMAL PLUS RC2" Then
Call sciagnijKomponent(33, ilosc, 3, "oscieznice", "MARKLOWICKA") 'blacha oslona kieszen bolca
    End If
    End Function

Function sciagnijProgi(ilosc, kolorProgu)
    Select Case kolorProgu
        Case "INOX"
        Call sciagnijKomponent(40, ilosc, (11 / 10), "oscieznice", "MARKLOWICKA") 'prog inox
        Case "CZARNY"
        Call sciagnijKomponent(41, ilosc, (11 / 10), "oscieznice", "MARKLOWICKA") 'prog czarny
        Case "PATINA"
        Call sciagnijKomponent(42, ilosc, (11 / 10), "oscieznice", "MARKLOWICKA") 'prog patina
    End Select
    End Function

'Funkcja Etap Drugi zajmuje sie weryfikacja i pobraniem pozycji w magazynie skrzydel w zaleznosci od zlecenia TODO

Function etapDrugi(daneZamowienia)

    Dim tloczenie, pochwyt, ilosc, system, kierunek, otwieranie, wizjer As Variant

    pochwyt = daneZamowienia("pochwyt")
    ilosc = daneZamowienia("ilosc")
    system = daneZamowienia("system")
    kierunek = daneZamowienia("kierunek")
    otwieranie = daneZamowienia("otwieranie")
    wizjer = daneZamowienia("wizjer")   ' (wczeúniej nieprzypisany - wizjer nigdy nie schodzi≥ z magazynu)

    If wizjer = "INOX" Then
        Call sciagnijKomponent(5, ilosc, 1, "okucia", "MARKLOWICKA")
    ElseIf wizjer = "CZARNY" Then
        Call sciagnijKomponent(6, ilosc, 1, "okucia", "MARKLOWICKA")
    End If

        Call sciagnijSkrzydlo(daneZamowienia)
        Call sciagnijPochwyt(pochwyt, kierunek, otwieranie, ilosc)
        Call pobierzSzklenieBlache(daneZamowienia)
        Call pobierzOkuciaSkrzydlaZalezneOdSystemu(system, ilosc)
End Function

Function pobierzOkuciaSkrzydlaZalezneOdSystemu(system, ilosc)

        If system = "BASIC" Then
        Call sciagnijKomponent(1, ilosc, 6, "uszczelki", "MARKLOWICKA") 'uszczelka skrzydlo Basic
        Call sciagnijKomponent(38, ilosc, 3, "oscieznice", "MARKLOWICKA") 'zawias gora Basic
        Call sciagnijKomponent(37, ilosc, 3, "oscieznice", "MARKLOWICKA") 'zawias oscieznica

        ElseIf system = "NORMAL" Then
        Call sciagnijKomponent(1, ilosc, 1, "okucia", "MARKLOWICKA") 'zamek trojbolcowy dolny
        Call sciagnijKomponent(2, ilosc, 1, "okucia", "MARKLOWICKA") 'zamek trojbolcowy gorny
        Call sciagnijKomponent(28, ilosc, 4, "pozostale", "MARKLOWICKA") 'wkrety mocujace zamek 3bolcowy
        Call sciagnijKomponent(23, ilosc, 3, "pozostale", "MARKLOWICKA") 'mufa mocujaca bolec antywywazeniowy
        Call sciagnijKomponent(32, ilosc, 3, "pozostale", "MARKLOWICKA") 'bolce antywywazeniowe
        Call sciagnijKomponent(39, ilosc, 4, "oscieznice", "MARKLOWICKA") 'zawias gora PCV
        Call sciagnijKomponent(37, ilosc, 4, "oscieznice", "MARKLOWICKA") 'zawias oscieznica
        Call sciagnijKomponent(2, ilosc, 1, "uszczelki", "MARKLOWICKA") 'uszczelka progowa
        Call sciagnijKomponent(3, ilosc, 6, "uszczelki", "MARKLOWICKA") 'uszczelka skrzydlo z rama PCV

        ElseIf system = "NORMAL PLUS" Then
        Call sciagnijKomponent(3, ilosc, 1, "okucia", "MARKLOWICKA") 'zamek listwowy komplet
        Call sciagnijKomponent(18, ilosc, 12, "pozostale", "MARKLOWICKA") 'wkrety do zamka listwowego
        Call sciagnijKomponent(23, ilosc, 3, "pozostale", "MARKLOWICKA") 'mufa mocujaca bolec antywywazeniowy
        Call sciagnijKomponent(32, ilosc, 3, "pozostale", "MARKLOWICKA") 'bolce antywywazeniowe
        Call sciagnijKomponent(39, ilosc, 4, "oscieznice", "MARKLOWICKA") 'zawias gora PCV
        Call sciagnijKomponent(37, ilosc, 4, "oscieznice", "MARKLOWICKA") 'zawias oscieznica
        Call sciagnijKomponent(2, ilosc, 1, "uszczelki", "MARKLOWICKA") 'uszczelka progowa
        Call sciagnijKomponent(3, ilosc, 6, "uszczelki", "MARKLOWICKA") 'uszczelka skrzydlo z rama PCV

        ElseIf system = "NORMAL PLUS RC2" Then
        Call sciagnijKomponent(3, ilosc, 1, "okucia", "MARKLOWICKA") 'zamek listwowy komplet
        Call sciagnijKomponent(18, ilosc, 12, "pozostale", "MARKLOWICKA") 'wkrety do zamka listwowego
        Call sciagnijKomponent(33, ilosc, 3, "pozostale", "MARKLOWICKA") 'blacha mocujca bolce antywywazeniowe RC2
        Call sciagnijKomponent(17, ilosc, 6, "pozostale", "MARKLOWICKA") 'wkret do blachy mocujacej bolce antywywazeniowe
        Call sciagnijKomponent(32, ilosc, 3, "pozostale", "MARKLOWICKA") 'bolce antywywazeniowe
        Call sciagnijKomponent(39, ilosc, 4, "oscieznice", "MARKLOWICKA") 'zawias gora PCV
        Call sciagnijKomponent(37, ilosc, 4, "oscieznice", "MARKLOWICKA") 'zawias oscieznica
        Call sciagnijKomponent(2, ilosc, 1, "uszczelki", "MARKLOWICKA") 'uszczelka progowa
        Call sciagnijKomponent(3, ilosc, 6, "uszczelki", "MARKLOWICKA") 'uszczelka skrzydlo z rama PCV

        ElseIf system = "DISTING PLUS" Then
        Call sciagnijKomponent(1, ilosc, 6, "uszczelki", "MARKLOWICKA") 'uszczelka skrzydlo Basic
        Call sciagnijKomponent(38, ilosc, 3, "oscieznice", "MARKLOWICKA") 'zawias gora Basic
        Call sciagnijKomponent(37, ilosc, 3, "oscieznice", "MARKLOWICKA") 'zawias oscieznica
        Call sciagnijKomponent(3, ilosc, 1, "okucia", "MARKLOWICKA") 'zamek listwowy komplet
        Call sciagnijKomponent(18, ilosc, 12, "pozostale", "MARKLOWICKA") 'wkrety do zamka listwowego
        Call sciagnijKomponent(6, ilosc, 2, "pozostale", "MARKLOWICKA") 'karton Disting

End If

End Function

Function sprawdzRodzajTloczenia(model, szerokosc, system)

Dim tloczenie As Variant

Dim modele_gladkie As New Collection
Dim modele_gladkie_Array As Variant

Dim modele_T49 As New Collection
Dim modele_T49_Array As Variant

Dim modele_W16 As New Collection
Dim modele_W16_Array As Variant

modele_gladkie_Array = Array("OTELLO 01", "OTELLO 02", "OTELLO 03", "OTELLO 04", "OTELLO 05", "OTELLO 05B", "OTELLO 11", "OTELLO 11B", "OTELLO 12", "OTELLO 12B", "OTELLO 17B", "OTELLO 23", "OTELLO 23B", "OTELLO 31", "OTELLO 31B", "OTELLO 32", _
"OTELLO 32B", "OTELLO 33", "OTELLO 33B", "OTELLO 34", "OTELLO 34B", "OTELLO 35", "OTELLO 35B", "OTELLO 49", "EZIO 11", "EZIO 11B", "EZIO 12", "EZIO 12B", "EZIO 13", "EZIO 13B", "EZIO 31", "EZIO 31B", "EZIO 32", "EZIO 32B", "EZIO 33", "EZIO 33B", "EZIO 34", _
"EZIO 34B", "PARMA 12", "PARMA 12B", "PARMA 13", "PARMA 13B", "OLIVIO GLASS 01", "OLIVIO GLASS 01B", "OLIVIO GLASS 02", "OLIVIO GLASS 03", "TORINO 01", "TORINO 02", "TORINO 02B", "TORINO 11", "TORINO 11B", _
"TORINO 12", "TORINO 12B", "TORINO 13", "TORINO 13B", "TORINO 31", "TORINO 31B", "TORINO 32", "TORINO 32B", "TORINO 33", "TORINO 33B", "TORINO 34", "TORINO 34B", "G-01 PROMO", "G-02 PROMO", "G-03 PROMO", "G-04 PROMO", "G-05 PROMO", "G-06 PROMO", "G-07 PROMO", "G-08 PROMO", "G-09 PROMO", "G-01", "G-02", "G-03", "G-04", "G-05", "G-06", "G-07", "G-08", "G-09")

modele_T49_Array = Array("NICOLO 01", "NICOLO 04", "NICOLO 05", "NICOLO 05B", "NICOLO 11", "NICOLO 12", "NICOLO 12B", "NICOLO 17B", "NICOLO 31", "NICOLO 32", "NICOLO 32B", "NICOLO 33", "NICOLO 33B", "NICOLO 34", "NICOLO 35", "NICOLO 35B", "LIBERTO 11", _
"LIBERTO 12", "LIBERTO 12B", "LIBERTO 13", "LIBERTO 13B", "LIBERTO 31", "LIBERTO 32", "LIBERTO 32B", "LIBERTO 33", "LIBERTO 33B", "LIBERTO 34", "ASTRE 12", "ASTRE 12B", "ASTRE 13", "ASTRE 13B", "VENTO 01", "VENTO 02", "VENTO 02B", "VENTO 11", "VENTO 12", "VENTO 12B", "VENTO 13", "VENTO 13B", "VENTO 31", "VENTO 32", "VENTO 32B", "VENTO 33", "VENTO 33B", "VENTO 34")

modele_W16_Array = Array("FIGARO 02", "FIGARO 03", "FIGARO 04", "FIGARO 04B", "MARIO 01", "MARIO 04", "MARIO 04B", "MARIO 09")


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

Dim system, ilosc, modelDrzwi, szerokosc, tloczenie, kierunek, kolorSkrzydla As Variant

system = daneZamowienia("system")
ilosc = daneZamowienia("ilosc")
modelDrzwi = daneZamowienia("modelDrzwi")
szerokosc = daneZamowienia("szerokosc")
kierunek = daneZamowienia("kierunek")
kolorSkrzydla = daneZamowienia("kolorSkrzydla")

tloczenie = sprawdzRodzajTloczenia(modelDrzwi, szerokosc, system)

If szerokosc = "90N" Then

    szerokosc = "90T"

End If

If system = "BASIC" And szerokosc = "90E" Then
    system = "NORMAL"
End If

If system = "BASIC" Then
Select Case kierunek
    Case "LEWE"
        Select Case szerokosc
            Case "80N"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(1, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(3, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(5, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(7, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(19, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(21, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(23, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(25, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
            Case "90E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(9, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(11, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(13, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(15, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "BIALY"
                                Call sciagnijKomponent(17, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(27, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(29, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(31, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(33, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "W16"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(35, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(37, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(39, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
            Case "100E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(41, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(43, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(45, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
        End Select
    Case "PRAWE"
        Select Case szerokosc
            Case "80N"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(2, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(4, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(6, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(8, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(20, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(22, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(24, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(26, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
            Case "90E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(10, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(12, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(14, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(16, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "BIALY"
                                Call sciagnijKomponent(18, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(28, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(30, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(32, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(34, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            End Select
                    Case "W16"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(36, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(38, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(40, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
            Case "100E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(42, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(44, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(46, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
        End Select
    End Select

    ElseIf system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then

        Select Case kierunek
    Case "LEWE"
        Select Case szerokosc
            Case "80N"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(189, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(191, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(195, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "SONOMA"
                                Call sciagnijKomponent(193, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "SZARY JASNY"
                                Call sciagnijKomponent(203, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "D•B AMBER"
                                Call sciagnijKomponent(205, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH MODERN"
                                Call sciagnijKomponent(207, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
            Case "90E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(181, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(183, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(187, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "SONOMA"
                                Call sciagnijKomponent(185, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "SZARY JASNY"
                                Call sciagnijKomponent(197, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "D•B AMBER"
                                Call sciagnijKomponent(199, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH MODERN"
                                Call sciagnijKomponent(201, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
        End Select
    Case "PRAWE"
        Select Case szerokosc
            Case "80N"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(190, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(192, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(196, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "SONOMA"
                                Call sciagnijKomponent(194, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "SZARY JASNY"
                                Call sciagnijKomponent(204, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "D•B AMBER"
                                Call sciagnijKomponent(206, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH MODERN"
                                Call sciagnijKomponent(208, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
            Case "90E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(182, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(184, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(188, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "SONOMA"
                                Call sciagnijKomponent(186, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "SZARY JASNY"
                                Call sciagnijKomponent(198, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "D•B AMBER"
                                Call sciagnijKomponent(200, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH MODERN"
                                Call sciagnijKomponent(202, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
        End Select
End Select

ElseIf system = "DISTING PLUS" Then

Select Case kierunek
    Case "LEWE"
        Select Case szerokosc
            Case "90E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(47, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(49, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(51, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(59, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(53, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(55, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(57, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(61, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
        End Select
    Case "PRAWE"
        Select Case szerokosc
            Case "90E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(48, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(50, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(52, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(60, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(54, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(56, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(58, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(62, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            End Select
                End Select
        End Select
    End Select
Else
    Select Case szerokosc
            Case "80E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(63, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(64, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(65, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(66, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(141, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(142, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(75, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(76, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(77, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(78, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(145, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(146, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
            Case "90N"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(67, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(68, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(69, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(70, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(143, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(144, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(79, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(80, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(81, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(82, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(147, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(148, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
             Case "90T"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(157, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(158, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(159, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(160, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(162, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(161, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(163, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(164, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(165, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(166, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(168, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(167, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
            Case "100T"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(169, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(170, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(171, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(172, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(174, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(173, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(175, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(176, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(177, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(178, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(180, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(179, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
            Case "90E"
                Select Case tloczenie
                    Case "gladkie"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(71, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(72, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(73, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(74, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(137, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(138, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                    Case "T49"
                        Select Case kolorSkrzydla
                            Case "ANTRACYT"
                                Call sciagnijKomponent(83, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB ZLOTY"
                                Call sciagnijKomponent(84, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ORZECH"
                                Call sciagnijKomponent(85, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "WINCHESTER"
                                Call sciagnijKomponent(86, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "ANTRACYT STRUKTURA"
                                Call sciagnijKomponent(139, ilosc, 1, "skrzydla", "MARKLOWICKA")
                            Case "DAB TURNER"
                                Call sciagnijKomponent(140, ilosc, 1, "skrzydla", "MARKLOWICKA")
                        End Select
                End Select
        End Select
End If
End Function

Function sciagnijPochwyt(pochwyt, kierunek, otwieranie, ilosc)

    If pochwyt = "PROFILE 120 cm INOX" Then

    Call sciagnijKomponent(1, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "PROFILE 170 cm INOX" Then

    Call sciagnijKomponent(2, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "PROFILE 120 cm CZARNY" Then

    Call sciagnijKomponent(3, ilosc, 1, "pochwyty", "MARKLOWICKA")
    
    ElseIf pochwyt = "PROFILE 170 cm CZARNY" Then

    Call sciagnijKomponent(4, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "PROFILE 120 cm PATINA" Then

    Call sciagnijKomponent(5, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "PROFILE 170 cm PATINA" Then

    Call sciagnijKomponent(6, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LINEA 120 cm INOX" Then

    Call sciagnijKomponent(7, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LINEA 120 cm INOX PRZYCISK" Then

    Call sciagnijKomponent(46, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LINEA 160 cm INOX" Then

    Call sciagnijKomponent(8, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LINEA 160 cm INOX PRZYCISK" Then

    Call sciagnijKomponent(47, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LINEA 120 cm CZARNY" Then

    Call sciagnijKomponent(33, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LINEA 120 cm CZARNY PRZYCISK" Then

    Call sciagnijKomponent(48, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LINEA 160 cm CZARNY" Then

    Call sciagnijKomponent(34, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LINEA 160 cm CZARNY PRZYCISK" Then

    Call sciagnijKomponent(49, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "ARCO 120 cm INOX" Then

    Call sciagnijKomponent(9, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "TORRE 120 cm CZARNY" Then

    Call sciagnijKomponent(10, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "TORRE 170 cm CZARNY" Then

    Call sciagnijKomponent(10, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "TORRE 190 cm CZARNY" Then

    Call sciagnijKomponent(10, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "PROFILE 120 cm INOX PRZYCISK" Then

    Call sciagnijKomponent(11, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "PROFILE 170 cm INOX PRZYCISK" Then

    Call sciagnijKomponent(12, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "PROFILE 120 cm CZARNY PRZYCISK" Then

    Call sciagnijKomponent(13, ilosc, 1, "pochwyty", "MARKLOWICKA")
    
    ElseIf pochwyt = "PROFILE 170 cm CZARNY PRZYCISK" Then

    Call sciagnijKomponent(14, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "PROFILE 120 cm PATINA PRZYCISK" Then

    Call sciagnijKomponent(15, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "PROFILE 170 cm PATINA PRZYCISK" Then

    Call sciagnijKomponent(16, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "STILO 170 cm CZARNY" Then

    Call sciagnijKomponent(17, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "STILO 170 cm CZARNY PRZYCISK" Then

    Call sciagnijKomponent(18, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "STILO 170 cm CZARNY LED" Then

    Call sciagnijKomponent(19, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "STILO 170 cm CZARNY PRZYCISK LED" Then

    Call sciagnijKomponent(20, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LUNA CZARNY" Then

    Call sciagnijKomponent(21, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LUNA CZARNY PRZYCISK" Then

    Call sciagnijKomponent(22, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LUNA CZARNY LED" Then

    Call sciagnijKomponent(23, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "LUNA CZARNY PRZYCISK LED" Then

    Call sciagnijKomponent(24, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "VISTO CZARNY" Then

            Call sciagnijKomponent(25, ilosc, 1, "pochwyty", "MARKLOWICKA")

    ElseIf pochwyt = "VISTO CZARNY PRZYCISK" Then

        If otwieranie = "ONZ" Then
            If kierunek = "LEWE" Then
                Call sciagnijKomponent(26, ilosc, 1, "pochwyty", "MARKLOWICKA")
                    Else
                Call sciagnijKomponent(30, ilosc, 1, "pochwyty", "MARKLOWICKA")
            End If
        Else
            If kierunek = "LEWE" Then
                Call sciagnijKomponent(30, ilosc, 1, "pochwyty", "MARKLOWICKA")
                    Else
                Call sciagnijKomponent(26, ilosc, 1, "pochwyty", "MARKLOWICKA")
            End If
        End If

    ElseIf pochwyt = "VISTO CZARNY LED" Then

        If otwieranie = "ONZ" Then
            If kierunek = "LEWE" Then
                Call sciagnijKomponent(27, ilosc, 1, "pochwyty", "MARKLOWICKA")
                Else
                Call sciagnijKomponent(31, ilosc, 1, "pochwyty", "MARKLOWICKA")
            End If
        Else
            If kierunek = "LEWE" Then
                Call sciagnijKomponent(31, ilosc, 1, "pochwyty", "MARKLOWICKA")
                Else
                Call sciagnijKomponent(27, ilosc, 1, "pochwyty", "MARKLOWICKA")
            End If
        End If

    ElseIf pochwyt = "VISTO CZARNY PRZYCISK LED" Then

        If otwieranie = "ONZ" Then
            If kierunek = "LEWE" Then
                Call sciagnijKomponent(28, ilosc, 1, "pochwyty", "MARKLOWICKA")
                Else
                Call sciagnijKomponent(32, ilosc, 1, "pochwyty", "MARKLOWICKA")
            End If
        Else
            If kierunek = "LEWE" Then
                Call sciagnijKomponent(32, ilosc, 1, "pochwyty", "MARKLOWICKA")
                Else
                Call sciagnijKomponent(28, ilosc, 1, "pochwyty", "MARKLOWICKA")
            End If
        End If

    End If

End Function

Function pobierzSzklenieBlache(daneZamowienia)

Dim rodzajBlachy, ilosc, rodzajSzklenia, kolorSkrzydla, wzorDwustronny, system, panelDekoracyjny As Variant
rodzajBlachy = sprawdzRodzajBlachy(daneZamowienia)
rodzajSzklenia = daneZamowienia("rodzajSzklenia")
kolorSkrzydla = daneZamowienia("kolorSkrzydla")
ilosc = daneZamowienia("ilosc")
wzorDwustronny = daneZamowienia("wzorDwustronny")
panelDekoracyjny = daneZamowienia("panelDekoracyjny")

If rodzajSzklenia = "12 LUSTRO" Then
    Call sciagnijKomponent(1, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "12 LUSTRO P4" Then
    Call sciagnijKomponent(35, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "12 SATYNA" Then
    Call sciagnijKomponent(2, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "12 SATYNA-PASKI OTELLO" Then
    Call sciagnijKomponent(3, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "12 SATYNA-PASKI NICOLO" Then
    Call sciagnijKomponent(4, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "12 CZARNY ANTISOL" Then
    Call sciagnijKomponent(5, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "12 PRZEZROCZYSTE" Then
    Call sciagnijKomponent(38, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "5 LUSTRO" Then
    Call sciagnijKomponent(6, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "5 LUSTRO P4" Then
    Call sciagnijKomponent(36, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "5 SATYNA" Then
    Call sciagnijKomponent(7, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "5 SATYNA-PASKI OTELLO" Then
    Call sciagnijKomponent(8, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "5 SATYNA-PASKI NICOLO" Then
    Call sciagnijKomponent(9, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "5 CZARNY ANTISOL" Then
    Call sciagnijKomponent(10, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "5 LOFT 01" Then
    Call sciagnijKomponent(11, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "5 PRZEZROCZYSTE" Then
    Call sciagnijKomponent(39, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "11 LUSTRO" Then
    Call sciagnijKomponent(12, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "11 LUSTRO P4" Then
    Call sciagnijKomponent(37, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "11 SATYNA" Then
    Call sciagnijKomponent(13, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "11 SATYNA-PASKI OTELLO" Then
    Call sciagnijKomponent(14, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "11 SATYNA-PASKI NICOLO" Then
    Call sciagnijKomponent(15, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "11 PRZEZROCZYSTE" Then
    Call sciagnijKomponent(40, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "17 LUSTRO" Then
    Call sciagnijKomponent(16, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "2 LUSTRO" Then
    Call sciagnijKomponent(17, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "4 LUSTRO" Then
    Call sciagnijKomponent(18, ilosc, 1, "szklenie", "MARKLOWICKA")
    Call sciagnijKomponent(19, ilosc, 1, "szklenie", "MARKLOWICKA")
    Call sciagnijKomponent(20, ilosc, 1, "szklenie", "MARKLOWICKA")
    Call sciagnijKomponent(21, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "32 LUSTRO" Then
    Call sciagnijKomponent(22, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "33 LUSTRO" Then
    Call sciagnijKomponent(23, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "23 LUSTRO" Then
    Call sciagnijKomponent(24, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "23 SATYNA" Then
    Call sciagnijKomponent(25, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "23 PRZEZROCZYSTE" Then
    Call sciagnijKomponent(41, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "49 LUSTRO" Then
    Call sciagnijKomponent(26, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "49 SATYNA" Then
    Call sciagnijKomponent(27, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "49 SATYNA-PASKI" Then
    Call sciagnijKomponent(28, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "49 PRZEZROCZYSTE" Then
    Call sciagnijKomponent(42, ilosc, 1, "szklenie", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "OLIVIO 01 LUSTRO ONZ" Then
    Call sciagnijKomponent(29, ilosc, 1, "szklenie", "MARKLOWICKA")
    Call sciagnijKomponent(17, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "OLIVIO 01 LUSTRO ODW" Then
    Call sciagnijKomponent(30, ilosc, 1, "szklenie", "MARKLOWICKA")
    Call sciagnijKomponent(16, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "OLIVIO 02 LUSTRO ONZ" Then
    Call sciagnijKomponent(31, ilosc, 1, "szklenie", "MARKLOWICKA")
    Call sciagnijKomponent(19, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "OLIVIO 02 LUSTRO ODW" Then
    Call sciagnijKomponent(32, ilosc, 1, "szklenie", "MARKLOWICKA")
    Call sciagnijKomponent(18, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "OLIVIO 03 LUSTRO ONZ" Then
    Call sciagnijKomponent(33, ilosc, 1, "szklenie", "MARKLOWICKA")
    Call sciagnijKomponent(19, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "OLIVIO 03 LUSTRO ODW" Then
    Call sciagnijKomponent(34, ilosc, 1, "szklenie", "MARKLOWICKA")
    Call sciagnijKomponent(18, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajSzklenia = "BRAK" Then

End If

If rodzajBlachy = "2" Then
    Call sciagnijKomponent(1, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "3" Then
    Call sciagnijKomponent(2, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "5" Then
    Call sciagnijKomponent(3, ilosc, 2, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(4, ilosc, 2, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(5, ilosc, 2, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(6, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "11" Then
    Call sciagnijKomponent(7, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "14" Then
    Call sciagnijKomponent(8, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "12" Then
    Call sciagnijKomponent(9, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(10, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "16" Then
    Call sciagnijKomponent(11, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(12, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "15" Then
    Call sciagnijKomponent(13, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(14, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "13" Then
    Call sciagnijKomponent(15, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "31" Then
    Call sciagnijKomponent(20, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "32" Then
    Call sciagnijKomponent(21, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(22, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "33" Then
    Call sciagnijKomponent(23, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(24, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "34" Then
    Call sciagnijKomponent(25, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "35" Then
    Call sciagnijKomponent(16, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(17, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "17" Then
    Call sciagnijKomponent(18, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(19, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "1 CZARNA" Then
    Call sciagnijKomponent(26, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(27, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "2 CZARNA" Then
    Call sciagnijKomponent(28, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(29, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "11 CZARNA" Then
    Call sciagnijKomponent(30, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "31 CZARNA" Then
    Call sciagnijKomponent(31, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "32 CZARNA" Then
    Call sciagnijKomponent(32, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(33, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "33 CZARNA" Then
    Call sciagnijKomponent(34, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(35, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "34 CZARNA" Then
    Call sciagnijKomponent(36, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "1 CZARNA PROSZEK" Then
    Call sciagnijKomponent(37, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(38, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "2 CZARNA PROSZEK" Then
    Call sciagnijKomponent(39, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(40, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "11 CZARNA PROSZEK" Then
    Call sciagnijKomponent(41, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "25 CZARNA PROSZEK" Then
    Call sciagnijKomponent(42, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "30 CZARNA PROSZEK" Then
    Call sciagnijKomponent(43, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "31 CZARNA PROSZEK" Then
    Call sciagnijKomponent(44, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "32 CZARNA PROSZEK" Then
    Call sciagnijKomponent(45, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(46, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "33 CZARNA PROSZEK" Then
    Call sciagnijKomponent(47, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(48, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "34 CZARNA PROSZEK" Then
    Call sciagnijKomponent(49, ilosc, 2, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "1 PATINA" Then
    Call sciagnijKomponent(50, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(51, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "2 PATINA" Then
    Call sciagnijKomponent(52, ilosc, 1, "blachy", "MARKLOWICKA")
    Call sciagnijKomponent(53, ilosc, 1, "blachy", "MARKLOWICKA")

    ElseIf rodzajBlachy = "23 PCV" Then 'MARIO 04 i 23B
        If kolorSkrzydla = "ANTRACYT" Then
            Call sciagnijKomponent(54, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(55, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "DAB ZLOTY" Then
            Call sciagnijKomponent(56, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(57, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "ORZECH" Then
            Call sciagnijKomponent(58, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(59, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "WINCHESTER" Then
            Call sciagnijKomponent(72, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(73, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "DAB TURNER" Then
            Call sciagnijKomponent(74, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(75, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "ANTRACYT STRUKTURA" Then
            Call sciagnijKomponent(76, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(77, ilosc, 1, "blachy", "MARKLOWICKA")
        End If

    ElseIf rodzajBlachy = "49 PCV" Then 'MARIO 09
        If kolorSkrzydla = "ANTRACYT" Then
            Call sciagnijKomponent(60, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(61, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "DAB ZLOTY" Then
            Call sciagnijKomponent(62, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(63, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "ORZECH" Then
            Call sciagnijKomponent(64, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(65, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "WINCHESTER" Then
            Call sciagnijKomponent(66, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(67, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "DAB TURNER" Then
            Call sciagnijKomponent(68, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(69, ilosc, 1, "blachy", "MARKLOWICKA")
        ElseIf kolorSkrzydla = "ANTRACYT STRUKTURA" Then
            Call sciagnijKomponent(70, ilosc, 1, "blachy", "MARKLOWICKA")
            Call sciagnijKomponent(71, ilosc, 1, "blachy", "MARKLOWICKA")
        End If

    ElseIf rodzajBlachy = "BRAK" Then

    ElseIf InStr(rodzajBlachy, "TITAN") Then

    If wzorDwustronny = "TAK" Then
        ilosc = ilosc * 2
    End If

    If rodzajBlachy = "G-02 TITAN" Then
        Select Case panelDekoracyjny
            Case "INOX"
                Call sciagnijKomponent(78, ilosc, 1, "blachy", "MARKLOWICKA")
            Case "CZARNY MATOWY"
                Call sciagnijKomponent(79, ilosc, 1, "blachy", "MARKLOWICKA")
            Case "PATINA"
                Call sciagnijKomponent(80, ilosc, 1, "blachy", "MARKLOWICKA")
        End Select

    ElseIf rodzajBlachy = "G-03 TITAN" Then
        Select Case panelDekoracyjny
            Case "INOX"
                Call sciagnijKomponent(78, ilosc, 2, "blachy", "MARKLOWICKA")
            Case "CZARNY MATOWY"
                Call sciagnijKomponent(79, ilosc, 2, "blachy", "MARKLOWICKA")
            Case "PATINA"
                Call sciagnijKomponent(80, ilosc, 2, "blachy", "MARKLOWICKA")
        End Select

    ElseIf rodzajBlachy = "G-04 TITAN" Then
        Select Case panelDekoracyjny
            Case "CZARNY SZCZOTKOWANY"
                Call sciagnijKomponent(82, ilosc, 2, "blachy", "MARKLOWICKA")
                Call sciagnijKomponent(85, ilosc, 1, "blachy", "MARKLOWICKA")
            Case "INOX"
                Call sciagnijKomponent(81, ilosc, 2, "blachy", "MARKLOWICKA")
                Call sciagnijKomponent(84, ilosc, 1, "blachy", "MARKLOWICKA")
            Case "PATINA"
                Call sciagnijKomponent(83, ilosc, 2, "blachy", "MARKLOWICKA")
                Call sciagnijKomponent(86, ilosc, 1, "blachy", "MARKLOWICKA")
        End Select

    ElseIf rodzajBlachy = "G-05 TITAN" Then
        Select Case panelDekoracyjny
            Case "CZARNY MATOWY"
                Call sciagnijKomponent(42, ilosc, 1, "blachy", "MARKLOWICKA")
        End Select

    ElseIf rodzajBlachy = "G-06 TITAN" Then
        Select Case panelDekoracyjny
            Case "INOX"
                Call sciagnijKomponent(78, ilosc, 2, "blachy", "MARKLOWICKA")
            Case "CZARNY MATOWY"
                Call sciagnijKomponent(79, ilosc, 2, "blachy", "MARKLOWICKA")
            Case "PATINA"
                Call sciagnijKomponent(80, ilosc, 2, "blachy", "MARKLOWICKA")
        End Select

    ElseIf rodzajBlachy = "G-07 TITAN" Then
        Select Case panelDekoracyjny
            Case "INOX"
                Call sciagnijKomponent(78, ilosc, 1, "blachy", "MARKLOWICKA")
            Case "CZARNY MATOWY"
                Call sciagnijKomponent(79, ilosc, 1, "blachy", "MARKLOWICKA")
            Case "PATINA"
                Call sciagnijKomponent(80, ilosc, 1, "blachy", "MARKLOWICKA")
        End Select

    ElseIf rodzajBlachy = "G-08 TITAN" Then
        Select Case panelDekoracyjny
            Case "CZARNY SZCZOTKOWANY"
                Call sciagnijKomponent(85, ilosc, 1, "blachy", "MARKLOWICKA")
            Case "INOX"
                Call sciagnijKomponent(84, ilosc, 1, "blachy", "MARKLOWICKA")
            Case "PATINA"
                Call sciagnijKomponent(86, ilosc, 1, "blachy", "MARKLOWICKA")
        End Select

    ElseIf rodzajBlachy = "G-09 TITAN" Then
        Select Case panelDekoracyjny
            Case "INOX"
                Call sciagnijKomponent(78, ilosc, 3, "blachy", "MARKLOWICKA")
            Case "CZARNY MATOWY"
                Call sciagnijKomponent(79, ilosc, 3, "blachy", "MARKLOWICKA")
            Case "PATINA"
                Call sciagnijKomponent(80, ilosc, 3, "blachy", "MARKLOWICKA")
        End Select
    End If
Else

pokazKomunikat "Wprowadz poprawne dane!"
Exit Function

End If

End Function

Function sprawdzRodzajBlachy(daneZamowienia)

Dim model As Variant
Dim mapowanieModeli As Collection
Set mapowanieModeli = New Collection

With mapowanieModeli
    .Add "BRAK", "OTELLO 01"
    .Add "BRAK", "NICOLO 01"
    .Add "BRAK", "MARIO 01"
    .Add "BRAK", "OLIVIO GLASS 01"
    .Add "BRAK", "OLIVIO GLASS 01B"
    .Add "BRAK", "OLIVIO GLASS 02"
    .Add "BRAK", "OLIVIO GLASS 03"
    .Add "BRAK", "G-01 PROMO"
    .Add "BRAK", "G-01"
    .Add "2", "OTELLO 02"
    .Add "2", "FIGARO 02"
    .Add "13", "OTELLO 03"
    .Add "14", "OTELLO 04"
    .Add "14", "NICOLO 04"
    .Add "15", "OTELLO 05"
    .Add "15", "OTELLO 05B"
    .Add "15", "NICOLO 05"
    .Add "15", "NICOLO 05B"
    .Add "11", "NICOLO 11"
    .Add "11", "OTELLO 11"
    .Add "11", "OTELLO 11B"
    .Add "12", "OTELLO 12"
    .Add "12", "OTELLO 12B"
    .Add "12", "NICOLO 12"
    .Add "12", "NICOLO 12B"
    .Add "17", "OTELLO 17B"
    .Add "17", "NICOLO 17B"
    .Add "31", "OTELLO 31"
    .Add "31", "OTELLO 31B"
    .Add "31", "NICOLO 31"
    .Add "32", "OTELLO 32"
    .Add "32", "OTELLO 32B"
    .Add "32", "NICOLO 32"
    .Add "32", "NICOLO 32B"
    .Add "33", "OTELLO 33"
    .Add "33", "OTELLO 33B"
    .Add "33", "NICOLO 33"
    .Add "33", "NICOLO 33B"
    .Add "34", "OTELLO 34"
    .Add "34", "OTELLO 34B"
    .Add "34", "NICOLO 34"
    .Add "35", "OTELLO 35"
    .Add "35", "OTELLO 35B"
    .Add "35", "NICOLO 35"
    .Add "35", "NICOLO 35B"
    .Add "5", "FIGARO 03"
    .Add "3", "FIGARO 04"
    .Add "3", "FIGARO 04B"
    .Add "23 PCV", "MARIO 04"
    .Add "23 PCV", "MARIO 04B"
    .Add "23 PCV", "OTELLO 23"
    .Add "23 PCV", "OTELLO 23B"
    .Add "49 PCV", "MARIO 09"
    .Add "49 PCV", "OTELLO 49"
    .Add "1 PATINA", "ASTRE 12"
    .Add "1 PATINA", "ASTRE 12B"
    .Add "1 PATINA", "PARMA 12"
    .Add "1 PATINA", "PARMA 12B"
    .Add "2 PATINA", "ASTRE 13"
    .Add "2 PATINA", "ASTRE 13B"
    .Add "2 PATINA", "PARMA 13"
    .Add "2 PATINA", "PARMA 13B"
    .Add "11 CZARNA", "EZIO 11"
    .Add "11 CZARNA", "EZIO 11B"
    .Add "11 CZARNA", "LIBERTO 11"
    .Add "1 CZARNA", "EZIO 12"
    .Add "1 CZARNA", "EZIO 12B"
    .Add "1 CZARNA", "LIBERTO 12"
    .Add "1 CZARNA", "LIBERTO 12B"
    .Add "2 CZARNA", "EZIO 13"
    .Add "2 CZARNA", "EZIO 13B"
    .Add "2 CZARNA", "LIBERTO 13"
    .Add "2 CZARNA", "LIBERTO 13B"
    .Add "31 CZARNA", "EZIO 31"
    .Add "31 CZARNA", "EZIO 31B"
    .Add "31 CZARNA", "LIBERTO 31"
    .Add "32 CZARNA", "EZIO 32"
    .Add "32 CZARNA", "EZIO 32B"
    .Add "32 CZARNA", "LIBERTO 32"
    .Add "32 CZARNA", "LIBERTO 32B"
    .Add "33 CZARNA", "EZIO 33"
    .Add "33 CZARNA", "EZIO 33B"
    .Add "33 CZARNA", "LIBERTO 33"
    .Add "33 CZARNA", "LIBERTO 33B"
    .Add "34 CZARNA", "EZIO 34"
    .Add "34 CZARNA", "EZIO 34B"
    .Add "34 CZARNA", "LIBERTO 34"
    .Add "30 CZARNA PROSZEK", "TORINO 01"
    .Add "30 CZARNA PROSZEK", "VENTO 01"
    .Add "25 CZARNA PROSZEK", "TORINO 02"
    .Add "25 CZARNA PROSZEK", "TORINO 02B"
    .Add "25 CZARNA PROSZEK", "VENTO 02"
    .Add "25 CZARNA PROSZEK", "VENTO 02B"
    .Add "11 CZARNA PROSZEK", "TORINO 11"
    .Add "11 CZARNA PROSZEK", "TORINO 11B"
    .Add "11 CZARNA PROSZEK", "VENTO 11"
    .Add "1 CZARNA PROSZEK", "TORINO 12"
    .Add "1 CZARNA PROSZEK", "TORINO 12B"
    .Add "1 CZARNA PROSZEK", "VENTO 12"
    .Add "1 CZARNA PROSZEK", "VENTO 12B"
    .Add "2 CZARNA PROSZEK", "TORINO 13"
    .Add "2 CZARNA PROSZEK", "TORINO 13B"
    .Add "2 CZARNA PROSZEK", "VENTO 13"
    .Add "2 CZARNA PROSZEK", "VENTO 13B"
    .Add "31 CZARNA PROSZEK", "TORINO 31"
    .Add "31 CZARNA PROSZEK", "TORINO 31B"
    .Add "31 CZARNA PROSZEK", "VENTO 31"
    .Add "32 CZARNA PROSZEK", "TORINO 32"
    .Add "32 CZARNA PROSZEK", "TORINO 32B"
    .Add "32 CZARNA PROSZEK", "VENTO 32"
    .Add "32 CZARNA PROSZEK", "VENTO 32B"
    .Add "33 CZARNA PROSZEK", "TORINO 33"
    .Add "33 CZARNA PROSZEK", "TORINO 33B"
    .Add "33 CZARNA PROSZEK", "VENTO 33"
    .Add "33 CZARNA PROSZEK", "VENTO 33B"
    .Add "34 CZARNA PROSZEK", "TORINO 34"
    .Add "34 CZARNA PROSZEK", "TORINO 34B"
    .Add "34 CZARNA PROSZEK", "VENTO 34"
    .Add "G-02 TITAN", "G-02 PROMO"
    .Add "G-03 TITAN", "G-03 PROMO"
    .Add "G-04 TITAN", "G-04 PROMO"
    .Add "G-05 TITAN", "G-05 PROMO"
    .Add "G-06 TITAN", "G-06 PROMO"
    .Add "G-07 TITAN", "G-07 PROMO"
    .Add "G-08 TITAN", "G-08 PROMO"
    .Add "G-09 TITAN", "G-09 PROMO"
    .Add "G-02 TITAN", "G-02"
    .Add "G-03 TITAN", "G-03"
    .Add "G-04 TITAN", "G-04"
    .Add "G-05 TITAN", "G-05"
    .Add "G-06 TITAN", "G-06"
    .Add "G-07 TITAN", "G-07"
    .Add "G-08 TITAN", "G-08"
    .Add "G-09 TITAN", "G-09"
End With

model = daneZamowienia("modelDrzwi")
panelDekoracyjny = daneZamowienia("panelDekoracyjny")


If panelDekoracyjny = "CZARNY SZCZOTKOWANY" Then
    If InStr(model, "VENTO") > 0 Then
        model = Replace(model, "VENTO", "LIBERTO")
    ElseIf InStr(model, "TORINO") > 0 Then
        model = Replace(model, "TORINO", "EZIO")
    End If
End If

    On Error Resume Next ' W przypadku braku klucza, nastpi b_ddd
    sprawdzRodzajBlachy = mapowanieModeli(model)
    If Err.Number <> 0 Then
        sprawdzRodzajBlachy = "Nieznany model"
        Err.Clear
    End If
    On Error GoTo 0 ' Wy_czenie obs_ugi b__d—ww

    Set mapowanieModeli = Nothing


End Function

'Funkcja sprawdzajaca jaka szyba oraz kolor szyby np. czarny antisol nalezy pobrac z magazynu do dodawanego zamowienia. Aby dodac nowa szybe nalezy utworzyc nowa kolekcje i dopisac do niej wszystkie wystepujace modele. Aby dodac nowy model do istniejacej juz szyby dopisz model do tablicy. Wazne aby nazwy generowane w tej funkcji pokrywaly sie z nazwami w funkcji pobierajacej szybe z magazynu function etapCzwarty lub etapDrugi.

Function sprawdzRodzajSzklenia(daneZamowienia)

Dim modelDrzwi, otwieranie, szklenie, system, kolekcja, kolekcjaSzyby As Variant

modelDrzwi = daneZamowienia("modelDrzwi")
szklenie = daneZamowienia("szklenie")
otwieranie = daneZamowienia("otwieranie")
system = daneZamowienia("system")

kolekcja = Left(modelDrzwi, 4)

If kolekcja = "OTEL" Or kolekcja = "EZIO" Or kolekcja = "TORI" Or kolekcja = "PARM" Then

    kolekcjaSzyby = "OTELLO"

    ElseIf kolekcja = "NICO" Or kolekcja = "LIBE" Or kolekcja = "VENT" Or kolekcja = "ASTR" Then

    kolekcjaSzyby = "NICOLO"

End If

Dim modele_brak_szklenia As New Collection
Dim modele_szklenie_2 As New Collection
Dim modele_szklenie_4 As New Collection
Dim modele_szklenie_5 As New Collection
Dim modele_szklenie_11 As New Collection
Dim modele_szklenie_12 As New Collection
Dim modele_szklenie_17 As New Collection
Dim modele_szklenie_23 As New Collection
Dim modele_szklenie_49 As New Collection
Dim modele_szklenie_32 As New Collection
Dim modele_szklenie_33 As New Collection
Dim modele_szklenie_olivio_1 As New Collection
Dim modele_szklenie_olivio_2 As New Collection
Dim modele_szklenie_olivio_3 As New Collection

Dim modele_brak_szklenia_Array, modele_szklenie_2_Array, modele_szklenie_4_Array, modele_szklenie_5_Array, modele_szklenie_11_Array, modele_szklenie_12_Array, modele_szklenie_17_Array, modele_szklenie_23_Array, modele_szklenie_49_Array, modele_szklenie_32_Array, modele_szklenie_33_Array, modele_szklenie_olivio_1_Array, modele_szklenie_olivio_2_Array, modele_szklenie_olivio_3_Array As Variant

modele_brak_szklenia_Array = Array("OTELLO 01", "NICOLO 01", "MARIO 01", "TORINO 01", "TORINO 02", "TORINO 02B", "VENTO 01", "VENTO 02", "VENTO 02B", "G-01 PROMO", "G-02 PROMO", "G-03 PROMO", "G-04 PROMO", "G-05 PROMO", "G-06 PROMO", "G-07 PROMO", "G-08 PROMO", "G-09 PROMO", "G-01", "G-02", "G-03", "G-04", "G-05", "G-06", "G-07", "G-08", "G-09")
Set modele_brak_szklenia = ArrayToCollection(modele_brak_szklenia_Array)

modele_szklenie_2_Array = Array("OTELLO 02", "FIGARO 02")
Set modele_szklenie_2 = ArrayToCollection(modele_szklenie_2_Array)

modele_szklenie_4_Array = Array("FIGARO 03")
Set modele_szklenie_4 = ArrayToCollection(modele_szklenie_4_Array)

modele_szklenie_5_Array = Array("OTELLO 03", "OTELLO 05", "OTELLO 05B", "OTELLO 35", "OTELLO 35B", "NICOLO 05", "NICOLO 05B", "NICOLO 35", "NICOLO 35B", "LIBERTO 13", "LIBERTO 13B", "EZIO 13", "EZIO 13B", "ASTRE 13", "ASTRE 13B", "PARMA 13", "PARMA 13B", "TORINO 13", "TORINO 13B", "VENTO 13", "VENTO 13B")
Set modele_szklenie_5 = ArrayToCollection(modele_szklenie_5_Array)

modele_szklenie_11_Array = Array("OTELLO 11", "OTELLO 11B", "OTELLO 31", "OTELLO 31B", "EZIO 11", "EZIO 11B", "EZIO 31", "EZIO 31B", "TORINO 11", "TORINO 11B", "TORINO 31", "TORINO 31B", "NICOLO 11", "NICOLO 31", "LIBERTO 11", "LIBERTO 31", "VENTO 11", "VENTO 31", "FIGARO 04", "FIGARO 04B")
Set modele_szklenie_11 = ArrayToCollection(modele_szklenie_11_Array)

modele_szklenie_12_Array = Array("OTELLO 04", "OTELLO 12", "OTELLO 12B", "OTELLO 34", "OTELLO 34B", "NICOLO 04", "NICOLO 12", "NICOLO 12B", "NICOLO 34", "LIBERTO 12", "LIBERTO 12B", "LIBERTO 34", "EZIO 12", "EZIO 12B", "EZIO 34", "EZIO 34B", "ASTRE 12", "ASTRE 12B", "PARMA 12", "PARMA 12B", "VENTO 12", "VENTO 12B", "VENTO 34", "TORINO 12", "TORINO 12B", "TORINO 34", "TORINO 34B")
Set modele_szklenie_12 = ArrayToCollection(modele_szklenie_12_Array)

modele_szklenie_17_Array = Array("OTELLO 17B", "NICOLO 17B")
Set modele_szklenie_17 = ArrayToCollection(modele_szklenie_17_Array)

modele_szklenie_23_Array = Array("MARIO 04", "MARIO 04B", "OTELLO 23", "OTELLO 23B")
Set modele_szklenie_23 = ArrayToCollection(modele_szklenie_23_Array)

modele_szklenie_49_Array = Array("MARIO 09", "OTELLO 49")
Set modele_szklenie_49 = ArrayToCollection(modele_szklenie_49_Array)

modele_szklenie_32_Array = Array("OTELLO 32", "OTELLO 32B", "EZIO 32", "EZIO 32B", "NICOLO 32", "NICOLO 32B", "LIBERTO 32", "LIBERTO 32B", "TORINO 32", "TORINO 32B", "VENTO 32", "VENTO 32B")
Set modele_szklenie_32 = ArrayToCollection(modele_szklenie_32_Array)

modele_szklenie_33_Array = Array("OTELLO 33", "OTELLO 33B", "EZIO 33", "EZIO 33B", "NICOLO 33", "NICOLO 33B", "LIBERTO 33", "LIBERTO 33B", "TORINO 33", "TORINO 33B", "VENTO 33", "VENTO 33B")
Set modele_szklenie_33 = ArrayToCollection(modele_szklenie_33_Array)

modele_szklenie_olivio_1_Array = Array("OLIVIO GLASS 01", "OLIVIO GLASS 01B")
Set modele_szklenie_olivio_1 = ArrayToCollection(modele_szklenie_olivio_1_Array)

modele_szklenie_olivio_2_Array = Array("OLIVIO GLASS 02")
Set modele_szklenie_olivio_2 = ArrayToCollection(modele_szklenie_olivio_2_Array)

modele_szklenie_olivio_3_Array = Array("OLIVIO GLASS 03")
Set modele_szklenie_olivio_3 = ArrayToCollection(modele_szklenie_olivio_3_Array)

    If IsInCollection(modele_brak_szklenia, modelDrzwi) Then
    sprawdzRodzajSzklenia = "BRAK"
    ElseIf IsInCollection(modele_szklenie_2, modelDrzwi) Then
    sprawdzRodzajSzklenia = "2 " & szklenie
    ElseIf IsInCollection(modele_szklenie_4, modelDrzwi) Then
    sprawdzRodzajSzklenia = "4 " & szklenie
    ElseIf IsInCollection(modele_szklenie_5, modelDrzwi) Then
        If system = "NORMAL PLUS RC2" Then
        sprawdzRodzajSzklenia = "5 " & szklenie & " P4"
        ElseIf szklenie = "SATYNA-PASKI" Then
        sprawdzRodzajSzklenia = "5 " & szklenie & " " & kolekcjaSzyby
        Else
        sprawdzRodzajSzklenia = "5 " & szklenie
        End If
    ElseIf IsInCollection(modele_szklenie_11, modelDrzwi) Then
    If system = "NORMAL PLUS RC2" Then
        sprawdzRodzajSzklenia = "11 " & szklenie & " P4"
        ElseIf szklenie = "SATYNA-PASKI" Then
        sprawdzRodzajSzklenia = "11 " & szklenie & " " & kolekcjaSzyby
        Else
        sprawdzRodzajSzklenia = "11 " & szklenie
        End If
    ElseIf IsInCollection(modele_szklenie_12, modelDrzwi) Then
    If system = "NORMAL PLUS RC2" Then
        sprawdzRodzajSzklenia = "12 " & szklenie & " P4"
        ElseIf szklenie = "SATYNA-PASKI" Then
        sprawdzRodzajSzklenia = "12 " & szklenie & " " & kolekcjaSzyby
        Else
        sprawdzRodzajSzklenia = "12 " & szklenie
        End If
    ElseIf IsInCollection(modele_szklenie_17, modelDrzwi) Then
    sprawdzRodzajSzklenia = "17 " & szklenie
    ElseIf IsInCollection(modele_szklenie_23, modelDrzwi) Then
    sprawdzRodzajSzklenia = "23 " & szklenie
    ElseIf IsInCollection(modele_szklenie_49, modelDrzwi) Then
    sprawdzRodzajSzklenia = "49 " & szklenie
    ElseIf IsInCollection(modele_szklenie_32, modelDrzwi) Then
    sprawdzRodzajSzklenia = "32 " & szklenie
    ElseIf IsInCollection(modele_szklenie_33, modelDrzwi) Then
    sprawdzRodzajSzklenia = "33 " & szklenie
    ElseIf IsInCollection(modele_szklenie_olivio_1, modelDrzwi) Then
    sprawdzRodzajSzklenia = "OLIVIO 01 " & szklenie & " " & otwieranie
    ElseIf IsInCollection(modele_szklenie_olivio_2, modelDrzwi) Then
    sprawdzRodzajSzklenia = "OLIVIO 02 " & szklenie & " " & otwieranie
    ElseIf IsInCollection(modele_szklenie_olivio_3, modelDrzwi) Then
    sprawdzRodzajSzklenia = "OLIVIO 03 " & szklenie & " " & otwieranie
    End If

End Function

Function formatujWymiar(szerokosc, wysokosc, obnizkaSzerokosc, obnizkaWysokosc)

If szerokosc > 1 And wysokosc > 1 Then
    formatujWymiar = szerokosc - obnizkaSzerokosc & " mm" & " x " & wysokosc - obnizkaWysokosc & " mm"
Else
    formatujWymiar = "NIE"
End If

End Function

Function dodajZamowienieDoArkusza(daneZamowienia, typZamowienia, kto)

Call otworzZamowieniaSTA
Call usunFiltry

Dim data As Date
Dim arkuszZamowien As Worksheet
Dim arkuszNaswietli As Worksheet
Dim nowyRzad As ListRow
Dim nowyRzadSzklenieNaswietla As ListRow
Dim wierszeTabeli As ListObjects

Dim wymiarNaswietlaGornego, wymiarSzybyNaswietlaGornego As Variant
Dim wymiarDostawkiBocznejA, wymiarSzybyDostawkiBocznejA, wymiarDostawkiBocznejB, wymiarSzybyDostawkiBocznejB As Variant
Dim calkowityWymiarPoszerzenia As Variant

Dim nazwaFirmy, dzienProdukcji, ilosc, system, modelDrzwi, kolorSkrzydla, kolorOscieznicy, kolorProgu, szerokosc, kierunek, otwieranie, wysokosc, szklenie, okucia, pochwyt, elektrozaczep, wizjer, szerokoscNaswietlaGornego, wysokoscNaswietlaGornego, szklenieNaswietlaGornego, szerokoscDostawkiBocznejA, szerokoscDostawkiBocznejB, wysokoscDostawkiBocznej, szklenieDostawkiBocznej, dostawkaBoczna, szkloDostawkiBocznej, uwagi, numerZamowienia, numerZlecenia, wartoscKonfigurator, naswietleDostawka, rodzajOkuc, recordId, panelDekoracyjny, numerWArkuszuSTA, wzorDwustronny, wzor As Variant

If kto <> "BOT" Then

wartoscKonfigurator = Application.InputBox("Jezeli zamowienie z konfiguratora, podaj WARTOSC NETTO")
If VarType(wartoscKonfigurator) = vbBoolean Then wartoscKonfigurator = "" ' Anuluj = brak wartoúci

Else

wartoscKonfigurator = daneZamowienia("wartoscKonfigurator")

End If

nazwaFirmy = daneZamowienia("nazwaFirmy")
dzienProdukcji = daneZamowienia("dzienProdukcji")
system = daneZamowienia("system")
modelDrzwi = daneZamowienia("modelDrzwi")
kolorSkrzydla = daneZamowienia("kolorSkrzydla")
kolorOscieznicy = daneZamowienia("kolorOscieznicy")
rodzajProgu = daneZamowienia("rodzajProgu")
kolorProgu = daneZamowienia("kolorProgu")
szerokosc = daneZamowienia("szerokosc")
kierunek = daneZamowienia("kierunek")
wysokosc = daneZamowienia("wysokosc")
otwieranie = daneZamowienia("otwieranie")
szklenie = daneZamowienia("szklenie")
panelDekoracyjny = daneZamowienia("panelDekoracyjny")
szerokoscNaswietlaGornego = daneZamowienia("szerokoscNaswietlaGornego")
wysokoscNaswietlaGornego = daneZamowienia("wysokoscNaswietlaGornego")
szklenieNaswietlaGornego = daneZamowienia("szklenieNaswietlaGornego")
szerokoscDostawkiBocznejA = daneZamowienia("szerokoscDostawkiBocznejA")
szerokoscDostawkiBocznejB = daneZamowienia("szerokoscDostawkiBocznejB")
wysokoscDostawkiBocznej = daneZamowienia("wysokoscDostawkiBocznej")
szklenieDostawkiBocznej = daneZamowienia("szklenieDostawkiBocznej")
wymiarPoszerzenia = daneZamowienia("wymiarPoszerzenia")
wizjer = daneZamowienia("wizjer")
okucia = daneZamowienia("okucia")
pochwyt = daneZamowienia("pochwyt")
elektrozaczep = daneZamowienia("elektrozaczep")
ilosc = daneZamowienia("ilosc")
uwagi = daneZamowienia("uwagi")
numerZamowienia = daneZamowienia("numerZamowienia")
recordId = daneZamowienia("recordId")
wzorDwustronny = daneZamowienia("wzorDwustronny")

rodzajOkuc = sprawdzRodzajOkuc(okucia)

If wzorDwustronny = "NIE" Then
        wzor = "JEDNOSTRONNY"
    Else
        wzor = "DWUSTRONNY"
End If

If wizjer = "" Or wizjer = False Then
wizjer = "NIE"
End If

If pochwyt = "" Or pochwyt = False Then
pochwyt = "NIE"
End If

If elektrozaczep = "" Or elektrozaczep = False Then
elektrozaczep = "NIE"
End If

If szklenie = "" Or szklenie = False Then
szklenie = "BRAK"
End If

If wysokoscNaswietlaGornego < 1 And szerokoscDostawkiBocznejA < 1 And szerokoscDostawkiBocznejB < 1 Then

dostawkaNaswietle = "-"

End If

If wysokoscNaswietlaGornego > 1 Then
    wymiarNaswietlaGornego = formatujWymiar(szerokoscNaswietlaGornego, wysokoscNaswietlaGornego, 0, 0)
    wymiarSzybyNaswietlaGornego = formatujWymiar(szerokoscNaswietlaGornego, wysokoscNaswietlaGornego, 95, 95)

    Else
    wymiarNaswietlaGornego = "NIE"
    szklenieNaswietlaGornego = "NIE"
    wymiarSzybyNaswietlaGornego = "NIE"
End If

If szerokoscDostawkiBocznejA > 1 Then
    wymiarDostawkiBocznejA = formatujWymiar(szerokoscDostawkiBocznejA, wysokoscDostawkiBocznej, 0, 0)
    wymiarSzybyDostawkiBocznejA = formatujWymiar(szerokoscDostawkiBocznejA, wysokoscDostawkiBocznej, 95, 115)

    Else

    wymiarDostawkiBocznejA = "NIE"
    wymiarSzybyDostawkiBocznejA = "NIE"
End If

If szerokoscDostawkiBocznejB > 1 Then
    wymiarDostawkiBocznejB = formatujWymiar(szerokoscDostawkiBocznejB, wysokoscDostawkiBocznej, 0, 0)
    wymiarSzybyDostawkiBocznejB = formatujWymiar(szerokoscDostawkiBocznejB, wysokoscDostawkiBocznej, 95, 115)

    Else

    wymiarDostawkiBocznejB = "NIE"
    wymiarSzybyDostawkiBocznejB = "NIE"
End If

If wymiarDostawkiBocznejA = "NIE" And wymiarDostawkiBocznejB = "NIE" Then

    dostawkaBoczna = "NIE"
    szkloDostawkiBocznej = "NIE"
    szklenieDostawkiBocznej = "NIE"

    Else

    dostawkaBoczna = wymiarDostawkiBocznejA & " / " & wymiarDostawkiBocznejB
    szkloDostawkiBocznej = wymiarSzybyDostawkiBocznejA & " / " & wymiarSzybyDostawkiBocznejB

End If


If wymiarPoszerzenia > 1 Then
    calkowityWymiarPoszerzenia = wymiarPoszerzenia & " mm"
Else
    calkowityWymiarPoszerzenia = "NIE"
End If

data = Date

Call odblokujZamowienia

Select Case typZamowienia
Case "PA"

If system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then

Worksheets("Zamowienia Profil TITAN").Activate

Set arkuszZamowien = Worksheets("Zamowienia Profil TITAN")
    Range("A2").Activate
    numerZlecenia = ActiveCell + 1
Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_profil_titan").ListRows.Add(1)

numerWArkuszuSTA = "PA " & numerZlecenia

Else

Worksheets("Zamowienia Profil").Activate

Set arkuszZamowien = Worksheets("Zamowienia Profil")
    Range("A2").Activate
    numerZlecenia = ActiveCell + 1
Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_profil").ListRows.Add(1)

End If

Case "CA"

If system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then

Worksheets("Zamowienia Center TITAN").Activate

Set arkuszZamowien = Worksheets("Zamowienia Center TITAN")
    Range("A2").Activate
    numerZlecenia = ActiveCell + 1
Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_center_titan").ListRows.Add(1)

numerWArkuszuSTA = "CA " & numerZlecenia

Else

Worksheets("Zamowienia Center").Activate

Set arkuszZamowien = Worksheets("Zamowienia Center")
    Range("A2").Activate
    numerZlecenia = ActiveCell + 1
Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_center").ListRows.Add(1)

End If

Case "WZ"

If system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then

Worksheets("Zamowienia WZ TITAN").Activate

Set arkuszZamowien = Worksheets("Zamowienia WZ TITAN")
    Range("A2").Activate
    numerZlecenia = ActiveCell + 1
Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_wz_titan").ListRows.Add(1)

numerWArkuszuSTA = "WZ " & numerZlecenia

Else

Worksheets("Zamowienia WZ").Activate

Set arkuszZamowien = Worksheets("Zamowienia WZ")
    Range("A2").Activate
    numerZlecenia = ActiveCell + 1
Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_wz").ListRows.Add(1)

End If

Case "Reklamacja"

End Select

If system <> "CORE" And system <> "GUARD RC2" And system <> "GUARD RC3" Then

With nowyRzad
.Range(1) = numerZlecenia
.Range(2) = nazwaFirmy
.Range(3) = data
.Range(4) = dzienProdukcji
.Range(5) = ilosc
.Range(7) = system
.Range(8) = modelDrzwi
.Range(9) = kolorSkrzydla
.Range(10) = kolorOscieznicy
.Range(11) = kolorProgu
.Range(12) = szerokosc
.Range(13) = kierunek
.Range(14) = otwieranie
.Range(15) = wysokosc
.Range(16) = szklenie
.Range(17) = panelDekoracyjny
.Range(18) = rodzajOkuc
.Range(19) = pochwyt
.Range(20) = elektrozaczep
.Range(21) = wizjer
.Range(22) = wymiarNaswietlaGornego
.Range(23) = szklenieNaswietlaGornego
.Range(24) = dostawkaBoczna
.Range(25) = szklenieDostawkiBocznej
.Range(26) = calkowityWymiarPoszerzenia
.Range(29) = dostawkaNaswietle
.Range(34) = "-"
.Range(35) = uwagi
.Range(36) = numerZamowienia
.Range(38) = UCase(kto)
.Range(39) = wartoscKonfigurator
.Range(41) = recordId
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
.Range(9) = wzor
.Range(10) = kolorSkrzydla
.Range(11) = kolorOscieznicy
.Range(12) = kolorProgu
.Range(13) = szerokosc
.Range(14) = kierunek
.Range(15) = otwieranie
.Range(16) = wysokosc
.Range(17) = szklenie
.Range(18) = panelDekoracyjny
.Range(19) = rodzajOkuc
.Range(20) = pochwyt
.Range(21) = elektrozaczep
.Range(22) = wizjer
.Range(27) = uwagi
.Range(28) = numerZamowienia
.Range(30) = UCase(kto)
.Range(31) = wartoscKonfigurator
.Range(33) = recordId
End With

End If

arkuszZamowien.Range("Z2:AF1048576").Locked = False

If system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then

    Call otworzZamowieniaST

    Call odblokujZamowienia

    Call usunFiltry

    Select Case typZamowienia

    Case "PA"

    Worksheets("Zamowienia Profil TITAN").Activate

    Range("A2").Activate
    numerZlecenia = ActiveCell + 1

    Set arkuszZamowien = Worksheets("Zamowienia Profil TITAN")
    Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_profil_titan").ListRows.Add(1)

    Case "CA"

    Worksheets("Zamowienia Center TITAN").Activate

    Range("A2").Activate
    numerZlecenia = ActiveCell + 1

    Set arkuszZamowien = Worksheets("Zamowienia Center TITAN")
    Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_center_titan").ListRows.Add(1)

    Case "WZ"

    Worksheets("Zamowienia WZ TITAN").Activate

    Range("A2").Activate
    numerZlecenia = ActiveCell + 1

    Set arkuszZamowien = Worksheets("Zamowienia WZ TITAN")
    Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_wz_titan").ListRows.Add(1)

    End Select

    With nowyRzad
    .Range(1) = numerZlecenia
    .Range(2) = nazwaFirmy
    .Range(3) = data
    .Range(4) = dzienProdukcji
    .Range(5) = ilosc
    .Range(7) = system
    .Range(8) = modelDrzwi
    .Range(9) = wzor
    .Range(10) = kolorSkrzydla
    .Range(11) = kolorOscieznicy
    .Range(12) = kolorProgu
    .Range(13) = szerokosc
    .Range(14) = kierunek
    .Range(15) = otwieranie
    .Range(16) = wysokosc
    .Range(17) = szklenie
    .Range(18) = panelDekoracyjny
    .Range(19) = rodzajOkuc
    .Range(20) = pochwyt
    .Range(21) = elektrozaczep
    .Range(22) = wizjer
    .Range(28) = numerWArkuszuSTA
    .Range(29) = uwagi
    .Range(30) = numerZamowienia
    .Range(32) = UCase(kto)
    .Range(33) = wartoscKonfigurator
    .Range(35) = recordId
    End With

    Call zablokujZamowienia

    Call zamknijPlik   ' 05.12: przy odbiorze nie zamyka pliku ST otwartego przez pracownika

Call otworzZamowieniaSTA

End If


If wysokoscNaswietlaGornego > 1 Or szerokoscDostawkiBocznejA > 1 Or szerokoscDostawkiBocznejB > 1 Then

Worksheets("Naswietla").Activate

Set arkuszNaswietli = Worksheets("Naswietla")
Set nowyRzadSzklenieNaswietla = arkuszNaswietli.ListObjects("Tabela16").ListRows.Add(1)

With nowyRzadSzklenieNaswietla
.Range(1) = numerZlecenia
.Range(2) = nazwaFirmy
.Range(3) = data
.Range(4) = ilosc
.Range(5) = system
.Range(6) = modelDrzwi
.Range(7) = kolorSkrzydla
.Range(8) = kolorOscieznicy
.Range(9) = szerokosc
.Range(10) = kierunek
.Range(11) = otwieranie
.Range(12) = wysokosc
.Range(13) = szklenie
.Range(14) = szklenieNaswietlaGornego
.Range(15) = wymiarNaswietlaGornego
.Range(16) = wymiarSzybyNaswietlaGornego
.Range(17) = szklenieDostawkiBocznej
.Range(18) = dostawkaBoczna
.Range(19) = szkloDostawkiBocznej
End With

End If


Call wyslijWebhookNoweZamowienie(numerZlecenia, daneZamowienia, typZamowienia)


Call zablokujZamowienia

If kto = "BOT" And trybOdbioru Then
    ' 05.12: odbiÛr z programu - plik zostaje otwarty (zapisuje go OdbiorProgram)
    odbiorNumer = numerZlecenia
    Call wyslijNumerZleceniaDoAirtable(numerZlecenia, typZamowienia, recordId)
    ThisWorkbook.Activate

ElseIf kto = "BOT" Then

    Call wyslijNumerZleceniaDoAirtable(numerZlecenia, typZamowienia, recordId)
    ActiveWorkbook.Close SaveChanges:=True

Else

    Worksheets("Dodawanie zamowienia").Activate
    Call clearForm
    pokazKomunikat "Pomyslnie dodano zamowienie!"

End If

End Function

Function clearForm()

Dim akceptacja As Variant

akceptacja = MsgBox("Wyczyscic formularz?", vbQuestion + vbYesNo + vbDefaultButton2)

If akceptacja = vbNo Then
    Exit Function
End If


'MR
ActiveSheet.Range("Q12") = ""
ActiveSheet.Range("Q20") = ""
ActiveSheet.Range("Q24") = ""
ActiveSheet.Range("Q28") = ""
ActiveSheet.Range("Q32") = ""
ActiveSheet.Range("Q36") = ""
ActiveSheet.Range("Q40") = ""
ActiveSheet.Range("Q44") = ""
ActiveSheet.Range("Q48") = ""
ActiveSheet.Range("Q52") = ""
ActiveSheet.Range("Q56") = ""
ActiveSheet.Range("Q60") = ""
ActiveSheet.Range("Q64") = ""
ActiveSheet.Range("O68") = ""
ActiveSheet.Range("Q68") = ""
ActiveSheet.Range("S69") = ""
ActiveSheet.Range("T69") = ""
ActiveSheet.Range("U68") = ""
ActiveSheet.Range("O72") = ""
ActiveSheet.Range("S72") = ""
ActiveSheet.Range("Q76") = ""
ActiveSheet.Range("Q80") = ""
ActiveSheet.Range("Q84") = ""
ActiveSheet.Range("Q88") = ""
ActiveSheet.Range("Q92") = ""
ActiveSheet.Range("Q96") = ""
ActiveSheet.Range("Q104") = ""
ActiveSheet.Range("Q108") = ""
ActiveSheet.Range("Q105") = ""
ActiveSheet.Range("Q112") = ""

'KR
ActiveSheet.Range("AB12") = ""
ActiveSheet.Range("AB20") = ""
ActiveSheet.Range("AB24") = ""
ActiveSheet.Range("AB28") = ""
ActiveSheet.Range("AB32") = ""
ActiveSheet.Range("AB36") = ""
ActiveSheet.Range("AB40") = ""
ActiveSheet.Range("AB44") = ""
ActiveSheet.Range("AB48") = ""
ActiveSheet.Range("AB52") = ""
ActiveSheet.Range("AB56") = ""
ActiveSheet.Range("AB60") = ""
ActiveSheet.Range("AB64") = ""
ActiveSheet.Range("Z68") = ""
ActiveSheet.Range("AB68") = ""
ActiveSheet.Range("AD69") = ""
ActiveSheet.Range("AE69") = ""
ActiveSheet.Range("AF68") = ""
ActiveSheet.Range("Z72") = ""
ActiveSheet.Range("AD72") = ""
ActiveSheet.Range("AB76") = ""
ActiveSheet.Range("AB80") = ""
ActiveSheet.Range("AB84") = ""
ActiveSheet.Range("AB88") = ""
ActiveSheet.Range("AB92") = ""
ActiveSheet.Range("AB96") = ""
ActiveSheet.Range("AB104") = ""
ActiveSheet.Range("AB108") = ""
ActiveSheet.Range("AB112") = ""

'WZ
ActiveSheet.Range("AM12") = ""
ActiveSheet.Range("AM20") = ""
ActiveSheet.Range("AM24") = ""
ActiveSheet.Range("AM28") = ""
ActiveSheet.Range("AM32") = ""
ActiveSheet.Range("AM36") = ""
ActiveSheet.Range("AM40") = ""
ActiveSheet.Range("AM44") = ""
ActiveSheet.Range("AM48") = ""
ActiveSheet.Range("AM52") = ""
ActiveSheet.Range("AM56") = ""
ActiveSheet.Range("AM60") = ""
ActiveSheet.Range("AM64") = ""
ActiveSheet.Range("AK68") = ""
ActiveSheet.Range("AM68") = ""
ActiveSheet.Range("AO69") = ""
ActiveSheet.Range("AP69") = ""
ActiveSheet.Range("AQ68") = ""
ActiveSheet.Range("AK72") = ""
ActiveSheet.Range("AO72") = ""
ActiveSheet.Range("AM76") = ""
ActiveSheet.Range("AM80") = ""
ActiveSheet.Range("AM84") = ""
ActiveSheet.Range("AM88") = ""
ActiveSheet.Range("AM92") = ""
ActiveSheet.Range("AM96") = ""
ActiveSheet.Range("AM104") = ""
ActiveSheet.Range("AM108") = ""
ActiveSheet.Range("AM112") = ""

ActiveSheet.Range("AX12") = ""
ActiveSheet.Range("AX16") = ""
ActiveSheet.Range("AX20") = ""
ActiveSheet.Range("AX84") = ""
ActiveSheet.Range("AX96") = ""

End Function

' Czyúci filtry w arkuszach zamÛwieÒ AKTYWNEGO skoroszytu (STA albo ST przy zamÛwieniach TITAN).
' Brakujπcy arkusz albo tabela bez filtra nie przerywa makra.
Function usunFiltry()

Dim nazwa As Variant
On Error Resume Next
For Each nazwa In Array("Zamowienia Profil", "Zamowienia Center", "Zamowienia WZ", "Zamowienia Profil TITAN", "Zamowienia Center TITAN", "Zamowienia WZ TITAN", "Reklamacje")
    Call wyczyscFiltryArkusza(Worksheets(nazwa))
Next nazwa
On Error GoTo 0

End Function

Function usunFiltryMagazynu()

Dim nazwa As Variant
On Error Resume Next
For Each nazwa In Array("oscieznice", "skrzydla", "szklenie", "blachy", "uszczelki", "okucia", "pochwyty", "klamki", "pozostale", "wkladki")
    Call wyczyscFiltryArkusza(Worksheets("Zapas magazynowy " & nazwa))
Next nazwa
On Error GoTo 0

End Function

Function usunFiltryHistorii()

Dim nazwa As Variant
On Error Resume Next
For Each nazwa In Array("oscieznice", "skrzydla", "szklenie", "blachy", "uszczelki", "okucia", "pochwyty", "klamki", "pozostale", "wkladki")
    Call wyczyscFiltryArkusza(Worksheets(nazwa))
Next nazwa
On Error GoTo 0

End Function

' Blokuje historiÍ zuøycia i magazyn. Na koÒcu aktywny jest skoroszyt magazynu
' (procesujReklamacje zamyka potem ActiveWorkbook - to musi byÊ magazyn).
Public Sub zablokujMagazyn()

Call zablokujHistorieMagazyn

Call otworzMagazynCentralny

Dim nazwa As Variant
For Each nazwa In Array("oscieznice", "skrzydla", "szklenie", "blachy", "uszczelki", "okucia", "pochwyty", "pozostale")
    Sheets("Zapas magazynowy " & nazwa).Protect Password:="", AllowFiltering:=True
Next nazwa

End Sub

' Odblokowuje magazyn i historiÍ zuøycia oraz czyúci w nich filtry - RAZ na ca≥e zamÛwienie
Public Sub odblokujMagazyn()

Call otworzMagazynCentralny

Dim nazwa As Variant
For Each nazwa In Array("oscieznice", "skrzydla", "szklenie", "blachy", "uszczelki", "okucia", "pochwyty", "pozostale")
    Sheets("Zapas magazynowy " & nazwa).Unprotect Password:=""
Next nazwa

Call usunFiltryMagazynu

Call odblokujHistorieMagazyn
Call usunFiltryHistorii

End Sub

Public Sub zablokujZamowienia()

With Sheets("Zamowienia Profil")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zamowienia Center")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zamowienia WZ")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zamowienia Profil TITAN")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zamowienia Center TITAN")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zamowienia WZ TITAN")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Naswietla")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Reklamacje")
.Protect Password:="", AllowFiltering:=True
End With

End Sub

Public Sub odblokujZamowienia()


Sheets("Zamowienia Profil").Unprotect Password:=""
Sheets("Zamowienia Center").Unprotect Password:=""
Sheets("Zamowienia WZ").Unprotect Password:=""
Sheets("Zamowienia Profil TITAN").Unprotect Password:=""
Sheets("Zamowienia Center TITAN").Unprotect Password:=""
Sheets("Zamowienia WZ TITAN").Unprotect Password:=""
Sheets("Naswietla").Unprotect Password:=""
Sheets("Reklamacje").Unprotect Password:=""

End Sub

' Odblokowanie/zablokowanie magazynu robiπ procesujZamowienie i procesujReklamacje RAZ na ca≥e zamÛwienie
' (wczeúniej dzia≥o siÍ to przy kaødej pozycji - kilkadziesiπt razy na zamÛwienie).
Public Sub sciagnijKomponent(idKomponentu, ilosc, iloscNaKomplet, magazyn, typMagazynu)

Dim komorka As Range
Dim ws As Worksheet

Call otworzMagazynCentralny

On Error Resume Next
Set ws = ActiveWorkbook.Worksheets("Zapas magazynowy " & magazyn)
On Error GoTo 0

If ws Is Nothing Then
    Call dodajProblemPobrania("ID " & idKomponentu & " (" & magazyn & ") - brak arkusza 'Zapas magazynowy " & magazyn & "'")
    Exit Sub
End If

Set komorka = ws.Range("M4:M5000").Find(idKomponentu, LookIn:=xlValues, LookAt:=xlWhole, MatchCase:=True)

If komorka Is Nothing Then
    ' Wczeúniej tu makro siÍ wywala≥o (Object variable not set) w po≥owie zamÛwienia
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
    Call dodajProblemPobrania("ID " & idKomponentu & " (" & magazyn & ") - nieznany magazyn " & typMagazynu)
    Exit Sub
End If

With ws.Cells(komorka.Row, adresMagazynu)
    .Value = .Value - sumarycznaIlosc
End With

Call stworzHistorieZuzycia(magazyn, idKomponentu, sumarycznaIlosc)

End Sub

Sub dodajReklamacjeBtn()

Dim typZamowienia, nrZlecenia, coReklamowane, ilosc, powodReklamacji As Variant
Dim daneReklamacji As Collection

typZamowienia = ActiveSheet.Range("AX12")
nrZlecenia = ActiveSheet.Range("AX16")
coReklamowane = ActiveSheet.Range("AX20")
ilosc = ActiveSheet.Range("AX28")
powodReklamacji = ActiveSheet.Range("AX40")

trybBot = False

If Trim(CStr(nrZlecenia)) = "" Or Trim(CStr(coReklamowane)) = "" Or Not IsNumeric(ilosc) Then
    pokazKomunikat "Prosze uzupelnic typ, numer zlecenia, co reklamowane i ilosc!", vbExclamation
    Exit Sub
End If

Set daneReklamacji = pobierzDaneZamowieniaDoReklamacji(nrZlecenia, typZamowienia, ilosc)

If daneReklamacji Is Nothing Then
    pokazKomunikat "Nie znaleziono zlecenia nr " & nrZlecenia & " (typ: " & typZamowienia & ")." & vbCrLf & _
                   "Sprawdz numer i typ zamowienia (obslugiwane: CENTER, PROFIL, WZ).", vbExclamation
    Exit Sub
End If

daneReklamacji.Add powodReklamacji, "powodReklamacji"
daneReklamacji.Add ilosc, "ilosc"
daneReklamacji.Add coReklamowane, "coReklamowane"

Call usunFiltry

Call procesujReklamacje(daneReklamacji)

End Sub

' Zwraca dane zlecenia albo Nothing, gdy nie znaleziono (wczeúniej makro siÍ wtedy wywala≥o)
Function pobierzDaneZamowieniaDoReklamacji(numerZlecenia, typZamowienia, ilosc) As Object
    Set pobierzDaneZamowieniaDoReklamacji = Nothing
    Dim ws As Worksheet
    Dim system, wzorDwustronny As Variant

    Select Case typZamowienia
        Case "CENTER", "CA", "KR"
            Set ws = ThisWorkbook.Sheets("Zamowienia Center")
        Case "PROFIL", "PA", "MR"
            Set ws = ThisWorkbook.Sheets("Zamowienia Profil")
        Case "WZ"
            Set ws = ThisWorkbook.Sheets("Zamowienia WZ")
        Case Else
            Exit Function
    End Select

    Dim ostatniWiersz As Long
    ostatniWiersz = ws.Cells(ws.Rows.Count, 1).End(xlUp).Row

    Dim i As Long, znaleziony As Boolean
    For i = 2 To ostatniWiersz
        ' PorÛwnanie tekstowe (liczba = tekst), komÛrki z b≥Ídem (#N/D) pomijane
        znaleziony = False
        If Not IsError(ws.Cells(i, 1).Value) Then
            znaleziony = (Trim(CStr(ws.Cells(i, 1).Value)) = Trim(CStr(numerZlecenia)))
        End If
        If znaleziony Then
            Set pobierzDaneZamowieniaDoReklamacji = New Collection

            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 1).Value, "numerZlecenia"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 2).Value, "nazwaFirmy"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 3).Value, "dataZamowienia"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 4).Value, "dzienProdukcji"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 7).Value, "system"
            system = ws.Cells(i, 7).Value
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 8).Value, "modelDrzwi"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 9).Value, "kolorSkrzydla"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 10).Value, "kolorOscieznicy"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 11).Value, "kolorProgu"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 12).Value, "szerokosc"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 13).Value, "kierunek"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 14).Value, "otwieranie"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 15).Value, "wysokosc"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 16).Value, "szklenie"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 17).Value, "panelDekoracyjny"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 18).Value, "okucia"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 19).Value, "pochwyt"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 20).Value, "elektrozaczep"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 21).Value, "wizjer"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 22).Value, "wymiarNaswietlaGornego"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 23).Value, "szklenieNaswietlaGornego"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 24).Value, "wymiarDostawkiBocznej"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 25).Value, "szklenieDostawkiBocznej"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 26).Value, "wymiarPoszerzenia"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 35).Value, "uwagi"   ' uwagi sπ w kolumnie 35 (wczeúniej czytana 34 = "-")
            pobierzDaneZamowieniaDoReklamacji.Add typZamowienia, "typZamowienia"

             If system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then

            wzorDwustronny = MsgBox("Czy wzÛr jednostronny?", vbYesNo + vbQuestion, "Potwierdü")

            If wzorDwustronny = vbYes Then
                pobierzDaneZamowieniaDoReklamacji.Add "NIE", "wzorDwustronny" ' dodaj nowπ wartoúÊ
            Else
                pobierzDaneZamowieniaDoReklamacji.Add "TAK", "wzorDwustronny" ' dodaj nowπ wartoúÊ
            End If

        Else

            pobierzDaneZamowieniaDoReklamacji.Add "", "wzorDwustronny" ' dodaj nowπ wartoúÊ

        End If

            Exit Function
        End If
    Next i

    ' Nie znaleziono - zwracamy Nothing

End Function

Function procesujReklamacje(daneReklamacji)

     Dim kto, coReklamowane, rodzajSzklenia As Variant

    kto = Application.InputBox("Podaj imie")

    If kto = False Or kto = "" Or IsNumeric(kto) Then
    pokazKomunikat "Prosze uzupelnic imie"
    Exit Function
    End If

    coReklamowane = daneReklamacji("coReklamowane")

    rodzajSzklenia = sprawdzRodzajSzklenia(daneReklamacji)

    daneReklamacji.Add rodzajSzklenia, "rodzajSzklenia"

    problemyPobrania = ""
    If MAGAZYN_W_EXCELU Then   ' 05.12: reklamacje teø bez magazynu
    Call odblokujMagazyn

    If coReklamowane = "KOMPLET" Then

    Call etapPierwszy(daneReklamacji, True)
    Call etapDrugi(daneReklamacji)

    ElseIf coReklamowane = "OSCIEZNICA" Then

    Call etapPierwszy(daneReklamacji, True)

    Else

    Call etapDrugi(daneReklamacji)

    End If

    Call zablokujMagazyn

    ActiveWorkbook.Close SaveChanges:=True
    End If

    If problemyPobrania <> "" Then
        Call zapiszLog("procesujReklamacje", "BRAKI W POBRANIU", "Nr zlecenia: " & daneReklamacji("numerZlecenia") & " | " & problemyPobrania)
        pokazKomunikat "UWAGA! Te pozycje NIE zosta≥y úciπgniÍte z magazynu:" & vbCrLf & vbCrLf & _
                       problemyPobrania & vbCrLf & _
                       "Reklamacja zostanie dodana - popraw stany rÍcznie.", vbExclamation, "Braki w pobraniu"
    End If

    Call dodajReklamacjeDoArkusza(daneReklamacji, kto)

End Function

Public Function dodajReklamacjeDoArkusza(daneReklamacji, kto)

Call otworzZamowieniaSTA
Call odblokujZamowienia

Dim data As Date
Dim arkuszReklamacji As Worksheet
Dim nowyRzad As ListRow
Dim wierszeTabeli As ListObjects
Dim numerReklamacji As Integer

Dim modelDrzwi, szklenie, system, otwieranie, typZamowienia, numerZlecenia, nazwaFirmy, dataZamowienia, dzienProdukcji, ilosc, coReklamowane, kolorSkrzydla, kolorOscieznicy, typProgu, kolorProgu, szerokosc, kierunek, wysokosc, okucia, pochwyt, elektrozaczep, wizjer, wymiarNaswietlaGornego, szklenieNaswietlaGornego, wymiarDostawkiBocznej, szklenieDostawkiBocznej, wymiarPoszerzenia, powodReklamacji, panelDekoracyjny, uwagi As Variant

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
kolorSkrzydla = daneReklamacji("kolorSkrzydla")
kolorOscieznicy = daneReklamacji("kolorOscieznicy")
kolorProgu = daneReklamacji("kolorProgu")
szerokosc = daneReklamacji("szerokosc")
kierunek = daneReklamacji("kierunek")
wysokosc = daneReklamacji("wysokosc")
okucia = daneReklamacji("okucia")
pochwyt = daneReklamacji("pochwyt")
elektrozaczep = daneReklamacji("elektrozaczep")
wizjer = daneReklamacji("wizjer")
wymiarNaswietlaGornego = daneReklamacji("wymiarNaswietlaGornego")
szklenieNaswietlaGornego = daneReklamacji("szklenieNaswietlaGornego")
wymiarDostawkiBocznej = daneReklamacji("wymiarDostawkiBocznej")
szklenieDostawkiBocznej = daneReklamacji("szklenieDostawkiBocznej")
wymiarPoszerzenia = daneReklamacji("wymiarPoszerzenia")
powodReklamacji = daneReklamacji("powodReklamacji")
panelDekoracyjny = daneReklamacji("panelDekoracyjny")
uwagi = daneReklamacji("uwagi")

data = Date

Application.ScreenUpdating = True

Set arkuszReklamacji = Worksheets("Reklamacje")
arkuszReklamacji.Activate

Range("A2").Activate
numerReklamacji = ActiveCell + 1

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
.Range(12) = kolorSkrzydla
.Range(13) = kolorOscieznicy
.Range(14) = kolorProgu
.Range(15) = szerokosc
.Range(16) = kierunek
.Range(17) = otwieranie
.Range(18) = wysokosc
.Range(19) = szklenie
.Range(20) = panelDekoracyjny
.Range(21) = okucia
.Range(22) = pochwyt
.Range(23) = elektrozaczep
.Range(24) = wizjer
.Range(25) = wymiarNaswietlaGornego
.Range(26) = szklenieNaswietlaGornego
.Range(27) = wymiarDostawkiBocznej
.Range(28) = szklenieDostawkiBocznej
.Range(29) = wymiarPoszerzenia
.Range(36) = uwagi
.Range(37) = powodReklamacji
.Range(38) = UCase(kto)
End With

Call zablokujZamowienia

If kto <> "BOT" Then

    Worksheets("Dodawanie zamowienia").Activate
    Call clearForm
    pokazKomunikat "Pomyslnie dodano reklamacje!"

End If

End Function

' G≥Ûwna funkcja - tworzy historiÍ zuøycia produktu w tabeli
Function stworzHistorieZuzycia(magazyn, ID, ilosc)

    Dim adresKomorki As String

    ' Odblokowanie i filtry historii robi odblokujMagazyn - raz na ca≥e zamÛwienie
    Call otworzHistorieZuzycia

    adresKomorki = znajdzAdresIlosciProduktu(magazyn, ID)

    If adresKomorki <> "" Then
        ActiveSheet.Range(adresKomorki).Value = ActiveSheet.Range(adresKomorki).Value + ilosc
    Else
        Call dodajProblemPobrania("Historia zuøycia: brak ID " & ID & " w arkuszu '" & magazyn & "' (stan zszed≥, historia nie)")
    End If

End Function

' Funkcja zwracajπca adres pojedynczej komÛrki (np. B5)
Function znajdzAdresIlosciProduktu(magazyn, ID) As String
    Dim adresKolumny As String
    Dim adresProduktu As String

    adresKolumny = ZnajdzLubUtworzKolumneWTabeli(magazyn)
    If adresKolumny = "" Then Exit Function

    adresKolumny = Replace(adresKolumny, "$", "")
    adresKolumny = Split(adresKolumny, ":")(0) ' np. B2
    adresKolumny = ExtractColumnLetter(adresKolumny) ' np. "B" z "B2"

    adresProduktu = znajdzAdresProduktu(ID, magazyn)
    If adresProduktu = "" Then Exit Function

    adresProduktu = Replace(adresProduktu, "$", "")
    adresProduktu = Replace(adresProduktu, "B", "") ' zak≥adamy, øe kolumna z ID to "B"

    znajdzAdresIlosciProduktu = adresKolumny & adresProduktu
End Function

' Funkcja dodajπca nowπ kolumnÍ miesiÍcznπ lub znajdujπca istniejπcπ
Function ZnajdzLubUtworzKolumneWTabeli(magazyn) As String
    Dim ws As Worksheet
    Set ws = ActiveWorkbook.Sheets(magazyn)

    Dim tbl As ListObject
    On Error Resume Next
    Set tbl = ws.ListObjects("zapas_" & magazyn)
    On Error GoTo 0

    If tbl Is Nothing Then
        pokazKomunikat "Nie znaleziono tabeli zapas_" & magazyn, vbCritical
        Exit Function
    End If

    Dim aktualnyMiesiac As String
    aktualnyMiesiac = Format(Date, "mmmm.yyyy")

    Dim i As Long
    Dim colName As String

    ' Szukaj kolumny miesiÍcznej
    For i = 1 To tbl.ListColumns.Count
        colName = Replace(tbl.ListColumns(i).Name, vbLf, "")
        colName = LCase(Trim(colName))
        If colName = LCase(aktualnyMiesiac) Then
            ZnajdzLubUtworzKolumneWTabeli = tbl.ListColumns(i).Range.Address
            Exit Function
        End If
    Next i

    ' Znajdü pozycjÍ kolumny "JEDNOSTKA"
    Dim pozycjaJednostka As Long
    pozycjaJednostka = 0
    For i = 1 To tbl.ListColumns.Count
        If LCase(Trim(tbl.ListColumns(i).Name)) = "jednostka" Then
            pozycjaJednostka = i
            Exit For
        End If
    Next i

    If pozycjaJednostka = 0 Then
        pokazKomunikat "Nie znaleziono kolumny 'JEDNOSTKA' w tabeli zapas_" & magazyn, vbCritical
        Exit Function
    End If

    ' Dodaj nowπ kolumnÍ za kolumnπ "JEDNOSTKA"
    tbl.ListColumns.Add Position:=pozycjaJednostka + 1
    tbl.ListColumns(pozycjaJednostka + 1).Name = aktualnyMiesiac

    ZnajdzLubUtworzKolumneWTabeli = tbl.ListColumns(pozycjaJednostka + 1).Range.Address
End Function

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

Function znajdzAdresProduktu(ID, magazyn)

Select Case magazyn
Case "oscieznice"
Worksheets("oscieznice").Activate
Case "skrzydla"
Worksheets("skrzydla").Activate
Case "szklenie"
Worksheets("szklenie").Activate
Case "blachy"
Worksheets("blachy").Activate
Case "pochwyty"
Worksheets("pochwyty").Activate
Case "uszczelki"
Worksheets("uszczelki").Activate
Case "okucia"
Worksheets("okucia").Activate
Case "pozostale"
Worksheets("pozostale").Activate
End Select

    Dim komorka As Range
    Set komorka = ActiveSheet.Range("B4:B5000").Find(ID, LookIn:=xlValues, LookAt:=xlWhole, MatchCase:=True)

    ' Wczeúniej brak ID wywala≥ makro (Object variable not set)
    If komorka Is Nothing Then
        znajdzAdresProduktu = ""
    Else
        znajdzAdresProduktu = komorka.Address
    End If

End Function

Public Function sprawdzRodzajOkuc(okucia)

Dim rodzajOkuc

If InStr(okucia, "THEO") <> 0 Then
    rodzajOkuc = "THEO"

ElseIf InStr(okucia, "LOGO") <> 0 Then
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

ElseIf InStr(okucia, "STANDARD") <> 0 Then
    rodzajOkuc = "HAGA"

ElseIf InStr(okucia, "ROYAL") <> 0 Then
    rodzajOkuc = "ROYAL"
    
Else
    rodzajOkuc = "NIE"

End If

sprawdzRodzajOkuc = rodzajOkuc

End Function

Function sciagnijPodwaline(jsonString As String)

    Dim json As Object
    Dim item As Object
    Dim i As Long
    
    ' Parsowanie JSON
    Set json = JsonConverter.ParseJson(jsonString)
    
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

Function sprawdzPoprawnoscPaneluDekoracyjnego(daneZamowienia)

    Dim modelDrzwi, panelDekoracyjny, system As Variant

    modelDrzwi = daneZamowienia("modelDrzwi")
    panelDekoracyjny = daneZamowienia("panelDekoracyjny")
    system = daneZamowienia("system")

    If (InStr(modelDrzwi, "OTELLO") Or InStr(modelDrzwi, "NICOLO")) And (panelDekoracyjny <> "INOX" And panelDekoracyjny <> "BRAK") Then
        pokazKomunikat "Model " & modelDrzwi & " nie wystepuje z panelem dekoracyjnym w kolorze " & panelDekoracyjny
        sprawdzPoprawnoscPaneluDekoracyjnego = False
    ElseIf (InStr(modelDrzwi, "PARMA") Or InStr(modelDrzwi, "ASTRE")) And panelDekoracyjny <> "PATINA" Then
        pokazKomunikat "Model " & modelDrzwi & " nie wystepuje z panelem dekoracyjnym w kolorze " & panelDekoracyjny
        sprawdzPoprawnoscPaneluDekoracyjnego = False
    ElseIf (InStr(modelDrzwi, "TORINO") Or InStr(modelDrzwi, "VENTO")) And (panelDekoracyjny <> "CZARNY MATOWY" And panelDekoracyjny <> "CZARNY SZCZOTKOWANY") Then
        pokazKomunikat "Model " & modelDrzwi & " nie wystepuje z panelem dekoracyjnym w kolorze " & panelDekoracyjny
        sprawdzPoprawnoscPaneluDekoracyjnego = False
    Else
    sprawdzPoprawnoscPaneluDekoracyjnego = True
    End If

    If system = "CORE" Or system = "GUARD RC2" Or system = "GUARD RC3" Then
        If modelDrzwi <> "G-01 PROMO" And panelDekoracyjny = "BRAK" Then
            pokazKomunikat "Wybierz kolor panelu dekoracyjnego!"
            sprawdzPoprawnoscPaneluDekoracyjnego = False
        End If
    End If

    If (modelDrzwi = "G-04 PROMO" Or modelDrzwi = "G-08 PROMO") And (panelDekoracyjny = "INOX" Or panelDekoracyjny = "CZARNY MATOWY") Then
        pokazKomunikat "Model " & modelDrzwi & " nie wystepuje z panelem dekoracyjnym w kolorze " & panelDekoracyjny
        sprawdzPoprawnoscPaneluDekoracyjnego = False
    End If

    If modelDrzwi = "G-05 PROMO" And panelDekoracyjny <> "CZARNY MATOWY" Then
        pokazKomunikat "Model " & modelDrzwi & " nie wystepuje z panelem dekoracyjnym w kolorze " & panelDekoracyjny
        sprawdzPoprawnoscPaneluDekoracyjnego = False
    End If

    If (modelDrzwi = "G-02" Or modelDrzwi = "G-03" Or modelDrzwi = "G-06" Or modelDrzwi = "G-07") And panelDekoracyjny = "CZARNY SZCZOTKOWANY" Then

        pokazKomunikat "Model " & modelDrzwi & " nie wystepuje z panelem dekoracyjnym w kolorze " & panelDekoracyjny
        sprawdzPoprawnoscPaneluDekoracyjnego = False

    End If
    
End Function

Public Sub odblokujHistorieMagazyn()

Call otworzHistorieZuzycia

Dim nazwa As Variant
For Each nazwa In Array("oscieznice", "skrzydla", "szklenie", "blachy", "uszczelki", "okucia", "pochwyty", "pozostale")
    Sheets(nazwa).Unprotect Password:=""
Next nazwa

End Sub

Public Sub zablokujHistorieMagazyn()

Call otworzHistorieZuzycia

Dim nazwa As Variant
For Each nazwa In Array("oscieznice", "skrzydla", "szklenie", "blachy", "uszczelki", "okucia", "pochwyty", "pozostale")
    Sheets(nazwa).Protect Password:="", AllowFiltering:=True
Next nazwa

End Sub


' ===== 05.12.2026: pliki zamÛwieÒ przy odbiorze z programu =====
' Nazwa pliku do otwarcia; w kopii "TEST ..." - odpowiadajπca kopia TEST (test nie pisze do prawdziwych plikÛw)
Function nazwaPliku(nazwa As String) As String
    Dim p As Long
    nazwaPliku = nazwa
    If ThisWorkbook.Name Like "TEST *" Then
        p = InStr(1, ThisWorkbook.Name, "Zam", vbBinaryCompare)
        If p > 1 Then nazwaPliku = Left$(ThisWorkbook.Name, p - 1) & nazwa
    End If
End Function

' Aktywuje plik zamÛwieÒ: ten skoroszyt, juø otwarty albo otwiera z OneDrive
Function otworzPlik(nazwa As String) As Workbook
    Dim n As String, wb As Workbook
    n = nazwaPliku(nazwa)
    If LCase$(ThisWorkbook.Name) = LCase$(n) Then
        ThisWorkbook.Activate
        Set otworzPlik = ThisWorkbook
        Exit Function
    End If
    For Each wb In Workbooks
        If LCase$(wb.Name) = LCase$(n) Then
            wb.Activate
            Set otworzPlik = wb
            Exit Function
        End If
    Next wb
    Set otworzPlik = Workbooks.Open("https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/" & _
        Replace(Replace(n, " ", "%20"), ChrW(243), "%C3%B3") & "?web=1")
End Function

' Zamyka aktywny plik pomocniczy po zapisie. Przy odbiorze z programu: w≥asnego pliku nie zamyka,
' a plik, ktÛry by≥ otwarty przed odbiorem (ktoú na nim pracuje), tylko zapisuje.
Sub zamknijPlik(Optional zapisz As Boolean = True)
    Dim wb As Workbook
    Set wb = ActiveWorkbook
    If trybOdbioru Then
        If wb Is ThisWorkbook Then Exit Sub
        If InStr(1, OdbiorProgram.odbiorOtwarte, "|" & LCase$(wb.Name) & "|") > 0 Then
            wb.Save
        Else
            wb.Close SaveChanges:=True
        End If
        ThisWorkbook.Activate
    ElseIf zapisz Then
        wb.Close SaveChanges:=True
    Else
        wb.Close
    End If
End Sub
