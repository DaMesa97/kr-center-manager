Attribute VB_Name = "Module4"
'Funkcje pomocnicze do sprawdzania tablic
' 05.12.2026: odbiÛr zamÛwieÒ z programu (modu≥ OdbiorProgram) zamiast UiPath
Public trybOdbioru As Boolean   ' True = zamÛwienie odbiera Excel z programu: plik zostaje otwarty, bez okienek
Public odbiorNumer As Variant   ' numer zlecenia wpisanego przy odbiorze (potwierdzenie w programie)
Public odbiorBlad As String     ' powÛd odrzucenia przy odbiorze (zamiast MsgBox)


Function otworzMagazynCentralny()
    Workbooks.Open "https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/G%C5%82%C3%B3wny%20magazyn.xlsm?web=1"
End Function

Function otworzZamowieniaDisting()
    Workbooks.Open "https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/Zam%C3%B3wienia%20Disting.xlsm?web=1"
End Function

Function otworzZamowieniaSTA()
    Workbooks.Open "https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/Zam%C3%B3wienia%20STA.xlsm?web=1"
End Function

Function otworzZamowieniaBastion()
    Workbooks.Open "https://krcenter-my.sharepoint.com/personal/tymoteusz_weglorz_krcenter_onmicrosoft_com/Documents/Zam%C3%B3wienia%20Bastion.xlsm?web=1"
End Function

