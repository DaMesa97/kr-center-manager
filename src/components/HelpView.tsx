import { useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { marked } from 'marked'
import packageJson from '../../package.json'
import architekturaMd from '../../docs/ARCHITEKTURA.md?raw'

// =====================================================================
// Pomoc / instrukcja obsługi — pełna dokumentacja aplikacji.
// Sekcje z nawigacją boczną i wyszukiwarką (filtruje po tytule i słowach
// kluczowych). Treść trzymamy tu, w kodzie — zero zależności od sieci.
// =====================================================================

type Section = {
  id: string
  title: string
  keywords: string // do wyszukiwarki (małe litery)
  body: React.ReactNode
}

const SECTIONS: Section[] = [
  // ── 0. Co nowego ────────────────────────────────────────────────────
  {
    id: 'co-nowego',
    title: '✨ Co nowego',
    keywords: 'naświetle dostawka boczna b okucia liczba dostawek receptury zdjęcia partie bastion ość cnc skręcanie komplet etapów przeciąganie plan produkcji drag drop klawiatura tab ctrl enter disting plus noga sta brak receptury filtr system model przewijanie formularz zlecenia błędy erp optima rozwiązane poza systemem magazyn pobrania komponent do zaplanowania produkt licznik titan osobno statystyki zestaw nowości zmiany changelog wersja beta podpowiedź pilne na zapas szybciej para disting plus titan dzień wolny święto przerwa zaległe strzałki kolejność wstrzymana reklamacja stare zlecenia ukryto stare pokaż hala karta zlecenia kliknięcie plan produkcji kategoria zatwierdź tydzień kierownik działu podgląd plan dnia titan disting plus gotowe już odhaczony reklamacje stanowisko eksport csv druk offline przerwij cofanie korekta pz mm kor błąd wczytania spróbuj ponownie menu logistyka ekran startowy zlecenia wydane hala obsada problem z hali następne przyjąłem wstrzymaj odhacz szybkie filtry pokaż tylko widoki zapisz widok pilne po terminie akcje masowe zaznaczone zmień dzień produkcji hurtem kolumny biuro produkcja dane z na żywo wspólny okres audyt historia zmian kto zmienił szczegóły otwórz zlecenie statystyki cała firma okres dziś wczoraj tydzień miesiąc zakres przyjęte wydane średni czas realizacji',
    body: (
      <>
        <h4>Wersja 1.1.72: brak receptury naświetla i dostawek</h4>
        <ul>
          <li>Zlecenie STA z naświetlem lub dostawką, do którego nie pasuje żadna receptura (np. inny kolor, rozmiar albo wymiar), pokazuje „Brak receptury: Naświetle / Dostawka boczna A / B”.</li>
        </ul>
        <h4>Wersja 1.1.71: receptury naświetli i dostawek STA</h4>
        <ul>
          <li>Receptury: nowe części „Dostawka boczna B” i „Naświetle/dostawka — okucia” (dotychczasowa „Dostawka boczna” to dostawka A).</li>
          <li>Receptury: nowe warunki „Ma naświetle”, „Liczba dostawek” i „Naświetle lub dostawka” — liczone z wymiarów zlecenia.</li>
          <li>Zdjęcia zleceń otwierają się przez bezpieczne, czasowe linki.</li>
        </ul>
        <h4>Wersja 1.1.70: mniejsze pola etapów partii Bastion</h4>
        <ul>
          <li>Bastion → Partie: pola etapów partii mają ten sam rozmiar co w tabelach zleceń (w 1.1.67 były powiększone).</li>
        </ul>
        <h4>Wersja 1.1.69: ilość etykiet Bastion jak w arkuszu</h4>
        <ul>
          <li>Bastion: ilość etykiet liczy się sama dla każdego zlecenia — także z Excela i z konfiguratora — według reguły z arkusza: ilość × mnożnik ościeżnicy, kolekcja LACOBEL dodatkowo +1 na sztukę. Mnożniki są w Konfiguracja → Bastion → Ościeżnice/Zabudowy (kolumna „Etykiety”); lista ościeżnic uzupełniona o nazwy z arkusza.</li>
        </ul>
        <h4>Wersja 1.1.68: tabela partii Bastion bez rozciągania</h4>
        <ul>
          <li>Bastion → Partie: tabela ma szerokość treści i trzyma się lewej strony — na szerokim monitorze kolumny nie rozjeżdżają się na cały ekran.</li>
        </ul>
        <h4>Wersja 1.1.67: partie Bastion w całości, plan przeciąganiem, formularz z klawiatury</h4>
        <ul>
          <li>Bastion → Partie: komplet etapów partii (panele i opaski) wpisuje <b>OŚĆ CNC</b> na każdym zleceniu partii; cofnięcie etapu partii zdejmuje ten wpis z zleceń jeszcze nieskręconych. <b>Skręcanie</b> ościeżnic odblokowuje się dopiero po komplecie etapów partii — do tego czasu przyciski i komórka OŚĆ SKR. pokazują, czego brakuje. Pola etapów partii są większe.</li>
          <li>Produkcja → Plan: zlecenia można <b>przeciągać</b> — z listy „Do zaplanowania” na listę dnia (w wybrane miejsce) albo na kafel dnia u góry, a w dniu zmieniać kolejność i przenosić między dniami. Strzałki ▲▼ i lista dni działają jak dotąd.</li>
          <li>Formularz zlecenia obsłużysz samą klawiaturą: Tab przechodzi też przez listy z szukajką (Enter / strzałka otwiera, litera od razu szuka, Esc zamyka), kursor startuje w pierwszym polu, <b>Ctrl+Enter</b> zapisuje.</li>
          <li>STA: noga pary Disting Plus nie pokazuje już „brak receptury” — receptura i rezerwacje całej pary są na nodze Disting, a status magazynowy nogi STA jest z niej przepisany (z dopiskiem skąd).</li>
        </ul>
        <h4>Wersja 1.1.66: magazyn pobrania przy pozycji receptury</h4>
        <ul>
          <li>Magazyn → Receptury: przy każdej pozycji receptury kolumna <b>Magazyn</b>. Domyślnie „wg części” (jak dotąd, np. okucia Disting z Bukowej); wybrany magazyn dotyczy tylko tej pozycji — np. w etapie skrzydła skrzydło z Marklowickiej, a uszczelka z Bukowej. Rezerwacje i WZ idą z ustawionego magazynu.</li>
          <li>Pole „Magazyn pobrania” przy komponencie (1.1.65) wycofane — ustawia się w recepturze.</li>
        </ul>
        <h4>Wersja 1.1.65: filtr System i Model, przewijany formularz zlecenia, magazyn pobrania</h4>
        <ul>
          <li>Listy zleceń STA, Disting, ST i Bastion: nad tabelą listy wyboru <b>System</b> i <b>Model</b> — dokładna wartość, np. sam DISTING bez DISTING PLUS. Lista modeli zawęża się do wybranego systemu; filtry wchodzą do zapisanych widoków i „Wyczyść filtry”.</li>
          <li>Okno dodawania i edycji zlecenia znów się przewija przy niskim oknie albo długiej liście braków — przycisk zapisu jest zawsze widoczny.</li>
          <li>Weryfikacja → Błędy ERP (Optima): kierownik może zamknąć błąd przyciskiem <b>Rozwiązane poza systemem</b> (z powodem; zostaje ślad kto i kiedy). Nowy błąd z Optimy dla tego zlecenia znów je pokaże.</li>
        </ul>
        <h4>Wersja 1.1.64: większe „Do zaplanowania” w Planie produkcji</h4>
        <ul>
          <li>Plan produkcji: lista <b>Do zaplanowania</b> stoi teraz obok dnia, na równi z nim — większy nagłówek z licznikiem zleceń i kolumna <b>Produkt</b> (model, kolor, rozmiar). Na węższym ekranie lista jest pod dniem.</li>
        </ul>
        <h4>Wersja 1.1.63: Titan osobno w Statystykach</h4>
        <ul>
          <li>Statystyki mają nową zakładkę <b>Titan</b>. Zestaw Titan (skrzydło STA + ST + Bastion) liczy się w niej raz — nie ma go już w statystykach STA, ST ani Bastionu, także w „Cała firma”, Firmach, Reklamacjach, Czasie realizacji i Konfiguratorze.</li>
          <li>Zestaw jest wydany, gdy wydane są wszystkie trzy zlecenia — data wydania to najpóźniejsza z nich. Zestawy, którym 21.11 dopisano wydanie hurtem przy poprawce synchronizacji z Excelem, liczą się jako wydane, ale nie do czasu realizacji.</li>
          <li>Na hali, w Pulpicie i w Planie produkcji bez zmian — tam Titan dalej jest w swoich działach.</li>
        </ul>
        <h4>Wersja 1.1.62: ujemne stany w Magazynie, Techniczne zamykane z Optimy</h4>
        <ul>
          <li>Magazyn → Stany: nowy filtr <b>Ujemny stan</b> (widoczny, gdy coś jest na minusie). Ujemny stan fizyczny jest na czerwono — po najechaniu podpowiedź: wydano więcej, niż przyjęto, czyli zwykle dostawa nie została przyjęta na PZ albo towar leży na innym magazynie (wtedy MM). Wyrównuje to PZ, MM albo spis z natury.</li>
          <li>Techniczne (TECHNIC 01 i UNI-45) zamykają się same, gdy RO w Optimie jest zrealizowane — zlecenie z arkusza łączy się z RO po numerze RO w numerze zamówienia klienta albo po numerze obcym i firmie. Zlecenia bez numeru klienta trzeba nadal zamknąć w arkuszu.</li>
        </ul>
        <h4>Wersja 1.1.61: Statystyki kategorii za wybrany okres</h4>
        <ul>
          <li>Statystyki STA, Disting, ST, Techniczne, Bastion i Drzwi wewnętrzne mają u góry wybór okresu jak „Cała firma”: Cała historia, Ten rok, Dziś, Wczoraj, Ten tydzień, Ten miesiąc, Poprzedni miesiąc, Zakres… Okres zostaje zapamiętany i jest wspólny dla wszystkich kategorii.</li>
          <li>W okresie: kafle „Przyjęte” i „Wydane” (liczba zleceń i sztuk), czas realizacji i produkcja z wydanych w okresie (dzień po dniu dla okresu do 2 miesięcy), status, top firm, dni tygodnia, modele i kolory — z przyjętych w okresie.</li>
          <li>„Cała firma”: po najechaniu na kafel widać, co znaczą liczby — duża to zlecenia, mała to sztuki (drzwi, skrzydła, okna) w tych zleceniach.</li>
        </ul>
        <h4>Wersja 1.1.60: podpowiedź — robimy szybciej, gdy jest moc</h4>
        <ul>
          <li><b>+ Podpowiedź</b> bierze wszystkie niezaplanowane zlecenia z trasą tego dnia (pn → śr, wt → czw, śr → pt, czw → pn, pt → wt), także te z dalekim terminem — jak jest wolna moc, nie czekamy na ich tydzień. Kolejność od najpilniejszych.</li>
          <li>Na przycisku liczba wszystkich i pilnych, np. „+ Podpowiedź (59, pilne 41)” — pilne to te, które nie mogą czekać do tego samego dnia za tydzień. Po dodaniu nadmiar usuwa się ✕.</li>
        </ul>
        <h4>Wersja 1.1.59: Plan produkcji — podpowiedź pod trasy, pary, dni wolne, kolejność</h4>
        <ul>
          <li><b>+ Podpowiedź</b> dobiera zlecenia pod trasę: produkcja w poniedziałek → klienci z trasą w środę, wtorek → czwartek, środa → piątek, czwartek → poniedziałek, piątek → wtorek. Bierze te, które nie mogą czekać do tego samego dnia za tydzień (także przed przerwą świąteczną). Zlecenia bez trasy (odbiór osobisty) — na dzień przed terminem.</li>
          <li>Przycisk „+ Podpowiedź (N)” jest zawsze widoczny; wyszarzony mówi dlaczego (dzień minął albo nic nie pasuje). Na dni, które minęły, podpowiedzi nie ma — plan na przyszły tydzień: strzałka przy datach w prawym górnym rogu.</li>
          <li>Przy zleceniach Disting Plus i Titan plakietka <b>para:</b> pokazuje drugą część (np. „STA 1234 · pt 19.12”, „bez planu” albo „wydane”) — każdą część planuje jej kategoria.</li>
          <li>Zlecenie zaplanowane na dzień, który później stał się wolny (święto, przerwa firmy), nie znika — pokazuje się na najbliższym dniu roboczym z plakietką „Z …”.</li>
          <li>Strzałki ▲▼ układają tylko zlecenia danego dnia. Zaległe z wcześniejszych dni (opis „zaległe →”) wpisuje się na wybrany dzień z listy dni — jedno kliknięcie nie przepisuje już wszystkich zaległych naraz.</li>
          <li>Moje stanowisko: wstrzymany etap reklamacji pokazuje „⏸ Wstrzymane” z powodem, jak w zwykłych zleceniach.</li>
        </ul>
        <h4>Wersja 1.1.58: bez starych zleceń w Hali i Planie</h4>
        <ul>
          <li><b>Hala</b> i lista <b>Do zaplanowania</b> w Planie produkcji nie pokazują już zleceń zamówionych ponad 60 dni temu, w których w aplikacji nic się nie działo (w etapach tylko jednoliterowe kody z Excela, bez problemu i bez wstrzymania). Przycisk „Ukryto stare: N · Pokaż” wyświetla je z powrotem.</li>
          <li>Plan produkcji: kliknięcie w wiersz zlecenia (w planie dnia i na liście do zaplanowania) otwiera kartę zlecenia ze szczegółami.</li>
        </ul>
        <h4>Wersja 1.1.57: plan produkcji osobno dla każdej kategorii</h4>
        <ul>
          <li><b>Produkcja → Plan</b>: na górze wybór kategorii (STA, Disting, ST, Bastion). Każda kategoria ma swój plan i swoje <b>Zatwierdź tydzień</b>; ✓ przy nazwie oznacza zatwierdzony tydzień. Kierownik działu układa i zatwierdza tylko swoje kategorie, pozostałe widzi w podglądzie.</li>
          <li>Na stanowisku „Plan dnia” pokazuje tylko zlecenia, które to stanowisko robi — plan innej kategorii nie zasłania już kolejki.</li>
          <li>Zlecenia Titan i Disting Plus są „gotowe” w planie po etapach swojej części — nie czekają na etapy robione na zleceniu partnera.</li>
          <li>Gdy dwie osoby odhaczą ten sam etap prawie naraz, druga dostaje informację „już odhaczony” — inicjały pierwszej zostają, magazyn nie zdejmuje drugi raz. Akcja masowa „Etap zrobiony” pomija etapy robione u partnera Disting Plus / Titan.</li>
          <li>Plan liczy dzień po polskim czasie i przechodzi na nowy dzień sam, bez ponownego otwierania ekranu.</li>
        </ul>
        <h4>Wersja 1.1.56: lista zleceń — zmiana dnia hurtem, kolumny Biuro / Produkcja</h4>
        <ul>
          <li><b>Zmień dzień…</b> w pasku zaznaczonych zleceń (kierownik): nowy dzień produkcji dla wielu zleceń naraz. Wydane, anulowane i te, które już mają ten dzień, zostają bez zmian. Zlecenia Disting Plus i Titan zmieniają się razem z powiązanymi.</li>
          <li>Nad listą: <b>Dane z HH:MM · na żywo</b> — kiedy lista ostatnio się zmieniła i czy zmiany z innych komputerów dochodzą same. Przy zerwanym połączeniu pojawia się „Odśwież”.</li>
          <li><b>Kolumny: Wszystkie / Biuro / Produkcja</b> (STA, Disting, ST, Bastion, Techniczne). Biuro widzi firmę, numery, terminy, wydanie i uwagi; Produkcja — model, wymiary, okucia i etapy. Wybór zapamiętuje komputer.</li>
          <li>Statystyki: okres wybrany w jednej zakładce (Firmy, Czas realizacji, Konfigurator, Drzwi wewnętrzne, Reklamacje WZ) przechodzi na pozostałe.</li>
        </ul>
        <h4>Wersja 1.1.55: nowy Audyt</h4>
        <ul>
          <li><b>Analizy → Audyt</b> opisuje zmiany po ludzku, np. „Zmiana · Zlecenie 4405 (PO DRZWI): data wydania, etapy” — z kolumnami Kiedy, Co się stało i Kto.</li>
          <li>Filtry: Czego dotyczy, Co się stało, Kto, okres (Dziś, 7 dni, 30 dni, Wszystko, Zakres) i szukanie. Włączone filtry widać jako plakietki — krzyżyk usuwa jeden, „Wyczyść” wszystkie.</li>
          <li>Kliknięcie wpisu otwiera z boku panel <b>Szczegóły</b>: przed i po zmianie, polskie nazwy pól i przycisk <b>Otwórz zlecenie</b> (także przy rezerwacjach i reklamacjach zlecenia).</li>
        </ul>
        <h4>Wersja 1.1.54: prawdziwy czas realizacji Bastionu, ST i Distingu</h4>
        <ul>
          <li>Statystyki liczą już wydania z codziennej synchronizacji Excela — to dzień, w którym w arkuszu pojawił się „X”. Dotąd były pomijane, więc średni czas realizacji Bastionu, ST i Distingu wychodził z kilkudziesięciu zleceń zamiast z kilkuset.</li>
          <li>Pomijane zostają tylko zlecenia przeniesione hurtem z Excela 06.11 (jedna wspólna data wydania dla ok. 4200 zleceń).</li>
          <li>Dotyczy zakładek kategorii, „Czas realizacji”, „Firmy” i „Cała firma”.</li>
        </ul>
        <h4>Wersja 1.1.53: Statystyki — Cała firma</h4>
        <ul>
          <li>Nowa pierwsza zakładka <b>Statystyki → Cała firma</b>: jeden okres dla wszystkiego na ekranie — Dziś, Wczoraj, Ten tydzień, Ten miesiąc, Poprzedni miesiąc albo własny zakres dat. Okres zostaje zapamiętany.</li>
          <li>Kafle: przyjęte i wydane zlecenia (ze sztukami), po terminie teraz, reklamacje i średni czas realizacji (od zamówienia do wydania).</li>
          <li>Tabela kategorii z wierszem „Cała firma” na dole. Kliknięcie nazwy kategorii otwiera jej szczegółowe statystyki.</li>
          <li>Pary Disting Plus i zestawy Titan liczą się jako jedno zlecenie, anulowane nie liczą się wcale. Zlecenia przeniesione hurtem z Excela 06.11 (jedna wspólna data wydania) są pokazane osobno z gwiazdką.</li>
        </ul>
        <h4>Wersja 1.1.52: hala i wygląd</h4>
        <ul>
          <li>Moje stanowisko i telefon: zadania spoza planu idą wg terminu, nie daty zamówienia.</li>
          <li>Karta NASTĘPNE: najważniejsze dane etapu, reszta pod „więcej”. Zgłoś problem: można dopisać szczegóły przed wysłaniem.</li>
          <li>Telefon: zgłoszony problem widać na karcie zadania; „Cofnij” przez 5 minut, jak na komputerze.</li>
          <li>Większe przyciski na stanowisku i na karcie zlecenia dla hali. Druk: „Etykieta / DoP”.</li>
          <li>„Przyjmij dostawę”: lista pozycji ZD, spóźnione na czerwono; bez otwartych ZD od razu PZ.</li>
          <li>Kierownik magazynu zaznacza „gotowe do fakturowania”. Karta zlecenia dopasowana do ekranu, pasek zaznaczonych na dole, polskie nazwy w Audycie.</li>
        </ul>
        <h4>Wersja 1.1.51: Plan produkcji</h4>
        <ul>
          <li>Nowe: Produkcja → Plan produkcji. Kierownik układa tydzień pn–pt — każdy dzień to zlecenia gotowe tego dnia. Podpowiedź z tras, „Zatwierdź tydzień”.</li>
          <li>Dopisane po zatwierdzeniu mają plakietkę DOPISANE. Co nie zdążyło, wraca na górę dzisiejszego planu z plakietką dnia, np. „Z PT 11.12”.</li>
          <li>Moje stanowisko (też na telefonie): gdy jest plan na dziś, kolejka idzie wg planu (kolumna PLAN, „PLAN 2 / 7” na karcie NASTĘPNE), reszta w sekcji POZA PLANEM.</li>
          <li>Biurko logistyki: kafel „Plan produkcji · x z n gotowe”, plakietka PLAN przy zleceniu, stan GOTOWE / W PRODUKCJI.</li>
          <li>Usunięty nieużywany Plan wydań X/XX. Nową reklamację zakłada też obsługa klienta.</li>
        </ul>
        <h4>Wersja 1.1.50:biuro — potwierdzenia, słownik, plan na karcie</h4>
        <ul>
          <li>Karta zlecenia: „Plan (wstępny)”; gdy firma nie ma dnia trasy — podpowiedź, kogo zapytać; gdy dane firm się nie wczytały — „plan niepewny”. W specyfikacji „Braki” zamiast „Usterki”.</li>
          <li>Szkło: zamawianie szyby i „Zamów szyby (PDF)” tylko u kierownika. W menu Szkło jest w Magazynie dla magazynu, u pozostałych w Produkcji.</li>
          <li>Potwierdzenia przed nieodwracalnym: „Oznacz jako wysłane” i „Zamknij pozycję” w ZD, dezaktywacja klucza API.</li>
          <li>„Pilne” na zaznaczonych podaje, ile się zapisało („PILNE: 18 z 20”), niezapisane zostają zaznaczone. „Etap zrobiony” na zaznaczonych zbiera problemy z magazynem w jedno podsumowanie.</li>
          <li>Formularz: „Zlecenie / Edytuj zlecenie / Nowe zlecenie”; przy anulowanym „Przywrócić może kierownik”; etykieta i DoP z aktualnych danych. Historia zmian przy błędzie ma „Spróbuj ponownie”.</li>
          <li>Użytkownicy: poprawiona legenda ról. Przerwy firmy zmienia tylko administrator.</li>
        </ul>
        <h4>Wersja 1.1.49:problem z hali do końca, także przy reklamacjach</h4>
        <ul>
          <li>Problem zgłoszony przy reklamacji prowadzi prosto do reklamacji: powiadomienie z numerem reklamacji, w Reklamacjach „Przyjąłem” i „Załatwione”. Pulpit i Hala pokazują też problemy z reklamacji.</li>
          <li>„Załatwione” pyta, co zrobiono — odpowiedź dostaje zgłaszający, a na karcie zlecenia zostaje historia problemu.</li>
          <li>Zgłoszenie zdejmuje kierownik albo osoba, która je zgłosiła (odwołanie powiadamia kierowników). Brak szyby, okuć i materiału trafia też do magazynu.</li>
          <li>Pulpit: problemy jako wiersze „nr · powód · czeka / przyjął”, kafel „Po terminie” otwiera listę z filtrem, dane odświeżają się same co minutę.</li>
          <li>Hala i stanowisko: problem liczony raz, na pierwszym niezrobionym etapie. W Bastionie wstrzymany etap zatrzymuje całe zlecenie. Przyciski „Odhacz” nazywają się teraz <b>„Zrobione za…”</b> i <b>„Etap zrobiony…”</b>.</li>
          <li>Reklamacje: kliknięcie zrobionego etapu najpierw pyta „Cofnąć etap?”. Korekta PZ podaje właściwy status ZD.</li>
        </ul>
        <h4>Wersja 1.1.48:szukanie bez zmiany ekranu, dwuklik, magazyn prowadzi do zlecenia</h4>
        <ul>
          <li>Szukanie (Ctrl+K): drzwi wewnętrzne i aluminium otwierają okno szczegółów na miejscu, a zlecenie z archiwum — szczegóły archiwalne, bez zmiany ekranu. Escape zamyka samo szukanie, karta pod nim zostaje.</li>
          <li>„Pokaż na liście” zdejmuje filtry, które chowały zlecenie (szybkie filtry, data, „Tylko TITAN”). Nowy szybki filtr <b>Braki materiału</b> z licznikiem.</li>
          <li><b>Dwuklik</b> w wiersz zlecenia otwiera formularz (kierownik edytuje, reszta podgląd). Pojedynczy klik dalej otwiera kartę.</li>
          <li>Magazyn: numer zlecenia w historii komponentu, rezerwacjach i ruchach otwiera kartę zlecenia. Karta pokazuje „Zostało” do wydania i ma „Odśwież”. Historia komponentu pokazuje korekty KOR z minusem.</li>
          <li>W czasie spisu z blokadą przycisk zapisu w PZ, MM i „Przyjmij dostawę” jest nieaktywny. Zamknięcie okna korekty pyta o porzucenie wpisanych ilości.</li>
          <li>Gdy listy nie udało się wczytać (reklamacje, moje stanowisko, stany, rezerwacje, alerty), widać błąd i „Spróbuj ponownie” zamiast „Brak…”. Szkło ma w nagłówku „Szkło — STA/Disting” i przełącznik.</li>
        </ul>
        <h4>Wersja 1.1.47:termin bez świąt i przerwy firmy; karta zlecenia na miejscu</h4>
        <ul>
          <li><b>Termin</b> zlecenia liczy dni robocze bez świąt i bez przerwy świątecznej firmy — tak samo jak Plan. Liczniki „po terminie” i „zbliża się termin” nie zrobią się czerwone w czasie przerwy. Plan wskazuje ostatnią trasę przed terminem.</li>
          <li>Klik w <b>powiadomienie</b> albo wynik <b>szukania</b> otwiera kartę zlecenia na miejscu — bez zmiany ekranu (np. „Moje stanowisko” zostaje). Przycisk „Pokaż na liście” prowadzi do zakładki zlecenia.</li>
          <li><b>Historia etapów</b> na karcie zlecenia jest widoczna także dla biura i hali.</li>
          <li>„Edytuj” na karcie otwartej np. z ekranu Hala przełącza na zakładkę zlecenia i otwiera właściwy formularz.</li>
          <li>Akcje na zaznaczonych zleceniach (druk, Pilne, etapy) działają tylko na widocznych; ukryte filtrem są policzone na pasku z przyciskiem „Odznacz ukryte”. W „Etap zrobiony…” trzeba wybrać, kto zrobił.</li>
          <li>Przerwy firmy: pytanie przed usunięciem. „Przyjmij dostawę”: gdy listy ZD nie udało się wczytać, widać to od razu, z „Spróbuj ponownie”.</li>
        </ul>
        <h4>Wersja 1.1.46:numer zamówienia klienta na stanowisku; korekta MM oddaje rezerwacje</h4>
        <ul>
          <li><b>Moje stanowisko</b> i ekran <b>Hala</b>: przy zleceniu widać <b>numer zamówienia klienta</b> — pod nazwą firmy w tabeli, na karcie NASTĘPNE, w oknie „Kto zrobił?” i na telefonie.</li>
          <li>Korekta / storno <b>MM</b>: rezerwacje zleceń, które po korekcie nie mieszczą się na magazynie docelowym, wracają razem z towarem na magazyn źródłowy. Po zapisie okno mówi, ile rezerwacji wróciło.</li>
          <li>Korekta <b>PZ z zamówienia ZD</b>: okno mówi przed zapisem, że zrealizowane ZD wróci do „częściowo przyjęte”, a po zapisie pokazuje, które ZD znów czeka na dostawę.</li>
          <li>Biuro znów może zrobić WZ reklamacyjny w drzwiach wewnętrznych. „Podpisana” na umowie ma czerwone potwierdzenie.</li>
        </ul>
        <h4>Wersja 1.1.45:Przyjmij dostawę — najpierw ZD czy bez ZD; okno zlecenia znów się przewija</h4>
        <ul>
          <li><b>Przyjmij dostawę</b> (Stany, Przyjęcia) pyta najpierw: dostawa do zamówienia u dostawcy (ZD) czy bez ZD. Lista otwartych ZD ma szukajkę (numer, dostawca, komponent); ZD wybranego magazynu są na górze.</li>
          <li>Przyjęcie z ZD: „<b>Wpisz wszystko jak w zamówieniu</b>”, przycisk „= zostało” w każdym wierszu i podsumowanie pod tabelą (komplet / częściowe / brak). Kliknięcie obok okna pyta, zanim skasuje wpisane ilości.</li>
          <li>Gdy w magazynie trwa <b>spis z blokadą ruchów</b>, ostrzeżenie widać od razu po wyborze magazynu (PZ, MM, przyjęcie z ZD).</li>
          <li>Lista ZD: szukajka, domyślny filtr „<b>Do przyjęcia</b>” (wysłane i częściowe, komputer go pamięta), zielony „Przyjmij” w wierszu, spóźniona dostawa na czerwono.</li>
          <li>Okno edycji zlecenia znów się <b>przewija</b> — przy długim zleceniu pasek „Zapisz zamówienie” był ucięty. Zaznaczenie tekstu w tabeli zleceń (żeby go skopiować) nie otwiera już zlecenia.</li>
        </ul>
        <h4>Wersja 1.1.44: Plan — przerwa świąteczna firmy</h4>
        <ul>
          <li>Plan na karcie zlecenia uwzględnia <b>przerwy w pracy firmy</b>. Trasa, która wypada w przerwie, idzie na pierwszą trasę klienta po przerwie, a „gotowe do” liczy się bez dni przerwy. Pod planem jest dopisek, np. „trasa cz 24.12 wypada w przerwie (Przerwa świąteczna) — pierwsza trasa po przerwie”.</li>
          <li>Wpisana jest <b>przerwa świąteczna 21.12.2026 – 11.01.2027</b> (oba dni włącznie).</li>
          <li>Przerwy są w <b>Ustawienia → Konfiguracja → Terminy realizacji</b>, pod regułami terminów: lista, „Dodaj przerwę” (nazwa, od, do) i „Usuń”. Zmienia je tylko administrator.</li>
        </ul>
        <h4>Wersja 1.1.43: Plan — trasa w święto idzie tydzień naprzód</h4>
        <ul>
          <li>Gdy trasa klienta wypada w święto, Plan przesuwa ją o tydzień naprzód (nie wstecz) i pisze o tym pod spodem, np. „trasa pt 25.12 wypada w święto — przesunięta tydzień naprzód”. Gdy kolejny tydzień też jest świętem (1.01) — następny.</li>
        </ul>
        <h4>Wersja 1.1.42: karta zlecenia — wstępny plan na trasę</h4>
        <ul>
          <li>Nowy kafelek <b>Plan</b> na karcie zlecenia: „gotowe do cz 04.02 → trasa pn 08.02”. Program bierze termin z reguł terminów i dzień trasy klienta (z danych firmy, a gdy go brak — z dnia produkcji zlecenia) i wybiera ostatnią trasę klienta przed terminem. „Gotowe do” to dzień produkcji — 2 dni robocze przed trasą, jak na Biurku logistyki. Trasa, która wypada w święto, idzie tydzień naprzód (od 1.1.43).</li>
          <li>Jeśli przed terminem nie da się już zdążyć na żadną trasę, Plan jest czerwony i podaje najbliższą możliwą trasę.</li>
          <li>Odbiór osobisty — bez planu trasy; firma bez dnia trasy — podpowiedź, żeby go uzupełnić.</li>
        </ul>
        <h4>Wersja 1.1.41: karta zlecenia — prawdziwy termin</h4>
        <ul>
          <li>Kafelek <b>Termin</b> na karcie zlecenia pokazuje teraz datę terminu z reguł terminów (np. „30.12.2026 (14 dni rob.)”; z naświetlem/dostawką 42 dni, Bastion 56). Wcześniej pokazywał, ile dni minęło od zamówienia — to jest teraz osobną linijką pod spodem („zamówione 1 dzień roboczy temu”), razem z nazwą reguły.</li>
        </ul>
        <h4>Wersja 1.1.40: lista zleceń — szybkie filtry, zapisane widoki, akcje na wielu zleceniach</h4>
        <ul>
          <li><b>Pokaż tylko</b> (nad listą zleceń): przyciski <b>Pilne</b>, <b>Problem z hali</b>, <b>Wstrzymane</b>, <b>Po terminie</b>, <b>Zbliża się termin</b> — przy każdym liczba zleceń na tej liście. Klik włącza, drugi klik wyłącza. Kilka naraz = zlecenia z dowolnym z nich (np. Pilne + Po terminie). Działają razem z wyszukiwarką, dniem, datą i wykonawcą.</li>
          <li><b>Wyczyść wszystko</b> — jednym kliknięciem wraca do pełnej listy niewydanych zleceń.</li>
          <li><b>Moje widoki</b>: ustaw filtry, kliknij „+ Zapisz widok” i nadaj nazwę (np. „Środa do pakowania”). Widok pojawi się nad listą w każdej kategorii — klik ustawia zapisane filtry, ✕ usuwa widok. Widoki są osobne dla każdej osoby i zapamiętane na tym komputerze.</li>
          <li><b>Akcje na zaznaczonych</b> (kierownicy): po zaznaczeniu kilku zleceń, obok „Drukuj komplet”, są <b>Pilne</b> / „Zdejmij PILNE”, <b>„Etap zrobiony…”</b> (wybierasz etap i kto zrobił) i <b>„Wstrzymaj etap…”</b> (z powodem). Okno pokazuje, ile zleceń się zmieni, a które zostaną pominięte (etap już zrobiony, wstrzymany albo nie dotyczy). Zlecenia z brakami w magazynie nie są odhaczane hurtem — okno je wymienia, odhaczasz je pojedynczo.</li>
          <li>Pusta lista mówi, że to przez filtry, i podpowiada „Wyczyść filtry”.</li>
        </ul>
        <h4>Wersja 1.1.39: hala — problem dociera do kierownika, karta „Następne”, ekran Hala</h4>
        <ul>
          <li><b>Zgłoś problem</b> (Moje stanowisko): zamiast pisania — duże przyciski z powodami: Brak szyby, Brak okuć, Brak materiału, Uszkodzony element, Niejasny rysunek; „Inne…” pozwala wpisać własny.</li>
          <li><b>Problem dociera do kierownika</b>: kierownicy dostają powiadomienie z numerem zlecenia i powodem (kierownik działu — tylko ze swoich kategorii). Na karcie zlecenia i w Hali kierownik klika <b>„Przyjąłem”</b> — pracownik widzi przy zleceniu „kierownik przyjął — KP, 11.12 09:12” i dostaje powiadomienie. Po <b>„Załatwione”</b> flaga znika, a pracownik dostaje powiadomienie, że może pracować dalej. Pulpit przy każdym problemie pokazuje, czy ktoś go już przyjął.</li>
          <li><b>Karta „NASTĘPNE”</b> na górze Mojego stanowiska: pierwsze gotowe zadanie w dużym formacie — numer, PILNE, klient, model, etap, uwagi biura i duże przyciski: ✓ Oznacz zrobione, Drukuj etykietę, Zgłoś problem. Lista pod spodem działa jak dotąd.</li>
          <li><b>Hala</b> (Produkcja → Hala — kolejki i obsada, dla kierowników): kafelki etapów jednej kategorii (STA, Disting, ST, Bastion) — ile gotowe, czeka, wstrzymane, z problemem, kto obsadza i ile dni ma najstarsze gotowe zlecenie. Klik w kafelek pokazuje listę zleceń: <b>„Zrobione za…”</b> (wybierasz, kto zrobił, albo „Ja”), <b>„Wstrzymaj”</b> z powodem / „Zdejmij wstrzymanie”, „Przyjąłem” i „Załatwione” przy problemach (Załatwione pyta „co zrobiono” — wpis trafia do historii problemu na karcie), nad kafelkami reklamacje z problemem tej kategorii, klik w numer otwiera kartę zlecenia bez opuszczania Hali. Po odhaczeniu przez 5 minut jest „Cofnij”. Stan odświeża się co minutę.</li>
          <li><b>Hala → Obsada stanowisk</b>: tabela pracownicy × etapy danej kategorii — zaznaczenie przypisuje etap od razu (kierownik produkcji, kierownik działu, administrator). Widać też konta bez inicjałów, których nie da się wybrać przy odhaczaniu.</li>
          <li>Aluminium (etapy na sztuki) zostaje na Moim stanowisku — w Hali są kategorie z etapami na całym zleceniu.</li>
        </ul>
        <h4>Wersja 1.1.38: menu według pracy, własny ekran startowy, jedno słowo na jedną rzecz</h4>
        <ul>
          <li><b>Menu</b>: nowa grupa <b>Logistyka</b> (Wysyłka, Wysyłki kurierem) — wcześniej siedziały w Produkcji. <b>Szkło</b> przeszło do grupy Magazyn. Pomoc i Zgłoszenia są na dole menu. Magazynierzy mają grupę Magazyn na samej górze.</li>
          <li>Przy długim menu (kierownicy, administratorzy) otwarta jest tylko grupa, w której pracujesz — reszta zwija się sama, liczniki widać przy nazwach grup.</li>
          <li><b>Ekran startowy</b>: na dole menu jest „Zaczynaj od tego ekranu” — program po zalogowaniu otworzy się tam, gdzie chcesz (zapamiętane na tym komputerze). „Przywróć domyślny” wraca do ustawienia dla roli: kierownicy — Pulpit, magazyn — Stany, pracownicy z przypisanymi etapami — Moje stanowisko, pozostali — lista zleceń.</li>
          <li><b>Słownik</b>: „Zlecenia”, nie „Zamówienia” — grupa w menu, tytuły list (Zlecenia STA, Zlecenia Bastion…), przycisk „+ Nowe zlecenie”. Zamówienia to teraz tylko towar od dostawców (Magazyn → Zamawianie → „Do dostawców”). Zlecenie z datą wydania to <b>WYDANE</b> we wszystkich kategoriach (także Bastion i reklamacje), filtr „Ukryj wydane”. „Zrealizowane w Optimie” zostaje — to stan RO w Optimie.</li>
          <li><b>Pulpit</b>: nowa kolejka <b>„Problemy z hali”</b> — numery zleceń, przy których pracownik zgłosił problem; klik otwiera kartę zlecenia.</li>
          <li>Pasek u góry: „17 zleceń po terminie · 16 zbliża się do terminu” (zamiast „zamówień przeterminowanych”).</li>
        </ul>
        <h4>Wersja 1.1.37: karta zlecenia z boku, szukanie w nagłówku, powiadomienia prowadzą do zlecenia</h4>
        <ul>
          <li><b>Karta zlecenia</b>: klik w wiersz listy (STA, Disting, ST, Bastion, Techniczne) otwiera kartę z prawej strony — lista zostaje obok, klik w inny wiersz pokazuje kolejne zlecenie, <b>Esc</b> albo ✕ zamyka. Na karcie: gdzie jest zlecenie (Produkcja → Wydane → W trasie), termin, Optima (RO), problem z hali, etapy z inicjałami i godziną odhaczenia, specyfikacja, magazyn (braki i rezerwacje) i historia etapów. Przyciski: Edytuj (kierownik) / Pełne dane zlecenia, Komentarze, Drukuj etykietę, Historia zmian.</li>
          <li><b>Dwuklik</b> w wiersz otwiera formularz zlecenia od razu, jak dotąd.</li>
          <li><b>Szukaj zlecenia</b>: pole w górnym pasku (to samo co Ctrl+K) — numer, firma, nr klienta, model ze wszystkich kategorii i archiwum. Wybrany wynik otwiera od razu kartę zlecenia.</li>
          <li><b>Powiadomienia</b>: klik w „Zamówienie do weryfikacji” albo błąd Optimy przewija Weryfikację do tego zlecenia i podświetla je na żółto. Wzmianka w komentarzu otwiera kartę zlecenia.</li>
        </ul>
        <h4>Wersja 1.1.36: korekta PZ i MM, błąd wczytania zamiast pustej listy</h4>
        <ul>
          <li><b>Korekta PZ / MM</b> (kierownik): Magazyn → Dokumenty PZ / MM → „Podgląd” → <b>„Korekta dokumentu…”</b>. Wpisujesz, ile faktycznie przyjęto albo przesunięto (tylko mniej niż na dokumencie), i powód. Różnica schodzi ze stanu (przy MM wraca na magazyn, z którego przesunięto), a przy PZ z zamówienia ZD zmniejsza się też przyjęta ilość na ZD. W historii ruchów zostaje ruch <b>KOR</b> z powodem (filtr „KOR”). Brakujący towar przyjmuje się nowym PZ.</li>
          <li><b>Błąd wczytania nie udaje pustej listy</b>: gdy lista zleceń albo magazynu nie wczyta się (np. zerwany internet), zamiast „Brak zamówień…” widać „Nie udało się wczytać listy — to nie znaczy, że jest pusta” i przycisk <b>„Spróbuj ponownie”</b>. Gdy odświeżenie listy z danymi się nie uda, nad tabelą jest pasek „lista może być nieaktualna”.</li>
          <li>Nieudane wczytanie po przełączeniu kategorii nie pokazuje już zleceń z poprzedniej kategorii.</li>
        </ul>
        <h4>Wersja 1.1.24: okapnik, słowniki ST, części receptur Inne 2–5</h4>
        <ul>
          <li><b>Okapnik</b> (zgłoszenie #171): nowy słownik w Konfiguracji → Słowniki dla STA, Disting i ST, pole „Okapnik” w formularzu zlecenia, kolumna OKAPNIK w tabelach produkcji, na stanowisku i w etykietach oraz kryterium „Okapnik” w recepturach magazynu.</li>
          <li><b>Słowniki ST</b> (#169): „Panele dekoracyjne” i „Zaczepy” jak w STA i Disting. Receptury dopasowują po nich kryteriami „Panel dekoracyjny” i „Zaczep”. W tabeli ST nowe kolumny PANEL DEKORACYJNY, ZACZEP i OKAPNIK.</li>
          <li><b>Receptury: części Inne 2 … Inne 5</b> (#170): w „Inne” dwie receptury z tym samym zestawem kryteriów (np. okapnik i listwa, obie tylko po modelu) konkurowały i schodziła jedna. Drugą daj do „Inne 2” — każda część schodzi osobno. Magazyn tych części jest taki sam jak dla „Inne”.</li>
        </ul>
        <h4>Wersja 1.1.23: poprawka „Coś poszło nie tak” w tabelach</h4>
        <ul>
          <li><b>Tabele z kolumnami chowanymi na wąskim ekranie</b> (m.in. historia komponentu, Komponenty, Stany, Alerty, tabele zleceń): przy niektórych szerokościach tabela przełączała się w kółko między widokiem pełnym a złożonym i aplikacja pokazywała „Coś poszło nie tak” (zgłoszenie #172, historia „Karton 2095 z otworem”). Naprawione.</li>
        </ul>
        <h4>Wersja 1.1.20: WZ reklamacyjny — czytelniejszy dokument dla klienta</h4>
        <ul>
          <li><b>Dokument dla klienta (PDF)</b>: tabela pozycji bez kolumny „Kod” — kod z Optimy powtarzał nazwę i łamał się na kilka linii. Teraz każda pozycja to jedna linia: nazwa, ilość, j.m. i uwagi.</li>
        </ul>
        <h4>Wersja 1.1.19: WZ reklamacyjny do zleceń drzwi wewnętrznych</h4>
        <ul>
          <li><b>Zamówienia → Drzwi wewnętrzne → zlecenie</b>: nowa sekcja „WZ reklamacyjne” i przycisk „Nowy WZ reklamacyjny”. Zaznaczasz pozycje zlecenia z Optimy, które idą na WZ, i ilość (maksymalnie tyle, ile w zleceniu), wybierasz powód reklamacji i magazyn (domyślnie Magazyn 1, przy zleceniach MR Profil — magazyn MR). Towar schodzi z magazynu; kartoteki „na zamówienie” są na dokumencie bez zdejmowania stanu. Anulowanie oddaje towar na magazyn.</li>
          <li><b>Dokument dla klienta</b>: po wystawieniu pobiera się PDF z logo i danymi KR Center, danymi odbiorcy z Optimy, numerem zamówienia, powodem i pozycjami (miejsce na podpisy). Logo wgrywa się w Ustawienia → Dane firmy.</li>
          <li><b>Statystyki → Drzwi wewnętrzne</b>: na dole sekcja „Reklamacje”: liczba WZ i sztuk, % zleceń z reklamacją, ile dni po wydaniu klient reklamuje, wykres miesięczny oraz podział wg powodu, rodzaju elementu, modelu, koloru, klienta i najczęściej reklamowanych pozycji.</li>
        </ul>
        <h4>Wersja 1.1.16: Magazyn — lista kolorów</h4>
        <ul>
          <li><b>Magazyn → Stany / Inwentaryzacja (drzwi wewnętrzne)</b>: na liście „Wszystkie kolory” są same kolory, bez szerokości i wariantów („BIAŁY 60L (szklenie satyna)” to teraz po prostu „BIAŁY”). Wybranie koloru pokazuje wszystkie jego pozycje, także te z rozmiarem zapisanym w kolorze.</li>
        </ul>
        <h4>Wersja 1.1.12: druga tura decyzji właściciela (28.11)</h4>
        <ul>
          <li><b>Zamawianie, Stany, Alerty</b>: jedna reguła „ile zamówić” dla całej firmy — od stanu odejmowane są rezerwacje, liczony jest towar w drodze, cel = 2× średnie zużycie, gdy brak minimum. Szkice ZD pokazane osobno („w szkicu”) i ostrzeżenie przy dodawaniu do listy zakupowej.</li>
          <li><b>Weryfikacja</b>: kolizja numeru z arkusza z zleceniem innej firmy nie trafia już do Weryfikacji (zostaje plakietka „ark.”). Kolumna Priorytet (pilne na górze), pozycje starsze niż 14 dni schowane pod przyciskiem.</li>
          <li><b>Zlecenia</b>: ostrzeżenie, gdy ktoś inny zmienił zlecenie w trakcie Twojej edycji. W nowym zleceniu kategoria tylko do odczytu, dzień produkcji z listy z podpowiedzią z kartoteki. Anulowanie nogi Bastion zestawu Titan pyta o cały zestaw. Zakres ościeżnicy także przy zabudowie. Drzwi wewnętrzne tylko z Optimy (bez ręcznego zakładania).</li>
          <li><b>Statystyki</b> liczone w bazie — ładują się szybciej. Szybsze wyszukiwanie (Ctrl+K) i Dziennik zmian.</li>
          <li><b>Słownik</b>: zmiana nazwy wartości pokazuje, gdzie jest użyta, i przenosi nową nazwę do wykluczeń, reguł Bastion, receptur i mapy wymiarów.</li>
          <li><b>Aluminium</b>: przed „Nadpisz” nowej LP lista pozycji i konstrukcji, które znikną; zwolniona karta albo deklaracja blokuje nadpisanie. Partia niezgodna / uszkodzona — tylko zwrot. Anulowanie konstrukcji z nowym numerem po niezgodności (Pełnomocnik). Eksport teczki ZKP z kartami, protokołami i deklaracjami.</li>
          <li><b>Zakupy</b>: obieg statusu ZD pilnowany przez bazę; wysłaną ZD cofa do szkicu tylko administrator.</li>
          <li><b>Telefon</b>: zdjęcia zmniejszane przed wysłaniem (szybciej, mniej miejsca); widoki zawężone do kategorii z profilu dla każdej roli.</li>
        </ul>
        <h4>Wersja 1.1.11: Pulpit na całą szerokość</h4>
        <ul>
          <li><b>Pulpit</b> rozciąga się na całą szerokość ekranu (wcześniej był wąski i przyklejony do lewej).</li>
        </ul>
        <h4>Wersja 1.1.10: nowy Pulpit</h4>
        <ul>
          <li><b>Pulpit</b> pokazuje stan produkcji KR Center: u góry cztery liczby (w produkcji, po terminie, do wysłania, stany poniżej progu), niżej „Wymaga uwagi” — kolejki do obsłużenia z przejściem jednym kliknięciem, obok „Synchronizacje” ze statusem Działa / Błąd (Excel, import RO z Optimy, wysyłka zamówień do Optimy), na dole tabela kategorii z liczbą zleceń po terminie. Bez spraw Po Drzwi i bez Technicznych.</li>
          <li><b>Receptury ST</b>: ościeżnica schodzi z magazynu przy etapie „Montaż drzwi” (wcześniej była przypięta do etapu ościeżnicy, który w ST jest „nie dotyczy”).</li>
        </ul>
        <h4>Wersja 1.1.9: decyzje właściciela z 28.11</h4>
        <ul>
          <li><b>Magazyn</b>: prognozy przy krótkiej historii pokazują średnią „orientacyjnie” (alerty nie gasną). Błąd zdjęcia z magazynu nie zatrzymuje etapu — zlecenie trafia do Weryfikacji „Magazyn do sprawdzenia” (Ponów / Sprawdzone). Przy otwieraniu spisu można wstrzymać PZ i MM na tym magazynie. MM pyta, czy przenieść też rezerwacje zleceń. Zmiana receptury przelicza tylko niezrobione etapy zleceń w produkcji. „Oznacz jako wydane” w Wysyłkach zdejmuje towar dla zleceń zamówionych od spisu 6.11.</li>
          <li><b>Disting Plus</b>: części skrzydła (etapy E3 / E4) schodzą z magazynu Marklowicka, gdy na STA zostanie odhaczony etap skrzydła — tak jak przy Titanie.</li>
          <li><b>Zlecenia</b>: wydanego zlecenia nie da się anulować, a anulowanie pary / Titana pomija wydane nogi. Archiwizacja liczy się od daty wydania, pary i Titany idą do archiwum w całości.</li>
          <li><b>Uprawnienia</b>: kierownik działu widzi w Weryfikacji i powiadomieniach tylko swoje kategorie. Szablony etykiet i dokumentów edytuje tylko admin. Ceny z konfiguratora widzą tylko kierownicy i obsługa klienta. Magazynier nie przypina zleceń do tras.</li>
          <li><b>Excel → program</b>: etap cofnięty w programie nie wraca z Excela (zlecenia i reklamacje), dopóki w Excelu nie zmieni się wartość. W kolumnach ST / Bastion można wpisać datę zamiast „X” — data to etap zrobiony tego dnia (materiał schodzi z magazynu), a w WYDANIE / ZREALIZOWANE data to prawdziwa data wydania.</li>
          <li><b>Telefon</b>: każdy widzi tylko swoje kategorie; drzwi wewnętrzne odhacza kierownik, magazynier i kierownik działu drzwi wewnętrznych. Zapis, który nie dostał odpowiedzi w 30 s (zdjęcia 2 min), kończy się komunikatem „mógł się zapisać — odśwież”, zamiast wisieć.</li>
          <li><b>Aluminium ZKP (75EI)</b>: ZKP wyłącza tylko Pełnomocnik / Zastępca z powodem; etapy dopiero po „Uruchom do produkcji”, pakowanie po zwolnieniu karty; niezgodna partia idzie do kwarantanny; w zleceniu mieszanym ZKP dotyczy tylko pozycji 75EI.</li>
          <li><b>MR Profil</b>: zlecenia z Optimy MR dostają numer „MR/…”, schodzą z osobnego magazynu MR, a statystyki drzwi wewnętrznych mają wybór firmy. Nieudane RO widać w Weryfikacji z przyciskiem „Ponów”.</li>
          <li><b>Pulpit</b>: „Do wysłania” = zlecenia z odhaczonymi wszystkimi etapami; Techniczne mają osobny kafel. Słownik wymiarów rozróżnia „90E” i „90”.</li>
        </ul>
        <h4>Wersja 1.1.8: poprawki po testach całej aplikacji</h4>
        <ul>
          <li><b>Wysyłki kurierem</b>: przesyłka, która nie założyła się w BaseLinkerze, po 3 minutach pokazuje błąd i „Ponów” (wcześniej mogła wisieć na „Zakładam przesyłkę…”). Dwa kliknięcia nie zakładają dwóch przesyłek. Druga wysyłka do tego samego zamówienia BL nie dolicza pobrania drugi raz (okno planowania o tym ostrzega). Numer BL rozpoznaje się też w zapisie „… (zamówienie 55204048/Nazwisko)”. „Anuluj” jest zablokowane, gdy przesyłka się zakłada; anulowana wysyłka z przesyłką SUUS zostaje widoczna, dopóki nie klikniesz „Usunięta w BaseLinkerze”. Data doręczenia liczy święta u każdego, data wysyłki nie może być w przeszłości, a weekend / święto daje ostrzeżenie.</li>
          <li><b>Drzwi wewnętrzne</b>: „Wydaj” w telefonie (Wysyłka) zdejmuje towar z Magazynu 1 / 2 jak na komputerze. Lista „Wewn.” w telefonie liczy SYSTEM PRZESUWNY osobno (nie pokazuje „komplet” bez systemu). Gdy zlecenie zmieni się w Optimie po odhaczeniu (ilość, rozmiar, kolor), linia wraca jako nieodhaczona z dopiskiem „zmienione w Optimie”. Pozycja usunięta ze zlecenia po wydaniu wraca na stan przy „Dolicz wydanie”.</li>
          <li><b>Zlecenia</b>: w nowej reklamacji pole „Szukaj wydanych” znajduje zlecenia już wydane (numer, firma, nr BL). Cofnięte wydanie pojawia się od razu u wszystkich. Wynik szukania (Ctrl+K) nie wyłącza na stałe „Ukryj wydane”. Partie Bastion pokazują też wydane zlecenia. Licznik „Niewydanych zleceń” bez anulowanych.</li>
          <li><b>WZ reklamacyjne</b>: „Anuluj” działa w aplikacji na komputerze. Wydanie większej ilości niż stan pyta „Wydać mimo to?”. Zmiana magazynu czyści wybrane pozycje.</li>
          <li><b>Magazyn → Stany / Inwentaryzacja „Jak w Excelu”</b>: ościeżnice bez poziomych pasków — kafelek jest tak szeroki, żeby było widać wszystkie kolumny.</li>
          <li><b>Magazyn i rezerwacje</b> (noc 27/28.11): „Przywróć” nie podwaja rezerwacji, anulowane zlecenie zwalnia rezerwacje i nie da się go wydać ani wysłać, wydane zlecenie nie dostaje nowych rezerwacji, wydanie na etap wstrzymany jest blokowane, prognozy liczą pełne miesiące, eksport CSV jest bezpieczny dla Excela.</li>
          <li><b>Excel → program</b>: „ANULOWANE” wpisane w kolumnie etapu trafia do „Anulowane w Excelu” w Weryfikacji; literówka w dacie (np. „31.11”) nie wywraca już całej synchronizacji, a takie wiersze widać w Weryfikacji jako „złe daty w Excelu”.</li>
          <li><b>Telefon</b>: błąd wczytania pokazuje komunikat zamiast pustej listy, „było już wydane”, gdy wydał ktoś inny, powrót do aplikacji nie gubi profilu, aluminium: ponowne kliknięcie po zerwanym internecie nie odlicza drugiej sztuki.</li>
          <li><b>Uprawnienia i bezpieczeństwo</b>: kierownik działu zmienia tylko zlecenia swoich kategorii; podgląd i druk etykiet nie uruchamia skryptów z szablonu; zamknięcie programu w trakcie zapisu pyta o potwierdzenie.</li>
          <li><b>Powiadomienia i komentarze</b>: wzmianka trafia tylko do osób oznaczonych @Imię, „Oznacz wszystkie” oznacza naprawdę wszystkie; przywrócenie z archiwum odtwarza zdjęcia.</li>
          <li><b>ZKP (aluminium 75EI)</b>: teczka widzi zlecenie produkcyjne po uruchomieniu produkcji, protokół liczy ocenę pomiarów od nowa, okucia i wypełnienia karty dopiero po potwierdzeniu zakresu.</li>
        </ul>
        <h4>Wersja 1.1.7: Wysyłki kurierem — tylko zamówienia z kurierem w BaseLinkerze</h4>
        <ul>
          <li>Lista <b>Do wysyłki</b> pokazuje tylko zamówienia, które w BaseLinkerze mają dostawę <b>„Kurier”</b> (program łączy nr BL zlecenia z zamówieniem w BL). Odbiór osobisty, montaż i zlecenia bez danych z BL są schowane — link „pokaż schowane” w opisie nad listą je odsłania (z plakietką, jaka dostawa).</li>
          <li>Przy pozycjach numer zlecenia KR ma dopisek „zlec.” (np. „zlec. 7129”).</li>
          <li>Pole daty: kliknięcie w dowolne miejsce pola otwiera kalendarz (wcześniej tylko obok).</li>
        </ul>
        <h4>Wersja 1.1.5: Wysyłki kurierem — przesyłka SUUS w BaseLinkerze, porządek na liście</h4>
        <ul>
          <li><b>Do wysyłki</b> w trzech częściach: <b>Gotowe do wysyłki</b> (wszystkie etapy produkcji odhaczone, drzwi wewnętrzne — wszystko spakowane), <b>W produkcji</b> (z paskiem etapów; kuriera można zaplanować wcześniej) i na dole <b>Do sprawdzenia — starsze niż 30 dni</b>. W każdej części od najnowszych. Zlecenia zamknięte w Optimie nie pokazują się wcale.</li>
          <li><b>Wysyłka kurierem</b>: data wysyłki z dniem tygodnia w polu (np. „pon. 30.11.2026”) i <b>data doręczenia</b> = wysyłka + 2 dni robocze (bez weekendów i świąt), liczona sama.</li>
          <li>Po „Zaplanuj wysyłkę” program <b>od razu zakłada przesyłkę Rohlig SUUS w BaseLinkerze</b>: każda paleta osobno (jednorazowa, 100 kg, pionowa 120×80×220, pozioma 210×100×50), data nadania i dostawy, ubezpieczenie na kwotę zamówienia, pobranie — gdy w BL zaznaczone pobranie (kwota minus wpłacone). Numer przesyłki pokazuje się przy wysyłce w Zaplanowanych; statusy, maile i etykieta idą jak dotąd z BaseLinkera. Błąd BL widać przy wysyłce z przyciskiem „Ponów w BaseLinkerze”.</li>
          <li><b>Palety</b> schodzą z magazynu Bukowa dopiero przy <b>„Nadane”</b> (samo zaplanowanie i „Spakowane” niczego nie zdejmuje).</li>
          <li><b>Oznacz jako wydane</b> (stare zlecenia, pojedynczo albo zaznaczone): data wydania do potwierdzenia — program zamyka rezerwacje, ale niczego nie zdejmuje ze stanu (stany po inwentaryzacji tego już nie mają).</li>
          <li>Anulowanie wysyłki z przesyłką w SUUS: przesyłkę anuluj też w BaseLinkerze — program o tym przypomina.</li>
        </ul>
        <h4>Wersja 1.1.2: Wysyłki kurierem (SUUS)</h4>
        <ul>
          <li>Nowa zakładka <b>Produkcja → Wysyłki kurierem</b> (magazyn, obsługa klienta, kierownik). <b>Do wysyłki</b>: zlecenia Po Drzwi jeszcze niewydane (albo z wydaniem od dziś) i nieprzypięte do wysyłki, pogrupowane po numerze BaseLinkera (np. RACINOWSKI_1 i _2 razem).</li>
          <li><b>Wysyłka kurierem</b> na grupie albo zaznaczonych zleceniach: program podpowiada liczbę palet pionowych i poziomych, data domyślnie najbliższy dzień roboczy, palety poprawiasz przyciskami +/−.</li>
          <li><b>Zaplanowane</b> po dniach: „Gotowe (spakowane)” zdejmuje palety ze stanu Bukowej, „Nadane”, „Anuluj” (palety wracają, zlecenia wracają do „Do wysyłki”). Zmiana liczby palet do czasu nadania — stan palet koryguje się sam. Numer paczki pojawi się, gdy uzupełni go BaseLinker. Na górze podsumowanie dnia: wysyłki i palety.</li>
          <li>Palety (PALETA PIONOWA / POZIOMA, kategoria OPAKOWANIA) są w Magazyn → Stany na Bukowej jak zwykłe komponenty — ustaw im minimum, żeby działał alert.</li>
        </ul>
        <h4>Wersja 1.1.1: drzwi wewnętrzne w dwóch magazynach, WZ reklamacyjny</h4>
        <ul>
          <li><b>Magazyn 1 i Magazyn 2</b> (kody WEW1, WEW2): te same kartoteki drzwi wewnętrznych leżą na obu, stany liczone osobno. <b>Stany → Wewnętrzne</b> pokazuje kolumny Magazyn 1, Magazyn 2, <b>Razem</b>, rezerwacje, dostępne i <b>W drodze</b> (wysłane zamówienia do dostawców). W układzie „Jak w Excelu” wybierasz, co pokazuje kratka: razem albo jeden magazyn.</li>
          <li><b>Wydanie zlecenia</b> drzwi wewnętrznych zdejmuje towar automatycznie: najpierw z Magazynu 1, czego tam brakuje — z Magazynu 2. Korekta po edycji wraca tam, skąd towar zszedł.</li>
          <li>Przerzuty między magazynami: <b>Dokumenty → Przesunięcia (MM)</b>; przyjęcia: <b>Dokumenty → Przyjęcia (PZ)</b> na wybrany magazyn; inwentaryzacja osobno dla Magazynu 1 i 2 (kartka z nazwą magazynu).</li>
          <li><b>Dokumenty → WZ reklamacyjne</b>: wydanie towaru na reklamację z wybranego magazynu — firma, nr zlecenia, powód, opcjonalnie numer reklamacji z modułu Reklamacje. Zdejmuje stan od razu, numer WZR/2026/001…, PDF do podpisu (Wydał / Odebrał). „Anuluj” oddaje towar na ten sam magazyn.</li>
          <li>Ze <b>Stanów</b> (surowce) zniknęła pusta pigułka magazynu wewnętrznego — drzwi wewnętrzne są w Stany → Wewnętrzne.</li>
        </ul>
        <h4>Wersja 1.1.0: magazyn wewnętrzne jak dawny Excel, receptury „Inne” razem</h4>
        <ul>
          <li><b>Kartka do inwentaryzacji magazynu wewnętrzne</b> (Inwentaryzacja → ↓ PDF) jest ułożona jak dawny plik „STAN WEWNĘTRZNE MAGAZYN”: każda zakładka (PŁYTOWE, BRAVO, CREDIS, MALEO, MODERNA…) od nowej strony, bloki model + kolor po dwa w rzędzie, w bloku SZEROKOŚĆ / KIERUNEK / STAN / UWAGI. Ościeżnice jako tabelka profil (OR1–OR7…) × BAZA LEWA/PRAWA i BELKA 60–90, osobno ćwierćwałki i listwy opaskowe.</li>
          <li><b>Wpisywanie spisu</b> ma ten sam układ („Jak na kartce (Excel)”) — przepisujesz z kartki kratka po kratce, Enter idzie do następnej. Stary widok listy jest pod przyciskiem „Lista”.</li>
          <li><b>Magazyn → Stany → Wewnętrzne</b> pokazuje stany w tym samym układzie („Jak w Excelu”), z rezerwacjami pod liczbą; kliknięcie liczby otwiera historię ruchów.</li>
          <li><b>Receptury, część „Inne”</b>: do zlecenia schodzą wszystkie pasujące receptury (np. okapnik i samozamykacz razem). W pozostałych częściach bez zmian — jedna receptura. Dwie receptury na to samo (np. „samozamykacz” i „samozamykacz + kierunek”) dalej się wykluczają.</li>
          <li>Od tej wersji numeracja bez „beta” — kolejne wydania 1.1.1, 1.1.2…</li>
        </ul>
        <h4>Statystyki drzwi wewnętrznych: wróciły stare wykresy (beta.173)</h4>
        <ul>
          <li><b>Statystyki → Drzwi wewnętrzne</b> znów pokazują wykresy liczone ze zleceń: <b>Top 10 firm zamawiających</b>, status zamówień, czas realizacji, produkcję w czasie i rozkład per dzień tygodnia. Pod nimi zostają statystyki sprzedaży z bazy (modele, kolory, rozmiary).</li>
          <li>Zlecenie zrealizowane lub zamknięte w Optimie liczy się w statusie jako zrealizowane, także bez daty wydania w programie.</li>
        </ul>
        <h4>Drzwi wewnętrzne: komplety przesuwne i spis magazynu (beta.172)</h4>
        <ul>
          <li><b>Komplety przesuwne z Optimy</b> („MALEO 06 … Z SYSTEMEM PRZESUWNYM”) rozbijają się na dwie pozycje: skrzydło przesuwne i <b>SYSTEM PRZESUWNY</b>. System stoi w zleceniu wcięty pod swoim skrzydłem ze znaczkiem „część kompletu”, odhacza się osobno przy pakowaniu, a wydanie zdejmuje ze stanu po 1 szt. obu.</li>
          <li><b>Inwentaryzacja magazynu wewnętrzne</b>: na spisie są tylko pozycje trzymane na magazynie (skrzydła, ościeżnice, opaski… — 934 pozycje), pogrupowane i po nazwie, tak samo na kartce do liczenia. Kartoteki „w tle” (towar na zamówienie) widać po zaznaczeniu „Kartoteki w tle”.</li>
          <li>Pozycje zlecenia z towarem na zamówienie mają szary znaczek „na zamówienie” — to nie brak.</li>
        </ul>
        <h4>Statystyki: co się sprzedaje, co spada, na co czeka klient (beta.168)</h4>
        <ul>
          <li><b>Statystyki → Drzwi wewnętrzne</b> liczą teraz towar, nie komponenty: <b>grupy modelowe</b> (VERONA, CLASSIC, MALEO…; grupa = model bez „BLACK”, linia BLACK / bezprzylgowe / norma czeska osobno), w grupie <b>kolory i rozmiary</b> (kliknij grupę), filtr typu (skrzydła, ościeżnice, klamki, osłonki, akcesoria) i wykonania (<b>WEW = z półki</b>, <b>NSTD = na zamówienie</b>), okres 3–24 miesiące. Cechy pozycji program czyta z nazwy kartoteki Optimy (słownik w bazie, rozpoznane 99 % sztuk); nierozpoznane pozycje są na dole listy, kierownik może przypisać im grupę ręcznie albo oznaczyć „to nie wewnętrzne”. Kartoteki <b>BOLD</b> w RO to Bastion, opaski CPL i klamki THEO / HAGA / FORESTA / KR CENTER to drzwi zewnętrzne — nie liczą się tu wcale.</li>
          <li><b>Trend: co spada, co rośnie</b> — porównanie okresów (miesiąc do miesiąca, 3 vs 3, 6 vs 6 miesięcy; domyślnie bez bieżącego, niepełnego miesiąca). Zmiana ponad ±10 % = <span className="badge badge-danger">spada</span> / <span className="badge badge-success">rośnie</span>, w środku <span className="badge badge-neutral">stabilne</span>, poniżej 20 sztuk w obu okresach „mało danych”.</li>
          <li><b>Braki, na które czeka klient</b> — dwa widoki: <b>Teraz czekają</b> (pozycje w otwartych zleceniach, dni od daty zlecenia do dziś) i <b>Czekały w przeszłości</b> (wydane zlecenia z ostatnich 90–365 dni, w których pozycja czekała dłużej niż 5 / 7 / 14 dni; mediana realizacji RO to 3 dni). Kolejność: najczęściej × najdłużej. Kolumna „Na magazynie” pokaże pokrycie, gdy komponenty dostaną TAK i stany po inwentaryzacji.</li>
          <li><b>STA, Disting, ST, Techniczne, Bastion</b> — pod dotychczasowym pulpitem dwie nowe karty: <b>Trend</b> po systemach / modelach / kolorach skrzydła (ten sam podział spada / rośnie / stabilne) i <b>Braki materiałowe</b> = wymuszone wydania z magazynu („[WYMUSZONE brak N]”): komponent, ile zleceń, ile brakowało, kiedy ostatnio, średnia realizacja tych zleceń vs całej kategorii, stan / rezerwacje / dostępne.</li>
          <li>Liczby liczy baza (funkcje <code>stat_wew_*</code>, <code>stat_zew_*</code>), więc zakładka Statystyki nie ściąga już 50 tys. pozycji drzwi wewnętrznych do przeglądarki.</li>
        </ul>
        <h4>Szybsze ładowanie ekranów (beta.169)</h4>
        <ul>
          <li><b>Zlecenia</b> ściągają z serwera tylko zlecenia <b>niewydane</b> — tyle, ile lista i tak pokazuje przy włączonym „Ukryj wydane”. Dotąd każde wejście w zakładkę ładowało całą historię kategorii: w Drzwiach wewnętrznych 11,6 tys. RO z Optimy (ok. 10 MB w 24 zapytaniach), w STA 4,4 tys. zleceń. Po odznaczeniu „Ukryj wydane” wydane dociągają się jak dotąd. Licznik pod filtrami mówi teraz „Niewydanych zleceń: N” zamiast „Zamówień: N”.</li>
          <li><b>Drzwi wewnętrzne:</b> po imporcie z Optimy odświeżają się pozycje tylko zmienionych zleceń, nie całej listy (3,3 tys. wierszy na każdym komputerze po każdym imporcie).</li>
          <li><b>Licznik alertów magazynu</b> (liczba w menu) był najcięższym zapytaniem bazy: 3,5 tys. wywołań po pół sekundy w jedno popołudnie (co 5 minut i po każdej serii zmian stanów, z każdego komputera). Teraz baza liczy go najwyżej raz na minutę dla całej firmy, aplikacja pyta najwyżej raz na 15 s; po własnym PZ / MM liczy się od razu.</li>
          <li><b>Wysyłka:</b> „Pokaż wydane (ost. 14 dni)” pokazuje wszystkie wydane, nie pierwsze 1000 — po dojściu RO z Optimy lista była ucinana.</li>
          <li><b>Baza:</b> poziomy braków w Stanach liczą smart ROP raz na komponent (2× szybciej), alerty tylko dla komponentów ze stanem, indeksy pod Weryfikację i Wysyłkę.</li>
        </ul>
        <h4>Magazyn wewnętrzne: „na magazynie” albo kartoteka w tle (beta.167)</h4>
        <ul>
          <li>Komponent ma pole <b>Na magazynie</b>: TAK = trzymamy na półce (inwentaryzacja, wydania zdejmują stan), NIE = kartoteka w tle — towar na zamówienie, bez stanu. Kartoteki z Optimy mają NIE.</li>
          <li>Magazyn → Komponenty pokazuje tylko TAK. „Pokaż kartoteki w tle” — reszta stronami z wyszukiwarką. TAK/NIE klikasz w wierszu, w karcie komponentu albo hurtem (zaznacz kilka → „Ustaw: …”). Przestawiają kierownicy i magazyn.</li>
          <li>Inwentaryzacja magazynu wewnętrznego i kartka PDF: tylko TAK, w grupach Skrzydła · Ościeżnice · Klamki · Akcesoria · Osłonki, w grupie po nazwie.</li>
          <li>W zleceniu pozycja z kartoteki w tle ma szary znaczek „na zamówienie” (nie brak). Status RO przychodzi z Optimy co godzinę — przy zleceniu widać „zamknięte / anulowane wg Optimy”.</li>
        </ul>
        <h4>Telefon: przygotowanie do pakowania (beta.166)</h4>
        <ul>
          <li>W wersji na telefon (osobna strona mobile — na razie bez hostingu): <b>Zlecenia → Wewn.</b> → zlecenie → lista pozycji z dużymi polami do odznaczania (grupy jak na komputerze, „Zaznacz / Odznacz wszystkie”, kto i kiedy). Na liście zleceń widać „przygotowano 3/7” albo „✓ przygotowane”.</li>
          <li>Lista Wewn. na telefonie nie pokazuje już RO zrealizowanych w Optimie (tak jak komputer).</li>
        </ul>
        <h4>Drzwi wewnętrzne: przygotowanie do pakowania (beta.165)</h4>
        <ul>
          <li>W szczegółach zlecenia przy każdej pozycji jest checkbox <b>„przygotowane”</b> — magazyn odznacza drzwi, ościeżnice, klamki… przygotowane do pakowania (jest też „Zaznacz wszystkie”). Po najechaniu widać, kto i kiedy odznaczył.</li>
          <li>Na liście kolumna <b>Przygotowanie</b>: np. 6/10 albo „✓ komplet”. Biuro widzi zmiany na żywo.</li>
          <li>Odznaczają kierownicy i magazyn (magazynier, pracownik działu magazyn); pozostali widzą tylko podgląd. Odznaczenia przeżywają zmianę RO w Optimie (liczą się po linii RO).</li>
        </ul>
        <h4>Statystyki: udział konfiguratora bez Technicznych i Drzwi wewnętrznych (beta.164)</h4>
        <ul>
          <li>Statystyki → Konfigurator i „% z konfiguratora” w Statystyki → Firmy liczą tylko kategorie, które konfigurator wysyła — Techniczne i Drzwi wewnętrzne nie zaniżają już udziału.</li>
        </ul>
        <h4>Drzwi wewnętrzne: tylko otwarte RO z Optimy (beta.161)</h4>
        <ul>
          <li>Import ściągnął RO z całego roku. Te, które w Optimie są <b>zrealizowane</b> (stan 3) albo <b>zamknięte</b> (stan 4), mają taki status w programie, są domyślnie ukryte (przełącznik „Pokaż zrealizowane w Optimie”) i <b>nie rezerwują</b> magazynu wewnętrznego. Nie ma przy nich „✓ Wydane”.</li>
          <li>Lista ładuje pozycje tylko otwartych zleceń — szczegóły zamkniętego RO dociągają je przy otwarciu. Zakładka i odświeżanie podczas importu dużo mniej obciążają bazę.</li>
        </ul>
        <h4>Drzwi wewnętrzne z Optimy na prawdziwych danych (beta.159)</h4>
        <ul>
          <li>Lista: kolumna <b>Skrzydła</b> (przy RO z Optimy liczy import — same skrzydła, bez ościeżnic i klamek) i filtr <b>Zawiera: Skrzydła / Tylko ościeżnice</b>.</li>
          <li>Szczegóły zlecenia: pozycje w grupach <b>Skrzydła · Ościeżnice i opaski · Klamki · Osłonki · Akcesoria</b> z sumą przy każdej grupie (listwy w kpl liczone osobno).</li>
          <li>Kolumna <b>Stan</b> przy pozycjach: stan magazynu wewnętrznego i <b>brak</b>, gdy jest mniej, niż trzeba wydać. „✓ Wydane” pokazuje braki przed potwierdzeniem — wydanie i tak przejdzie, ale stan zejdzie poniżej zera.</li>
          <li>Pasek Optimy i Ustawienia → Integracje: „⟳ trwa synchronizacja”, gdy import właśnie działa.</li>
          <li>Akcesoria (zamki, wkładki, tulejki, kratki) liczą się do drzwi wewnętrznych także w Alertach, Prognozie i Zamawianiu.</li>
        </ul>
        <h4>Magazyn wewnętrzne: kartoteki z Optimy, inwentaryzacja otwarcia, rezerwacje (beta.158)</h4>
        <ul>
          <li>Komponenty drzwi wewnętrznych zakłada import kartotek Optimy (kod jak w Optimie, więc pozycje RO podpinają się same). Nowa kategoria <b>Akcesoria</b> (zamki, wkładki, skrócenia). Takiego komponentu nie da się usunąć — przycisk „Dezaktywuj” chowa go z list; w edycji zmieniasz tylko logistykę (dostawca, palety, minimum), kod, nazwa i cechy są z Optimy.</li>
          <li><b>Inwentaryzacja</b> przy kilku tysiącach pozycji: wyszukiwarka (kod, nazwa, model, kolor, rozmiar), filtry kategorii / modelu / koloru, strony po 100, <b>Enter = następna pozycja</b> (na końcu strony przechodzi na kolejną) i „Tylko z ilością &gt; 0”. Inwentaryzację otwarcia magazynu wewnętrznego otwierasz jak dotąd — spis bierze wszystkie aktywne drzwi wewnętrzne ze stanem 0; zatwierdzenie tworzy korekty INW.</li>
          <li><b>Magazyn → Stany → Wewnętrzne</b>: drzwi wewnętrzne z tymi samymi filtrami, kolumny <b>Rezerwacje</b> (pozycje otwartych zleceń, które jeszcze nie zeszły ze stanu) i <b>Dostępne</b> = stan − rezerwacje.</li>
          <li>Bastion (także Bastion Interior) nie należy do drzwi wewnętrznych — nie ma go w wyszukiwarce „Powiąż z komponentem”.</li>
        </ul>
        <h4>Drzwi wewnętrzne z Optimy (beta.157)</h4>
        <ul>
          <li>Rezerwacje odbiorcy (RO) z pozycjami drzwi wewnętrznych z baz <b>KR Center</b> i <b>MR Profil</b> same wpadają do zakładki Drzwi wewnętrzne (import co godzinę). Lista ma kolumny: nr RO, źródło (plakietka bazy albo „Ręczne”), firma, nr zamówienia klienta, data RO, pozycje, <b>bez komponentu</b> i status; nowe filtry: źródło, baza, „Tylko bez komponentu”. RO anulowane w Optimie są wyszarzone (powód w dymku) i domyślnie ukryte — pokazuje je „Pokaż anulowane”.</li>
          <li>W szczegółach zlecenia z Optimy dane z RO (firma, nr klienta, data, odbiorca, opis, pozycje) są tylko do odczytu — zmieniasz je w Optimie. Edytować można pola produkcyjne (wentylacja), wydawać i rozliczać magazyn.</li>
          <li>Pozycja bez komponentu magazynu ma znacznik ⚠ i przycisk <b>„Powiąż z komponentem”</b>: powiązanie robisz raz na kod towaru z Optimy — od razu dostają go wszystkie pozycje z tym kodem i kolejne RO. Wszystkie kody naraz (z masowym przypisaniem) są w <b>Magazyn → Komponenty → Kody Optimy</b>. Powiązania zmieniają kierownicy i magazynier.</li>
          <li>„✓ Wydane” przy zleceniu z Optimy zdejmuje pozycje z magazynu wewnętrznego i ostrzega, ile pozycji bez komponentu zostanie pominiętych. Po późniejszym powiązaniu kodu — „Dolicz wydanie z magazynu”. RO anulowane w Optimie po wydaniu: „Zwróć wydany towar”.</li>
          <li>Stan importu (ostatnie uruchomienie, liczniki, błędy) dla obu baz: nad listą i w <b>Ustawienia → Integracje → Optima → Drzwi wewnętrzne</b>. Kierownicy mają „Synchronizuj teraz” (wynik po 1–2 minutach).</li>
        </ul>
        <h4>Magazyn: minimum logistyczne komponentu, równe plakietki w NR ZLECENIA, Biurko logistyki (beta.152)</h4>
        <ul>
          <li><b>Tabele zleceń → NR ZLECENIA:</b> plakietki znów stoją w równych kolumienkach (Tymek 24.11): ⚠️ weryfikacji, wykonawca, 💬 komentarze (także z licznikiem) i status magazynu mają stałe miejsca; rzadkie plakietki (⚠ problem, „ark. N”) stoją na końcu, a RO z Optimy zawsze w osobnej linijce pod numerem.</li>
          <li><b>Biurko logistyki:</b> gdy zlecenie jest <b>NA MAGAZYNIE</b>, ostrzeżenie „niekompletny komplet: …” (nieodhaczone etapy) znika — towar już jest, brakuje tylko ptaszków. Niedobór magazynowy, szyba, PILNE i problem zostają.</li>
          <li><b>Etapy z Excela → magazyn:</b> etap uzupełniony z arkusza (nocny przebieg i „na żywo”) wydaje materiał tak samo jak odhaczenie w programie — rezerwacje etapu stają się WZ, a przy braku na stanie wydanie jest wymuszone (stan na minusie, WZ z dopiskiem „WYMUSZONE”, dokument bez osoby). Rezerwacje z pierwszego zapisu 24.11 dogonione.</li>
          <li><b>Karta komponentu → Logistyka i zamawianie:</b> nowe pole <b>Minimum logistyczne</b> (#168, Tymek) — w jakiej wielokrotności dostawca sprzedaje dany SKU, np. 8 albo 12 szt., gdy na palecie jest 24. Istniejące i nowe komponenty mają 1 (sztuki); wyczyszczone przy edycji = pełna paleta.</li>
          <li><b>Stany → DO ZAMÓWIENIA</b>, eksport braków do CSV, „Braki → lista zakupowa”, sugestie w Zamawianiu i krok ilości na liście zakupowej zaokrąglają się w górę do tej wielokrotności. Koniec podpowiedzi „zamów 1 skrzydło” tam, gdzie wpiszesz minimum. Liczenie palet i TIR-ów bez zmian.</li>
        </ul>
        <h4>Zamówienia u dostawców na żywo (beta.150)</h4>
        <ul>
          <li><b>Magazyn → Zamawianie:</b> zamówienie u dostawcy wygenerowane na jednym komputerze pojawia się u wszystkich od razu (po ok. 1,5 s), bez przechodzenia między zakładkami. Tak samo zmiany statusu i pozycji zamówienia.</li>
        </ul>
        <h4>Lista zakupowa: minimum z półek naprawdę widoczne (beta.149)</h4>
        <ul>
          <li><b>Zamawianie → lista zakupowa:</b> minimum półki wpisane w Magazyn → Stany wreszcie pokazuje się w kolumnach „Stan / Min” i „Do minimum” oraz w podpowiedziach przy dostawcy. Od beta.145 lista miała je sumować, ale wczytywanie stanów gubiło tę kolumnę po drodze i wszędzie było „—”.</li>
        </ul>
        <h4>Szukanie zleceń kilkoma słowami naraz (beta.146)</h4>
        <ul>
          <li><b>Lista zleceń → szukaj:</b> wpisz kilka słów, a każde musi pasować do któregoś pola zlecenia (numer, numer RO, arkusz, firma, system, model, kolor, numer klienta). np. „231/11 antracyt” = numer RO i kolor. Jedno słowo działa jak dotąd.</li>
          <li><b>Reklamacje z Excela:</b> Disting Plus z arkusza STA dopinany jak etapy produkcji: skrzydło pod zleceniem STA, ościeżnica pod Distingiem.</li>
        </ul>
        <h4>Lista zakupowa: minimum z półek; porządek w rezerwacjach (beta.145)</h4>
        <ul>
          <li><b>Zamawianie → lista zakupowa:</b> minimum brane z karty komponentu, a gdy puste, z sumy minimów półek ustawionych w Magazyn → Stany (dotąd lista pokazywała „—”, bo karta komponentu minimum nie ma). Działa w podpowiedziach przy dostawcy, znaczniku „poniżej min” i pozycjach listy. Kolumny po polsku: „Stan / Min”, „Do minimum” (dawne „Runway”), „Stan / Min / Cel”.</li>
          <li><b>Magazyn:</b> rezerwacje otwartych zleceń sprzed 7.10 (miesiąc przed inwentaryzacją 6.11) anulowane bez rozchodu: 187 zleceń, 3327 rezerwacji, głównie Disting. Zlecenia zostają otwarte, stany bez zmian, braków krytycznych ubyło.</li>
        </ul>
        <h4>Porządek nazw firm, Titan liczony raz, reklamacje z Excela, eksport stanów (beta.144)</h4>
        <ul>
          <li><b>Statystyki → Firmy:</b> warianty pisowni jednej firmy (wielkość liter, ogonki, „#”, powtórzone słowo) liczą się razem same. Resztę („PO DRZWI” = „PO DRZWI ŻORY”) kierownik scala w panelu <b>„Porządek nazw firm”</b> (podejrzane warianty, wybór nazwy docelowej, „Scal” / rozdziel). Scalenie działa też w „top firm” w statystykach kategorii i reklamacji. <b>Titan</b> (STA + ST + Bastion) i <b>Disting Plus</b> (Disting + STA) liczone raz, a nie z każdego arkusza osobno.</li>
          <li><b>Jedna pisownia kontrahenta:</b> każde nowe zlecenie (konfigurator, Excel, API, ręcznie) dostaje nazwę firmy z listy Kontrahentów albo z aliasu; nazwa, jaka przyszła, zostaje zapisana w zleceniu.</li>
          <li><b>Reklamacje z Excela:</b> nocna synchronizacja czyta arkusze „Reklamacje” ze skoroszytów STA, Disting, ST i Bastion (ostatni rok). Numery <code>XL/&lt;kategoria&gt;/&lt;nr&gt;</code>, etapy naprawy i wydanie z arkusza; reklamacja bez wydania jest otwarta (zakładka Reklamacje, zadania naprawy na mobilnym). Statystyki → Reklamacje: wykres miesięczny po dacie reklamacji, nie dacie wpisu.</li>
          <li><b>Magazyn → Stany</b> (zgłoszenie #165): po zaznaczeniu półek przycisk <b>„Eksport CSV”</b> zapisuje zaznaczone wiersze w tym samym układzie kolumn co eksport braków.</li>
        </ul>
        <h4>Poprawki: biurko logistyki, daty, menu, podgląd dokumentów (beta.143)</h4>
        <ul>
          <li><b>Wysyłka → biurko logistyki:</b> w uwagach zlecenia znów widać „problem” zgłoszony z hali (z powodem). „Schowaj już oznaczone” i wyszukiwanie tylko ukrywają wiersze — liczniki, lista do fakturowania i „Trasa wyjechała” zawsze biorą całą trasę, razem z oznaczonymi zleceniami.</li>
          <li><b>Daty:</b> „dziś” zapisywane po polskim czasie, a nie w UTC — po północy program nie wpisuje już wczorajszej daty (data wydania, data zlecenia, reklamacje, etykieta Bastion, nazwy plików). Liczenie dni roboczych nie gubi dnia po marcowej zmianie czasu.</li>
          <li><b>Zwinięte menu</b> (zgłoszenie #163): zamiast liczby nad ikoną jest kropka w rogu ikony, a liczba w dymku po najechaniu (np. „Magazyn — 213”); kropka pokazuje się też przy grupie, w której akurat jesteś.</li>
          <li><b>Etykiety → Dokumenty:</b> spóźniony podgląd nie podmienia już dokumentu klikniętego później i nie otwiera okna, które zostało zamknięte.</li>
        </ul>
        <h4>Aktualizacje wymagane naprawdę (beta.137)</h4>
        <ul>
          <li><b>Wymagana aktualizacja:</b> gdy kierownik ustawi minimalną wersję, program sprawdza ją co kwadrans i po powrocie do okna — także na stanowiskach, które chodzą od rana. Ekran „Wymagana aktualizacja” od razu proponuje „Pobierz i zainstaluj”; przy kłopocie z pobieraniem jest „Pobierz instalator ręcznie”.</li>
        </ul>
        <h4>Wydania Bastionu i Titanów z Excela (beta.134)</h4>
        <ul>
          <li><b>Wydania z Excela (nocna synchronizacja):</b> zlecenia Bastion, które od kilku dni stały jako „duplikat” (jeden wiersz arkusza pasował do dwóch zleceń), zamykają się już same po pewnym dopasowaniu. Titany w arkuszu ST zamykają się po zaznaczeniu „ETAP 4” (montaż, pakowanie i kontrola jakości) — razem z częścią Bastion.</li>
        </ul>
        <h4>Biurko logistyki: w uwagach tylko realne braki (beta.130–131)</h4>
        <ul>
          <li>W wierszu zlecenia nie pokazujemy już „brak receptury" ani „częściowa receptura" — to sprawa magazynu i receptur, nie logistyki. Zostają: niedobór magazynowy, szyba jeszcze nie przyszła, niekompletny komplet, PILNE, zgłoszony problem oraz uwagi wpisane ręcznie w zleceniu.</li>
          <li>Przy liście do fakturowania zniknął dopisek o cenach i automacie faktur (beta.131) — na biurku ma być tylko to, co potrzebne do pracy.</li>
        </ul>
        <h4>Samozamykacz w zleceniach STA i Disting, także jako kryterium receptur (beta.129)</h4>
        <ul>
          <li><b>Zlecenia STA / Disting:</b> nowe pole <b>Samozamykacz</b> w formularzu (obok Osłonek), w szczegółach zlecenia, na stanowisku (dane skrzydła i pakowanie), w historii zmian, w archiwum i jako pole etykiety <code>{'{{samozamykacz}}'}</code>. Wartości w <b>Konfiguracja → STA / Disting → Samozamykacz</b> (na start BRAK i TAK; konkretne modele dopisuje biuro). Przy zleceniach Disting Plus pole przenosi się między STA a Distingiem jak reszta wspólnych danych.</li>
          <li><b>Magazyn → Receptury:</b> nowe kryterium „Samozamykacz” — receptura z tym kryterium dobiera komponent tylko do zleceń, które mają samozamykacz; zmiana pola w zleceniu przerezerwowuje komponenty.</li>
          <li><b>Statystyki → Firmy</b> (zgłoszenie #118): wpisz albo wybierz firmę (lista od najczęściej zamawiających; nazwa „zawiera” łapie warianty pisowni i liczy je razem) i okres (3–24 miesiące albo cały). Kafelki: zlecenia i sztuki, w realizacji, reklamacje (na 100 zleceń), średni czas realizacji z medianą, udział konfiguratora; wykresy: zamówienia i reklamacje w czasie, kategorie, top 10 modeli i kolorów; tabela ostatnich 20 zleceń z dniami realizacji. Wybór firmy i okresu pamiętany na komputerze.</li>
          <li><b>Excel:</b> automat czyta kolumnę „Samozamykacz” z arkusza i formularza. Dopóki arkusze STA i Disting jej nie mają, zlecenia z Excela mają pole puste i receptura z tym kryterium ich nie obejmie (zgłoszenie #157, Dawid).</li>
        </ul>
        <h4>Biurko logistyki: odbiór osobisty, montaż własny i firmy bez trasy (beta.128)</h4>
        <ul>
          <li>Lista „Trasa” ma poza dniami tygodnia także <b>Odbiór osobisty</b>, <b>Montaż własny</b> (aluminium) i <b>Bez trasy</b> (firma bez ustawionego dnia trasy w Kontrahentach), z liczbą zleceń przy każdej pozycji. Oznaczanie do fakturowania, lista do druku i „Dodaj do trasy” działają tam tak samo.</li>
          <li>Przy trasie specjalnej dzień produkcji pokazuje „—”; przycisk wyjazdu nazywa się odpowiednio „Odebrane osobiście”, „Wyjechało na montaż” albo „Trasa wyjechała”.</li>
        </ul>
        <h4>Wysyłka: biurko kierownika logistyki (beta.127)</h4>
        <ul>
          <li><b>Wysyłka → „Biurko logistyki”</b> (przełącznik obok „Lista zleceń”, wybór pamiętany na komputerze): wybierasz dzień produkcji, trasa ustawia się sama (czwartek → poniedziałek). Firma po firmie oznaczasz zlecenia <b>do fakturowania</b> (ten sam znacznik co kolumna FAKTURA, nic go nie blokuje), „Oznacz wszystkie”, „Schowaj oznaczone”. Wiersz: pasek z lewej (zielony = na magazynie wysyłkowym), numer, model, system, kolor, rozmiar z kierunkiem, sztuki, kategoria; pod spodem nr klienta, RO z Optimy („BRAK RO” tylko przy zleceniach z konfiguratora), data złożenia z wiekiem, ostrzeżenia (szyba, komplet, niedobór). Nic się nie zawija, pełne uwagi po najechaniu, „Szczegóły” rozwija kolor/wymiar, magazyn, szybę, uwagi i „Otwórz zlecenie”.</li>
          <li><b>„Na magazynie”</b>: STA i Titan-skrzydło po wydaniu z Excela (przekazane z Marklowickiej na Bukową), reszta po komplecie etapów. Wydań z Excela nic nie zmienia.</li>
          <li><b>„Dodaj do trasy zlecenie nr”</b> dopina zlecenie z innej trasy (przy numerze powtarzającym się między kategoriami pyta, które); plakietka „dodane do trasy” przez 7 dni, „Odepnij” w szczegółach.</li>
          <li><b>„Lista do fakturowania (N)”</b>: zestawienie per firma bez cen (nr, kategoria, model, system · kolor · rozmiar, szt., nr zamówienia klienta, RO) do druku / PDF.</li>
          <li><b>„Trasa wyjechała”</b> (kierownik): zapisuje wyjazd wszystkich widocznych zleceń trasy jako osobne zdarzenie; wiersze zostają do końca dnia z godziną, jutro znikają; „Cofnij wyjazd” w szczegółach, gdy coś zostało na hali.</li>
        </ul>
        <h4>Szablony etykiet; RO w fakturowaniu (beta.126)</h4>
        <ul>
          <li><b>Konfiguracja → Szablony etykiet:</b> przy każdym polu przycisk <b>„if”</b> wstawia pole w warunku <code>{'{if pole}…{/if}'}</code>, opis warunków widać pod listą, a <b>„Owiń wiersze tabeli warunkami”</b> robi to dla całego szablonu jednym klikiem (wiersz z pustym parametrem znika zamiast „-”). Szablony STA, Disting i Aluminium są już owinięte; kopie sprzed zmiany można usunąć.</li>
          <li><b>Wysyłka → FAKTURA:</b> pod checkboxem numer RO z Optimy (pełny po najechaniu) i plakietka „RO …” w szczegółach zamówienia.</li>
        </ul>
        <h4>Zgłoszenia z 16.11: konfigurator w Statystykach, pozycje w szkicu ZD (beta.125)</h4>
        <ul>
          <li><b>Statystyki → Konfigurator:</b> ile procent zleceń przychodzi z konfiguratora, miesiąc po miesiącu, z linią celu 50% (koniec 2027). Kafelki: bieżący i poprzedni miesiąc, cały okres; linie per kategoria do włączenia; tabela wg kategorii. Liczone po dacie zamówienia, bez anulowanych.</li>
          <li><b>Zamawianie → szkic ZD:</b> po „Edytuj pozycje” pod tabelą jest „Dodaj pozycję” (komponenty tego dostawcy na górze), a przy każdej pozycji „Usuń”. Ostatniej pozycji nie da się usunąć — wtedy anuluj całe zamówienie.</li>
        </ul>
        <h4>Podgląd etykiety z przewijaniem, kolor „Utwórz reklamację" (beta.103)</h4>
        <ul>
          <li><b>Druk etykiety: podgląd da się przewinąć</b> (#141) — ramka podglądu przewija się, a sama etykieta ma w niej swój prawdziwy rozmiar.</li>
          <li><b>„Utwórz reklamację" w Zakończonych</b> (#140) ma kolor ostrzegawczy zamiast większego rozmiaru. Czerwony zostaje dla akcji niszczących.</li>
        </ul>
        <h4>Receptury: przeliczanie rezerwacji bez „limitu czasu" (beta.102)</h4>
        <ul>
          <li><b>Zapis receptury nie przelicza już od razu całej kategorii</b> (#139, Dawid): przeliczenie rusza 15 s po ostatniej zmianie receptury, więc seria zapisów to jedno przeliczenie. Porcje są mniejsze (40 zleceń, ok. 4–5 s), a gdy baza mimo to przerwie zapytanie limitem czasu, porcja maleje i idzie jeszcze raz zamiast przerywać całość. Jeśli w trakcie zmienisz kolejną recepturę, po zakończeniu pójdzie drugi przebieg.</li>
        </ul>
        <h4>Numer z arkusza Excel obok numeru zlecenia (beta.100)</h4>
        <ul>
          <li><b>Szara plakietka „ark. N" za numerem zlecenia</b> (tabele zleceń, Moje stanowisko) pokazuje numer, pod którym to zlecenie figuruje w arkuszu Excel, gdy różni się od numeru w aplikacji. Podpowiedź mówi, skąd numer i kiedy go odczytano. <b>Wiążący dla hali jest numer z aplikacji</b> (ustalenia 13.11) — plakietka jest informacją, żeby biuro i hala mówiły o tym samym zleceniu.</li>
          <li><b>Codzienna synchronizacja z Excela (20:00) odświeża ten numer</b> dla każdego dopasowanego otwartego zlecenia, więc po przesunięciu wierszy w arkuszu plakietka nadąża. Kreskowana ramka = numer z chwili importu, jeszcze niepotwierdzony synchronizacją.</li>
          <li>Na etykietach pole „Nr z arkusza" bierze ten sam numer.</li>
        </ul>
        <h4>Słowniki bez kasowania, „Zakończone", kontrast i odstępy (beta.97)</h4>
        <ul>
          <li><b>Pozycji słownika i kontrahenta użytych w zamówieniach nie da się usunąć</b> (#105). Przy próbie usunięcia aplikacja mówi, w ilu zamówieniach (aktywnych i w archiwum) wartość występuje, i proponuje zmianę nazwy. Pilnuje tego też baza, więc nic nie zniknie z historii.</li>
          <li><b>Zakładka „Archiwum" nazywa się „Zakończone"</b> (#108) — to zrealizowane zamówienia po archiwizacji, nie koniec gwarancji. Uprawnienia i wyszukiwanie bez zmian.</li>
          <li><b>Wysyłka: plakietki „po terminie" i „blisko terminu"</b> (#122) mają biały tekst — wcześniej reguła koloru filtra malowała je na czerwono na czerwonym tle.</li>
          <li><b>Nagłówek kolumny Akcje</b> (#130) nie chowa się już pod komórkami przy przewijaniu tabeli w pionie — miał niższą warstwę niż przyklejone komórki Akcji poniżej.</li>
          <li><b>Pasek podzakładek</b> (#124) ma odstęp od linii i od tabeli lub filtrów pod nią.</li>
          <li><b>Wyłącznik „problem / ⚠️" w legendzie</b> (beta.98–99) chowa razem pomarańczowe oznaczenie problemu i żółte ⚠️ „wymaga weryfikacji" po imporcie. Tylko wizualnie, na tym komputerze — zlecenia i zakładka Weryfikacja bez zmian.</li>
        </ul>
        <h4>Drobne poprawki po zgłoszeniach Łukasza (beta.96)</h4>
        <ul>
          <li><b>Zamknięcie okna drukarki bez wydruku</b> (#128) to już nie „Błąd druku: nieznany", tylko informacja „Zamknięto okno bez wydruku". Przy okazji Etykiety → Dokumenty pokazują prawdziwy powód odmowy druku PDF (np. drukarka offline) — wcześniej zawsze „nieznany", bo czytały złe pole odpowiedzi.</li>
          <li><b>Kosmetyka:</b> plakietki RO i braków mają odstęp od sąsiadów (#131), sekcja „Pochodzenie (BOT)" w edycji zamówienia ma margines boczny (#136), małe przyciski trzymają ikonę optycznie na środku (#137/#138).</li>
        </ul>
        <h4>Po zgłoszeniach Łukasza i Mariusza (beta.95)</h4>
        <ul>
          <li><b>Flaga „problem" na zleceniu (#87).</b> Hala w Moim stanowisku klika „⚠ Problem" i wpisuje powód (brak szyby, uszkodzony profil…), kierownik widzi <b>pomarańczowy wiersz</b> z ⚠ za numerem (powód, kto, kiedy w podpowiedzi). Zdejmuje hala przyciskiem „załatwione" albo kierownik z menu ⋯. W legendzie nad tabelą można ją wyłączyć jak pilne i uwagi.</li>
          <li><b>Kolumna Akcje: 🖨️ ⚡ i menu „⋯"</b> (#132) — Historia, Zgłoś/zdejmij problem, Anuluj (na czerwono) albo Przywróć pod jednym przyciskiem. Mniej przypadkowych kliknięć, węższa kolumna; menu zamyka Esc, klik obok i przewinięcie tabeli.</li>
          <li><b>Dialog „Oznaczyć etap jako zrobiony?"</b> (#133) — dwa czytelne bloki: zlecenie + etap, klient + produkt; etykieta po lewej, pogrubiona wartość po prawej; szersze okno, długie nazwy etapów się nie łamią.</li>
          <li><b>Zgłoszenia: zrzuty ekranu i edycja</b> (#125) — w „Zgłoś uwagę" i w zakładce Zgłoszenia wklejasz zrzut <b>Ctrl+V</b>, przeciągasz plik albo wybierasz z dysku (do 6, po 10 MB); miniatura powiększa się po kliknięciu. Autor poprawia swoje zgłoszenie ołówkiem, dopóki nie jest „zrobione"; kierownik — każde.</li>
          <li><b>Etykiety → Dokumenty: „Podgląd"</b> (#127) przed Drukuj — PDF dokładnie tak, jak pójdzie na drukarkę; ZPL renderowany przez labelary.com (potrzebny internet). Oszczędza papier przy niepewnym dokumencie.</li>
          <li><b>Dymki RO i braków magazynowych</b> (#126) nie uciekają poza ekran: gdy pod ikoną nie ma miejsca, otwierają się nad nią, w poziomie trzymają się okna, przewinięcie tabeli je zamyka.</li>
          <li><b>Menu boczne na laptopach</b> (#135) — przy 1366×768 i mniejszych pasek jest węższy, a pozycje ciaśniejsze; nic nie wystaje poza ekran. Selecty w oknach druku etykiet wyglądają jak reszta pól (#129).</li>
        </ul>
        <h4>Zużycie magazynu pokazywało ułamek prawdy (beta.94)</h4>
        <ul>
          <li><b>Statystyki → Zużycie magazynu:</b> raport za 12 miesięcy ma ponad 1600 wierszy, a baza oddawała tylko pierwszy tysiąc — kategorie z końca listy (SKRZYDŁA, SZKLENIE, PROGI, ZAMKI I OKUCIA) były obcięte. Za listopad widać było 4 skrzydła zamiast 44. Teraz dane dociągane są w całości.</li>
          <li>Pod tabelą jest wiersz <b>RAZEM</b>: suma każdego miesiąca, SUMA i ŚREDNIA dla tego, co masz przefiltrowane (kategoria / szukajka), z liczbą komponentów.</li>
          <li>Ten sam limit zabezpieczony w <b>Alertach</b> magazynowych, Smart ROP i liście zleceń do weryfikacji, zanim urosną.</li>
        </ul>
        <h4>Magazyn → Stany: ostrzeżenia o brakach (beta.93)</h4>
        <ul>
          <li><b>Każda półka ma poziom</b> liczony w jednym miejscu (w bazie): <b>Krytyczny</b> (czerwony — dostępne poniżej zera i nic tego nie pokrywa), <b>Pokryty dostawą</b> (żółty — minus, ale otwarte zamówienia do dostawcy go pokrywają; przy statusie widać najbliższą dostawę), <b>Niski</b> (pomarańczowy — dostępne plus w drodze poniżej minimum), OK oraz Nieaktywny (zero, bez rezerwacji, bez minimum — szary). Tło wiersza i tekst w kolumnie STATUS mówią to samo.</li>
          <li><b>Pasek liczników nad tabelą to filtr</b> — klik w „Krytyczne", „Pokryte dostawą", „Niskie" (albo zbiorczo „Problemy") pokazuje tylko te wiersze, drugi klik zdejmuje filtr. Domyślnie tabela jest sortowana <b>„Najpierw braki"</b> (największy minus na górze), obok przełącznik „Alfabetycznie". Filtr, sortowanie i magazyn pamiętają się na tym komputerze.</li>
          <li><b>Minimum półki</b> — kierownik klika w komórkę MINIMUM, wpisuje liczbę, Enter (Esc cofa; puste = nie pilnujemy). Hurtowo: zaznacz wiersze checkboxami (widok jednego magazynu) i „Ustaw minimum" / „Wyczyść minimum". Gdy półka nie ma własnego minimum, obowiązuje Smart ROP (🤖) albo minimum z kartoteki komponentu („komp.").</li>
          <li>Nowa kolumna <b>DO ZAMÓWIENIA</b> = ile brakuje do minimum po uwzględnieniu tego, co w drodze, zaokrąglone w górę do minimum logistycznego komponentu (albo pełnej palety, gdy minimum nie wpisano). Przyciski <b>„Eksportuj braki (CSV)"</b> (gotowa lista do zamówienia) i <b>„Braki → lista zakupowa"</b> (wrzuca braki do Zamawiania).</li>
          <li>Gdy półka <b>przechodzi w stan krytyczny</b>, kierownicy magazynu i administratorzy dostają powiadomienie w dzwonku (raz na dobę na półkę); klik otwiera Stany. ⚠ przy nazwie jest tylko przy krytycznych; zgłoszenie zniszczenia to teraz przycisk <b>ZN</b> w kolumnie Akcje.</li>
        </ul>
        <h4>Legenda jako przełączniki (beta.92)</h4>
        <ul>
          <li><b>Klik w „pilne" lub „uwagi" w legendzie nad tabelą wyłącza dane podświetlenie</b> na tym komputerze (pozycja przekreślona, „wył."); drugi klik włącza z powrotem. Kto nie chce żółtych wierszy z uwagami, po prostu je gasi — reszta widzi po staremu.</li>
          <li>Kolumna Akcje w pilnym wierszu jest niebieska jak reszta wiersza (była różowa po beta.90).</li>
        </ul>
        <h4>Receptury magazynowe (beta.91)</h4>
        <ul>
          <li><b>Dopasowanie receptur nie patrzy już na polskie znaki</b> — wiersze z Excela mają kolory typu „DAB ZLOTY", słownik „DĄB ZŁOTY"; wcześniej takie zlecenia wisiały jako „częściowa receptura". Po przeliczeniu: Disting 45 → 3, STA 18 → 2 zleceń z częściową recepturą.</li>
          <li>Receptury <b>STA TITAN</b> (skrzydło i ościeżnica, 56 szt.) miały szerokość „80N TITAN" / „90E TITAN", której żadne zlecenie nie ma — przyjmują teraz także „80N" / „90E". Titany w STA mają komplet receptur.</li>
          <li>Co zostało do założenia ręcznie w Magazyn → Receptury, jest wypisane w Zgłoszeniach #65 / #66 / #64 (6 zleceń).</li>
        </ul>
        <h4>Po uwagach Mariusza do tabel (beta.90)</h4>
        <ul>
          <li><b>Kolumny PILNE nie ma</b> (#84) — pilne zlecenie poznasz po <b>niebieskim tle</b> wiersza, zlecenie z uwagami po <b>żółtym</b>; nad tabelą jest legenda. Kierownik oznacza pilne przyciskiem <b>⚡</b> w kolumnie Akcje.</li>
          <li><b>PANEL DEKORACYJNY i INTARSJA</b> to zawsze osobne kolumny (#85) — nie zwijają się już do jednej komórki pod SZKLENIEM.</li>
          <li><b>Bastion → „Tylko TITAN"</b> — przełącznik nad tabelą pokazuje same trójki Titan (modele G-: skrzydło z STA, ościeżnica z ST, okuwanie i montaż na Bastionie). Każdy Titan ma swój wiersz w Bastionie od momentu dodania w STA.</li>
          <li>Porządki w bazie (6.11): 21 zleceń starszych niż 90 dni bez wiersza w Excelu i bez żadnego etapu anulowano (powód w historii), 2 zamknięto datą wydania powiązanej nogi; rekord testowy ERP wyczyszczony.</li>
        </ul>
        <h4>Drobiazgi po testach (beta.89)</h4>
        <ul>
          <li><b>Synchronizacja z Excelem jest raz dziennie o 20:00</b> (tak ustawiony jest scenariusz Make), nie co godzinę — kafelek na Pulpicie ostrzega dopiero, gdy ostatni przebieg jest starszy niż dobę. Opisy w Pomocy i Weryfikacji poprawione.</li>
          <li><b>Plakietka RO</b> przy numerze zlecenia otwiera szczegóły (status, pełny numer, treść błędu, data) <b>klikiem</b> — tak samo jak dymek niedoboru magazynowego obok.</li>
          <li><b>Szablony etykiet:</b> warunek <code>{'{if pole}…{/if}'}</code> — fragment drukuje się tylko, gdy pole ma wartość (pusty wiersz znika zamiast „-"); <code>{'{if !pole}'}</code> odwrotnie.</li>
          <li>„Zgłoś zniszczenie": kontrolki w jednym stylu; ikona komentarza z wyraźniejszą ramką; nagłówki „NR ZLECENIA" bez kropki; dymek wstrzymanego etapu pokazuje tylko „Wstrzymane: powód".</li>
        </ul>
        <h4>Po testach z 6.11 (beta.87)</h4>
        <ul>
          <li><b>Weryfikacja → „Do wyjaśnienia po synchronizacji z Excelem"</b> — duplikaty, anulowane w arkuszu i inne rozbieżności z codziennej synchronizacji wydań (20:00); kafelek na Pulpicie z czasem ostatniej synchronizacji. Kafelki Pulpitu przewijają prosto do właściwej sekcji.</li>
          <li><b>Zmień hasło</b> — przycisk w prawym górnym rogu, każdy zmienia swoje.</li>
          <li>Program otwiera się tylko raz na komputerze (druga próba przywołuje istniejące okno); okno ma tytuł „KR Center Manager".</li>
          <li>Formularze pytają przed zamknięciem z niezapisanymi zmianami (wszystkie okna, nie tylko zlecenie).</li>
          <li>Moje stanowisko: <b>szukajka</b> i przycisk „✓ Oznacz E3 jako zrobione" zamiast mylącego „Zrobione".</li>
          <li>Dymek niedoboru magazynowego otwiera się klikiem, ma krzyżyk i przewija się; Wysyłka: plakietki „po terminie" / „blisko terminu" z podpisem; Audyt: „tylko zmienione pola"; Inwentaryzacja: podświetlony wiersz z kursorem; reklamacja: zlecenie wybierasz z wyszukiwaniem; Etykiety i druk: „Anuluj" i edycja dokumentu; kolumna UWAGI daje się poszerzyć.</li>
        </ul>
        <h4>Menu po porządkach (beta.86)</h4>
        <ul>
          <li><b>Zlecenia</b> — kategorie, a pod nimi <b>Weryfikacja</b> (duble, braki numerów, błędy ERP) i <b>Zakończone</b> (archiwum wydanych zleceń).</li>
          <li><b>Produkcja</b> — Hala (kolejki etapów i obsada, kierownicy; od 1.1.39), Etykiety i druk, ZKP AS 75EI.</li>
          <li><b>Logistyka</b> (od 1.1.38) — Wysyłka, Wysyłki kurierem.</li>
          <li><b>Magazyn</b> — <b>Stany</b> (stany, rezerwacje, ruchy), <b>Szkło</b> (lista szyb do naświetlenia), <b>Komponenty</b> (kartoteka, receptury), <b>Dokumenty PZ / MM</b>, <b>Zamawianie</b> (sugestie, alerty, prognozy, zamówienia do dostawców), <b>Inwentaryzacja</b>.</li>
          <li><b>Analizy</b> — Statystyki (także „Zużycie magazynu") i Audyt.</li>
          <li><b>Ustawienia</b> — Konfiguracja (ze szablonami etykiet), Kontrahenci (klienci <i>i</i> dostawcy), Użytkownicy, Integracje (klucze API, Make / Optima).</li>
          <li>Plakietki liczą tylko to, co wymaga decyzji: Weryfikacja — rzeczy do sprawdzenia, Wysyłka — po terminie, Zamawianie — alerty braków.</li>
        </ul>
        <h4>Produkcja</h4>
        <ul>
          <li><b>Reklamacje na „Moje stanowisko"</b> (też na telefonie) — etapy otwartych reklamacji pojawiają się jako zadania z czerwoną plakietką REKLAMACJA. Części do napraw NIE schodzą same z magazynu — rozlicza je kierownik (Zniszczenia / ręczna WZ).</li>
          <li><b>E5 (pakowanie) odblokowane</b> dla zleceń łączonych i bez szkła — zadanie pojawia się, gdy zrobione są etapy, które faktycznie blokują.</li>
          <li><b>Cofnięcie etapu</b> przez kierownika od razu widać na innych stanowiskach (wcześniej wymagało odświeżenia).</li>
        </ul>
        <h4>Zamówienia</h4>
        <ul>
          <li><b>Plakietka ⚠️ przy numerze</b> = zamówienie z bota/Excela wymaga weryfikacji (duplikat treści, konflikt numeru). Szczegóły w zakładce Weryfikacja.</li>
          <li><b>Zaczep</b> to jedno pole: BRAK / MECHANICZNY / ELEKTROZACZEP — spięte z recepturami i DoP.</li>
          <li>Duże zakładki ładują się szybciej, a tabela dorysowuje wiersze w miarę przewijania.</li>
        </ul>
        <h4>Magazyn</h4>
        <ul>
          <li><b>Eksport stanu na wybrany dzień do CSV</b> (Magazyn → Stan).</li>
          <li>Zwroty ZWR: cofnięcie etapu/wydania umie oddać towar na półkę; ZD ma magazyn docelowy, a „w drodze" liczy się per magazyn.</li>
        </ul>
        <h4>Druk</h4>
        <ul>
          <li><b>Drukarka offline = czytelny błąd</b> zamiast fałszywego „wydrukowano" (zadanie nie wisi już po cichu w kolejce Windows).</li>
          <li>Druk zbiorczy ma przycisk <b>„Przerwij drukowanie"</b> i raportuje, ile poszło; zamknięcie okna nie ucina już partii bez słowa.</li>
        </ul>
        <h4>Konta i stabilność</h4>
        <ul>
          <li>Administrator może <b>dezaktywować konto</b> i <b>zresetować hasło</b> (Użytkownicy). Kierownik działu robi to samo dla <b>pracowników produkcji ze swoich kategorii</b> — i sam zakłada im konta.</li>
          <li>Po utracie i powrocie sieci program <b>sam odświeża dane</b>; awaria ekranu pokazuje komunikat z przyciskiem przeładowania zamiast białego okna.</li>
          <li>Program może wymagać minimalnej wersji — przy zbyt starej poprosi o aktualizację po zalogowaniu.</li>
        </ul>
      </>
    ),
  },
  // ── 1. Start ────────────────────────────────────────────────────────
  {
    id: 'start',
    title: '🏁 Pierwsze kroki',
    keywords: 'logowanie login hasło start interfejs panel boczny sidebar aktualizacja update wersja',
    body: (
      <>
        <p>
          <b>KR Center Manager Produkcji</b> to system zarządzania zleceniami, produkcją,
          magazynem i wysyłką. Dane są wspólne dla całej firmy i synchronizują się na żywo —
          to, co oznaczysz, natychmiast widzą inni.
        </p>
        <h4>Logowanie</h4>
        <ul>
          <li>Logujesz się <b>nazwą użytkownika</b> (loginem) i hasłem nadanym przez administratora.</li>
          <li>Po dłuższej bezczynności (ok. 1 h) program wylogowuje automatycznie.</li>
        </ul>
        <h4>Interfejs</h4>
        <ul>
          <li><b>Panel boczny (lewa strona)</b> — nawigacja po zakładkach. Zakładki pogrupowane: Zlecenia, Produkcja, Logistyka, Magazyn, Analizy, Ustawienia; na dole Pomoc, Zgłoszenia i ustawienie ekranu startowego. Widzisz tylko to, do czego masz uprawnienia.</li>
          <li><b>Zwijanie panelu</b> — strzałka ‹ › u góry panelu zwija go do paska ikon (ustawienie się zapamiętuje).</li>
          <li><b>Dzwonek 🔔</b> — powiadomienia (np. nowe zamówienia z konfiguratora do weryfikacji).</li>
          <li><b>Zgłoś uwagę</b> — pływający przycisk w prawym dolnym rogu; każdy może zgłosić błąd lub pomysł.</li>
        </ul>
        <h4>Aktualizacje</h4>
        <ul>
          <li>Program sam sprawdza nową wersję po zalogowaniu. Gdy jest dostępna — pobierz i pozwól na restart (trwa chwilę).</li>
          <li>Jeśli aktualizacja jest wymagana, program poprosi o nią przed zalogowaniem.</li>
          <li>Aktualną wersję widać na dole panelu bocznego oraz w oknie „O programie".</li>
        </ul>
      </>
    ),
  },
  // ── 2. Role ─────────────────────────────────────────────────────────
  {
    id: 'role',
    title: '👤 Role i uprawnienia',
    keywords: 'rola uprawnienia kierownik admin pracownik magazynier obsługa klienta kategorie dostęp ceny',
    body: (
      <>
        <p>Każde konto ma <b>rolę</b>, która decyduje co widzisz i co możesz zrobić:</p>
        <ul>
          <li><b>Administrator</b> — pełny dostęp, w tym grupa Ustawienia (Konfiguracja, Kontrahenci, Użytkownicy, Integracje).</li>
          <li><b>Kierownik firmowy / produkcji / magazynu</b> — pełne zarządzanie zleceniami, magazynem, wysyłką i statystykami (bez panelu administracyjnego).</li>
          <li><b>Kierownik działu</b> — jak kierownik, ale <b>zawężony do przypisanych kategorii</b> (np. tylko STA + Disting).</li>
          <li><b>Pracownik produkcji</b> — widzi przypisane kategorie, oznacza <b>tylko swoje przypisane etapy</b> (w „Moje stanowisko" i w tabelach), dodaje komentarze.</li>
          <li><b>Magazynier</b> — podgląd zleceń + wysyłka + ruchy magazynowe (PZ/MM); bez edycji komponentów i receptur.</li>
          <li><b>Obsługa klienta</b> — podgląd wszystkich zleceń + komentarze + druk etykiet + ceny z konfiguratora; bez edycji.</li>
        </ul>
        <p>
          <b>Ceny</b> (wartość konfiguratora) widzą tylko kierownicy, administrator i obsługa klienta.
          Tworzenie, edycja, anulowanie zleceń, wydania i odbiory — tylko kierownicy.
        </p>
        <p className="help-note">
          Jeżeli nie widzisz jakiejś zakładki albo nie możesz czegoś kliknąć — to niemal zawsze kwestia
          roli. Zgłoś się do administratora.
        </p>
      </>
    ),
  },
  // ── 3. Zamówienia — podstawy ───────────────────────────────────────
  {
    id: 'zamowienia',
    title: '🚪 Zamówienia — obsługa codzienna',
    keywords: 'zamówienie zlecenie dodawanie edycja etap inicjały pilne wydanie anulowanie komentarze wyszukiwanie filtr duplikat historia',
    body: (
      <>
        <p>
          Każda kategoria produkcyjna ma swoją zakładkę: <b>STA, Disting, ST, Techniczne, Bastion,
          Drzwi wewnętrzne</b>. Tabela pokazuje aktywne zlecenia (wydane trafiają na dół z oznaczeniem
          ZREALIZOWANE, a po archiwizacji do zakładki Zakończone).
        </p>
        <h4>Praca ze zleceniem</h4>
        <ul>
          <li><b>Nowe zamówienie</b> — przycisk nad tabelą; numer zlecenia nadaje się automatycznie (kolejny w kategorii). Pola słownikowe (system, kolory, okucia…) podpowiadają wartości z Konfiguracji.</li>
          <li><b>Edycja</b> — kliknięcie wiersza otwiera okno zlecenia (kierownik). W oknie są też przyciski <b>🏷️ Drukuj etykietę</b> i <b>📄 Drukuj DoP</b>.</li>
          <li><b>Duplikuj</b> — tworzy kopię zlecenia z nowym numerem (przy powtarzalnych zamówieniach).</li>
          <li><b>Historia</b> — ikona zegara w Akcjach pokazuje kto i co zmieniał.</li>
          <li><b>Anuluj / Przywróć</b> — w kolumnie Akcje (kierownik). Anulowanie zwraca komponenty na magazyn.</li>
        </ul>
        <h4>Etapy produkcji</h4>
        <ul>
          <li>Kliknięcie <b>pustej</b> komórki etapu wstawia <b>Twoje inicjały</b> — „zrobione, przeze mnie".</li>
          <li>Kliknięcie <b>wypełnionej</b> komórki = cofnięcie etapu (z potwierdzeniem; pracownik produkcji cofa tylko <b>swoje</b> inicjały na przypisanych etapach — cudze cofa kierownik).</li>
          <li>Etap uznaje się za wykonany, gdy komórka jest <b>niepusta</b> — dlatego widać inicjały wykonawcy, nie „ptaszek".</li>
        </ul>
        <h4>Pilne i wydanie</h4>
        <ul>
          <li><b>PILNE ⚡</b> — przycisk ⚡ w kolumnie Akcje (kierownik) podbija zlecenie na górę listy; pilny wiersz ma niebieskie tło. Osobnej kolumny PILNE już nie ma — legenda kolorów stoi nad tabelą.</li>
          <li><b>WYDANIE</b> — klik wstawia dzisiejszą datę = zlecenie zrealizowane (kierownik). Wydanie jest <b>niezależne per kategoria</b> — np. w Titanie STA wydaje skrzydło, ST ościeżnicę, Bastion komplet.</li>
        </ul>
        <h4>Komentarze i wyszukiwanie</h4>
        <ul>
          <li><b>💬 przy numerze</b> — komentarze do zlecenia; <code>@imię</code> oznacza osobę (dostanie powiadomienie). Licznik pokazuje nieprzeczytane.</li>
          <li><b>Ctrl+K</b> (albo pole „Szukaj zlecenia” w górnym pasku) — wyszukiwarka zleceń (numer, firma, model) ze wszystkich kategorii i z archiwum. Wybrany wynik otwiera się na miejscu, bez zmiany ekranu: STA, Disting, ST, Bastion i Techniczne — karta zlecenia; drzwi wewnętrzne i aluminium — okno szczegółów; archiwum — szczegóły archiwalnego zlecenia. „Pokaż na liście” na karcie prowadzi do zakładki zlecenia i zdejmuje filtry, które by je schowały. Escape zamyka samo szukanie.</li>
          <li><b>Filtry nad tabelą</b> — dzień produkcji, szukanie tekstowe, filtr źródła (ręczne / konfigurator).</li>
        </ul>
        <h4>Kolory wierszy</h4>
        <ul>
          <li><b>Niebieskawy</b> — pilne. <b>Żółtawy</b> — zlecenie ma wpis w UWAGACH. <b>Zielonkawy / ZREALIZOWANE</b> — wydane. <b>Wyszarzony</b> — anulowane. Legenda z tymi kolorami jest nad każdą tabelą zleceń.</li>
          <li><b>Nie chcesz któregoś koloru?</b> Kliknij „pilne" albo „uwagi" w legendzie — podświetlenie gaśnie (pozycja przekreślona, „wył."), drugi klik je przywraca. Ustawienie pamięta ten komputer, każdy ma swoje.</li>
          <li>Plakietka <b>BOT</b> — zlecenie przyszło automatycznie (konfigurator / Excel).</li>
        </ul>
      </>
    ),
  },
  // ── 4. Zamówienia łączone ───────────────────────────────────────────
  {
    id: 'laczone',
    title: '🔗 Zamówienia łączone: Disting Plus i Titan',
    keywords: 'disting plus titan core guard bastion łączone para mirror ość skrz powiązane linked',
    body: (
      <>
        <h4>Disting Plus (para STA ↔ Disting)</h4>
        <ul>
          <li>Zlecenie z systemem <b>DISTING PLUS</b> automatycznie tworzy <b>parę</b>: rekord w Disting + rekord w STA (formularz i API).</li>
          <li><b>Disting</b> robi ościeżnicę (E1, E2.1, E2.2, E5-pakowanie), <b>STA</b> robi skrzydło (E3, E4).</li>
          <li>Etapy się <b>mirrorują</b> — oznaczenie po jednej stronie widać po drugiej (kolumny tylko do odczytu).</li>
          <li>W STA kolumna <b>OŚĆ.</b> pokazuje pakowanie ościeżnicy z Disting, a <b>ODBIÓR</b> — ręczne potwierdzenie odbioru ościeżnicy (kierownik).</li>
          <li><b>Edycja synchronizuje się w obie strony</b> — zmiana koloru/wymiaru po stronie STA aktualizuje rekord Disting i odwrotnie (pola produktowe; etapy i wydania pozostają osobne).</li>
        </ul>
        <h4>Titan (trójka STA + ST + Bastion)</h4>
        <ul>
          <li>Zlecenie STA z systemem <b>CORE / GUARD RC2 / GUARD RC3 (w tym EI 30)</b> tworzy <b>trzy</b> powiązane rekordy.</li>
          <li><b>STA</b> — frezowanie i wydanie skrzydła (aktywne E3 i E5; reszta zablokowana).</li>
          <li><b>ST</b> — wyłącznie ościeżnica (etap OŚCIEŻNICA) + wydanie.</li>
          <li><b>Bastion</b> — stacja końcowa: <b>okuwanie → montaż → pakowanie</b>. Chipy <b>OŚC</b> / <b>SKRZ</b> przy numerze pokazują, czy ościeżnica (z ST) i skrzydło (ze STA) zostały już wydane — czyli czy można montować.</li>
          <li>Każdy dział oznacza tylko swoje etapy i wydaje niezależnie.</li>
        </ul>
      </>
    ),
  },
  // ── 5. Kategorie specyfika ─────────────────────────────────────────
  {
    id: 'kategorie',
    title: '🗂️ Specyfika kategorii',
    keywords: 'sta disting st techniczne bastion drzwi wewnętrzne panel boczny górny dostawka naświetle poszerzenie kolekcja ościeżnica regulowana',
    body: (
      <>
        <ul>
          <li><b>STA / Disting</b> — drzwi zewnętrzne: naświetla górne, dostawki boczne A/B (strona klamkowa/przeciwklamkowa) ze szkleniem, poszerzenia z automatycznym wyliczaniem wymiarów profili.</li>
          <li><b>ST</b> — drzwi stalowe; etapy zależne od typu (standard / Titan); kolumna PRÓG pokazuje kolor progu.</li>
          <li><b>Techniczne</b> — uproszczony obieg, bez etapów produkcyjnych w tabeli.</li>
          <li><b>Bastion</b> — kolekcja/system, typ ościeżnicy (drewniana/stalowa, regulowana z zakresem), <b>panel boczny (klamkowy / przeciwklamkowy) i panel górny</b> — płaskie elementy wykończeniowe doklejane do ościeżnicy (nie wliczają się do szerokości montażowej), automatyczna liczba etykiet (mnożnik ościeżnicy × ilość), PROMO, priorytet produkcji ościeżnic regulowanych.</li>
          <li><b>Drzwi wewnętrzne</b> — zlecenia oparte o pozycje magazynowe (konkretne drzwi z kartoteki); osobny widok szczegółów i BOM.</li>
        </ul>
      </>
    ),
  },
  // ── 5b. Plan produkcji ─────────────────────────────────────────────
  {
    id: 'plan-produkcji',
    title: '📅 Plan produkcji',
    keywords: 'plan produkcji tydzień dzień kolejność zatwierdź dopisane zaległe trasa podpowiedź kierownik produkcji',
    body: (
      <>
        <p>
          Produkcja → <b>Plan produkcji</b>. Kierownik produkcji układa tydzień od poniedziałku do piątku: każdy dzień to zlecenia,
          które mają być <b>gotowe</b> tego dnia. Pozostali kierownicy plan widzą, hala i logistyka korzystają z niego same.
        </p>
        <ul>
          <li><b>Do zaplanowania</b> — otwarte zlecenia STA, Disting, ST i Bastion wg terminu. „+ PN” dodaje na wybrany dzień, <b>Podpowiedź</b> pokazuje zlecenia, których trasa wypada 2 dni robocze później (pn → śr, czw → pn), także po terminie.</li>
          <li>W planie dnia: ▲▼ kolejność, wybór dnia przenosi, ✕ usuwa. <b>Zatwierdź tydzień</b> kończy szkic; potem zmiany dalej są możliwe, a nowe zlecenia mają plakietkę <b>DOPISANE</b>.</li>
          <li>Co nie zdążyło (dzień minął, zlecenie nie gotowe), wraca na górę dzisiejszego planu z plakietką dnia, np. <b>Z PT 11.12</b>.</li>
          <li><b>Moje stanowisko</b>: kolejność zadań = kolejność planu dnia; PILNE nie zmienia wtedy kolejności. Bez planu na dziś stanowisko działa jak dotąd.</li>
          <li><b>Biurko logistyki</b>: kafel „Plan produkcji · x z n gotowe”, plakietka <b>PLAN PN · n</b> przy zleceniu i stan GOTOWE / W PRODUKCJI · etap.</li>
        </ul>
      </>
    ),
  },
  // ── 6. Moje stanowisko ─────────────────────────────────────────────
  {
    id: 'stanowisko',
    title: '✅ Moje stanowisko',
    keywords: 'moje stanowisko zadania pracownik etap przypisane gotowe do pracy czeka',
    body: (
      <>
        <p>
          Widok dla pracownika produkcji: lista zadań wynikających z <b>przypisanych Ci etapów</b>
          (przypisuje kierownik w panelu Użytkownicy → „Etapy produkcji").
        </p>
        <p>
          <b>Stany specjalne etapu</b> (ustawia kierownik, prawy klik na komórce etapu w tabeli): <b>—</b> szara kreska =
          „nie dotyczy" (etap w tym zleceniu niepotrzebny, liczy się jako zrobiony, nikt go nie robi, a rezerwacja części na ten etap wraca na magazyn; „Wznów" ją przywraca);{' '}
          <b>⏸</b> pomarańczowa pauza = „wstrzymane" (czekamy, np. na klienta albo materiał — na stanowisku zamiast przycisku
          widać „Wstrzymane: powód", NASTĘPNE to zlecenie omija). Zdejmuje je kierownik tym samym menu („Wznów").
        </p>
        <p><b>Krok po kroku (ściąga przy stanowisku):</b></p>
        <ol>
          <li>Na górze widać, <b>kto jest zalogowany</b>. To nie Ty? Kliknij „To nie ja — zmień osobę" i zaloguj się na siebie.</li>
          <li>Pierwsze gotowe zlecenie w kolejce ma plakietkę <b>NASTĘPNE</b>. Gdy na dziś jest <b>plan produkcji</b>, kolejka idzie w kolejności planu (kolumna PLAN, na karcie „PLAN 2 / 7”), a gotowe spoza planu są w zwiniętej sekcji <b>POZA PLANEM</b>. Bez planu pilne są na górze.</li>
          <li>Kliknij wiersz, żeby zobaczyć <b>wymiary, kolory, szklenia</b> dla Twojego etapu.</li>
          <li>Po robocie kliknij zielony przycisk <b>✓ Oznacz E3 jako zrobione</b> (nazwa etapu jest na przycisku), a potem <b>kafelek ze SWOIMI inicjałami</b>. Zapis widać od razu u kierownika.</li>
          <li>Dużo zadań? W pasku liczników jest <b>szukajka</b> — wpisz numer zlecenia, firmę albo model.</li>
          <li>Pomyłka? Na górze przez 5 minut jest pasek <b>Cofnij</b>. Później cofniesz w tabeli zlecenia (klik w zieloną komórkę) — ale tylko <b>swoje</b> inicjały; cudze cofa kierownik.</li>
          <li>Okno „W magazynie brakuje części" — jeśli etap jest zrobiony, kliknij <b>Zrobione mimo braku</b>. Brak zapisze się w historii i kierownik go zobaczy; jeśli części naprawdę brakuje na półce, powiedz magazynowi. Nic nie psujesz.</li>
          <li>Napis „⏳ Czeka na E1" = jeszcze nie Twoja kolej; zadanie samo zmieni się na gotowe, gdy kolega skończy.</li>
          <li>Za małe litery? Przyciski <b>A− / A+</b> w prawym górnym rogu (albo Ctrl + / Ctrl −) — ustawienie zostaje na tym komputerze.</li>
        </ol>
        <ul>
          <li>W tabelach zleceń komórki <b>nie Twoich</b> etapów są wykropkowane i nie reagują na klik; Twoje etapy stoją zaraz za FIRMĄ.</li>
          <li>Gdy ktoś oznaczył ten sam etap chwilę przed Tobą, program powie „Ten etap jest już oznaczony (XX)" — nic nie nadpisujesz.</li>
          <li>Program sam się wyloguje po godzinie bez klikania (wcześniej zapyta „Jesteś tam jeszcze?").</li>
        </ul>
      </>
    ),
  },
  // ── 7. Wysyłka ─────────────────────────────────────────────────────
  {
    id: 'wysylka',
    title: '🚛 Wysyłka',
    keywords: 'wysyłka postęp fakturowanie trasa dzień zaległe przeterminowane',
    body: (
      <>
        <p>Zlecenia w drodze do wydania — widok dla kierowników i magazynu.</p>
        <ul>
          <li><b>Pasek postępu</b> — ile etapów ukończonych; najedź, by zobaczyć które.</li>
          <li><b>Gotowe do fakturowania</b> — checkbox; program podpowiada, gdy 100% etapów lub jest data wydania.</li>
          <li>Sortowanie wg <b>dnia trasy</b> kontrahenta (ustawianego w Kontrahentach).</li>
          <li><b>Zaległe</b> — zlecenia po terminie są oznaczone; licznik zaległych widać przy zakładce Wysyłka w panelu bocznym.</li>
        </ul>
      </>
    ),
  },
  // ── 8. Etykiety i druk ─────────────────────────────────────────────
  {
    id: 'druk',
    title: '🖨️ Etykiety i druk (QR, DoP/DWU)',
    keywords: 'etykieta drukowanie qr zebra dop dwu deklaracja zpl szablon drukarka komplet zaznaczanie checkbox pakiet',
    body: (
      <>
        <p>Wszystko drukuje się na <b>drukarkach z Windows</b> (tych samych, co w Ctrl+P) — także Zebry.</p>
        <h4>Dwa rodzaje wydruku</h4>
        <ul>
          <li><b>Etykieta zlecenia (QR)</b> — generowana z szablonu HTML: dane zlecenia + kod QR z numerem ID. Szablon dobiera się wg kategorii.</li>
          <li><b>Dokumenty DoP / DWU (ZPL)</b> — gotowe pliki deklaracji drukowane surowo na Zebrę. Program <b>sam dobiera właściwą deklarację</b> do zlecenia wg: kategorii + systemu + realizatora (Center/Profil/WZ) + szklone/pełne + rodzaju ościeżnicy (Bastion: stalowa/drewniana).</li>
        </ul>
        <h4>Druk pojedynczego zlecenia</h4>
        <p>Otwórz zlecenie → <b>🏷️ Drukuj etykietę</b> (podgląd + liczba kopii) lub <b>📄 Drukuj DoP</b> (dobrana deklaracja).</p>
        <h4>Druk masowy — „Drukuj komplet"</h4>
        <ol>
          <li>W tabeli zaznacz zlecenia <b>checkboxami przy numerze</b> (w ramach jednej kategorii — zmiana zakładki czyści zaznaczenie).</li>
          <li>W prawym górnym rogu pojawi się <b>„Drukuj komplet (N)"</b>.</li>
          <li>W oknie: wybierz drukarkę, zaznacz co drukować (☑ etykieta QR, ☑ DoP), ustaw <b>liczbę etykiet per zlecenie</b> — np. drzwi z naświetlem i dostawką = 3 szt. Znaczniki <i>dostawka</i>/<i>naświetle</i> przy każdym wierszu podpowiadają ile dać.</li>
          <li>Program drukuje po kolei z paskiem postępu i raportem (ile OK, ile pominięto).</li>
        </ol>
        <h4>Konfiguracja (kierownik)</h4>
        <ul>
          <li><b>Ustawienia → Konfiguracja → Szablony etykiet</b> — szablony HTML per kategoria; edytor ma instrukcję, listę pól (np. <code>{'{{nr_zlecenia}}'}</code>, <code>{'{{qr}}'}</code>, <code>{'{{panel_gorny}}'}</code>), warunki <code>{'{if pole}…{/if}'}</code> (fragment tylko, gdy pole ma wartość) i podgląd w rzeczywistym rozmiarze. ⭐ = szablon domyślny.</li>
          <li><b>Produkcja → Etykiety i druk</b> — wgrywasz pliki ZPL (deklaracje) i przypisujesz cechy doboru (system, realizator, szklone/pełne, ościeżnica). Puste pole = „dowolne". „Drukuj paczkę" drukuje wszystkie dokumenty kategorii naraz.</li>
          <li>Pliki <code>.nlbl</code> (Zebra Designer) trzeba najpierw <b>wyeksportować do ZPL</b> w Zebra Designerze — sam projekt .nlbl nie nadaje się do importu.</li>
        </ul>
      </>
    ),
  },
  // ── 9. Magazyn ─────────────────────────────────────────────────────
  {
    id: 'magazyn',
    title: '📦 Magazyn',
    keywords: 'magazyn stany komponenty pz mm przyjęcie przesunięcie receptury zamawianie rop inwentaryzacja alerty dostawcy',
    body: (
      <>
        <p>Grupa <b>Magazyn</b> w menu ma pięć pozycji, każda z krótkim paskiem podzakładek:</p>
        <ul>
          <li><b>Stany</b> — <i>Stany</i>: ilości komponentów w podziale na magazyny (Bukowa, Marklowicka, Wewnętrzne #1/#2) z poziomem każdej półki (Krytyczny / Pokryty dostawą / Niski / OK — tło wiersza, liczniki nad tabelą jako filtr, sortowanie „Najpierw braki"), minimum półki do ustawienia przez kierownika (klik w MINIMUM lub hurtowo), kolumna DO ZAMÓWIENIA, eksport braków do CSV i na listę zakupową; <i>Rezerwacje</i>: co trzymają otwarte zlecenia; <i>Ruchy</i>: historia wszystkich operacji.</li>
          <li><b>Komponenty</b> — <i>Komponenty</i>: kartoteka surowców i drzwi (przy tworzeniu wskazujesz magazyny, kod generuje się automatycznie); <i>Receptury</i>: co schodzi ze stanu przy realizacji zlecenia (dobór po kategorii/systemie/modelu/kolorze), zejście automatyczne przy dodaniu zlecenia, anulowanie zwraca komponenty.</li>
          <li><b>Dokumenty PZ / MM</b> — <i>Przyjęcia (PZ)</i>: przyjęcie towaru, filtry po dostawcy i kategorii, jednostki sztukowe tylko całkowite; <i>Przesunięcia (MM)</i>: ruchy między magazynami.</li>
          <li><b>Zamawianie</b> — <i>Zamawianie</i>: sugestie zakupów (ROP z prognozą sezonową) i lista zakupowa; <i>Alerty</i>: braki i przewidywane wyczerpanie (licznik przy tej pozycji w menu); <i>Prognozy</i>; <i>Zamówienia</i>: zamówienia do dostawców z wydrukiem PDF.</li>
          <li><b>Inwentaryzacja</b> — remanent: eksport arkusza PDF do liczenia, potem wprowadzenie stanów rzeczywistych.</li>
        </ul>
        <p className="help-note">Raport „Zużycie magazynu" (miesięczne zejścia per komponent) jest w Analizy → Statystyki. Dostawców dopisujesz w Ustawienia → Kontrahenci → Dostawcy.</p>
      </>
    ),
  },
  // ── 10. Automaty ───────────────────────────────────────────────────
  {
    id: 'automaty',
    title: '🤖 Zamówienia automatyczne (konfigurator / Excel)',
    keywords: 'bot konfigurator excel api weryfikacja needs review kontrahent alias dopasowanie wpisał źródło',
    body: (
      <>
        <p>Zlecenia wpadają do programu automatycznie z dwóch źródeł:</p>
        <ul>
          <li><b>Konfigurator (BOT)</b> — zamówienia klientów z konfiguratora online.</li>
          <li><b>Excel</b> — zamówienia wprowadzane formularzem do arkusza (ręczne i z formularza bota) — z prawdziwymi numerami zleceń i kolumną „Wpisał" (autor trafia do kolumny WPISAŁ).</li>
        </ul>
        <h4>Weryfikacja</h4>
        <ul>
          <li>Zlecenie z brakami (brak modelu, firmy, nieznana kategoria) dostaje flagę i trafia do zakładki <b>Weryfikacja</b> — kierownik uzupełnia dane i zatwierdza.</li>
          <li>Automaty same tworzą pary Disting Plus i trójki Titan — tak jak formularz.</li>
          <li><b>Optima (RO)</b>: zamówienia z konfiguratora zakłada w Optimie automat. Przy numerze zlecenia widać zieloną plakietkę z numerem RO albo czerwoną <b>Błąd ERP</b> (najedź — zobaczysz powód, np. brak towaru w Optimie). Lista błędów jest w Weryfikacji w sekcji „Błędy ERP (Optima)", a kierownicy dostają powiadomienie w dzwonku. Po usunięciu przyczyny (np. dodaniu towaru w Optimie) kierownik klika <b>„Ponów wysyłkę do Optimy"</b> w oknie zlecenia albo na liście błędów — Make zakłada RO jeszcze raz i status sam się odświeży. Adres webhooka Make ustawia administrator w Ustawienia → <b>Integracje</b>. Numer RO działa też w wyszukiwarce zleceń (wpisz np. „231/11").</li>
          <li><b>Synchronizacja wydań z Excela</b>: codziennie o 20:00 automat czyta arkusze „Zamówienia *.xlsm" i zamyka zlecenia wydane w Excelu (zwalnia też ich rezerwacje). Czego nie rozstrzygnął, ląduje w Weryfikacji w sekcji <b>„Do wyjaśnienia po synchronizacji z Excelem"</b>: <i>Duplikaty</i> (jeden wiersz arkusza → kilka zleceń; zostaje zlecenie z konfiguratora, kopię z Excela anulujesz przyciskiem), <i>Anulowane w Excelu</i> (w arkuszu ANULOWANE, w programie jeszcze otwarte), <i>Inne</i> (np. WSTRZYMANE). Kafelek na Pulpicie pokazuje godzinę ostatniej synchronizacji i ostrzega, gdy jest starsza niż dobę.</li>
        </ul>
        <h4>Dopasowanie kontrahenta</h4>
        <ul>
          <li>Gdy nazwa firmy z automatu nie pasuje do bazy kontrahentów, przy edycji pojawia się żółte ostrzeżenie z podpowiedzią <b>„Dopasuj do: …"</b> oraz <b>ręcznym wyborem z listy</b>.</li>
          <li>Dopasowanie <b>zapamiętuje alias</b> — kolejne zamówienia z tą nazwą podmieniają się już same.</li>
          <li>Można też od razu <b>utworzyć nowego kontrahenta</b> z tej nazwy.</li>
        </ul>
      </>
    ),
  },
  // ── 11. Reklamacje ────────────────────────────────────────────────
  {
    id: 'reklamacje',
    title: '🔁 Reklamacje',
    keywords: 'reklamacja zwrot naprawa archiwum',
    body: (
      <>
        <ul>
          <li>Zakładka <b>Reklamacje</b> (podzakładka w kategorii) — zgłoszenia napraw/ponownej produkcji.</li>
          <li>Reklamację tworzy się z ręki albo <b>z archiwalnego zlecenia</b> (wyszukujesz stary numer — dane się kopiują).</li>
          <li>Reklamacje mają własne etapy produkcji, oznaczane tak samo jak w zleceniach.</li>
        </ul>
      </>
    ),
  },
  // ── 12. Statystyki ────────────────────────────────────────────────
  {
    id: 'statystyki',
    title: '📊 Statystyki i Pulpit',
    keywords: 'statystyki wykresy pulpit dashboard produktywność czasy realizacji lead time',
    body: (
      <>
        <ul>
          <li><b>Pulpit</b> — szybki przegląd dnia dla kierownika: liczby, zaległe, skróty. <b>Do wysłania</b> = zlecenia ze wszystkimi etapami odhaczonymi (para Disting Plus / Titan raz, gdy gotowe wszystkie nogi; bez drzwi wewnętrznych). <b>Techniczne</b> mają osobny kafel i nie wchodzą do „w produkcji”, „Do wysłania” ani „Po terminie”.</li>
          <li><b>Statystyki</b> (Analizy) — produkcja wg kategorii (wykresy statusów, trendy po systemach / modelach / kolorach, braki materiałowe z czasem realizacji), reklamacje (co i dlaczego reklamowane), firmy (jedna firma pod lupą: zlecenia, reklamacje, czas realizacji, co zamawia), drzwi wewnętrzne (grupy modelowe, kolory i rozmiary, trend spada / rośnie, braki, na które czeka klient), produktywność, czasy realizacji, zużycie magazynu (miesięczne zejścia per komponent).</li>
          <li><b>Audyt</b> (Analizy) — pełna historia zmian: kto, kiedy, co zmienił.</li>
          <li>Wykres statusu pokazuje sumę drzwi w środku, procenty na wycinkach i legendę z wartościami.</li>
        </ul>
      </>
    ),
  },
  // ── 13. Administracja ─────────────────────────────────────────────
  {
    id: 'admin',
    title: '⚙️ Ustawienia (admin/kierownik)',
    keywords: 'ustawienia administracja konfiguracja słowniki wykluczenia użytkownicy klucze api integracje make optima webhook kontrahenci dostawcy szablony etykiet czasy realizacji dane firmy',
    body: (
      <>
        <ul>
          <li><b>Konfiguracja</b> — słowniki pól formularzy (systemy, modele, kolory, okucia…), wykluczenia niedozwolonych kombinacji, słownik wymiarów, naddatki szyb, dane firmy, terminy realizacji (progi ostrzeżeń), reguły Bastion, szablony etykiet HTML.</li>
          <li><b>Kontrahenci</b> — <i>Klienci</i>: dni produkcji/tras, dane logistyczne, scalanie aliasów nazw; <i>Dostawcy</i>: firmy, od których kupuje magazyn (zamówienia do dostawców, ZKP).</li>
          <li><b>Użytkownicy</b> — konta, role, przypisane kategorie, przypisane etapy pracowników („Etapy produkcji"). Hasła nadaje się przy tworzeniu konta. Kierownik działu widzi tu tylko pracowników produkcji ze swoich kategorii: zakłada konta, resetuje hasła, przypisuje etapy, dezaktywuje; ról nie zmienia i kont nie usuwa.</li>
          <li><b>Integracje</b> — <i>Klucze API</i> dla konfiguratora i arkusza Excel (generowanie, dezaktywacja, statystyki użycia i limity) oraz <i>Make / Optima</i>: adres webhooka do „Ponów wysyłkę do Optimy" (RO).</li>
        </ul>
        <p className="help-note">Zakończone (archiwum wydanych zleceń) są w grupie Zlecenia, Audyt w Analizach.</p>
      </>
    ),
  },
  // ── 14. Mobilna ───────────────────────────────────────────────────
  {
    id: 'mobile',
    title: '📱 Aplikacja mobilna',
    keywords: 'mobile telefon pakowanie zdjęcia stanowisko wysyłka przeglądarka',
    body: (
      <>
        <p>Wersja mobilna (w przeglądarce telefonu) dla produkcji i pakowania:</p>
        <ul>
          <li><b>Zamówienia</b> — podgląd i wyszukiwanie zleceń.</li>
          <li><b>Moje stanowisko</b> — oznaczanie swoich etapów z telefonu.</li>
          <li><b>Pakowanie</b> — wyszukanie zlecenia i <b>dodanie zdjęć</b> spakowanych drzwi (dokumentacja wysyłki).</li>
          <li><b>Wysyłka</b> — podgląd gotowych do wydania.</li>
        </ul>
        <p className="help-note">W planach: skaner kodów QR z etykiet (po wdrożeniu drukowanych etykiet w firmie).</p>
      </>
    ),
  },
  // ── 15. Skróty i triki ────────────────────────────────────────────
  {
    id: 'skroty',
    title: '⌨️ Skróty i triki',
    keywords: 'skróty klawisze ctrl k enter tips triki',
    body: (
      <>
        <ul>
          <li><b>Ctrl+K</b> — globalna wyszukiwarka zleceń.</li>
          <li><b>Enter</b> w polach formularza — zapis (tam, gdzie to bezpieczne).</li>
          <li><b>Esc</b> — zamyka okna dialogowe.</li>
          <li>Najechanie na komórkę tabeli pokazuje <b>pełną treść</b> (dymek) — przydatne przy uciętych tekstach.</li>
          <li>Kliknięcie numeru w kolumnach „NR W ARKUSZU…" <b>przenosi do powiązanego zlecenia</b> w drugiej kategorii.</li>
          <li>Panel boczny zwiniesz strzałką — więcej miejsca na tabelę.</li>
        </ul>
      </>
    ),
  },
  // ── 16. FAQ ───────────────────────────────────────────────────────
  {
    id: 'faq',
    title: '❓ Częste problemy (FAQ)',
    keywords: 'faq problem nie działa nie widzę zniknęło drukarka błąd pomoc',
    body: (
      <>
        <ul>
          <li>
            <b>Nie widzę zakładki / przycisku.</b> — To kwestia roli konta. Poproś administratora
            o nadanie uprawnień (sekcja „Role i uprawnienia").
          </li>
          <li>
            <b>Zamówienie „zniknęło" z listy.</b> — Najczęściej zostało <b>wydane</b> (ma datę w WYDANIE)
            albo anulowane. Sprawdź na dole tabeli (ZREALIZOWANE), w zakładce Zakończone albo przez Ctrl+K.
          </li>
          <li>
            <b>Nie mogę oznaczyć etapu.</b> — Pracownik produkcji oznacza tylko <b>przypisane mu</b> etapy;
            w zleceniach Titan część etapów jest celowo zablokowana (robi je inny dział).
          </li>
          <li>
            <b>Drukarka nie drukuje.</b> — Sprawdź, czy drukarka jest widoczna w Windows (Ustawienia →
            Drukarki) i włączona. Etykiety QR i DoP drukują się przez drukarki systemowe — jeśli działa
            wydruk testowy z Windows, zadziała i z programu.
          </li>
          <li>
            <b>Zamówienie z konfiguratora ma złą firmę.</b> — Otwórz zlecenie i użyj żółtej belki
            „Dopasuj" (auto lub ręcznie z listy). Program zapamięta wybór na przyszłość.
          </li>
          <li>
            <b>Program nie odpowiada / dziwne dane.</b> — Zamknij i uruchom ponownie; przy starcie
            zaciągnie świeże dane. Jeśli problem wraca — zgłoś przyciskiem „Zgłoś uwagę" (opisz co
            robiłeś krok po kroku).
          </li>
          <li>
            <b>Znalazłem błąd / mam pomysł.</b> — Pływający przycisk <b>„Zgłoś uwagę"</b> (prawy dolny róg)
            albo zakładka <b>Zgłoszenia</b>. Zgłoszenia przeglądamy na bieżąco.
          </li>
        </ul>
      </>
    ),
  },
]

// Dokumentacja techniczna (docs/ARCHITEKTURA.md) renderowana z markdown —
// widoczna tylko dla kierowników/admina. Treść statyczna z repo (bezpieczna).
const TECH_SECTION: Section = {
  id: 'architektura',
  title: '🛠️ Dokumentacja techniczna (administrator)',
  keywords:
    'architektura techniczna admin deploy edge functions rpc migracje sql runbook wdrażanie modele systemy słowniki backup release',
  body: (
    <div
      className="help-md"
      dangerouslySetInnerHTML={{ __html: marked.parse(architekturaMd, { async: false }) }}
    />
  ),
}

type HelpViewProps = { isManager?: boolean }

export default function HelpView({ isManager = false }: HelpViewProps) {
  const [query, setQuery] = useState('')
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set([SECTIONS[0].id]))
  const contentRef = useRef<HTMLDivElement | null>(null)

  const allSections = useMemo(
    () => (isManager ? [...SECTIONS, TECH_SECTION] : SECTIONS),
    [isManager],
  )
  const q = query.trim().toLowerCase()
  const visible = useMemo(
    () =>
      q
        ? allSections.filter((s) => s.title.toLowerCase().includes(q) || s.keywords.includes(q))
        : allSections,
    [q, allSections],
  )

  const goTo = (id: string) => {
    setOpenIds((prev) => new Set(prev).add(id))
    // scroll po otwarciu sekcji
    requestAnimationFrame(() => {
      contentRef.current
        ?.querySelector(`[data-help-id="${id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  const toggle = (id: string, open: boolean) => {
    setOpenIds((prev) => {
      const next = new Set(prev)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })
  }

  return (
    <div className="help-view help-view--pro">
      <div className="help-intro">
        <h2>Instrukcja obsługi — KR Center Manager</h2>
        <p>
          Pełny przewodnik po programie. Wybierz temat z listy albo użyj wyszukiwarki.
          Wersja aplikacji: <b>{packageJson.version}</b>.
          {isManager && (
            <>
              {' '}
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                title="Otwiera katalog z plikiem errors.log — wszystkie błędy aplikacji z tego komputera (przydatne przy zgłaszaniu problemów)"
                onClick={() => {
                  const ipc = (window as Window & { ipcRenderer?: { invoke: (c: string) => Promise<unknown> } }).ipcRenderer
                  void ipc?.invoke('log:reveal')
                }}
              >
                🩺 Pokaż log błędów
              </button>
            </>
          )}
        </p>
        <label className="help-search">
          <Search size={15} />
          <input
            type="text"
            placeholder="Szukaj w instrukcji… (np. etykieta, wydanie, PZ)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      <div className="help-layout">
        <nav className="help-nav" aria-label="Spis treści">
          {visible.map((s) => (
            <button key={s.id} type="button" className="help-nav-item" onClick={() => goTo(s.id)}>
              {s.title}
            </button>
          ))}
          {visible.length === 0 && <span className="no-results">Brak wyników.</span>}
        </nav>

        <div className="help-content" ref={contentRef}>
          {visible.map((s) => (
            <details
              key={s.id}
              data-help-id={s.id}
              className="help-section"
              open={q ? true : openIds.has(s.id)}
              onToggle={(e) => {
                if (!q) toggle(s.id, (e.target as HTMLDetailsElement).open)
              }}
            >
              <summary>{s.title}</summary>
              <div className="help-section-body">{s.body}</div>
            </details>
          ))}
          {visible.length === 0 && (
            <p className="no-results">Nic nie znaleziono dla „{query}". Spróbuj innego słowa.</p>
          )}
          <p className="help-footer">
            Czegoś brakuje albo coś działa inaczej niż opisano? Zgłoś przyciskiem „Zgłoś uwagę" —
            uzupełnimy instrukcję.
          </p>
        </div>
      </div>
    </div>
  )
}