Public Function wyslijNumerZleceniaDoAirtable(numerZlecenia, typZamowienia, recordId)
    If ThisWorkbook.Name Like "TEST *" Then Exit Function   ' 05.12: kopia testowa - bez webhookÛw

    Dim Url As String
    Dim daneZlecenia As String
    Dim objHTTP As Object

    Dim zmienionyTypZamowienia As String
    zmienionyTypZamowienia = ""

    Url = "https://hook.eu2.make.com/wriesforrswjsg11g629o2wdnedorfoj"
    
    ' Przygotowanie danych w formacie JSON
    daneZlecenia = "{" & _
        """numerZlecenia"":""" & numerZlecenia & """," & _
        """typZamowienia"":""" & zmienionyTypZamowienia & """," & _
        """recordId"":""" & recordId & """" & _
    "}"

    Set objHTTP = CreateObject("MSXML2.ServerXMLHTTP")
    
    objHTTP.Open "POST", Url, False
    objHTTP.setRequestHeader "Content-Type", "application/json"
    objHTTP.setRequestHeader "User-Agent", "Mozilla/4.0 (compatible; MSIE 6.0; Windows NT 5.0)"
    objHTTP.send daneZlecenia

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

    Function wyslijWebhookNoweZamowienie(numerZlecenia, daneZamowienia, typZamowienia)
    If ThisWorkbook.Name Like "TEST *" Then Exit Function   ' 05.12: kopia testowa - bez webhookÛw
    Dim Url As Variant
    Dim daneZamowieniaString As String
    Set objHTTP = CreateObject("MSXML2.ServerXMLHTTP")

    Dim nazwaFirmy, dzienProdukcji, ilosc, system, modelDrzwi, kolorSkrzydlaCalk, kolorSkrzydlaWF, kolorOscieznicyCalk, kolorOscieznicyWF, oscieznica, regulacjaOscieznicy, kolorProgu, szerokosc, kierunek, otwieranie, wysokosc, szklenie, okucia, pochwyt, wizjer, uwagi, uwagi2, poszerzeniaBoczne, numerZamowienia, urlNoweZamowienie, panelDekoracyjny, progTechnic As Variant

    nazwaFirmy = daneZamowienia("nazwaFirmy")
    dzienProdukcji = daneZamowienia("dzienProdukcji")
    ilosc = daneZamowienia("ilosc")
    system = daneZamowienia("system")
    modelDrzwi = daneZamowienia("modelDrzwi")
    kolorSkrzydlaCalk = daneZamowienia("kolorSkrzydlaCalk")
    kolorSkrzydlaWF = daneZamowienia("kolorSkrzydlaWF")
    kolorOscieznicyCalk = daneZamowienia("kolorOscieznicyCalk")
    kolorOscieznicyWF = daneZamowienia("kolorOscieznicyWF")
    oscieznica = daneZamowienia("oscieznica")
    regulacjaOscieznicy = daneZamowienia("regulacjaOscieznicy")
    kolorProgu = daneZamowienia("kolorProgu")
    szerokosc = daneZamowienia("szerokosc")
    kierunek = daneZamowienia("kierunek")
    otwieranie = daneZamowienia("otwieranie")
    wysokosc = daneZamowienia("wysokosc")
    szklenie = daneZamowienia("szklenie")
    okucia = daneZamowienia("okucia")
    wizjer = daneZamowienia("wizjer")
    uwagi = daneZamowienia("uwagi")
    uwagi2 = daneZamowienia("uwagi2")
    poszerzeniaBoczne = daneZamowienia("poszerzeniaBoczne")
    numerZamowienia = daneZamowienia("numerZamowienia")

daneZamowieniaString = "Nazwa firmy=" & nazwaFirmy
daneZamowieniaString = daneZamowieniaString & "&Produkcja=" & dzienProdukcji
daneZamowieniaString = daneZamowieniaString & "&IloúÊ=" & ilosc
daneZamowieniaString = daneZamowieniaString & "&System=" & system
daneZamowieniaString = daneZamowieniaString & "&Model=" & modelDrzwi
daneZamowieniaString = daneZamowieniaString & "&Kolor skrzyd≥a ca≥.=" & kolorSkrzydlaCalk
daneZamowieniaString = daneZamowieniaString & "&Kolor skrzyd≥a WF=" & kolorSkrzydlaWF
daneZamowieniaString = daneZamowieniaString & "&Kolor oúcieønicy ca≥.=" & kolorOscieznicyCalk
daneZamowieniaString = daneZamowieniaString & "&Kolor oúcieønicy WF=" & kolorOscieznicyWF
daneZamowieniaString = daneZamowieniaString & "&Oúcieønica=" & oscieznica
daneZamowieniaString = daneZamowieniaString & "&Regulacja oúcieønicy=" & regulacjaOscieznicy
daneZamowieniaString = daneZamowieniaString & "&Kolor progu=" & kolorProgu
daneZamowieniaString = daneZamowieniaString & "&SzerokoúÊ=" & szerokosc
daneZamowieniaString = daneZamowieniaString & "&Kierunek=" & kierunek
daneZamowieniaString = daneZamowieniaString & "&Otwieranie=" & otwieranie
daneZamowieniaString = daneZamowieniaString & "&WysokoúÊ=" & wysokosc
daneZamowieniaString = daneZamowieniaString & "&Szklenie=" & szklenie
daneZamowieniaString = daneZamowieniaString & "&Okucia=" & okucia
daneZamowieniaString = daneZamowieniaString & "&Pochwyt=" & pochwyt
daneZamowieniaString = daneZamowieniaString & "&Wizjer=" & wizjer
daneZamowieniaString = daneZamowieniaString & "&Uwagi=" & uwagi
daneZamowieniaString = daneZamowieniaString & "&Uwagi 2=" & uwagi2
daneZamowieniaString = daneZamowieniaString & "&Poszerzenia boczne=" & poszerzeniaBoczne
daneZamowieniaString = daneZamowieniaString & "&Numer zamÛwienia=" & numerZamowienia
daneZamowieniaString = daneZamowieniaString & "&Numer zlecenia=" & numerZlecenia
daneZamowieniaString = daneZamowieniaString & "&Typ=" & typZamowienia

    Url = "https://hook.eu2.make.com/10dx8gxqni1et5g6ag98248r9d3c4x76"

    objHTTP.Open "POST", Url, False
    objHTTP.setRequestHeader "User-Agent", "Mozilla/4.0 (compatible; MSIE 6.0; Windows NT 5.0)"
    objHTTP.send daneZamowieniaString

End Function


'Funkcja pobierajace dane zamowienia z formularzy dodawania zamowien i zwracajaca je w formie kolekcji.
Function zbierzDaneZFormularza(typZamowienia, Optional zamowienieRobot)

    Dim daneZamowienia As New Collection
    Dim rodzajSzklenia As Variant

    If typZamowienia = "KR" Then

        ' Pobieranie danych z okreçlonych kom—rek arkusza
        daneZamowienia.Add ActiveSheet.Range("I12").Value, "nazwaFirmy" 'nazwaFirmy
        daneZamowienia.Add ActiveSheet.Range("I16").Value, "dzienProdukcji"  ' dzienProdukcji
        daneZamowienia.Add ActiveSheet.Range("I20").Value, "system"  ' system
        daneZamowienia.Add ActiveSheet.Range("I24").Value, "modelDrzwi"  ' modelDrzwi
        daneZamowienia.Add ActiveSheet.Range("I28").Value, "kolorSkrzydlaCalk"  ' kolorSkrzydla
        daneZamowienia.Add ActiveSheet.Range("K28").Value, "kolorSkrzydlaWF"  ' kolorSkrzydla
        daneZamowienia.Add ActiveSheet.Range("I32").Value, "kolorOscieznicyCalk"  ' kolorOscieznicy
        daneZamowienia.Add ActiveSheet.Range("K32").Value, "kolorOscieznicyWF"  ' kolorOscieznicy
        daneZamowienia.Add ActiveSheet.Range("I36").Value, "oscieznica"  ' oscieznica
        daneZamowienia.Add ActiveSheet.Range("I40").Value, "regulacjaOscieznicy"  ' regulacja oscieznicy
        daneZamowienia.Add ActiveSheet.Range("I44").Value, "kolorProgu"  ' kolorProgu
        daneZamowienia.Add ActiveSheet.Range("I48").Value, "szerokosc"  ' szerokosc
        daneZamowienia.Add ActiveSheet.Range("I52").Value, "kierunek"  ' kierunek
        daneZamowienia.Add ActiveSheet.Range("I56").Value, "wysokosc"  ' wysokosc
        daneZamowienia.Add ActiveSheet.Range("I60").Value, "otwieranie"  ' otwieranie
        daneZamowienia.Add ActiveSheet.Range("I64").Value, "szklenie"  ' szklenie
        daneZamowienia.Add ActiveSheet.Range("I68").Value, "wizjer"  ' wizjer
        daneZamowienia.Add ActiveSheet.Range("I72").Value, "okucia"  ' okucia
        daneZamowienia.Add ActiveSheet.Range("I76").Value, "ilosc"  ' ilosc
        daneZamowienia.Add ActiveSheet.Range("I80").Value, "uwagi"  ' uwagi
        daneZamowienia.Add ActiveSheet.Range("I84").Value, "uwagi2"  ' uwagi 2
        daneZamowienia.Add ActiveSheet.Range("I88").Value, "numerZamowienia"  ' numerZamowienia
        daneZamowienia.Add "NIE", "poszerzeniaBoczne"  ' numerZamowienia
        daneZamowienia.Add "", "recordId"

    ElseIf typZamowienia = "MR" Then
        daneZamowienia.Add ActiveSheet.Range("T12").Value, "nazwaFirmy" 'nazwaFirmy
        daneZamowienia.Add ActiveSheet.Range("T16").Value, "dzienProdukcji"  ' dzienProdukcji
        daneZamowienia.Add ActiveSheet.Range("T20").Value, "system"  ' system
        daneZamowienia.Add ActiveSheet.Range("T24").Value, "modelDrzwi"  ' modelDrzwi
        daneZamowienia.Add ActiveSheet.Range("T28").Value, "kolorSkrzydlaCalk"  ' kolorSkrzydla
        daneZamowienia.Add ActiveSheet.Range("V28").Value, "kolorSkrzydlaWF"  ' kolorSkrzydla
        daneZamowienia.Add ActiveSheet.Range("T32").Value, "kolorOscieznicyCalk"  ' kolorOscieznicy
        daneZamowienia.Add ActiveSheet.Range("V32").Value, "kolorOscieznicyWF"  ' kolorOscieznicy
        daneZamowienia.Add ActiveSheet.Range("T36").Value, "oscieznica"  ' oscieznica
        daneZamowienia.Add ActiveSheet.Range("T40").Value, "regulacjaOscieznicy"  ' regulacja oscieznicy
        daneZamowienia.Add ActiveSheet.Range("T44").Value, "kolorProgu"  ' kolorProgu
        daneZamowienia.Add ActiveSheet.Range("T48").Value, "szerokosc"  ' szerokosc
        daneZamowienia.Add ActiveSheet.Range("T52").Value, "kierunek"  ' kierunek
        daneZamowienia.Add ActiveSheet.Range("T56").Value, "wysokosc"  ' wysokosc
        daneZamowienia.Add ActiveSheet.Range("T60").Value, "otwieranie"  ' otwieranie
        daneZamowienia.Add ActiveSheet.Range("T64").Value, "szklenie"  ' szklenie
        daneZamowienia.Add ActiveSheet.Range("T68").Value, "wizjer"  ' wizjer
        daneZamowienia.Add ActiveSheet.Range("T72").Value, "okucia"  ' okucia
        daneZamowienia.Add ActiveSheet.Range("T76").Value, "ilosc"  ' ilosc
        daneZamowienia.Add ActiveSheet.Range("T80").Value, "uwagi"  ' uwagi
        daneZamowienia.Add ActiveSheet.Range("T84").Value, "uwagi2"  ' uwagi 2
        daneZamowienia.Add ActiveSheet.Range("T88").Value, "numerZamowienia"  ' numerZamowienia
        daneZamowienia.Add "NIE", "poszerzeniaBoczne"  ' numerZamowienia
        daneZamowienia.Add "", "recordId"

    End If

        If typZamowienia = "BOT" Then
        daneZamowienia.Add zamowienieRobot("nazwaFirmy"), "nazwaFirmy" 'nazwaFirmy
        daneZamowienia.Add zamowienieRobot("dzienProdukcji"), "dzienProdukcji"  ' dzienProdukcji
        daneZamowienia.Add zamowienieRobot("system"), "system"  ' system
        daneZamowienia.Add zamowienieRobot("modelDrzwi"), "modelDrzwi"  ' modelDrzwi
        daneZamowienia.Add zamowienieRobot("kolorSkrzydlaCalk"), "kolorSkrzydlaCalk"  ' kolorSkrzydla
        daneZamowienia.Add zamowienieRobot("kolorSkrzydlaWF"), "kolorSkrzydlaWF"  ' kolorSkrzydla
        daneZamowienia.Add zamowienieRobot("kolorOscieznicyCalk"), "kolorOscieznicyCalk"  ' kolorOscieznicy
        daneZamowienia.Add zamowienieRobot("kolorOscieznicyWF"), "kolorOscieznicyWF"  ' kolorOscieznicy
        daneZamowienia.Add zamowienieRobot("oscieznica"), "oscieznica"  ' oscieznica
        daneZamowienia.Add zamowienieRobot("regulacjaOscieznicy"), "regulacjaOscieznicy"  ' regulacja oscieznicy
        daneZamowienia.Add zamowienieRobot("kolorProgu"), "kolorProgu"  ' kolorProgu
        daneZamowienia.Add zamowienieRobot("szerokosc"), "szerokosc"  ' szerokosc
        daneZamowienia.Add zamowienieRobot("kierunek"), "kierunek"  ' kierunek
        daneZamowienia.Add zamowienieRobot("wysokosc"), "wysokosc"  ' wysokosc
        daneZamowienia.Add zamowienieRobot("otwieranie"), "otwieranie"  ' otwieranie
        daneZamowienia.Add zamowienieRobot("szklenie"), "szklenie"  ' szklenie
        daneZamowienia.Add zamowienieRobot("wizjer"), "wizjer"  ' wizjer
        daneZamowienia.Add zamowienieRobot("okucia"), "okucia"  ' okucia
        daneZamowienia.Add zamowienieRobot("ilosc"), "ilosc"  ' ilosc
        daneZamowienia.Add zamowienieRobot("uwagi"), "uwagi"  ' uwagi
        daneZamowienia.Add zamowienieRobot("uwagi2"), "uwagi2"  ' uwagi 2
        daneZamowienia.Add zamowienieRobot("numerZamowienia"), "numerZamowienia"  ' numerZamowienia
        daneZamowienia.Add zamowienieRobot("wartoscKonfigurator"), "wartoscKonfigurator"  ' wartoscKonfigurator
        daneZamowienia.Add zamowienieRobot("nowyBot"), "nowyBot"  ' nowyBot
        daneZamowienia.Add zamowienieRobot("recordId"), "recordId"  ' numerZamowienia
        daneZamowienia.Add "NIE", "poszerzeniaBoczne"  ' numerZamowienia

    End If

    Set zbierzDaneZFormularza = daneZamowienia

    End Function

'Funkcja sprawdzajaca czy formularz zostal wypelniony niezbednymi informacjami
Function formZamowieniaValidation(daneZamowienia)

    Dim nazwaFirmy, dzienProdukcji, system, modelDrzwi, kolorSkrzydlaCalk, kolorProgu, szerokosc, kierunek, wysokosc, otwieranie, szklenie, wizjer, okucia, ilosc, uwagi, numerZamowienia, oscieznica As Variant

    nazwaFirmy = daneZamowienia("nazwaFirmy")
    system = daneZamowienia("system")
    modelDrzwi = daneZamowienia("modelDrzwi")
    kolorSkrzydlaCalk = daneZamowienia("kolorSkrzydlaCalk")
    oscieznica = daneZamowienia("oscieznica")
    kolorProgu = daneZamowienia("kolorProgu")
    szerokosc = daneZamowienia("szerokosc")
    kierunek = daneZamowienia("kierunek")
    wysokosc = daneZamowienia("wysokosc")
    otwieranie = daneZamowienia("otwieranie")
    szklenie = daneZamowienia("szklenie")
    wizjer = daneZamowienia("wizjer")
    okucia = daneZamowienia("okucia")
    ilosc = daneZamowienia("ilosc")
    uwagi = daneZamowienia("uwagi")
    numerZamowienia = daneZamowienia("numerZamowienia")
    dzienProdukcji = daneZamowienia("dzienProdukcji")

    If system = "SILENT" Then
        otwieranie = "ND"
        wizjer = "BRAK WIZJERA"
            If prog = "" Then
                prog = "BRAK"
            End If
        End If

    Dim fields As Variant
        Dim messages As Variant
        Dim i As Integer

        fields = Array(nazwaFirmy, dzienProdukcji, modelDrzwi, kolorSkrzydlaCalk, szerokosc, kierunek, otwieranie, okucia, ilosc, system, kolorProgu, wizjer, oscieznica)
        messages = Array("nazwe firmy", "dzien produkcji", "model drzwi", "kolor skrzydla", "szerokosc", "kierunek", "otwieranie", "okucia", "ilosc", "system", "kolor progu", "wizjer", "oscieznice")

        For i = LBound(fields) To UBound(fields)
            If IsEmpty(fields(i)) Or fields(i) = False Then
                If trybOdbioru Then
                    odbiorBlad = "Prosze uzupelnic " & messages(i) & "!"
                Else
                    MsgBox "Prosze uzupelnic " & messages(i) & "!"
                End If
                formZamowieniaValidation = False
                Exit Function
            End If
        Next i

        formZamowieniaValidation = True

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

    walidujZamowienie = danePoprawne

    End Function
'Funkcja wywolujaca poszczegolne etapy produkcji i dodajaca zamowienie do arkusza produkcyjnego.
Function procesujZamowienie(daneZamowienia, typZamowienia)

    Dim kto, nowyBot As Variant

    If typZamowienia = "BOT" Then
        nowyBot = daneZamowienia("nowyBot")
    End If

    If typZamowienia <> "BOT" Then

    kto = Application.InputBox("Podaj imie")

    If kto = False Or kto = "" Or IsNumeric(kto) Then
    MsgBox "Prosze uzupelnic imie"
    Exit Function
    End If

    Else

        If nowyBot = "TAK" Then

        kto = "NOWY BOT"

        Else

        kto = "BOT"

        End If

    End If

    Application.ScreenUpdating = False

    Call dodajZamowienieDoArkusza(daneZamowienia, typZamowienia, kto)

    Application.ScreenUpdating = True

    End Function
'Funkcja obslugujaca event BtnPress MR Profil pobierajaca dane z pol formularza i przekazujaca do kolejnych funkcji. Odbywa sie tu walidacja modeli, sprawdzanie blach i szklenia danego modelu oraz uruchamiane sa funkcje pobierajace stany magazynowe
Sub dodajZamowienieProfilBtn()

    Dim formularzPoprawny As Boolean
    Dim typZamowienia As Variant
    Dim daneZamowienia As New Collection

    typZamowienia = "MR"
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
    Dim typZamowienia As Variant
    Dim daneZamowienia As New Collection

    typZamowienia = "KR"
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
Set zamowienieJson = JsonConverter.ParseJson(daneZamowieniaJson)

    Dim formularzPoprawny As Boolean
    Dim typZamowienia, recordId As Variant
    Dim daneZamowienia As New Collection
    Dim poszerzeniaBoczne As String

    typZamowienia = "BOT"
    Set daneZamowienia = zbierzDaneZFormularza(typZamowienia, zamowienieJson)

    Application.ScreenUpdating = False

    Call usunFiltry

    formularzPoprawny = walidujZamowienie(daneZamowienia)

    If Not formularzPoprawny Then
    Exit Sub
    End If

    If Not IsMissing(zamowienieJson("panelBoczny")) Then
    If Len(Trim(zamowienieJson("panelBoczny"))) > 0 And zamowienieJson("panelBoczny") <> "NIE" And zamowienieJson("panelBoczny") <> False Then
        poszerzeniaBoczne = procesujPoszerzenieBoczne(zamowienieJson("panelBoczny"))
        
        ' Najpierw usuÒ istniejπcπ wartoúÊ (jeúli jest), potem dodaj nowπ
        On Error Resume Next
        daneZamowienia.Remove "poszerzeniaBoczne"
        On Error GoTo 0
        
        daneZamowienia.Add poszerzeniaBoczne, "poszerzeniaBoczne"
    End If
End If

    Call procesujZamowienie(daneZamowienia, typZamowienia)

    Application.ScreenUpdating = True

    End Sub


Function dodajZamowienieDoArkusza(daneZamowienia, typZamowienia, kto)

   Dim proby As Integer
    proby = 0

Call odblokujZamowienia

Dim data As Date
Dim arkuszZamowien As Worksheet
Dim arkuszNaswietli As Worksheet
Dim nowyRzad As ListRow
Dim wierszeTabeli As ListObjects
Dim rodzajArkusza As Variant

Dim nazwaFirmy, dzienProdukcji, ilosc, system, modelDrzwi, kolorSkrzydla, kolorSkrzydlaCalk, kolorSkrzydlaWF, kolorOscieznicy, kolorOscieznicyCalk, kolorOscieznicyWF, kolorProgu, szerokosc, kierunek, otwieranie, wysokosc, szklenie, okucia, wizjer, uwagi, numerZamowienia, numerZlecenia, wartoscKonfigurator, kolekcja, kolekcjaLitera, oscieznica, regulacjaOscieznicy, promo, typOscieznicy, uwagi2, poszerzeniaBoczne, recordId As Variant

If typZamowienia <> "BOT" Then

    wartoscKonfigurator = Application.InputBox("Jezeli zamowienie z konfiguratora, podaj WARTOSC NETTO")
    promo = MsgBox("MODEL PROMO?", vbQuestion + vbYesNo + vbDefaultButton2)

    If promo = vbYes Then
    promo = "PROMO"
    Else
    promo = ""
    End If

    Else

    promo = ""
    wartoscKonfigurator = daneZamowienia("wartoscKonfigurator")

End If

nazwaFirmy = daneZamowienia("nazwaFirmy")
dzienProdukcji = daneZamowienia("dzienProdukcji")
system = daneZamowienia("system")
modelDrzwi = daneZamowienia("modelDrzwi")
kolorSkrzydlaCalk = daneZamowienia("kolorSkrzydlaCalk")
kolorSkrzydlaWF = daneZamowienia("kolorSkrzydlaWF")
kolorOscieznicyCalk = daneZamowienia("kolorOscieznicyCalk")
kolorOscieznicyWF = daneZamowienia("kolorOscieznicyWF")
kolorProgu = daneZamowienia("kolorProgu")
szerokosc = daneZamowienia("szerokosc")
kierunek = daneZamowienia("kierunek")
wysokosc = daneZamowienia("wysokosc")
otwieranie = daneZamowienia("otwieranie")
szklenie = daneZamowienia("szklenie")
wizjer = daneZamowienia("wizjer")
okucia = daneZamowienia("okucia")
ilosc = daneZamowienia("ilosc")
uwagi = daneZamowienia("uwagi")
uwagi2 = daneZamowienia("uwagi2")
numerZamowienia = daneZamowienia("numerZamowienia")
oscieznica = daneZamowienia("oscieznica")
regulacjaOscieznicy = daneZamowienia("regulacjaOscieznicy")
poszerzeniaBoczne = daneZamowienia("poszerzeniaBoczne")
recordId = daneZamowienia("recordId")

kolekcjaLitera = Left(modelDrzwi, 2)

Select Case kolekcjaLitera
Case "A-"
kolekcja = "ALU"
Case "B-"
kolekcja = "ALU BLACK"
Case "P-"
kolekcja = "ALU PATINA"
Case "R-"
kolekcja = "ALU RADIUS"
Case "N-"
kolekcja = "NOWOCZESNE"
Case "T-"
kolekcja = "TRADYCYJNE"
Case "ST"
kolekcja = "STANDARD"
Case "LA"
kolekcja = "LACOBEL"
Case "L-"
kolekcja = "LACOBEL"
Case "LU"
kolekcja = "LUX"
End Select

typOscieznicy = Left(oscieznica, 4)

If typOscieznicy = "STAL" And (system = "BOLD" Or system = "BOLD PLUS") Then
    system = "BASIC"
End If


If typOscieznicy = "STAL" And szerokosc = "80" Then
szerokosc = "845"
End If

If typOscieznicy = "STAL" And szerokosc = "90" Then
szerokosc = "945"
End If

If oscieznica = "OåCIEØNICA DREWNIANA PE£NA INTERIOR" Then
    oscieznica = "DREWNIANA PE£NA"
End If

If oscieznica = "OåCIEØNICA DREWNIANA OPASKOWA INTERIOR" Then
    oscieznica = "DREWNIANA OPASKOWA"
End If

If oscieznica = "OåCIEØNICA DREWNIANA REGULOWANA INTERIOR" Then
    oscieznica = "DREWNIANA REGULOWANA"
End If

If (system = "BOLD" Or system = "BOLD PLUS") And szerokosc = "80" Then
szerokosc = "845"
End If

If (system = "BOLD" Or system = "BOLD PLUS") And szerokosc = "90" Then
szerokosc = "945"
End If


If wizjer = "" Or wizjer = False Then
wizjer = "BEZ WIZJERA"
End If

If szklenie = "" Or szklenie = False Then
szklenie = ""
End If


If wysokosc = "" And (system = "BASIC" Or system = "BASIC PLUS" Or system = "BASIC LOCK PLUS") And oscieznica = "DREWNIANA PE£NA" And (szerokosc = "90" Or szerokosc = "80" Or szerokosc = "70") Then
wysokosc = "208 Z OåC"
End If

If wysokosc = "" And (system = "BASIC" Or system = "BASIC PLUS" Or system = "BASIC LOCK PLUS") And oscieznica = "DREWNIANA PE£NA" And (szerokosc = "80 NW" Or szerokosc = "90 NW" Or szerokosc = "70 NW") Then
wysokosc = "205 Z OåC"
End If


If wysokosc = "" And typOscieznicy = "STAL" Then
wysokosc = "201.5 wf"
End If


If wysokosc = "" And (system = "BOLD" Or system = "BOLD PLUS") Then
wysokosc = "201.5 wf"
End If


If wysokosc = "" And (system = "PREMIUM" Or system = "PREMIUM RC2") And oscieznica = "DREWNIANA PE£NA" And (szerokosc = "90" Or szerokosc = "80" Or szerokosc = "70") Then
wysokosc = "207.3 Z OåC"
End If

If wysokosc = "" And (system = "PREMIUM" Or system = "PREMIUM RC2") And oscieznica = "DREWNIANA PE£NA" And (szerokosc = "80 NW" Or szerokosc = "90 NW" Or szerokosc = "70 NW") Then
wysokosc = "204.3 Z OåC"
End If


If wysokosc = "" And (system = "BASIC" Or system = "BASIC PLUS" Or system = "BASIC LOCK PLUS") And (oscieznica = "DREWNIANA REGULOWANA" Or oscieznica = "DREWNIANA OPASKOWA") And (szerokosc = "80" Or szerokosc = "90" Or szerokosc = "70") Then
wysokosc = "206 Z OåC"
End If

If wysokosc = "" And (system = "BASIC" Or system = "BASIC PLUS" Or system = "BASIC LOCK PLUS") And (oscieznica = "DREWNIANA REGULOWANA" Or oscieznica = "DREWNIANA OPASKOWA") And (szerokosc = "80 NW" Or szerokosc = "90 NW" Or szerokosc = "70 NW") Then
wysokosc = "203 Z OåC"
End If


If wysokosc = "" And (system = "PREMIUM" Or system = "PREMIUM RC2") And (oscieznica = "DREWNIANA REGULOWANA" Or oscieznica = "DREWNIANA OPASKOWA") And (szerokosc = "80" Or szerokosc = "90" Or szerokosc = "70") Then
wysokosc = "205.3 Z OåC"
End If

If wysokosc = "" And (system = "PREMIUM" Or system = "PREMIUM RC2") And (oscieznica = "DREWNIANA REGULOWANA" Or oscieznica = "DREWNIANA OPASKOWA") And (szerokosc = "80 NW" Or szerokosc = "90 NW" Or szerokosc = "70 NW") Then
wysokosc = "202.3 Z OåC"
End If


If wysokosc = "" And oscieznica = "ZAB.OåC.METAL." And (szerokosc = "80" Or szerokosc = "90" Or szerokosc = "70") Then
wysokosc = "203.5 Z OåC"
End If

If wysokosc = "" And oscieznica = "ZAB.OåC.METAL." And (szerokosc = "80 NW" Or szerokosc = "90 NW" Or szerokosc = "70 NW") Then
wysokosc = "200.5 Z OåC"
End If


If kolorSkrzydlaWF <> "" Or kolorSkrzydlaWF <> False Then
kolorSkrzydla = kolorSkrzydlaCalk & "/" & kolorSkrzydlaWF
Else: kolorSkrzydla = kolorSkrzydlaCalk
End If

If kolorOscieznicyWF <> "" Or kolorOscieznicyWF <> False Then
kolorOscieznicy = kolorOscieznicyCalk & "/" & kolorOscieznicyWF
Else: kolorOscieznicy = kolorOscieznicyCalk
End If


If typOscieznicy = "STAL" And uwagi = "" Then
uwagi = "Z BOLCAMI" & " " & uwagi
End If

If (system = "BOLD" Or system = "BOLD PLUS") And uwagi = "" Then
uwagi = "BEZ BOLC”W" & " " & uwagi
End If


If (system = "BASIC LOCK PLUS" Or system = "PREMIUM RC2") And okucia <> "BRAK" Then

    okucia = okucia & " 92"

End If

If system = "PREMIUM" Or system = "PREMIUM RC2" Then

    kolorProgu = kolorProgu & " NISKI"

End If

If system = "BASIC LOCK PLUS" Or system = "PREMIUM RC2" Then

    uwagi = "ZAMEK LISTWOWY MACO" & " " & uwagi

End If

If poszerzeniaBoczne <> "" And poszerzeniaBoczne <> "NIE" Then
    If uwagi <> "" Then
        uwagi = uwagi & ", " & poszerzeniaBoczne
    Else
        uwagi = UCase(poszerzeniaBoczne)
    End If
End If

data = Date

rodzajArkusza = typZamowienia

If typZamowienia = "BOT" Then
    rodzajArkusza = "KR"
End If

Select Case rodzajArkusza
Case "MR"

If system = "BOLD" Or system = "BOLD PLUS" Then

    Worksheets("Zamowienia Bold Profil").Activate

    Range("A2").Activate

    If InStr(ActiveCell, "AUTO") Then
    numerZlecenia = Right(ActiveCell, Len(ActiveCell) - 5)
    Else
    numerZlecenia = ActiveCell
    End If

    numerZlecenia = numerZlecenia + 1

    Set arkuszZamowien = Worksheets("Zamowienia Bold Profil")
    Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_bold_profil").ListRows.Add(1)

ElseIf system = "SILENT" Then

    Worksheets("Zamowienia Profil INTERIOR").Activate

    Range("A2").Activate

    If InStr(ActiveCell, "AUTO") Then
    numerZlecenia = Right(ActiveCell, Len(ActiveCell) - 5)
    Else
    numerZlecenia = ActiveCell
    End If

    numerZlecenia = numerZlecenia + 1

    Set arkuszZamowien = Worksheets("Zamowienia Profil INTERIOR")
    Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_profil_interior").ListRows.Add(1)

Else

    Worksheets("Zamowienia Profil").Activate

    Range("A2").Activate

    If InStr(ActiveCell, "AUTO") Then
    numerZlecenia = Right(ActiveCell, Len(ActiveCell) - 5)
    Else
    numerZlecenia = ActiveCell
    End If

    numerZlecenia = numerZlecenia + 1

    Set arkuszZamowien = Worksheets("Zamowienia Profil")
    Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_profil").ListRows.Add(1)

End If

Case "KR"

If system = "BOLD" Or system = "BOLD PLUS" Then

    Worksheets("Zamowienia Bold Center").Activate

    Range("A2").Activate

    If InStr(ActiveCell, "AUTO") Then
    numerZlecenia = Right(ActiveCell, Len(ActiveCell) - 5)
    Else
    numerZlecenia = ActiveCell
    End If

    numerZlecenia = numerZlecenia + 1

    Set arkuszZamowien = Worksheets("Zamowienia Bold Center")
    Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_bold_center").ListRows.Add(1)

ElseIf system = "SILENT" Then

    Worksheets("Zamowienia Center INTERIOR").Activate

    Range("A2").Activate

    If InStr(ActiveCell, "AUTO") Then
    numerZlecenia = Right(ActiveCell, Len(ActiveCell) - 5)
    Else
    numerZlecenia = ActiveCell
    End If

    numerZlecenia = numerZlecenia + 1

    Set arkuszZamowien = Worksheets("Zamowienia Center INTERIOR")
    Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_center_interior").ListRows.Add(1)

Else

Worksheets("Zamowienia Center").Activate

Range("A2").Activate

If InStr(ActiveCell, "AUTO") Then
numerZlecenia = Right(ActiveCell, Len(ActiveCell) - 5)
Else
numerZlecenia = ActiveCell
End If

numerZlecenia = numerZlecenia + 1

Set arkuszZamowien = Worksheets("Zamowienia Center")
Set nowyRzad = arkuszZamowien.ListObjects("zamowienia_center").ListRows.Add(1)

End If

Case "Reklamacja"

End Select

With nowyRzad
.Range(1) = numerZlecenia
.Range(2) = kolekcja
.Range(3) = modelDrzwi
.Range(4) = szerokosc
.Range(5) = kierunek & ", " & otwieranie
.Range(6) = kolorSkrzydla
.Range(7) = system
.Range(8) = ilosc
.Range(9) = data
.Range(10) = nazwaFirmy
.Range(19) = dzienProdukcji
.Range(21) = okucia
.Range(22) = kolorProgu
.Range(23) = oscieznica
.Range(24) = regulacjaOscieznicy
.Range(25) = kolorOscieznicy
.Range(26) = wysokosc
.Range(27) = wizjer
.Range(28) = uwagi
.Range(33) = uwagi2
.Range(35) = promo
.Range(37) = numerZamowienia
.Range(38) = wartoscKonfigurator
.Range(39) = UCase(kto)
.Range(41) = recordId
End With

arkuszZamowien.Range("Z2:AF1048576").Locked = False

Worksheets("Dodawanie zamowienia").Activate

Call zablokujZamowienia

If trybOdbioru Then
    ' 05.12: odbiÛr z programu - plik zostaje otwarty u pracownika (zapisuje go OdbiorProgram);
    ' bez webhooka "nowe zamÛwienie", tak jak przy UiPath (tam plik zamyka≥ siÍ przed webhookiem)
    odbiorNumer = numerZlecenia
    If kto = "NOWY BOT" Then Call wyslijNumerZleceniaDoAirtable(numerZlecenia, typZamowienia, recordId)
    Exit Function
ElseIf kto = "NOWY BOT" Then

    Call wyslijNumerZleceniaDoAirtable(numerZlecenia, typZamowienia, recordId)
    ActiveWorkbook.Close SaveChanges:=True

ElseIf kto = "BOT" Then

    ActiveWorkbook.Close SaveChanges:=True

Else

    Worksheets("Dodawanie zamowienia").Activate
    Call clearForm(kto)
    MsgBox "Pomyslnie dodano zamowienie!"

End If

Call wyslijWebhookNoweZamowienie(numerZlecenia, daneZamowienia, typZamowienia)

End Function

Function clearForm(kto)

If kto <> "BOT" And kto <> "NOWY BOT" Then
    Dim akceptacja As Variant

akceptacja = MsgBox("Wyczyscic formularz?", vbQuestion + vbYesNo + vbDefaultButton2)

    If akceptacja = vbNo Then
        Exit Function
    Else
    'KR
    ActiveSheet.Range("I12") = ""
    ActiveSheet.Range("I20") = ""
    ActiveSheet.Range("I24") = ""
    ActiveSheet.Range("I28") = ""
    ActiveSheet.Range("K28") = ""
    ActiveSheet.Range("I32") = ""
    ActiveSheet.Range("K32") = ""
    ActiveSheet.Range("I36") = ""
    ActiveSheet.Range("I40") = ""
    ActiveSheet.Range("I44") = ""
    ActiveSheet.Range("I48") = ""
    ActiveSheet.Range("I52") = ""
    ActiveSheet.Range("I56") = ""
    ActiveSheet.Range("I60") = ""
    ActiveSheet.Range("I64") = ""
    ActiveSheet.Range("I68") = ""
    ActiveSheet.Range("I72") = ""
    ActiveSheet.Range("I76") = ""
    ActiveSheet.Range("I80") = ""
    ActiveSheet.Range("I84") = ""
    ActiveSheet.Range("I88") = ""
    'MR
    ActiveSheet.Range("T12") = ""
    ActiveSheet.Range("T20") = ""
    ActiveSheet.Range("T24") = ""
    ActiveSheet.Range("T28") = ""
    ActiveSheet.Range("V28") = ""
    ActiveSheet.Range("T32") = ""
    ActiveSheet.Range("V32") = ""
    ActiveSheet.Range("T36") = ""
    ActiveSheet.Range("T40") = ""
    ActiveSheet.Range("T44") = ""
    ActiveSheet.Range("T48") = ""
    ActiveSheet.Range("T52") = ""
    ActiveSheet.Range("T56") = ""
    ActiveSheet.Range("T60") = ""
    ActiveSheet.Range("T64") = ""
    ActiveSheet.Range("T68") = ""
    ActiveSheet.Range("T72") = ""
    ActiveSheet.Range("T76") = ""
    ActiveSheet.Range("T80") = ""
    ActiveSheet.Range("T84") = ""
    ActiveSheet.Range("T88") = ""

    'REKLAMACJA
    ActiveSheet.Range("AE12") = ""
    ActiveSheet.Range("AE16") = ""
    ActiveSheet.Range("AE20") = ""
    ActiveSheet.Range("AE28") = ""
    ActiveSheet.Range("AE40") = ""
    End If
End If

'BOT
ActiveSheet.Range("AM7") = ""
ActiveSheet.Range("AN7") = ""
ActiveSheet.Range("AO7") = ""
ActiveSheet.Range("AP7") = ""
ActiveSheet.Range("AQ7") = ""
ActiveSheet.Range("AR7") = ""
ActiveSheet.Range("AS7") = ""
ActiveSheet.Range("AT7") = ""
ActiveSheet.Range("AU7") = ""
ActiveSheet.Range("AV7") = ""
ActiveSheet.Range("AW7") = ""
ActiveSheet.Range("AX7") = ""
ActiveSheet.Range("AY7") = ""
ActiveSheet.Range("AZ7") = ""
ActiveSheet.Range("BA7") = ""
ActiveSheet.Range("BB7") = ""
ActiveSheet.Range("BC7") = ""
ActiveSheet.Range("BD7") = ""
ActiveSheet.Range("BE7") = ""
ActiveSheet.Range("BF7") = ""
ActiveSheet.Range("BG7") = ""
ActiveSheet.Range("BH7") = ""
ActiveSheet.Range("BI7") = ""

End Function

Function usunFiltry()

Dim lo As ListObject
  
  For Each lo In Worksheets("Zamowienia Profil").ListObjects
    lo.AutoFilter.ShowAllData
  Next lo


   For Each lo In Worksheets("Zamowienia Center").ListObjects
    lo.AutoFilter.ShowAllData
  Next lo


   For Each lo In Worksheets("Zamowienia Bold Center").ListObjects
    lo.AutoFilter.ShowAllData
  Next lo

     For Each lo In Worksheets("Zamowienia Bold Profil").ListObjects
    lo.AutoFilter.ShowAllData
  Next lo

     For Each lo In Worksheets("Reklamacje").ListObjects
    lo.AutoFilter.ShowAllData
  Next lo

      'For Each lo In Worksheets("Rozchody Przychody").ListObjects
    'lo.AutoFilter.ShowAllData
  'Next lo

End Function

Public Sub zablokujMagazyn()

Call otworzMagazynCentralny

'Protect worksheet with a password
With Sheets("Zapas magazynowy oscieznice")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zapas magazynowy skrzydla")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zapas magazynowy szklenie")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zapas magazynowy blachy")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zapas magazynowy uszczelki")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zapas magazynowy okucia")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zapas magazynowy pochwyty")
.Protect Password:="", AllowFiltering:=True
End With
With Sheets("Zapas magazynowy pozostale")
.Protect Password:="", AllowFiltering:=True
End With
'With Sheets("Rozchody Przychody")
'.Protect Password:="", AllowFiltering:=True
'End With


End Sub


Public Sub odblokujMagazyn()

Call otworzMagazynCentralny

Sheets("Zapas magazynowy oscieznice").Unprotect Password:=""
Sheets("Zapas magazynowy skrzydla").Unprotect Password:=""
Sheets("Zapas magazynowy szklenie").Unprotect Password:=""
Sheets("Zapas magazynowy blachy").Unprotect Password:=""
Sheets("Zapas magazynowy uszczelki").Unprotect Password:=""
Sheets("Zapas magazynowy okucia").Unprotect Password:=""
Sheets("Zapas magazynowy pochwyty").Unprotect Password:=""
Sheets("Zapas magazynowy pozostale").Unprotect Password:=""
'Sheets("Rozchody Przychody").Unprotect Password:=""

  For Each lo In Worksheets("Zapas magazynowy oscieznice").ListObjects
   lo.AutoFilter.ShowAllData
  Next lo

  For Each lo In Worksheets("Zapas magazynowy skrzydla").ListObjects
     lo.AutoFilter.ShowAllData
  Next lo

  For Each lo In Worksheets("Zapas magazynowy szklenie").ListObjects
     lo.AutoFilter.ShowAllData
  Next lo

  For Each lo In Worksheets("Zapas magazynowy blachy").ListObjects
     lo.AutoFilter.ShowAllData
  Next lo

  For Each lo In Worksheets("Zapas magazynowy okucia").ListObjects
     lo.AutoFilter.ShowAllData
  Next lo

  For Each lo In Worksheets("Zapas magazynowy pochwyty").ListObjects
     lo.AutoFilter.ShowAllData
  Next lo
   For Each lo In Worksheets("Zapas magazynowy uszczelki").ListObjects
     lo.AutoFilter.ShowAllData
  Next lo
   For Each lo In Worksheets("Zapas magazynowy pozostale").ListObjects
     lo.AutoFilter.ShowAllData
  Next lo

End Sub

Public Sub zablokujZamowienia()

With Sheets("Zamowienia Profil")
.Protect Password:="", AllowFiltering:=True, AllowFormattingCells:=True
End With
With Sheets("Zamowienia Center")
.Protect Password:="", AllowFiltering:=True, AllowFormattingCells:=True
End With
With Sheets("Zamowienia Bold Profil")
.Protect Password:="", AllowFiltering:=True, AllowFormattingCells:=True
End With
With Sheets("Zamowienia Bold Center")
.Protect Password:="", AllowFiltering:=True, AllowFormattingCells:=True
End With
With Sheets("Reklamacje")
.Protect Password:="", AllowFiltering:=True, AllowFormattingCells:=True
End With

End Sub

Public Sub odblokujZamowienia()


Sheets("Zamowienia Profil").Unprotect Password:=""
Sheets("Zamowienia Center").Unprotect Password:=""
Sheets("Zamowienia Bold Profil").Unprotect Password:=""
Sheets("Zamowienia Bold Center").Unprotect Password:=""
Sheets("Zamowienia Profil INTERIOR").Unprotect Password:=""
Sheets("Zamowienia Center INTERIOR").Unprotect Password:=""
Sheets("Reklamacje").Unprotect Password:=""

End Sub

Public Sub sciagnijKomponent(idKomponentu, ilosc, iloscNaKomplet, magazyn, typMagazynu)

Dim komorka As Range
Dim adresKomorkiIlosc

Call otworzMagazynCentralny

Select Case magazyn
Case "oscieznice"
Worksheets("Zapas magazynowy oscieznice").Activate
Case "skrzydla"
Worksheets("Zapas magazynowy skrzydla").Activate
Case "szklenie"
Worksheets("Zapas magazynowy szklenie").Activate
Case "blachy"
Worksheets("Zapas magazynowy blachy").Activate
Case "pochwyty"
Worksheets("Zapas magazynowy pochwyty").Activate
Case "uszczelki"
Worksheets("Zapas magazynowy uszczelki").Activate
Case "okucia"
Worksheets("Zapas magazynowy okucia").Activate
Case "pozostale"
Worksheets("Zapas magazynowy pozostale").Activate
End Select

Set komorka = ActiveSheet.Range("M4:M5000").Find(idKomponentu, LookIn:=xlValues)

Dim adresMagazynu As String

If typMagazynu = "BUKOWA" Then
    adresMagazynu = "F"
ElseIf typMagazynu = "MARKLOWICKA" Then
    adresMagazynu = "G"
End If

adresKomorkiIlosc = Replace(komorka.Address, "M", adresMagazynu)
adresKomorkiIlosc = Replace(adresKomorkiIlosc, "$", "")

ActiveSheet.Range(adresKomorkiIlosc).Activate
ActiveCell = ActiveCell - (ilosc * iloscNaKomplet)

End Sub

Sub dodajReklamacjeBtn()

Dim typZamowienia, nrZlecenia, coReklamowane, ilosc, powodReklamacji As Variant
Dim daneReklamacji As Collection

typZamowienia = ActiveSheet.Range("AE12")
nrZlecenia = ActiveSheet.Range("AE16")
coReklamowane = ActiveSheet.Range("AE20")
ilosc = ActiveSheet.Range("AE28")
powodReklamacji = ActiveSheet.Range("AE40")

Set daneReklamacji = pobierzDaneZamowieniaDoReklamacji(nrZlecenia, typZamowienia, ilosc)

daneReklamacji.Add powodReklamacji, "powodReklamacji"
daneReklamacji.Add coReklamowane, "coReklamowane"

Call procesujReklamacje(daneReklamacji)

End Sub

Function pobierzDaneZamowieniaDoReklamacji(numerZlecenia, typZamowienia, ilosc) As Object
    Set pobierzDaneZamowieniaDoReklamacji = New Collection
    Dim ws As Worksheet
    Dim daneZamowienia As Collection
    Set daneZamowienia = New Collection

    Select Case typZamowienia
        Case "CENTER"
            Set ws = ThisWorkbook.Sheets("Zamowienia Center")
        Case "PROFIL"
            Set ws = ThisWorkbook.Sheets("Zamowienia Profil")
        Case "BOLD"
            Set ws = ThisWorkbook.Sheets("Zamowienia WZ")
        Case Else
            PobierzWartosciPoNumerzeZlecenia = "Nieznany typ zam—wienia"
            Exit Function
    End Select


    Dim ostatniWiersz As Long
    ostatniWiersz = ws.Cells(ws.Rows.Count, 1).End(xlUp).Row

    Dim i As Long
    For i = 1 To ostatniWiersz
        If ws.Cells(i, 1).Value = numerZlecenia Then

            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 1).Value, "numerZlecenia"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 2).Value, "kolekcja"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 3).Value, "modelDrzwi"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 4).Value, "szerokosc"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 5).Value, "kierunek"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 6).Value, "kolorSkrzydla"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 7).Value, "system"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 8).Value, "ilosc"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 9).Value, "dataZamowienia"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 10).Value, "nazwaFirmy"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 19).Value, "dzienProdukcji"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 21).Value, "okucia"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 22).Value, "kolorProgu"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 23).Value, "oscieznica"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 24).Value, "regulacjaOscieznicy"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 25).Value, "kolorOscieznicy"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 26).Value, "wysokosc"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 27).Value, "wizjer"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 28).Value, "uwagi"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 33).Value, "uwagi2"
            pobierzDaneZamowieniaDoReklamacji.Add ws.Cells(i, 37).Value, "numerZamowienia"
            pobierzDaneZamowieniaDoReklamacji.Add typZamowienia, "typZamowienia"

            Exit Function
        End If
    Next i

    pobierzDaneZamowieniaDoReklamacji = "Numer zlecenia nie znaleziony"
End Function

Function procesujReklamacje(daneReklamacji)

     Dim kto, coReklamowane, rodzajSzklenia As Variant

    kto = Application.InputBox("Podaj imie")

    If kto = False Or kto = "" Or IsNumeric(kto) Then
    MsgBox "Prosze uzupelnic imie"
    Exit Function
    End If

    coReklamowane = daneReklamacji("coReklamowane")

    Call dodajReklamacjeDoArkusza(daneReklamacji, kto)

End Function

Public Function dodajReklamacjeDoArkusza(daneReklamacji, kto)


Call odblokujZamowienia

Dim data As Date
Dim arkuszReklamacji As Worksheet
Dim nowyRzad As ListRow
Dim wierszeTabeli As ListObjects
Dim numerReklamacji As Integer

Dim modelDrzwi, szklenie, system, typZamowienia, numerZlecenia, nazwaFirmy, dataZamowienia, dzienProdukcji, ilosc, coReklamowane, kolorSkrzydla, kolorOscieznicy, typProgu, kolorProgu, szerokosc, kierunek, wysokosc, okucia, wizjer, powodReklamacji, oscieznica, regulacjaOscieznicy, kolekcja, numerZamowienia As Variant

kolekcja = daneReklamacji("kolekcja")
modelDrzwi = daneReklamacji("modelDrzwi")
system = daneReklamacji("system")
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
wizjer = daneReklamacji("wizjer")
powodReklamacji = daneReklamacji("powodReklamacji")
oscieznica = daneReklamacji("oscieznica")
regulacjaOscieznicy = daneReklamacji("regulacjaOscieznicy")
numerZamowienia = daneReklamacji("numerZamowienia")

data = Date

Application.ScreenUpdating = True

Set arkuszReklamacji = Worksheets("Reklamacje")
arkuszReklamacji.Activate

Range("A2").Activate
numerReklamacji = ActiveCell + 1

Set nowyRzad = arkuszReklamacji.ListObjects("reklamacje").ListRows.Add(1)

With nowyRzad
.Range(1) = numerReklamacji
.Range(2) = kolekcja
.Range(3) = modelDrzwi
.Range(4) = szerokosc
.Range(5) = kierunek
.Range(6) = kolorSkrzydla
.Range(7) = system
.Range(8) = ilosc
.Range(9) = data
.Range(10) = nazwaFirmy
.Range(17) = powodReklamacji
.Range(19) = dzienProdukcji
.Range(21) = okucia
.Range(22) = kolorProgu
.Range(23) = oscieznica
.Range(24) = regulacjaOscieznicy
.Range(25) = kolorOscieznicy
.Range(26) = wysokosc
.Range(27) = wizjer
.Range(28) = uwagi
.Range(33) = uwagi2
.Range(39) = UCase(kto)
.Range(40) = numerZamowienia
End With


Worksheets("Dodawanie zamowienia").Activate
Call clearForm(kto)

Call zablokujZamowienia

MsgBox "Pomyslnie dodano reklamacje!"

End Function

Function procesujPoszerzenieBoczne(jsonString As String) As String

    Dim json As Object
    Dim item As Object
    Dim i As Long
    Dim poszerzenieStronaKlamkowa As String
    Dim poszerzenieStronaZawiasowa As String
    Dim poszerzeniaString As String

    poszerzenieStronaKlamkowa = "NIE"
    poszerzenieStronaZawiasowa = "NIE"
    poszerzeniaString = ""

    ' Parsowanie JSON

    Set json = JsonConverter.ParseJson(jsonString)

    ' Przejúcie przez wszystkie elementy
    For i = 1 To json.Count
        Set item = json(i)

        Dim nazwaPodwaliny As String
        nazwaPodwaliny = item("Nazwa")

        If InStr(1, nazwaPodwaliny, "przeciwklamkowa", vbTextCompare) > 0 Then
            poszerzenieStronaKlamkowa = nazwaPodwaliny
        ElseIf InStr(1, nazwaPodwaliny, "klamkowa", vbTextCompare) > 0 Then
            poszerzenieStronaZawiasowa = nazwaPodwaliny
        End If
    Next i

    ' Budowanie stringa wynikowego
    If poszerzenieStronaKlamkowa <> "NIE" Then
        poszerzeniaString = poszerzenieStronaKlamkowa
    End If

    If poszerzenieStronaZawiasowa <> "NIE" Then
        If poszerzeniaString <> "" Then
            poszerzeniaString = poszerzeniaString & ", "
        End If
        poszerzeniaString = poszerzeniaString & poszerzenieStronaZawiasowa
    End If

    procesujPoszerzenieBoczne = poszerzeniaString

End Function









